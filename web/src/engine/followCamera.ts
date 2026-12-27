import { PerspectiveCamera, Vector3 } from 'three/webgpu';

/** Below this tilt the camera stops going down and looks up at the sky instead. */
const LOWEST = 0.1;
const WALL_MARGIN = 0.5;

/** Third-person camera of errare2: orbits the character, the wheel moves it closer or further. */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 6000);
  angle = Math.PI * 0.75;
  tilt = 0.45;
  distance: number;
  private readonly target = new Vector3();
  private started = false;
  /** How far the view is free from a point in a direction, for worlds with walls. */
  freeDistance: ((from: Vector3, direction: Vector3) => number) | null = null;

  constructor(
    distance: number,
    private readonly minDistance: number,
    private readonly maxDistance: number,
  ) {
    this.distance = distance;
  }

  rotate(dx: number, dy: number): void {
    this.angle += dx * 0.006;
    this.tilt = Math.min(Math.PI / 2 - 0.01, Math.max(-0.9, this.tilt + dy * 0.005));
  }

  zoom(factor: number): void {
    this.distance = Math.min(this.maxDistance, Math.max(this.minDistance, this.distance * factor));
  }

  /** Horizontal direction the camera looks in, in the convention of Unit.heading. */
  get heading(): number {
    return this.angle + Math.PI;
  }

  update(x: number, y: number, z: number, dt: number, groundAt: (x: number, z: number) => number): void {
    if (this.started) {
      // Follow heights softly so that steps do not shake the view.
      this.target.set(x, this.target.y + (y - this.target.y) * Math.min(1, dt * 12), z);
    } else {
      this.target.set(x, y, z);
      this.started = true;
    }
    const orbit = Math.max(LOWEST, this.tilt);
    const flat = Math.cos(orbit);
    const back = new Vector3(Math.cos(this.angle) * flat, Math.sin(orbit), Math.sin(this.angle) * flat);
    const free = this.freeDistance ? this.freeDistance(this.target, back) - WALL_MARGIN : Infinity;
    const { position } = this.camera;
    position.copy(this.target).addScaledVector(back, Math.max(1, Math.min(this.distance, free)));
    position.y = Math.max(position.y, groundAt(position.x, position.z) + 0.6);
    this.camera.lookAt(this.target);
    this.camera.rotateX(orbit - this.tilt);
    this.camera.updateMatrixWorld();
  }

  jump(): void {
    this.started = false;
  }
}
