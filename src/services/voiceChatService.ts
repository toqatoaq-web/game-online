import {
  DataSnapshot,
  get,
  off,
  onDisconnect,
  onValue,
  push,
  ref,
  set,
  Unsubscribe,
} from 'firebase/database';
import {
  ensureRealtimeBackendConnected,
  getFirebaseDb,
  getOrCreatePlayerId,
  isFirebaseConnected,
  isRealtimeBackendConnected,
  VoicePeerState,
} from './roomService';
import {
  isServerBackendConnected,
  serverApiJson,
  subscribeServerVoicePair,
  subscribeServerVoicePeers,
} from './serverRealtimeClient';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export interface RemoteAudioStreamItem {
  peerId: string;
  stream: MediaStream;
}

export interface VoiceChatSnapshot {
  micActive: boolean;
  localSpeaking: boolean;
  remoteSpeaking: boolean;
  remotePeerCount: number;
  peers: Record<string, VoicePeerState>;
  remoteStreams: RemoteAudioStreamItem[];
  error: string;
}

export interface VoicePairRole {
  pairKey: string;
  isCaller: boolean;
  callerId: string;
  calleeId: string;
}

interface VoiceSignalSdp {
  sdp: string;
  from: string;
  ts: number;
}

interface VoiceSignalNode {
  offer?: VoiceSignalSdp;
  answer?: VoiceSignalSdp;
  candidates?: Record<string, Record<string, RTCIceCandidateInit>>;
}

interface VoicePeerDbRecord extends VoicePeerState {
  joinedAt?: number;
  isMicOn?: boolean;
}

interface PeerConnectionEntry {
  peerId: string;
  pairKey: string;
  isCaller: boolean;
  pc: RTCPeerConnection | null;
  transceiver: RTCRtpTransceiver | null;
  localOfferTs: number;
  remoteOfferTs: number;
  appliedAnswerTs: number;
  iceRestarted: boolean;
  seenCandidateKeys: Set<string>;
  pendingCandidates: RTCIceCandidateInit[];
  remoteStream: MediaStream | null;
  remoteSpeaking: boolean;
  detachSignalListener: (() => void) | null;
  reconnectTimer: number | null;
}

export function getVoiceSignalPairKey(idA: string, idB: string): string {
  return [idA, idB].sort().join('__');
}

export function resolveVoicePairRole(myId: string, peerId: string): VoicePairRole {
  const [callerId, calleeId] = [myId, peerId].sort();
  return {
    pairKey: getVoiceSignalPairKey(callerId, calleeId),
    isCaller: myId === callerId,
    callerId,
    calleeId,
  };
}

export class VoiceChatEngine {
  private roomCode: string;
  private playerName: string;
  private myId: string;
  private joinedAt: number;

  private localStream: MediaStream | null = null;
  private peerEntries = new Map<string, PeerConnectionEntry>();
  private latestPeers: Record<string, VoicePeerState> = {};

  private detachPeersListener: (() => void) | null = null;
  private audioCtx: AudioContext | null = null;
  private localAnalyserTimer: number | null = null;
  private remoteMonitors = new Map<string, { source: MediaStreamAudioSourceNode; timer: number }>();

  private micActive = false;
  private localSpeaking = false;
  private error = '';
  private destroyed = false;

  private listeners = new Set<(snapshot: VoiceChatSnapshot) => void>();

  constructor(roomCode: string, playerName: string) {
    this.roomCode = roomCode.trim().toUpperCase();
    this.playerName = playerName.trim() || 'Player';
    this.myId = getOrCreatePlayerId();
    this.joinedAt = Date.now();

    if (this.roomCode) {
      if (isRealtimeBackendConnected()) {
        void this.writeMyPeerPresence(false, false);
        this.subscribePeers();
      } else {
        void ensureRealtimeBackendConnected().then((backend) => {
          if (this.destroyed || backend === 'none') return;
          void this.writeMyPeerPresence(this.micActive, this.localSpeaking);
          this.subscribePeers();
        });
      }
    }
  }

