import { Grid } from './grid';
import { Heightfield } from './heightfield';
import type { Rng } from './rng';

/** The 2007 engine used 50 units per cell and errare2 scales the same models by 0.05. */
export const SCALE = 0.05;
export const CELL = 50 * SCALE;
export const MAP_CELLS = 512;
const TERRAIN_POINTS = 64;

export interface Plant {
  model: string;
  x: number;
  z: number;
  angle: number;
}

export interface RandomWorld {
  terrain: Heightfield;
  grid: Grid;
  plants: Plant[];
}

/** Clumps per square cell, from Generator.generate. */
const VEGETATION: readonly [string, number][] = [
  ['tree2', 0.0001],
  ['tree3', 0.0002],
  ['tree4', 0.0001],
  ['tree5', 0.0001],
  ['plant1', 0.0002],
  ['plant2', 0.0002],
  ['plant3', 0.0001],
  ['plant4', 0.0002],
  ['plant5', 0.0001],
];

/** Adds the paraboloid bumps of Generator.generateMountains. */
function mountains(rng: Rng, points: number, maxHeight: number): number[][] {
  const terrain = Array.from({ length: points }, () => new Array<number>(points).fill(0));
  let max = 0;
  for (let n = 0; n < points * 3; n++) {
    const radius = rng.int(Math.floor(points / 12));
    const theta = rng.next() * Math.PI * 2;
    const nearest = Math.floor(points / 5);
    const distance = nearest + rng.int(Math.floor(points / 2) - radius - nearest);
    const cx = Math.floor(points / 2 + Math.cos(theta) * distance);
    const cy = Math.floor(points / 2 + Math.sin(theta) * distance);
    for (let x = Math.max(0, cx - radius); x < Math.min(points, cx + radius); x++) {
      for (let y = Math.max(0, cy - radius); y < Math.min(points, cy + radius); y++) {
        const z = radius * radius - ((x - cx) ** 2 + (y - cy) ** 2);
        if (z > 0) {
          terrain[x][y] += z;
          max = Math.max(max, terrain[x][y]);
        }
      }
    }
  }
  return terrain.map((row) => row.map((h) => ((h / max) * maxHeight - 10) * SCALE));
}

/** Port of the 2006/2007 random map: islands of hills covered with clumps of trees and plants. */
export function generateWorld(rng: Rng): RandomWorld {
  const extent = MAP_CELLS * CELL;
  const terrain = new Heightfield(
    mountains(rng, TERRAIN_POINTS, MAP_CELLS * 2),
    extent / (TERRAIN_POINTS - 1),
  );
  const grid = new Grid(MAP_CELLS, CELL);
  for (let y = 0; y < MAP_CELLS; y++) {
    for (let x = 0; x < MAP_CELLS; x++) {
      if (terrain.heightAt(grid.center(x), grid.center(y)) < 0) grid.blocked[grid.index(x, y)] = 1;
    }
  }

  const plants: Plant[] = [];
  for (const [model, density] of VEGETATION) {
    for (let n = 0; n < Math.floor(MAP_CELLS * MAP_CELLS * density); n++) {
      const cx = rng.int(MAP_CELLS);
      const cy = rng.int(MAP_CELLS);
      const radius = 10 + rng.int(20);
      const squared = radius * radius;
      for (let x = Math.max(0, cx - radius); x < Math.min(MAP_CELLS - 1, cx + radius); x++) {
        for (let y = Math.max(0, cy - radius); y < Math.min(MAP_CELLS - 1, cy + radius); y++) {
          const z = squared - ((x - cx) ** 2 + (y - cy) ** 2);
          if (z <= 0 || rng.int(squared * 40) >= z || rng.chance(50) || !grid.walkable(x, y)) continue;
          grid.blocked[grid.index(x, y)] = 1;
          plants.push({ model, x: grid.center(x), z: grid.center(y), angle: rng.next() * Math.PI * 2 });
        }
      }
    }
  }
  return { terrain, grid, plants };
}

/** Walkable cells connected to a position, so nobody is stranded on another island. */
export function reachableFrom(grid: Grid, x: number, y: number): number[] {
  const seen = new Uint8Array(grid.size * grid.size);
  const queue = [grid.index(x, y)];
  seen[queue[0]] = 1;
  for (let head = 0; head < queue.length; head++) {
    const cx = queue[head] % grid.size;
    const cy = Math.floor(queue[head] / grid.size);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = grid.index(cx + dx, cy + dy);
      if (grid.walkable(cx + dx, cy + dy) && !seen[next]) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return queue;
}

/** Cells of the largest connected area. */
export function largestArea(grid: Grid): number[] {
  const seen = new Uint8Array(grid.size * grid.size);
  let largest: number[] = [];
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] || grid.blocked[i]) continue;
    const area = reachableFrom(grid, i % grid.size, Math.floor(i / grid.size));
    for (const cell of area) seen[cell] = 1;
    if (area.length > largest.length) largest = area;
  }
  return largest;
}
