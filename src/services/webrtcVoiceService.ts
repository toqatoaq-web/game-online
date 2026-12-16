import {
  getOrCreatePlayerId,
  removeVoicePeerState,
  sendWebRtcSignal,
  setVoicePeerState,
  subscribeToVoicePeers,
  subscribeToWebRtcSignals,
  VoicePeerState,
  WebRtcSignalMessage,
} from './roomService';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export interface VoiceSessionCallbacks {
  onPeersChanged?: (peers: Record<string, VoicePeerState>) => void;
  onLocalSpeakingChanged?: (speaking: boolean) => void;
  onError?: (message: string) => void;
}

export class WebRtcVoiceController {
  private roomCode: string;
  private playerName: string;
  private myId: string;
  private callbacks: VoiceSessionCallbacks;

  private stream: MediaStream | null = null;
  private pcs = new Map<string, RTCPeerConnection>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();

  private unsubPeers: (() => void) | null = null;
  private unsubSignals: (() => void) | null = null;
  private analyserTimer: number | null = null;
  private audioCtx: AudioContext | null = null;

  private micActive = false;
  private speaking = false;
  private destroyed = false;

  constructor(roomCode: string, playerName: string, callbacks: VoiceSessionCallbacks = {}) {
    this.roomCode = roomCode.trim().toUpperCase();
    this.playerName = playerName.trim() || 'Player';
    this.myId = getOrCreatePlayerId();
    this.callbacks = callbacks;

    this.unsubPeers = subscribeToVoicePeers(this.roomCode, (peers) => {
      this.callbacks.onPeersChanged?.(peers);
      if (this.micActive) {
        for (const peer of Object.values(peers)) {
          if (peer.id !== this.myId && peer.micActive && !this.pcs.has(peer.id)) {
            if (this.myId < peer.id) {
              void this.initiateConnection(peer.id);
            }
          }
        }
      }
      // Clean up disconnected peers
      for (const peerId of Array.from(this.pcs.keys())) {
        if (!peers[peerId] || !peers[peerId].micActive) {
          this.closePeer(peerId);
        }
      }
    });

    this.unsubSignals = subscribeToWebRtcSignals(this.roomCode, (msg) => {
      void this.handleSignal(msg);
    });
  }

  public isMicActive(): boolean {
    return this.micActive;
  }

  public async setMicEnabled(enabled: boolean): Promise<boolean> {
    if (this.destroyed) return false;

    if (!enabled) {
      this.micActive = false;
      this.speaking = false;
      this.callbacks.onLocalSpeakingChanged?.(false);
      this.stopSpeakingMonitor();
      if (this.stream) {
        this.stream.getTracks().forEach((t) => {
          t.enabled = false;
          t.stop();
        });
        this.stream = null;
      }
      for (const peerId of Array.from(this.pcs.keys())) {
        this.closePeer(peerId);
      }
      await removeVoicePeerState(this.roomCode);
      return true;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onError?.('المتصفح لا يدعم الميكروفون المباشر في هذه البيئة.');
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
      this.stream = stream;
      this.micActive = true;
      this.startSpeakingMonitor(stream);
      await setVoicePeerState(this.roomCode, {
        name: this.playerName,
        micActive: true,
        speaking: false,
        updatedAt: Date.now(),
      });
      return true;
    } catch {
      this.micActive = false;
      this.callbacks.onError?.('يرجى السماح بصلاحية الميكروفون للتحدث بالصوت.');
      return false;
    }
  }

  public setMutedTemporary(muted: boolean): void {
    if (!this.stream) return;
    this.stream.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    if (muted && this.speaking) {
      this.speaking = false;
      this.callbacks.onLocalSpeakingChanged?.(false);
      void setVoicePeerState(this.roomCode, {
        name: this.playerName,
        micActive: this.micActive,
        speaking: false,
        updatedAt: Date.now(),
      });
    }
  }

