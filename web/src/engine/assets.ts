import {
  BufferAttribute,
  BufferGeometry,
  LoadingManager,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Group,
  type Texture,
} from 'three/webgpu';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import { parseMd2, type Md2Model } from './md2';

export const assetUrl = (path: string) => `assets/${path}`;

// The palm tree asks for a .tga that only ever existed as a .png; errare2 patched it at run time too.
const manager = new LoadingManager().setURLModifier((url) => url.replace(/palm1\.tga$/i, 'palm1.png'));
const textures = new TextureLoader(manager);

export async function loadBuffer(path: string): Promise<ArrayBuffer> {
  const response = await fetch(assetUrl(path));
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response.arrayBuffer();
}

export async function loadTexture(path: string, { repeat = false, color = true } = {}): Promise<Texture> {
  const texture = await textures.loadAsync(assetUrl(path));
  if (color) texture.colorSpace = SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

export interface CharacterModel {
  model: Md2Model;
  material: MeshLambertMaterial;
}

export async function loadCharacter(name: string): Promise<CharacterModel> {
  const [buffer, map] = await Promise.all([loadBuffer(`md2/${name}.md2`), loadTexture(`md2/${name}.png`)]);
  return { model: parseMd2(buffer), material: new MeshLambertMaterial({ map }) };
}

/** A still MD2 object, standing on y = 0. */
export async function loadObject(name: string, cutout = false) {
  const [buffer, map] = await Promise.all([
    loadBuffer(`objects/${name}.md2`),
    loadTexture(`objects/${name}.png`),
  ]);
  const model = parseMd2(buffer);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(model.frames[0], 3));
  geometry.setAttribute('normal', new BufferAttribute(model.normals[0], 3));
  geometry.setAttribute('uv', new BufferAttribute(model.uvs, 2));
  geometry.translate(0, -model.floor, 0);
  const material = new MeshLambertMaterial({ map, alphaTest: cutout ? 0.4 : 0, side: cutout ? 2 : 0 });
  return { geometry, material };
}

export function load3ds(path: string): Promise<Group> {
  return new TDSLoader(manager).loadAsync(assetUrl(path));
}
