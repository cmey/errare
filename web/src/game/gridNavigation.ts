import type { Navigation, Unit } from './battle';
import type { Grid } from './grid';

const LOOK = 4;

/** Movement on the cells of the random map. */
export class GridNavigation implements Navigation {
  readonly cell: number;

  constructor(private readonly grid: Grid) {
    this.cell = grid.cell;
  }

  move(unit: Unit, dx: number, dz: number): void {
    const { grid } = this;
    if (grid.walkableAt(unit.x + dx, unit.z + dz)) {
      unit.x += dx;
      unit.z += dz;
    } else if (grid.walkableAt(unit.x + dx, unit.z)) {
      unit.x += dx;
    } else if (grid.walkableAt(unit.x, unit.z + dz)) {
      unit.z += dz;
    }
  }

  obstacles(x: number, z: number): [number, number][] {
    const { grid } = this;
    const cx = grid.toCell(x);
    const cz = grid.toCell(z);
    const found: [number, number][] = [];
    for (let dx = -LOOK; dx <= LOOK; dx++) {
      for (let dz = -LOOK; dz <= LOOK; dz++) {
        if ((dx || dz) && !grid.walkable(cx + dx, cz + dz)) found.push([dx, dz]);
      }
    }
    return found.sort((a, b) => Math.hypot(...a) - Math.hypot(...b)).slice(0, 3);
  }

  wayTo(x: number, z: number, tx: number, tz: number): [number, number] {
    const [next] = this.grid.findPath(x, z, tx, tz, 3000);
    return next ? [next[0] - x, next[1] - z] : [0, 0];
  }
}
