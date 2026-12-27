import { Vector3, type PerspectiveCamera } from 'three/webgpu';
import { assetUrl } from './assets';
import { SUN } from './stage';

/** Position along the sun-to-centre line, size and strength of each element (LensFlare.java). */
const ELEMENTS: readonly [string, number, number, number][] = [
  ['big_glow', 0, 520, 0.75],
  ['streaks', 0, 420, 0.7],
  ['halo', 0.5, 90, 0.35],
  ['glow', 0.75, 50, 0.3],
  ['halo', 1.25, 150, 0.25],
  ['glow', 1.5, 70, 0.3],
  ['halo', 2, 230, 0.25],
];

/** Screen-space lens flare drawn with the original textures over the canvas. */
export class LensFlare {
  readonly element = document.createElement('div');
  private readonly parts: HTMLImageElement[];
  private readonly point = new Vector3();
  private strength = 0;
  enabled = true;

  constructor() {
    this.element.className = 'flare';
    this.parts = ELEMENTS.map(([name, , size]) => {
      const image = new Image(size, size);
      image.src = assetUrl(`sky/${name}.jpg`);
      image.alt = '';
      this.element.append(image);
      return image;
    });
  }

  update(camera: PerspectiveCamera, width: number, height: number, dt: number, sunVisible: () => boolean): void {
    this.point.copy(camera.position).addScaledVector(SUN, 1000).project(camera);
    const { x, y, z } = this.point;
    const inView = this.enabled && z < 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1;
    const goal = inView && sunVisible() ? 1 : 0;
    this.strength += (goal - this.strength) * Math.min(1, dt * 8);
    if (!inView) this.strength = 0;
    this.element.style.display = this.strength > 0.01 ? '' : 'none';
    if (this.strength <= 0.01) return;
    ELEMENTS.forEach(([, along, size, opacity], i) => {
      const px = ((x * (1 - along) + 1) / 2) * width - size / 2;
      const py = ((1 - y * (1 - along)) / 2) * height - size / 2;
      this.parts[i].style.transform = `translate(${px}px, ${py}px)`;
      this.parts[i].style.opacity = String(opacity * this.strength);
    });
  }
}
