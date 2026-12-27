// Readers for the files of the Freeworld3D editor used by errare2.

/** Red channel of an uncompressed 24-bit BMP, as heights[x][z] with z going down the picture. */
export function parseHeightmap(buffer: ArrayBuffer, scale: number): number[][] {
  const view = new DataView(buffer);
  const offset = view.getUint32(10, true);
  const width = view.getInt32(18, true);
  const height = view.getInt32(22, true);
  if (view.getUint16(0, true) !== 0x4d42 || view.getUint16(28, true) !== 24 || height < 0) {
    throw new Error('Expected a bottom-up 24-bit BMP');
  }
  const stride = Math.ceil((width * 3) / 4) * 4;
  return Array.from({ length: width }, (_, x) =>
    Array.from({ length: height }, (_, z) => view.getUint8(offset + (height - 1 - z) * stride + x * 3 + 2) * scale),
  );
}

/** Positions of the grass tufts: a density per cell, followed by that many points. */
export function parseVegetation(buffer: ArrayBuffer): [number, number, number][] {
  const view = new DataView(buffer);
  const cells = view.getInt32(0, true) * view.getInt32(4, true);
  const points: [number, number, number][] = [];
  let at = 8;
  for (let i = 0; i < cells; i++) {
    const density = view.getInt32(at, true);
    at += 4;
    for (let d = 0; d < density; d++, at += 12) {
      points.push([view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true)]);
    }
  }
  return points;
}
