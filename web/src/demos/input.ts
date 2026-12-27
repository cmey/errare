/** Mouse, touch and keyboard state. Keys are physical, so WASD is ZQSD on a French keyboard. */
export class Input {
  readonly keys = new Set<string>();
  /** Pointer position while the main button is held, for "keep walking there". */
  held: { x: number; y: number; since: number } | null = null;
  onClick: (x: number, y: number) => void = () => {};
  onKey: (code: string) => void = () => {};
  /** Lets the main button turn the camera too, for maps where it does not walk. */
  dragWithMainButton = false;

  private dragX = 0;
  private dragY = 0;
  private zoom = 1;
  private readonly pointers = new Map<number, { x: number; y: number; button: number; moved: number }>();
  private readonly abort = new AbortController();

  constructor(readonly element: HTMLElement) {
    const { signal } = this.abort;
    element.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    element.addEventListener('pointerdown', (e) => this.down(e), { signal });
    element.addEventListener('pointermove', (e) => this.move(e), { signal });
    element.addEventListener('pointerup', (e) => this.up(e), { signal });
    element.addEventListener('pointercancel', (e) => this.up(e, true), { signal });
    element.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom *= Math.exp(Math.sign(e.deltaY) * Math.min(0.2, Math.abs(e.deltaY) * 0.0015));
      },
      { signal, passive: false },
    );
    addEventListener('keydown', (e) => this.keyDown(e), { signal });
    addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    addEventListener('blur', () => this.release(), { signal });
  }

  private keyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);
    if (!e.repeat) this.onKey(e.code);
  }

  private down(e: PointerEvent): void {
    this.element.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY, button: e.button, moved: 0 });
    if (e.button === 0 && this.pointers.size === 1) {
      this.held = { x: e.offsetX, y: e.offsetY, since: performance.now() };
    }
  }

  private move(e: PointerEvent): void {
    const pointer = this.pointers.get(e.pointerId);
    if (!pointer) return;
    const dx = e.offsetX - pointer.x;
    const dy = e.offsetY - pointer.y;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const before = Math.hypot(a.x - b.x, a.y - b.y);
      pointer.x = e.offsetX;
      pointer.y = e.offsetY;
      this.zoom *= before / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      this.held = null;
      pointer.moved += 100;
      return;
    }
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    pointer.x = e.offsetX;
    pointer.y = e.offsetY;
    const turns = pointer.button === 2 || e.pointerType === 'touch' || this.dragWithMainButton;
    if (turns && pointer.moved > 6) {
      this.dragX += dx;
      this.dragY += dy;
      this.held = null;
    } else if (this.held) {
      this.held.x = e.offsetX;
      this.held.y = e.offsetY;
    }
  }

  private up(e: PointerEvent, cancelled = false): void {
    const pointer = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    this.held = null;
    if (!cancelled && pointer?.button === 0 && pointer.moved <= 6) this.onClick(e.offsetX, e.offsetY);
  }

  private release(): void {
    this.keys.clear();
    this.pointers.clear();
    this.held = null;
  }

  takeDragX(): number {
    const value = this.dragX;
    this.dragX = 0;
    return value;
  }
  takeDragY(): number {
    const value = this.dragY;
    this.dragY = 0;
    return value;
  }
  takeZoom(): number {
    const value = this.zoom;
    this.zoom = 1;
    return value;
  }

  dispose(): void {
    this.abort.abort();
  }
}
