/** Square map of walkable cells with A* path finding (physicsEngine.AStarMovement). */
export class Grid {
  readonly blocked: Uint8Array;

  constructor(
    readonly size: number,
    readonly cell: number,
  ) {
    this.blocked = new Uint8Array(size * size);
  }

  index = (x: number, y: number) => y * this.size + x;
  toCell = (v: number) => Math.floor(v / this.cell);
  center = (c: number) => (c + 0.5) * this.cell;

  walkable(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.size && y < this.size && !this.blocked[this.index(x, y)];
  }

  walkableAt(x: number, z: number): boolean {
    return this.walkable(this.toCell(x), this.toCell(z));
  }

  /** True when a straight line between two world positions crosses only walkable cells. */
  clearLine(x0: number, z0: number, x1: number, z1: number): boolean {
    const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (this.cell * 0.25));
    for (let i = 0; i <= steps; i++) {
      const t = steps ? i / steps : 0;
      if (!this.walkableAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
    }
    return true;
  }

  /**
   * World-space way points from one position to another. When the goal cannot be reached, leads to
   * the closest place that can.
   */
  findPath(x0: number, z0: number, x1: number, z1: number, maxVisited = 60000): [number, number][] {
    if (this.clearLine(x0, z0, x1, z1)) return [[x1, z1]];
    const { size } = this;
    const start = this.index(this.toCell(x0), this.toCell(z0));
    const goalX = this.toCell(x1);
    const goalY = this.toCell(z1);
    const estimate = (i: number) => {
      const dx = Math.abs((i % size) - goalX);
      const dy = Math.abs(Math.floor(i / size) - goalY);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };

    const cost = new Map<number, number>([[start, 0]]);
    const parent = new Map<number, number>();
    const closed = new Set<number>();
    const open = new Heap();
    open.push(start, estimate(start));
    let best = start;
    let bestEstimate = estimate(start);

    while (open.length && closed.size < maxVisited) {
      const current = open.pop();
      if (closed.has(current)) continue;
      closed.add(current);
      const h = estimate(current);
      if (h < bestEstimate) {
        best = current;
        bestEstimate = h;
      }
      if (h === 0) break;
      const cx = current % size;
      const cy = Math.floor(current / size);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if ((!dx && !dy) || !this.walkable(cx + dx, cy + dy)) continue;
          // No cutting corners.
          if (dx && dy && (!this.walkable(cx + dx, cy) || !this.walkable(cx, cy + dy))) continue;
          const next = this.index(cx + dx, cy + dy);
          const g = cost.get(current)! + (dx && dy ? Math.SQRT2 : 1);
          if (g < (cost.get(next) ?? Infinity)) {
            cost.set(next, g);
            parent.set(next, current);
            open.push(next, g + estimate(next));
          }
        }
      }
    }

    const cells: [number, number][] = [];
    for (let i: number | undefined = best; i !== undefined && i !== start; i = parent.get(i)) {
      cells.unshift([this.center(i % size), this.center(Math.floor(i / size))]);
    }
    return this.smooth(x0, z0, cells);
  }

  /** Drops the way points that a straight line can skip. */
  private smooth(x: number, z: number, points: [number, number][]): [number, number][] {
    const path: [number, number][] = [];
    let at = 0;
    while (at < points.length) {
      let far = at;
      for (let i = Math.min(points.length - 1, at + 40); i > at; i--) {
        if (this.clearLine(x, z, points[i][0], points[i][1])) {
          far = i;
          break;
        }
      }
      path.push(points[far]);
      [x, z] = points[far];
      at = far + 1;
    }
    return path;
  }
}

/** Binary min-heap of cell indices. */
class Heap {
  private items: number[] = [];
  private keys: number[] = [];

  get length() {
    return this.items.length;
  }

  push(item: number, key: number): void {
    let i = this.items.length;
    this.items.push(item);
    this.keys.push(key);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.keys[up] <= key) break;
      this.swap(i, up);
      i = up;
    }
  }

  pop(): number {
    const top = this.items[0];
    const item = this.items.pop()!;
    const key = this.keys.pop()!;
    const n = this.items.length;
    if (n) {
      this.items[0] = item;
      this.keys[0] = key;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        if (left >= n) break;
        const child = left + 1 < n && this.keys[left + 1] < this.keys[left] ? left + 1 : left;
        if (this.keys[child] >= this.keys[i]) break;
        this.swap(i, child);
        i = child;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
  }
}