  public updatePlayerName(name: string): void {
    const clean = name.trim() || 'Player';
    if (clean === this.playerName) return;
    this.playerName = clean;
    if (!this.destroyed && this.roomCode && isRealtimeBackendConnected()) {
      void this.writeMyPeerPresence(this.micActive, this.localSpeaking);
    }
  }

  public subscribe(listener: (snapshot: VoiceChatSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): VoiceChatSnapshot {
    const remoteStreams: RemoteAudioStreamItem[] = [];
    let remoteAudioSpeaking = false;

    for (const entry of this.peerEntries.values()) {
      if (entry.remoteStream) {
        remoteStreams.push({ peerId: entry.peerId, stream: entry.remoteStream });
      }
      if (entry.remoteSpeaking) {
        remoteAudioSpeaking = true;
      }
    }

    const remotePeerIds = Object.keys(this.latestPeers).filter(
      (id) => id && id !== this.myId
    );
    const remotePeerFlagSpeaking = Object.values(this.latestPeers).some(
      (p) => p && p.id !== this.myId && (p.micActive || (p as VoicePeerDbRecord).isMicOn) && p.speaking
    );

    return {
      micActive: this.micActive,
      localSpeaking: this.localSpeaking,
      remoteSpeaking: remoteAudioSpeaking || remotePeerFlagSpeaking,
      remotePeerCount: remotePeerIds.length,
      peers: this.latestPeers,
      remoteStreams,
      error: this.error,
    };
  }

  private emitSnapshot(): void {
    const snap = this.getSnapshot();
    for (const cb of this.listeners) {
      cb(snap);
    }
  }

  public resumeAudioContext(): void {
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    } catch {
      // ignore resume errors
    }
  }

  private getOrCreateAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return null;
    try {
      this.audioCtx = new AudioContextCtor();
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  public isMicActive(): boolean {
    return this.micActive;
  }

  public async setMicEnabled(enabled: boolean): Promise<boolean> {
    if (this.destroyed) return false;
    this.error = '';

    if (!enabled) {
      this.micActive = false;
      this.localSpeaking = false;
      if (this.localStream) {
        this.localStream.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
      }
      await this.writeMyPeerPresence(false, false);
      this.emitSnapshot();
      return true;
    }

    const backend = await ensureRealtimeBackendConnected();
    if (backend === 'none') {
      this.micActive = false;
      this.error = 'يلزم الاتصال بسيرفر الغرفة لتشغيل الصوت';
      this.emitSnapshot();
      return false;
    }

    const hasLiveTrack = Boolean(
      this.localStream &&
        this.localStream.getAudioTracks().some((t) => t.readyState === 'live')
    );

    if (!hasLiveTrack) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        this.micActive = false;
        this.error = 'اسمح بإذن المايكروفون وتأكد من فتح اللعبة عبر HTTPS';
        this.emitSnapshot();
        return false;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (this.destroyed) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        this.localStream = stream;
        this.startLocalSpeakingMonitor(stream);
      } catch {
        this.micActive = false;
        this.error = 'اسمح بإذن المايكروفون وتأكد من فتح اللعبة عبر HTTPS';
        this.emitSnapshot();
        return false;
      }
    }

    const audioTrack = this.localStream?.getAudioTracks()[0] || null;
    if (!audioTrack) {
      this.micActive = false;
      this.error = 'اسمح بإذن المايكروفون وتأكد من فتح اللعبة عبر HTTPS';
      this.emitSnapshot();
      return false;
    }

    audioTrack.enabled = true;
    this.micActive = true;
    this.resumeAudioContext();

