/** Regular grid of heights: `heights[x][z]`, `step` world units apart. */
export class Heightfield {
  readonly extent: number;

  constructor(
    readonly heights: readonly (readonly number[])[],
    readonly step: number,
  ) {
    this.extent = (heights.length - 1) * step;
  }

  /** Height of the triangle under a point; both triangles share the (0,1)-(1,0) diagonal. */
  heightAt(x: number, z: number): number {
    const last = this.heights.length - 1;
    const fx = Math.min(last - 1e-6, Math.max(0, x / this.step));
    const fz = Math.min(last - 1e-6, Math.max(0, z / this.step));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const h00 = this.heights[i][j];
    const h10 = this.heights[i + 1][j];
    const h01 = this.heights[i][j + 1];
    const h11 = this.heights[i + 1][j + 1];
    return u + v <= 1
      ? h00 + u * (h10 - h00) + v * (h01 - h00)
      : h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
  }
}
