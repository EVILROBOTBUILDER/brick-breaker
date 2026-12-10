/** All sound is synthesized at runtime with WebAudio — no audio files. */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;

  private ready(): boolean {
    if (this.muted) return false
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return false
      this.ctx = new Ctor()
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.18
      this.master.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return true
  }

  private tone(freq: number, duration: number, type: OscillatorType, volume = 1, slide = 0): void {
    if (!this.ready() || !this.ctx || !this.master) return
    const now = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), now + duration)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), now + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(this.master)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  }

  wall(): void { this.tone(210, 0.05, 'square', 0.35) }
  paddle(): void { this.tone(330, 0.08, 'triangle', 0.7, 110) }
  brick(combo: number): void {
    // Pitch ladder: each consecutive hit in a rally climbs a scale step.
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]
    const semis = scale[Math.min(combo, scale.length - 1)]
    this.tone(440 * Math.pow(2, semis / 12), 0.09, 'square', 0.28)
  }
  armor(): void { this.tone(120, 0.11, 'sawtooth', 0.25) }
  power(): void { this.tone(520, 0.2, 'sine', 0.7, 420) }
  lose(): void { this.tone(260, 0.45, 'sawtooth', 0.5, -190) }
  level(): void {
    this.tone(523, 0.12, 'triangle', 0.7)
    window.setTimeout(() => this.tone(659, 0.12, 'triangle', 0.7), 110)
    window.setTimeout(() => this.tone(784, 0.2, 'triangle', 0.7), 220)
  }
}
