import {
  addVoicePairCandidate,
  clearVoicePairSignaling,
  getOrCreatePlayerId,
  getVoicePairKey,
  initVoicePairAsCallerOffer,
  removeVoicePeerState,
  setVoicePairAnswer,
  setVoicePeerState,
  subscribeToVoicePairSignaling,
  subscribeToVoicePeers,
  VoicePairSignalingData,
  VoicePeerState,
} from './roomService';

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

export function resolveVoicePairRole(myId: string, peerId: string): VoicePairRole {
  const [callerId, calleeId] = [myId, peerId].sort();
  return {
    pairKey: getVoicePairKey(callerId, calleeId),
    isCaller: myId === callerId,
    callerId,
    calleeId,
  };
}

interface PeerConnectionEntry {
  peerId: string;
  pairKey: string;
  isCaller: boolean;
  pc: RTCPeerConnection | null;
  transceiver: RTCRtpTransceiver | null;
  localSessionId: string;
  remoteOfferSessionId: string;
  appliedAnswerSessionId: string;
  seenCandidateKeys: Set<string>;
  pendingRemoteIce: RTCIceCandidateInit[];
  remoteStream: MediaStream | null;
  remoteSpeaking: boolean;
  unsubSignaling: (() => void) | null;
  reconnectTimer: number | null;
}

