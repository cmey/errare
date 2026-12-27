import { assetUrl } from './assets';

/** Models that came with their own voice; the others borrow one. */
const VOICES = ['cobra', 'demoness', 'gnore', 'hydralisk', 'necro', 'ogre', 'ogro', 'ontra', 'orc', 'phantom', 'wraith2'];
const BORROWED: Record<string, string> = { goblin: 'gnore', hobgoblin: 'orc', insect: 'hydralisk', rat: 'cobra' };

type Voice = 'pain50_1' | 'pain100_1' | 'death1';

export class Sounds {
  private readonly music = new Audio();
  private readonly cache = new Map<string, HTMLAudioElement>();
  private _enabled = true;

  constructor() {
    this.music.loop = true;
    this.music.volume = 0.35;
  }

  get enabled() {
    return this._enabled;
  }
  set enabled(on: boolean) {
    this._enabled = on;
    if (on && this.music.src) this.start(this.music);
    else this.music.pause();
  }

  playMusic(track: string): void {
    this.music.src = assetUrl(`sounds/${track}.ogg`);
    if (this._enabled) this.start(this.music);
  }

  stopMusic(): void {
    this.music.pause();
    this.music.removeAttribute('src');
  }

  gui(name: 'drop' | 'select' | 'openWindow' | 'openActionBar'): void {
    this.effect(`sounds/gui/${name}.ogg`, 0.5);
  }

  voice(model: string, sound: Voice, distance: number): void {
    const voice = VOICES.includes(model) ? model : (BORROWED[model] ?? 'ogro');
    this.effect(`sounds/${voice}/${sound}.wav`, 0.6 / (1 + distance / 12));
  }

  private effect(path: string, volume: number): void {
    if (!this._enabled) return;
    let sound = this.cache.get(path);
    if (!sound) this.cache.set(path, (sound = new Audio(assetUrl(path))));
    const playing = sound.cloneNode() as HTMLAudioElement;
    playing.volume = Math.min(1, volume);
    this.start(playing);
  }

  /** Browsers refuse sound before the first click and some cannot decode Ogg: stay silent then. */
  private start(audio: HTMLAudioElement): void {
    audio.play().catch(() => {});
  }
}
