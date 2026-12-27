import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Sphere, Vector3 } from 'three/webgpu';
import type { CharacterModel } from './assets';
import { clipRange, type Clip } from './md2';

const FPS: Record<Clip, number> = { stand: 9, run: 12, attack: 12, pain: 12, jump: 9, death: 9 };

/** An animated character: blends between the key frames of its MD2 model. */
export class Actor extends Mesh<BufferGeometry> {
  private clip: Clip = 'stand';
  private range: [number, number];
  private time = 0;
  private once = false;
  private drawn = -1;

  constructor(
    private readonly source: CharacterModel,
    readonly size: number,
  ) {
    super(new BufferGeometry(), source.material);
    const { model } = source;
    const dynamic = (data: Float32Array) => new BufferAttribute(data.slice(), 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', dynamic(model.frames[0]));
    this.geometry.setAttribute('normal', dynamic(model.normals[0]));
    this.geometry.setAttribute('uv', new BufferAttribute(model.uvs, 2));
    this.geometry.boundingSphere = new Sphere(new Vector3(), model.height * 1.3);
    this.range = clipRange(model, 'stand');
    this.time = Math.random() * 4;
    this.scale.setScalar(size);
    this.castShadow = true;
    this.receiveShadow = true;
  }

  get height(): number {
    return this.source.model.height * this.size;
  }

  /** Puts the feet at a position. */
  place(x: number, y: number, z: number, heading: number): void {
    this.position.set(x, y - this.source.model.floor * this.size, z);
    const turn = Math.atan2(Math.sin(-heading - this.rotation.y), Math.cos(-heading - this.rotation.y));
    this.rotation.y += turn * 0.25;
  }

  /** Loops a clip, unless a one-shot clip is still playing. */
  loop(clip: Clip): void {
    if (this.once || this.clip === clip) return;
    this.start(clip, false);
  }

  /** Plays a clip once; death stays on its last frame. */
  play(clip: Clip): void {
    if (this.clip === 'death') return;
    this.start(clip, true);
  }

  revive(): void {
    this.start('stand', false);
  }

  private start(clip: Clip, once: boolean): void {
    this.clip = clip;
    this.once = once;
    this.time = 0;
    this.drawn = -1;
    this.range = clipRange(this.source.model, clip);
  }

  animate(dt: number, visible: boolean): void {
    this.time += dt;
    const [first, last] = this.range;
    const count = last - first + 1;
    let at = this.time * FPS[this.clip];
    if (this.once && at >= count - 1) {
      if (this.clip === 'death') at = count - 1;
      else {
        this.start('stand', false);
        at = 0;
      }
    }
    if (!visible || at === this.drawn) return;
    this.drawn = at;
    const [from] = this.range;
    const length = this.range[1] - from + 1;
    const frame = Math.floor(at);
    this.blend(from + (frame % length), from + ((frame + 1) % length), at - frame);
  }

  private blend(a: number, b: number, t: number): void {
    const { frames, normals } = this.source.model;
    for (const [name, data] of [['position', frames], ['normal', normals]] as const) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute;
      const out = attribute.array as Float32Array;
      const from = data[a];
      const to = data[b];
      for (let i = 0; i < out.length; i++) out[i] = from[i] + (to[i] - from[i]) * t;
      attribute.needsUpdate = true;
    }
  }
}