function makeSessionId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export class VoiceChatEngine {
  private roomCode: string;
  private playerName: string;
  private myId: string;

  private localStream: MediaStream | null = null;
  private peerEntries = new Map<string, PeerConnectionEntry>();
  private latestPeers: Record<string, VoicePeerState> = {};

  private unsubPeers: (() => void) | null = null;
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

    // Register presence immediately (muted by default; zero unprompted mic popup)
    void setVoicePeerState(this.roomCode, {
      name: this.playerName,
      micActive: false,
      speaking: false,
      updatedAt: Date.now(),
    });

    this.unsubPeers = subscribeToVoicePeers(this.roomCode, (peers) => {
      if (this.destroyed) return;
      this.latestPeers = peers || {};
      this.syncPeerMesh(this.latestPeers);
      this.emitSnapshot();
    });
  }

  public updatePlayerName(name: string): void {
    const clean = name.trim() || 'Player';
    if (clean === this.playerName) return;
    this.playerName = clean;
    if (!this.destroyed) {
      void setVoicePeerState(this.roomCode, {
        name: this.playerName,
        micActive: this.micActive,
        speaking: this.localSpeaking,
        updatedAt: Date.now(),
      });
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

    const remotePeerFlagSpeaking = Object.values(this.latestPeers).some(
      (p) => p && p.id !== this.myId && p.micActive && p.speaking
    );

    return {
      micActive: this.micActive,
      localSpeaking: this.localSpeaking,
      remoteSpeaking: remoteAudioSpeaking || remotePeerFlagSpeaking,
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
    try {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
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
      await setVoicePeerState(this.roomCode, {
        name: this.playerName,
        micActive: false,
        speaking: false,
        updatedAt: Date.now(),
      });
      this.emitSnapshot();
      return true;
    }

    // Acquire microphone stream once if not yet acquired (or if previous tracks ended)
    const hasLiveTrack = Boolean(
      this.localStream &&
        this.localStream.getAudioTracks().some((t) => t.readyState === 'live')
    );

    if (!hasLiveTrack) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        this.error = 'المتصفح لا يدعم الميكروفون المباشر في هذه البيئة.';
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
        this.error = 'يرجى السماح بصلاحية الميكروفون للتحدث بالصوت.';
        this.emitSnapshot();
        return false;
      }
    }

    const audioTrack = this.localStream?.getAudioTracks()[0] || null;
    if (!audioTrack) {
      this.micActive = false;
      this.error = 'لم يتم العثور على ميكروفون متاح.';
      this.emitSnapshot();
      return false;
    }

    audioTrack.enabled = true;
    this.micActive = true;
    this.resumeAudioContext();

    // Attach/replace track across all existing peer connections seamlessly
    await this.attachLocalTrackToAllPeers(audioTrack);

    await setVoicePeerState(this.roomCode, {
      name: this.playerName,
      micActive: true,
      speaking: this.localSpeaking,
      updatedAt: Date.now(),
    });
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
    void setVoicePeerState(this.roomCode, {
      name: this.playerName,
      micActive: !muted,
      speaking: muted ? false : this.localSpeaking,
      updatedAt: Date.now(),
    });
    this.emitSnapshot();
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

    // Tear down disconnected peers and clear stale signaling
    for (const peerId of Array.from(this.peerEntries.keys())) {
      if (!activeRemoteIds.has(peerId)) {
        this.teardownPeer(peerId, true);
      }
    }

    // Create deterministic pair connections for all newly discovered peers
    for (const peerId of activeRemoteIds) {
      if (!this.peerEntries.has(peerId)) {
        this.setupPeerPair(peerId);
      }
    }
  }

  private setupPeerPair(peerId: string): void {
    if (typeof RTCPeerConnection === 'undefined' || this.destroyed) return;
    const role = resolveVoicePairRole(this.myId, peerId);

    const entry: PeerConnectionEntry = {
      peerId,
      pairKey: role.pairKey,
      isCaller: role.isCaller,
      pc: null,
      transceiver: null,
      localSessionId: '',
      remoteOfferSessionId: '',
      appliedAnswerSessionId: '',
      seenCandidateKeys: new Set(),
      pendingRemoteIce: [],
      remoteStream: null,
      remoteSpeaking: false,
      unsubSignaling: null,
      reconnectTimer: null,
    };

    this.peerEntries.set(peerId, entry);

    entry.unsubSignaling = subscribeToVoicePairSignaling(
      this.roomCode,
      role.pairKey,
      (data) => {
        if (this.destroyed || !this.peerEntries.has(peerId)) return;
        void this.handleSignalingSnapshot(entry, data);
      }
    );

    if (entry.isCaller) {
      void this.startCallerOffer(entry);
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
    entry.pendingRemoteIce = [];

    const pc = new RTCPeerConnection(ICE_SERVERS);
    entry.pc = pc;
    entry.transceiver = null;

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.destroyed) {
        void addVoicePairCandidate(
          this.roomCode,
          entry.pairKey,
          this.myId,
          ev.candidate.toJSON()
        );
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

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.connectionState === 'failed') {
        if (entry.isCaller && this.latestPeers[entry.peerId] && !entry.reconnectTimer) {
          entry.reconnectTimer = window.setTimeout(() => {
            entry.reconnectTimer = null;
            if (!this.destroyed && this.latestPeers[entry.peerId]) {
              void this.startCallerOffer(entry);
            }
          }, 1200);
        }
      }
    };

    return pc;
  }

  private async startCallerOffer(entry: PeerConnectionEntry): Promise<void> {
    if (this.destroyed || typeof RTCPeerConnection === 'undefined') return;
    try {
      const sessionId = makeSessionId();
      entry.localSessionId = sessionId;
      entry.appliedAnswerSessionId = '';
      entry.seenCandidateKeys.clear();

      const pc = this.createPeerConnectionForEntry(entry);
      const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
      entry.transceiver = transceiver;

      const localTrack = this.localStream?.getAudioTracks()[0] || null;
      if (localTrack) {
        localTrack.enabled = this.micActive;
        await transceiver.sender.replaceTrack(localTrack);
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (!offer.sdp || this.destroyed) return;

      await initVoicePairAsCallerOffer(this.roomCode, entry.pairKey, {
        type: 'offer',
        sdp: offer.sdp,
        fromId: this.myId,
        sessionId,
        updatedAt: Date.now(),
      });
    } catch {
      // transient failure; peer disconnect/reconnect will recover
    }
  }

  private async handleSignalingSnapshot(
    entry: PeerConnectionEntry,
    data: VoicePairSignalingData | null
  ): Promise<void> {
    if (!data || this.destroyed) return;

    try {
      if (entry.isCaller) {
        // Caller awaits Answer matching current offer session
        if (
          data.answer &&
          data.answer.fromId === entry.peerId &&
          data.answer.sessionId === entry.localSessionId &&
          entry.appliedAnswerSessionId !== data.answer.sessionId &&
          entry.pc &&
          entry.pc.signalingState === 'have-local-offer'
        ) {
          entry.appliedAnswerSessionId = data.answer.sessionId;
          await entry.pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: data.answer.sdp })
          );
          await this.flushPendingIce(entry);
        }
      } else {
        // Callee awaits Offer from Caller
        if (
          data.offer &&
          data.offer.fromId === entry.peerId &&
          data.offer.sessionId !== entry.remoteOfferSessionId
        ) {
          entry.remoteOfferSessionId = data.offer.sessionId;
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

          await setVoicePairAnswer(this.roomCode, entry.pairKey, {
            type: 'answer',
            sdp: answer.sdp,
            fromId: this.myId,
            sessionId: data.offer.sessionId,
            updatedAt: Date.now(),
          });

          await this.flushPendingIce(entry);
        }
      }

      // Process remote ICE candidates
      const remoteBucket = data[`candidates_${entry.peerId}`];
      if (remoteBucket && typeof remoteBucket === 'object') {
        for (const [key, candidate] of Object.entries(remoteBucket)) {
          if (!candidate || entry.seenCandidateKeys.has(key)) continue;
          entry.seenCandidateKeys.add(key);

          if (entry.pc && entry.pc.remoteDescription) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            entry.pendingRemoteIce.push(candidate);
          }
        }
      }
    } catch {
      // ignore transient SDP/ICE race
    }
  }

  private async flushPendingIce(entry: PeerConnectionEntry): Promise<void> {
    if (!entry.pc || entry.pendingRemoteIce.length === 0) return;
    const queued = entry.pendingRemoteIce;
    entry.pendingRemoteIce = [];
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
          void setVoicePeerState(this.roomCode, {
            name: this.playerName,
            micActive: true,
            speaking: nextSpeaking,
            updatedAt: Date.now(),
          });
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

  private teardownPeer(peerId: string, clearSignaling: boolean): void {
    const entry = this.peerEntries.get(peerId);
    if (!entry) return;
    this.peerEntries.delete(peerId);

    if (entry.reconnectTimer !== null) {
      window.clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }
    entry.unsubSignaling?.();
    entry.unsubSignaling = null;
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

    if (clearSignaling) {
      void clearVoicePairSignaling(this.roomCode, entry.pairKey);
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.micActive = false;
    this.localSpeaking = false;

    this.unsubPeers?.();
    this.unsubPeers = null;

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

    void removeVoicePeerState(this.roomCode);
    this.listeners.clear();
  }
}

// ============================================================================
// REF-COUNTED SHARED SESSION MANAGER
// Enables seamless handover from Waiting Room -> Live Game and keeps
// FloatingVoiceControls + GameSocialDrawer synchronized on one peer mesh.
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
        // Short 300ms grace period preserves mic & WebRTC across Waiting Room -> Game swap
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