  private startSpeakingMonitor(stream: MediaStream): void {
    this.stopSpeakingMonitor();
    try {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;
      const ctx = new AudioContextCtor();
      this.audioCtx = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      this.analyserTimer = window.setInterval(() => {
        if (!this.micActive || !this.stream) return;
        const trackOn = this.stream.getAudioTracks().some((t) => t.enabled);
        if (!trackOn) {
          if (this.speaking) {
            this.speaking = false;
            this.callbacks.onLocalSpeakingChanged?.(false);
          }
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const nextSpeaking = avg > 16;
        if (nextSpeaking !== this.speaking) {
          this.speaking = nextSpeaking;
          this.callbacks.onLocalSpeakingChanged?.(nextSpeaking);
          void setVoicePeerState(this.roomCode, {
            name: this.playerName,
            micActive: true,
            speaking: nextSpeaking,
            updatedAt: Date.now(),
          });
        }
      }, 180);
    } catch {
      // ignore AudioContext monitor failure
    }
  }

  private stopSpeakingMonitor(): void {
    if (this.analyserTimer !== null) {
      window.clearInterval(this.analyserTimer);
      this.analyserTimer = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private createPeerConnection(peerId: string): RTCPeerConnection {
    const existing = this.pcs.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(ICE_SERVERS);
    this.pcs.set(peerId, pc);

    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        if (this.stream) pc.addTrack(track, this.stream);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void sendWebRtcSignal(this.roomCode, {
          fromId: this.myId,
          toId: peerId,
          type: 'ice',
          candidate: e.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (e) => {
      const [remoteStream] = e.streams;
      if (!remoteStream) return;
      let audio = this.audioEls.get(peerId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        this.audioEls.set(peerId, audio);
      }
      audio.srcObject = remoteStream;
      audio.play().catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed' ||
        pc.connectionState === 'disconnected'
      ) {
        this.closePeer(peerId);
      }
    };

    return pc;
  }

  private async initiateConnection(peerId: string): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      const pc = this.createPeerConnection(peerId);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendWebRtcSignal(this.roomCode, {
        fromId: this.myId,
        toId: peerId,
        type: 'offer',
        sdp: offer,
      });
    } catch {
      this.closePeer(peerId);
    }
  }

  private async handleSignal(msg: WebRtcSignalMessage): Promise<void> {
    if (this.destroyed || msg.fromId === this.myId) return;
    if (typeof RTCPeerConnection === 'undefined') return;

    try {
      if (msg.type === 'offer' && msg.sdp) {
        const pc = this.createPeerConnection(msg.fromId);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendWebRtcSignal(this.roomCode, {
          fromId: this.myId,
          toId: msg.fromId,
          type: 'answer',
          sdp: answer,
        });
        await this.flushPendingIce(msg.fromId, pc);
      } else if (msg.type === 'answer' && msg.sdp) {
        const pc = this.pcs.get(msg.fromId);
        if (pc && pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await this.flushPendingIce(msg.fromId, pc);
        }
      } else if (msg.type === 'ice' && msg.candidate) {
        const pc = this.pcs.get(msg.fromId);
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } else {
          const list = this.pendingIce.get(msg.fromId) || [];
          list.push(msg.candidate);
          this.pendingIce.set(msg.fromId, list);
        }
      }
    } catch {
      // ignore transient negotiation errors
    }
  }

  private async flushPendingIce(peerId: string, pc: RTCPeerConnection): Promise<void> {
    const queued = this.pendingIce.get(peerId);
    if (!queued || queued.length === 0) return;
    this.pendingIce.delete(peerId);
    for (const c of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
  }

  private closePeer(peerId: string): void {
    const pc = this.pcs.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      this.pcs.delete(peerId);
    }
    const audio = this.audioEls.get(peerId);
    if (audio) {
      audio.srcObject = null;
      this.audioEls.delete(peerId);
    }
    this.pendingIce.delete(peerId);
  }

  public destroy(): void {
    this.destroyed = true;
    void this.setMicEnabled(false);
    this.unsubPeers?.();
    this.unsubSignals?.();
    this.unsubPeers = null;
    this.unsubSignals = null;
  }
}
