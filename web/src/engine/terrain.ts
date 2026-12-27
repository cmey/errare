import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, type Texture } from 'three/webgpu';
import type { Heightfield } from '../game/heightfield';

/** Ground mesh, with the same triangles as Heightfield.heightAt. */
export function terrainMesh(field: Heightfield, map: Texture, repeat: number, shade?: (height: number) => number): Mesh {
  const n = field.heights.length;
  const positions = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const colors = new Float32Array(n * n * 3);
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = i * n + j;
      const height = field.heights[i][j];
      positions.set([i * field.step, height, j * field.step], v * 3);
      uvs.set([(i / (n - 1)) * repeat, (1 - j / (n - 1)) * repeat], v * 2);
      colors.fill(shade ? shade(height) : 1, v * 3, v * 3 + 3);
      if (i < n - 1 && j < n - 1) index.push(v, v + 1, v + n, v + n, v + 1, v + n + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshLambertMaterial({ map, vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}