    await this.attachLocalTrackToAllPeers(audioTrack);
    await this.writeMyPeerPresence(true, this.localSpeaking);
    this.emitSnapshot();
    return true;
  }

  public setMutedTemporary(muted: boolean): void {
    if (!this.localStream) return;
    this.localStream.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    this.micActive = !muted;
    if (muted && this.localSpeaking) {
      this.localSpeaking = false;
    }
    void this.writeMyPeerPresence(!muted, muted ? false : this.localSpeaking);
    this.emitSnapshot();
  }

  private async writeMyPeerPresence(isMicOn: boolean, speaking: boolean): Promise<void> {
    if (this.destroyed || !this.roomCode) return;

    const payload: VoicePeerDbRecord = {
      id: this.myId,
      name: this.playerName,
      joinedAt: this.joinedAt,
      isMicOn,
      micActive: isMicOn,
      speaking,
      updatedAt: Date.now(),
    };

    if (isFirebaseConnected()) {
      const db = getFirebaseDb();
      if (!db) return;
      const peerRef = ref(db, `rooms/${this.roomCode}/voicePeers/${this.myId}`);
      onDisconnect(peerRef).remove().catch(() => {});
      await set(peerRef, payload).catch(() => {});
      return;
    }

    if (isServerBackendConnected()) {
      await serverApiJson(`/api/rooms/${this.roomCode}/voice/peers/${this.myId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
  }

  private subscribePeers(): void {
    if (!this.roomCode) return;

    const applyRawPeers = (raw: Record<string, VoicePeerDbRecord>) => {
      if (this.destroyed) return;
      const normalized: Record<string, VoicePeerState> = {};
      for (const [id, peer] of Object.entries(raw)) {
        if (!peer) continue;
        normalized[id] = {
          id: peer.id || id,
          name: peer.name || 'Player',
          micActive: Boolean(peer.isMicOn ?? peer.micActive),
          speaking: Boolean(peer.speaking),
          updatedAt: Number(peer.updatedAt) || Date.now(),
        };
      }
      this.latestPeers = normalized;
      this.syncPeerMesh(normalized);
      this.emitSnapshot();
    };

    if (isFirebaseConnected()) {
      const db = getFirebaseDb();
      if (!db) return;
      const peersRef = ref(db, `rooms/${this.roomCode}/voicePeers`);
      const unsub: Unsubscribe = onValue(peersRef, (snap: DataSnapshot) => {
        applyRawPeers((snap.exists() ? snap.val() : {}) as Record<string, VoicePeerDbRecord>);
      });
      this.detachPeersListener = () => {
        off(peersRef);
        unsub();
      };
      return;
    }

    if (isServerBackendConnected()) {
      this.detachPeersListener = subscribeServerVoicePeers(
        this.roomCode,
        this.myId,
        (peers) => applyRawPeers(peers as Record<string, VoicePeerDbRecord>)
      );
    }
  }

  private async attachLocalTrackToAllPeers(track: MediaStreamTrack): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const entry of this.peerEntries.values()) {
      const pc = entry.pc;
      if (!pc) continue;
      if (entry.transceiver) {
        entry.transceiver.direction = 'sendrecv';
        tasks.push(entry.transceiver.sender.replaceTrack(track).catch(() => {}));
      } else {
        const audioTransceiver = pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
        if (audioTransceiver) {
          entry.transceiver = audioTransceiver;
          audioTransceiver.direction = 'sendrecv';
          tasks.push(audioTransceiver.sender.replaceTrack(track).catch(() => {}));
        } else if (this.localStream) {
          try {
            pc.addTrack(track, this.localStream);
          } catch {
            // ignore duplicate track errors
          }
        }
      }
    }
    await Promise.all(tasks);
  }

  private syncPeerMesh(peers: Record<string, VoicePeerState>): void {
    const activeRemoteIds = new Set(
      Object.keys(peers).filter((id) => id && id !== this.myId)
    );

    for (const peerId of Array.from(this.peerEntries.keys())) {
      if (!activeRemoteIds.has(peerId)) {
        this.teardownPeer(peerId, true);
      }
    }

    for (const peerId of activeRemoteIds) {
      if (!this.peerEntries.has(peerId)) {
        this.setupPeerPair(peerId);
      }
    }
  }

  private setupPeerPair(peerId: string): void {
    if (typeof RTCPeerConnection === 'undefined' || this.destroyed) return;
    const useFirebase = isFirebaseConnected() && Boolean(getFirebaseDb());
    const useServer = !useFirebase && isServerBackendConnected();
    if (!useFirebase && !useServer) return;

    const role = resolveVoicePairRole(this.myId, peerId);
    const entry: PeerConnectionEntry = {
      peerId,
      pairKey: role.pairKey,
      isCaller: role.isCaller,
      pc: null,
      transceiver: null,
      localOfferTs: 0,
      remoteOfferTs: 0,
      appliedAnswerTs: 0,
      iceRestarted: false,
      seenCandidateKeys: new Set(),
      pendingCandidates: [],
      remoteStream: null,
      remoteSpeaking: false,
      detachSignalListener: null,
      reconnectTimer: null,
    };

    this.peerEntries.set(peerId, entry);

    if (useFirebase) {
      const db = getFirebaseDb()!;
      const signalRef = ref(db, `rooms/${this.roomCode}/voiceSignals/${role.pairKey}`);
      const unsub = onValue(signalRef, (snap) => {
        if (this.destroyed || !this.peerEntries.has(peerId)) return;
        const val = (snap.exists() ? snap.val() : null) as VoiceSignalNode | null;
        void this.handleSignalingSnapshot(entry, val);
      });
      entry.detachSignalListener = () => {
        off(signalRef);
        unsub();
      };
    } else {
      entry.detachSignalListener = subscribeServerVoicePair(
        this.roomCode,
        role.pairKey,
        (val) => {
          if (this.destroyed || !this.peerEntries.has(peerId)) return;
          void this.handleSignalingSnapshot(entry, (val as VoiceSignalNode) || null);
        }
      );
    }

    if (entry.isCaller) {
      void this.startCallerOffer(entry, false);
    }
  }

  private createPeerConnectionForEntry(entry: PeerConnectionEntry): RTCPeerConnection {
    if (entry.pc) {
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
    }
    this.stopRemoteSpeakingMonitor(entry.peerId);
    entry.remoteStream = null;
    entry.remoteSpeaking = false;
    entry.pendingCandidates = [];

    const pc = new RTCPeerConnection(ICE_SERVERS);
    entry.pc = pc;
    entry.transceiver = null;

    pc.onicecandidate = (ev) => {
      if (!ev.candidate || this.destroyed) return;
      const candJson = ev.candidate.toJSON();
      const db = getFirebaseDb();
      if (isFirebaseConnected() && db) {
        const candBucketRef = ref(
          db,
          `rooms/${this.roomCode}/voiceSignals/${entry.pairKey}/candidates/${this.myId}`
        );
        void push(candBucketRef, candJson).catch(() => {});
      } else if (isServerBackendConnected()) {
        void serverApiJson(
          `/api/rooms/${this.roomCode}/voice/signals/${entry.pairKey}/candidates/${this.myId}`,
          { method: 'POST', body: JSON.stringify(candJson) }
        ).catch(() => {});
      }
    };

    pc.ontrack = (ev) => {
      const stream =
        ev.streams && ev.streams[0]
          ? ev.streams[0]
          : new MediaStream([ev.track]);
      entry.remoteStream = stream;
      this.startRemoteSpeakingMonitor(entry.peerId, stream);
      this.emitSnapshot();
    };

    pc.oniceconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        entry.iceRestarted = false;
      } else if (pc.iceConnectionState === 'failed' && !entry.iceRestarted) {
        entry.iceRestarted = true;
        try {
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
        } catch {
          // ignore unsupported restartIce
        }
        if (entry.isCaller && this.latestPeers[entry.peerId]) {
          void this.startCallerOffer(entry, true);
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.connectionState === 'failed') {
        if (entry.isCaller && this.latestPeers[entry.peerId] && !entry.reconnectTimer) {
          entry.reconnectTimer = window.setTimeout(() => {
            entry.reconnectTimer = null;
            if (!this.destroyed && this.latestPeers[entry.peerId]) {
              void this.startCallerOffer(entry, false);
            }
          }, 1200);
        }
      }
    };

    return pc;
  }

  private async startCallerOffer(
    entry: PeerConnectionEntry,
    iceRestart: boolean
  ): Promise<void> {
    if (this.destroyed || typeof RTCPeerConnection === 'undefined') return;
    const useFirebase = isFirebaseConnected() && Boolean(getFirebaseDb());
    const useServer = !useFirebase && isServerBackendConnected();
    if (!useFirebase && !useServer) return;

    try {
      const ts = Date.now();
      entry.localOfferTs = ts;
      entry.appliedAnswerTs = 0;

      let pc = entry.pc;
      let transceiver = entry.transceiver;
      if (!iceRestart || !pc) {
        entry.seenCandidateKeys.clear();
        pc = this.createPeerConnectionForEntry(entry);
        transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
        entry.transceiver = transceiver;
      } else if (!transceiver) {
        transceiver =
          pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio') ||
          pc.addTransceiver('audio', { direction: 'sendrecv' });
        entry.transceiver = transceiver;
      }

      const localTrack = this.localStream?.getAudioTracks()[0] || null;
      if (localTrack && transceiver) {
        localTrack.enabled = this.micActive;
        await transceiver.sender.replaceTrack(localTrack);
      }

      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      await pc.setLocalDescription(offer);
      if (!offer.sdp || this.destroyed) return;

      const offerBody = {
        offer: {
          sdp: offer.sdp,
          from: this.myId,
          ts,
        },
      };

      if (useFirebase) {
        const db = getFirebaseDb()!;
        const pairRef = ref(db, `rooms/${this.roomCode}/voiceSignals/${entry.pairKey}`);
        onDisconnect(pairRef).remove().catch(() => {});
        await set(pairRef, offerBody).catch(() => {});
      } else {
        await serverApiJson(`/api/rooms/${this.roomCode}/voice/signals/${entry.pairKey}`, {
          method: 'PUT',
          body: JSON.stringify(offerBody),
        }).catch(() => {});
      }
    } catch {
      // transient SDP failure; peer reconnect will recover
    }
  }

  private async handleSignalingSnapshot(
    entry: PeerConnectionEntry,
    data: VoiceSignalNode | null
  ): Promise<void> {
    if (!data || this.destroyed) return;
    const useFirebase = isFirebaseConnected() && Boolean(getFirebaseDb());
    const useServer = !useFirebase && isServerBackendConnected();
    if (!useFirebase && !useServer) return;

    try {
      if (entry.isCaller) {
        if (
          data.answer &&
          data.answer.from === entry.peerId &&
          data.answer.ts === entry.localOfferTs &&
          entry.appliedAnswerTs !== data.answer.ts &&
          entry.pc &&
          entry.pc.signalingState === 'have-local-offer'
        ) {
          entry.appliedAnswerTs = data.answer.ts;
          await entry.pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: data.answer.sdp })
          );
          await this.flushPendingCandidates(entry);
        }
      } else {
        if (
          data.offer &&
          data.offer.from === entry.peerId &&
          data.offer.ts !== entry.remoteOfferTs
        ) {
          entry.remoteOfferTs = data.offer.ts;
          entry.seenCandidateKeys.clear();

          const pc = this.createPeerConnectionForEntry(entry);
          await pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'offer', sdp: data.offer.sdp })
          );

          let audioTransceiver = pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
          if (!audioTransceiver) {
            audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
          } else {
            audioTransceiver.direction = 'sendrecv';
          }
          entry.transceiver = audioTransceiver;

          const localTrack = this.localStream?.getAudioTracks()[0] || null;
          if (localTrack) {
            localTrack.enabled = this.micActive;
            await audioTransceiver.sender.replaceTrack(localTrack);
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (!answer.sdp || this.destroyed) return;

          const answerPayload = {
            sdp: answer.sdp,
            from: this.myId,
            ts: data.offer.ts,
          };

          if (useFirebase) {
            const db = getFirebaseDb()!;
            const pairRef = ref(db, `rooms/${this.roomCode}/voiceSignals/${entry.pairKey}`);
            onDisconnect(pairRef).remove().catch(() => {});
            await set(
              ref(db, `rooms/${this.roomCode}/voiceSignals/${entry.pairKey}/answer`),
              answerPayload
            ).catch(() => {});
          } else {
            await serverApiJson(
              `/api/rooms/${this.roomCode}/voice/signals/${entry.pairKey}/answer`,
              {
                method: 'PUT',
                body: JSON.stringify(answerPayload),
              }
            ).catch(() => {});
          }

          await this.flushPendingCandidates(entry);
        }
      }

      const remoteBucket = data.candidates?.[entry.peerId];
      if (remoteBucket && typeof remoteBucket === 'object') {
        for (const [key, candidate] of Object.entries(remoteBucket)) {
          if (!candidate || entry.seenCandidateKeys.has(key)) continue;
          entry.seenCandidateKeys.add(key);

          if (entry.pc && entry.pc.remoteDescription) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            entry.pendingCandidates.push(candidate);
          }
        }
      }
    } catch {
      // ignore transient SDP/ICE race
    }
  }

  private async flushPendingCandidates(entry: PeerConnectionEntry): Promise<void> {
    if (!entry.pc || entry.pendingCandidates.length === 0) return;
    const queued = entry.pendingCandidates;
    entry.pendingCandidates = [];
    for (const c of queued) {
      await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
  }

  private startLocalSpeakingMonitor(stream: MediaStream): void {
    this.stopLocalSpeakingMonitor();
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return;

    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      this.localAnalyserTimer = window.setInterval(() => {
        if (this.destroyed || !this.localStream) return;
        const trackOn = this.micActive && this.localStream.getAudioTracks().some((t) => t.enabled);
        if (!trackOn) {
          if (this.localSpeaking) {
            this.localSpeaking = false;
            this.emitSnapshot();
          }
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const nextSpeaking = avg > 14;
        if (nextSpeaking !== this.localSpeaking) {
          this.localSpeaking = nextSpeaking;
          void this.writeMyPeerPresence(true, nextSpeaking);
          this.emitSnapshot();
        }
      }, 160);
    } catch {
      // ignore AudioContext monitor failure
    }
  }

  private stopLocalSpeakingMonitor(): void {
    if (this.localAnalyserTimer !== null) {
      window.clearInterval(this.localAnalyserTimer);
      this.localAnalyserTimer = null;
    }
  }

  private startRemoteSpeakingMonitor(peerId: string, stream: MediaStream): void {
    this.stopRemoteSpeakingMonitor(peerId);
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return;

    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const timer = window.setInterval(() => {
        const entry = this.peerEntries.get(peerId);
        if (!entry || this.destroyed) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const nextSpeaking = avg > 12;
        if (nextSpeaking !== entry.remoteSpeaking) {
          entry.remoteSpeaking = nextSpeaking;
          this.emitSnapshot();
        }
      }, 160);

      this.remoteMonitors.set(peerId, { source, timer });
    } catch {
      // ignore remote monitor failure
    }
  }

  private stopRemoteSpeakingMonitor(peerId: string): void {
    const mon = this.remoteMonitors.get(peerId);
    if (!mon) return;
    window.clearInterval(mon.timer);
    try {
      mon.source.disconnect();
    } catch {
      // ignore
    }
    this.remoteMonitors.delete(peerId);
  }

  private teardownPeer(peerId: string, clearSignals: boolean): void {
    const entry = this.peerEntries.get(peerId);
    if (!entry) return;
    this.peerEntries.delete(peerId);

    if (entry.reconnectTimer !== null) {
      window.clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }
    entry.detachSignalListener?.();
    entry.detachSignalListener = null;
    this.stopRemoteSpeakingMonitor(peerId);

    if (entry.pc) {
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
      entry.pc = null;
    }
    entry.remoteStream = null;
    entry.remoteSpeaking = false;

    if (clearSignals && this.roomCode) {
      const db = getFirebaseDb();
      if (isFirebaseConnected() && db) {
        void set(ref(db, `rooms/${this.roomCode}/voiceSignals/${entry.pairKey}`), null).catch(
          () => {}
        );
      } else if (isServerBackendConnected()) {
        void serverApiJson(`/api/rooms/${this.roomCode}/voice/signals/${entry.pairKey}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    }
  }

  private async cleanupFirebasePresenceAndSignals(): Promise<void> {
    if (!this.roomCode) return;

    if (isServerBackendConnected() && !isFirebaseConnected()) {
      await serverApiJson(`/api/rooms/${this.roomCode}/voice/peers/${this.myId}`, {
        method: 'DELETE',
      }).catch(() => {});
      return;
    }

    const db = getFirebaseDb();
    if (!db || !isFirebaseConnected()) return;

    await set(ref(db, `rooms/${this.roomCode}/voicePeers/${this.myId}`), null).catch(() => {});

    try {
      const peersSnap = await get(ref(db, `rooms/${this.roomCode}/voicePeers`));
      const remainingPeers = peersSnap.exists()
        ? Object.keys((peersSnap.val() as Record<string, unknown>) || {})
        : [];
      if (remainingPeers.length === 0) {
        await set(ref(db, `rooms/${this.roomCode}/voiceSignals`), null).catch(() => {});
        return;
      }
      const signalsSnap = await get(ref(db, `rooms/${this.roomCode}/voiceSignals`));
      if (signalsSnap.exists()) {
        const allPairs = (signalsSnap.val() as Record<string, unknown>) || {};
        await Promise.all(
          Object.keys(allPairs)
            .filter((pairKey) => pairKey.split('__').includes(this.myId))
            .map((pairKey) =>
              set(ref(db, `rooms/${this.roomCode}/voiceSignals/${pairKey}`), null).catch(() => {})
            )
        );
      }
    } catch {
      // ignore teardown cleanup errors
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.micActive = false;
    this.localSpeaking = false;

    this.detachPeersListener?.();
    this.detachPeersListener = null;

    for (const peerId of Array.from(this.peerEntries.keys())) {
      this.teardownPeer(peerId, true);
    }

    this.stopLocalSpeakingMonitor();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => {
        t.enabled = false;
        t.stop();
      });
      this.localStream = null;
    }

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    void this.cleanupFirebasePresenceAndSignals();
    this.listeners.clear();
  }
}

