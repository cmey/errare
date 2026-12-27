import {
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Fog,
  HemisphereLight,
  Mesh,
  NeutralToneMapping,
  PCFShadowMap,
  PlaneGeometry,
  RenderPipeline,
  Scene,
  Vector3,
  WebGPURenderer,
  type PerspectiveCamera,
} from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { WaterMesh } from 'three/addons/objects/WaterMesh.js';
import { loadTexture } from './assets';

export interface GraphicsOptions {
  shadows: boolean;
  bloom: boolean;
  reflections: boolean;
  flare: boolean;
}

/** Where the sun shines in sky.jpg. */
export const SUN = new Vector3(0.21, 0.84, 0.46).normalize();
const SHADOW_RANGE = 45;
const HAZE = new Color('#9fb2bd');

let shared: Promise<WebGPURenderer> | null = null;

/** One renderer for the whole visit. Uses WebGPU, or WebGL 2 where it is missing. */
export function getRenderer(): Promise<WebGPURenderer> {
  shared ??= (async () => {
    const forceWebGL = new URLSearchParams(location.search).has('webgl');
    const renderer = new WebGPURenderer({ antialias: true, forceWebGL });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1.1;
    await renderer.init();
    return renderer;
  })();
  return shared;
}

/** Sky, sun, sea and post-processing: the errare2 look, shared by both demos. */
export class Stage {
  readonly scene = new Scene();
  readonly sun = new DirectionalLight('#fff1d6', 3.6);
  private readonly pipeline: RenderPipeline;
  private readonly plain;
  private readonly glowing;
  private water: WaterMesh | null = null;

  private constructor(
    readonly renderer: WebGPURenderer,
    readonly camera: PerspectiveCamera,
    viewDistance: number,
  ) {
    this.scene.fog = new Fog(HAZE, viewDistance * 0.35, viewDistance);
    this.scene.add(new HemisphereLight('#dcebff', '#8a8d6c', 3.6));

    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, {
      left: -SHADOW_RANGE, right: SHADOW_RANGE, top: SHADOW_RANGE, bottom: -SHADOW_RANGE, near: 1, far: 320,
    });
    this.scene.add(sun, sun.target);

    this.pipeline = new RenderPipeline(renderer);
    const color = pass(this.scene, camera).getTextureNode('output');
    this.plain = color;
    this.glowing = color.add(bloom(color, 0.28, 0.5, 0.85));
    this.pipeline.outputNode = this.glowing;
  }

  static async create(
    camera: PerspectiveCamera,
    seaLevel: number,
    center: number,
    viewDistance: number,
  ): Promise<Stage> {
    const [renderer, sky, normals] = await Promise.all([
      getRenderer(),
      loadTexture('sky/sky.jpg'),
      loadTexture('sky/water_normals.png', { repeat: true, color: false }),
    ]);
    const stage = new Stage(renderer, camera, viewDistance);
    sky.mapping = EquirectangularReflectionMapping;
    stage.scene.background = sky;
    stage.scene.backgroundIntensity = 0.85;

    const water = new WaterMesh(new PlaneGeometry(5000, 5000), {
      waterNormals: normals,
      sunDirection: SUN.clone(),
      sunColor: '#7fb6cc',
      waterColor: '#1c5a6c',
      distortionScale: 2.2,
      size: 4,
      resolutionScale: 0.5,
      fog: true,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.set(center, seaLevel, center);
    stage.scene.add(water);
    stage.water = water;
    return stage;
  }

  apply(options: GraphicsOptions): void {
    this.sun.castShadow = options.shadows;
    this.pipeline.outputNode = options.bloom ? this.glowing : this.plain;
    this.pipeline.needsUpdate = true;
    if (this.water) this.water.resolutionScale = options.reflections ? 0.5 : 0.1;
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  render(focus: Vector3): void {
    // Move the shadow in whole texels, or its edges would shimmer.
    const texel = (SHADOW_RANGE * 2) / 2048;
    const snap = (v: number) => Math.round(v / texel) * texel;
    this.sun.target.position.set(snap(focus.x), snap(focus.y), snap(focus.z));
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 150);
    this.pipeline.render();
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof Mesh) object.geometry.dispose();
    });
    this.pipeline.dispose();
  }
}
