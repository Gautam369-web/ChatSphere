// Zero-latency synthesized sound effects for ChatSphere using Web Audio API

const SOUND_STORAGE_KEY = "chatsphere_sound_enabled";

class SoundEffects {
  private ctx: AudioContext | null = null;
  private enabled: boolean | null = null;

  isEnabled(): boolean {
    if (this.enabled !== null) return this.enabled;
    if (typeof window !== "undefined") {
      try {
        const stored = window.localStorage.getItem(SOUND_STORAGE_KEY);
        if (stored === "false") {
          this.enabled = false;
          return false;
        }
      } catch {}
    }
    this.enabled = true;
    return true;
  }

  setEnabled(enabled: boolean) {
    this.enabled = Boolean(enabled);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, String(this.enabled));
      } catch {}
    }
  }

  private getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // Crisp, instant "pop/whoosh" message sent tone (like WhatsApp)
  playSent() {
    if (!this.isEnabled()) return;
    try {
      const ctx = this.getContext();
      if (!ctx) return;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08); // A5

      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } catch {}
  }

  // Soft "bloop" incoming message chime
  playReceived() {
    if (!this.isEnabled()) return;
    try {
      const ctx = this.getContext();
      if (!ctx) return;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime); // A5
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.12); // E5

      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch {}
  }
}

export const sounds = new SoundEffects();
export default sounds;