// ============================================================================
// REF-COUNTED SHARED SESSION MANAGER
// ============================================================================

interface SharedVoiceSlot {
  engine: VoiceChatEngine;
  refCount: number;
  cleanupTimer: number | null;
}

const activeVoiceSlots = new Map<string, SharedVoiceSlot>();

export function acquireVoiceChatSession(
  roomCode: string,
  playerName: string
): {
  engine: VoiceChatEngine;
  release: () => void;
} {
  const key = roomCode.trim().toUpperCase();
  let slot = activeVoiceSlots.get(key);

  if (slot) {
    if (slot.cleanupTimer !== null) {
      window.clearTimeout(slot.cleanupTimer);
      slot.cleanupTimer = null;
    }
    slot.refCount += 1;
    slot.engine.updatePlayerName(playerName);
  } else {
    slot = {
      engine: new VoiceChatEngine(key, playerName),
      refCount: 1,
      cleanupTimer: null,
    };
    activeVoiceSlots.set(key, slot);
  }

  let released = false;
  return {
    engine: slot.engine,
    release: () => {
      if (released) return;
      released = true;
      const cur = activeVoiceSlots.get(key);
      if (!cur) return;
      cur.refCount = Math.max(0, cur.refCount - 1);
      if (cur.refCount === 0) {
        cur.cleanupTimer = window.setTimeout(() => {
          const check = activeVoiceSlots.get(key);
          if (check && check.refCount === 0) {
            activeVoiceSlots.delete(key);
            check.engine.destroy();
          }
        }, 300);
      }
    },
  };
}
