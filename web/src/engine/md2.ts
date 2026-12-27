import { MD2_NORMALS } from './md2Normals';

export interface Md2Model {
  /** Vertices of one frame after another, y up and facing +x. */
  frames: Float32Array[];
  normals: Float32Array[];
  uvs: Float32Array;
  vertexCount: number;
  frameNames: string[];
  /** Lowest point of the first frame: where the feet are. */
  floor: number;
  height: number;
}

export type Clip = 'stand' | 'run' | 'attack' | 'pain' | 'jump' | 'death';

/** Frame ranges of the Quake II player standard, for models whose frames are not named. */
const STANDARD: Record<Clip, [number, number]> = {
  stand: [0, 39],
  run: [40, 45],
  attack: [46, 53],
  pain: [54, 57],
  jump: [66, 71],
  death: [178, 183],
};

const HEADER_INTS = 15;

export function parseMd2(buffer: ArrayBuffer): Md2Model {
  const view = new DataView(buffer);
  const header = Array.from({ length: HEADER_INTS }, (_, i) => view.getInt32(i * 4, true));
  const [magic, version, skinWidth, skinHeight, frameSize] = header;
  const triangleCount = header[8];
  const frameCount = header[10];
  const uvOffset = header[12];
  const triangleOffset = header[13];
  const frameOffset = header[14];
  if (magic !== 0x32504449 || version !== 8) throw new Error('Not an MD2 model');

  // One vertex per triangle corner: positions and texture coordinates are indexed separately.
  const vertexCount = triangleCount * 3;
  const corners = new Uint16Array(vertexCount);
  const uvs = new Float32Array(vertexCount * 2);
  for (let t = 0; t < triangleCount; t++) {
    const at = triangleOffset + t * 12;
    for (let c = 0; c < 3; c++) {
      const corner = t * 3 + (2 - c); // MD2 triangles are clockwise
      corners[corner] = view.getUint16(at + c * 2, true);
      const uv = uvOffset + view.getUint16(at + 6 + c * 2, true) * 4;
      uvs[corner * 2] = view.getInt16(uv, true) / skinWidth;
      uvs[corner * 2 + 1] = 1 - view.getInt16(uv + 2, true) / skinHeight;
    }
  }

  const frames: Float32Array[] = [];
  const normals: Float32Array[] = [];
  const frameNames: string[] = [];
  for (let f = 0; f < frameCount; f++) {
    const at = frameOffset + f * frameSize;
    const float = (i: number) => view.getFloat32(at + i * 4, true);
    const name = new Uint8Array(buffer, at + 24, 16);
    frameNames.push(String.fromCharCode(...name.subarray(0, (name.indexOf(0) + 17) % 17)));
    const positions = new Float32Array(vertexCount * 3);
    const normal = new Float32Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i++) {
      const v = at + 40 + corners[i] * 4;
      const n = Math.min(161, view.getUint8(v + 3)) * 3;
      positions[i * 3] = view.getUint8(v) * float(0) + float(3);
      positions[i * 3 + 1] = view.getUint8(v + 2) * float(2) + float(5);
      positions[i * 3 + 2] = -(view.getUint8(v + 1) * float(1) + float(4));
      normal[i * 3] = MD2_NORMALS[n];
      normal[i * 3 + 1] = MD2_NORMALS[n + 2];
      normal[i * 3 + 2] = -MD2_NORMALS[n + 1];
    }
    frames.push(positions);
    normals.push(normal);
  }

  let floor = Infinity;
  let top = -Infinity;
  for (let i = 1; i < vertexCount * 3; i += 3) {
    floor = Math.min(floor, frames[0][i]);
    top = Math.max(top, frames[0][i]);
  }
  return { frames, normals, uvs, vertexCount, frameNames, floor, height: top - floor };
}

/** First and last frame of an animation. */
export function clipRange(model: Md2Model, clip: Clip): [number, number] {
  const base = (name: string) => name.toLowerCase().replace(/\d+$/, '');
  const first = model.frameNames.findIndex((name) => base(name) === clip);
  const [from, to] = STANDARD[clip];
  if (first < 0) {
    const last = model.frames.length - 1;
    return [Math.min(from, last), Math.min(to, last)];
  }
  let last = first;
  while (last + 1 < model.frameNames.length && base(model.frameNames[last + 1]) === clip) last++;
  // "pain" and "death" chain several variants: keep the first one.
  return [first, Math.min(last, first + (to - from))];
}
