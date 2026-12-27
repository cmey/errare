import { describe, expect, it } from 'vitest';
import { parseHeightmap, parseVegetation } from '../src/game/freeworld';

describe('errare2 world files', () => {
  it('reads heights from the red channel, first row at the top of the picture', () => {
    const view = new DataView(new ArrayBuffer(54 + 2 * 8));
    view.setUint16(0, 0x4d42, true);
    view.setUint32(10, 54, true);
    view.setInt32(18, 2, true);
    view.setInt32(22, 2, true);
    view.setUint16(28, 24, true);
    const red = (row: number, x: number, value: number) => view.setUint8(54 + row * 8 + x * 3 + 2, value);
    red(0, 0, 3); // bottom left
    red(1, 1, 7); // top right
    expect(parseHeightmap(view.buffer, 2)).toEqual([[0, 6], [14, 0]]);
  });

  it('reads the tufts of every cell', () => {
    const view = new DataView(new ArrayBuffer(8 + 4 + 4 + 12));
    view.setInt32(0, 2, true);
    view.setInt32(4, 1, true);
    view.setInt32(8, 0, true);
    view.setInt32(12, 1, true);
    [1, 2, 3].forEach((value, i) => view.setFloat32(16 + i * 4, value, true));
    expect(parseVegetation(view.buffer)).toEqual([[1, 2, 3]]);
  });
});
