import { VoicePeerState } from './roomService';
import { acquireVoiceChatSession, VoiceChatEngine } from './voiceChatService';

export interface VoiceSessionCallbacks {
  onPeersChanged?: (peers: Record<string, VoicePeerState>) => void;
  onLocalSpeakingChanged?: (speaking: boolean) => void;
  onError?: (message: string) => void;
}

/**
 * Backward-compatible adapter delegating to the shared VoiceChatEngine
 * so left social drawer and right floating audio buttons share a single
 * deterministic WebRTC mesh without peer collisions.
 */
export class WebRtcVoiceController {
  private engine: VoiceChatEngine;
  private releaseSession: () => void;
  private unsubSnapshot: () => void;
  private lastSpeaking = false;
  private lastError = '';

  constructor(roomCode: string, playerName: string, callbacks: VoiceSessionCallbacks = {}) {
    const acquired = acquireVoiceChatSession(roomCode, playerName);
    this.engine = acquired.engine;
    this.releaseSession = acquired.release;

    this.unsubSnapshot = this.engine.subscribe((snap) => {
      callbacks.onPeersChanged?.(snap.peers);
      if (snap.localSpeaking !== this.lastSpeaking) {
        this.lastSpeaking = snap.localSpeaking;
        callbacks.onLocalSpeakingChanged?.(snap.localSpeaking);
      }
      if (snap.error && snap.error !== this.lastError) {
        this.lastError = snap.error;
        callbacks.onError?.(snap.error);
      }
    });
  }

  public isMicActive(): boolean {
    return this.engine.isMicActive();
  }

  public async setMicEnabled(enabled: boolean): Promise<boolean> {
    return this.engine.setMicEnabled(enabled);
  }

  public setMutedTemporary(muted: boolean): void {
    this.engine.setMutedTemporary(muted);
  }

  public destroy(): void {
    this.unsubSnapshot();
    this.releaseSession();
  }
}
