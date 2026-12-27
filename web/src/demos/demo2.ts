import {
  Box3, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Raycaster, Vector3, type Material,
} from 'three/webgpu';
import { Capsule } from 'three/addons/math/Capsule.js';
import { Octree } from 'three/addons/math/Octree.js';
import { assetUrl, load3ds, loadBuffer, loadTexture } from '../engine/assets';
import { FollowCamera } from '../engine/followCamera';
import { SUN, Stage } from '../engine/stage';
import { terrainMesh } from '../engine/terrain';
import { Battle, type Navigation, type Unit } from '../game/battle';
import { parseHeightmap, parseVegetation } from '../game/freeworld';
import { Heightfield } from '../game/heightfield';
import { Monster } from '../game/monster';
import { Rng } from '../game/rng';
import { Demo, type DemoContext, type Progress } from './demo';

const HERO_SPEED = 11;
const AIR_CONTROL = 0.25;
const GRAVITY = 24;
const JUMP_SPEED = 10;
const RADIUS = 0.5;
const HEIGHT = 2.5;
const STEP_UP = 0.35;
const SPAWN: [number, number] = [11, 11];
const VIEW_DISTANCE = 420;

/** The creatures shipped in the errare2 data pack, which the 2009 game never placed in its world. */
const CAMP: readonly [string, string, number, number, number, boolean][] = [
  ['goblin', 'Goblin', 0, 24, 34, false],
  ['goblin', 'Goblin', 0, 33, 42, false],
  ['goblin', 'Goblin', 1, 46, 38, false],
  ['hobgoblin', 'Hobgoblin', 1, 70, 60, false],
  ['goblin', 'Goblin', 2, 84, 34, false],
  ['hobgoblin', 'Hobgoblin', 2, 96, 72, false],
  ['hobgoblin', 'Hobgoblin', 3, 60, 88, false],
  ['hobgoblin', 'Hobgoblin chief (boss)', 3, 100, 100, true],
];

/** The errare2 world: a village by the water, explored with the keyboard. */
export class Demo2 extends Demo implements Navigation {
  readonly title = 'Demo 2: the errare2 village (2007-2012)';
  readonly track = 'demo2';
  readonly help = [
    'W A S D (Z Q S D on a French keyboard), or arrows: move',
    'Space: jump',
    'Left click: attack',
    'Mouse drag: turn the camera',
    'Wheel: zoom',
  ];
  readonly cell = 1;
  extent = 0;

  private terrain!: Heightfield;
  private readonly octree = new Octree();
  private readonly solids = new Group();
  private readonly posts: [number, number][] = [];
  private seaLevel = 1;
  private feet = 0;
  private fall = 0;
  private grounded = true;
  private readonly velocity = new Vector3();
  private readonly raycaster = new Raycaster();
  private blocked = false;
  private blockedAge = 1;

  constructor(context: DemoContext) {
    super(context, new FollowCamera(11, 3.5, 40));
    this.follow.freeDistance = (from, direction) => {
      this.raycaster.set(from, direction);
      const hit = this.octree.rayIntersect(this.raycaster.ray);
      return hit ? hit.distance : Infinity;
    };
    context.input.dragWithMainButton = true;
    context.input.onClick = (x, y) => {
      const monster = this.monsterAt(x, y);
      if (monster) this.target = monster;
      this.attack();
    };
    context.input.onKey = (code) => {
      if (code === 'Space') this.jump();
    };
  }

  groundAt(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  protected override heroHeight(): number {
    return this.feet;
  }

  protected override heroAirborne(): boolean {
    return !this.grounded;
  }

  protected async build(progress: Progress): Promise<void> {
    progress('Village');
    const response = await fetch(assetUrl('world/world.xml'));
    const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');
    const water = xml.querySelector('Water');
    this.seaLevel = Number(water?.getAttribute('Height') ?? 1);
    const step = Number(xml.querySelector('Terrain')?.getAttribute('Step') ?? 1);
    const zScale = Number(xml.querySelector('Heightmap')?.getAttribute('Scale') ?? 1);
    this.terrain = new Heightfield(parseHeightmap(await loadBuffer('world/heightmap.bmp'), zScale), step);
    this.extent = this.terrain.extent;
    this.stage = await Stage.create(this.follow.camera, this.seaLevel, this.extent / 2, VIEW_DISTANCE);
    this.stage.scene.add(terrainMesh(this.terrain, await loadTexture('world/terrain.jpg'), 1));

    const files = new Map<string, Group>();
    await Promise.all(
      [...xml.querySelectorAll('CachedMeshGroup Mesh')].map(async (mesh) => {
        const file = mesh.getAttribute('Filename')!.split('/').pop()!;
        files.set(mesh.getAttribute('Id')!, prepare(await load3ds(`world/${file}`)));
      }),
    );
    const placed = new Set<string>();
    for (const node of xml.querySelectorAll('SceneMesh')) {
      const values = node.getAttribute('Matrix')!;
      const id = node.getAttribute('CachedMeshId')!;
      // The editor saved some columns twice at the same place.
      if (placed.has(id + values)) continue;
      placed.add(id + values);
      const object = files.get(id)!.clone();
      new Matrix4().fromArray(values.split(',').map(Number)).decompose(object.position, object.quaternion, object.scale);
      this.solids.add(object);
      const { min, max } = new Box3().setFromObject(object);
      if (max.x - min.x < 6 && max.z - min.z < 6) this.posts.push([(min.x + max.x) / 2, (min.z + max.z) / 2]);
    }
    this.stage.scene.add(this.solids);
    this.octree.fromGraphNode(this.solids);
    await this.plant();

    progress('Monsters');
    await this.loadMonsters(['goblin', 'hobgoblin']);
    this.battle = new Battle(
      this.hero, SPAWN, this, new Rng(Date.now()), { monsterSpeed: 6.5, monsterRespawn: 45 }, this.onBattle,
    );
    for (const [model, name, level, x, z, boss] of CAMP) {
      this.battle.addMonster(new Monster(name, level, boss), model, ...this.dryLand(x, z));
    }
    this.feet = this.groundAt(...SPAWN);
  }

  /** Closest place to a position that is above water and clear of buildings. */
  private dryLand(x: number, z: number): [number, number] {
    for (let r = 0; r < 60; r++) {
      for (let a = 0; a < 16; a++) {
        const px = x + Math.cos((a * Math.PI) / 8) * r;
        const pz = z + Math.sin((a * Math.PI) / 8) * r;
        const inside = px > 3 && pz > 3 && px < this.extent - 3 && pz < this.extent - 3;
        if (inside && this.canStand(px, pz) && !this.octree.capsuleIntersect(this.body(px, this.groundAt(px, pz), pz))) {
          return [px, pz];
        }
      }
    }
    return [x, z];
  }

  private async plant(): Promise<void> {
    const tufts = parseVegetation(await loadBuffer('world/vegetation.dat'));
    const source = prepare(await load3ds('world/grass.3ds'));
    const matrix = new Matrix4();
    source.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const mesh = new InstancedMesh(part.geometry as BufferGeometry, part.material as Material, tufts.length);
      tufts.forEach(([x, y, z], i) => mesh.setMatrixAt(i, matrix.makeScale(0.25, 0.25, 0.25).setPosition(x, y, z)));
      mesh.receiveShadow = true;
      this.stage.scene.add(mesh);
    });
  }

  // ---- Movement ----

  private body(x: number, y: number, z: number): Capsule {
    return new Capsule(
      new Vector3(x, y + RADIUS + STEP_UP, z),
      new Vector3(x, y + HEIGHT - RADIUS, z),
      RADIUS,
    );
  }

  /** Wading is fine, swimming is not. */
  private canStand(x: number, z: number): boolean {
    return this.groundAt(x, z) > this.seaLevel - 1;
  }

  move(unit: Unit, dx: number, dz: number): void {
    const feet = unit === this.battle?.hero ? this.feet : this.groundAt(unit.x, unit.z);
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (RADIUS * 0.5)));
    for (let i = 0; i < steps; i++) {
      let x = Math.min(this.extent - 1, Math.max(1, unit.x + dx / steps));
      let z = Math.min(this.extent - 1, Math.max(1, unit.z + dz / steps));
      if (!this.canStand(x, z)) {
        if (this.canStand(x, unit.z)) z = unit.z;
        else if (this.canStand(unit.x, z)) x = unit.x;
        else return;
      }
      const hit = this.octree.capsuleIntersect(this.body(x, feet, z));
      if (hit) {
        // Slide: leave the wall horizontally, by as much as we sank into it.
        const flat = Math.hypot(hit.normal.x, hit.normal.z);
        if (flat > 0.05) {
          x += (hit.normal.x / flat) * hit.depth;
          z += (hit.normal.z / flat) * hit.depth;
        }
        const after = this.octree.capsuleIntersect(this.body(x, feet, z));
        if (after && after.depth > 0.02) return;
      }
      unit.x = x;
      unit.z = z;
    }
  }

  obstacles(x: number, z: number): [number, number][] {
    return this.posts
      .map(([px, pz]): [number, number] => [Math.round(px - x), Math.round(pz - z)])
      .filter(([dx, dz]) => (dx || dz) && Math.hypot(dx, dz) < 5)
      .sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
      .slice(0, 3);
  }

  wayTo(x: number, z: number, tx: number, tz: number): [number, number] {
    // Walls are simple here: step sideways around whatever is in the way.
    const angle = Math.atan2(tz - z, tx - x);
    for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      const dx = Math.cos(angle + turn);
      const dz = Math.sin(angle + turn);
      const px = x + dx * 1.5;
      const pz = z + dz * 1.5;
      if (this.canStand(px, pz) && !this.octree.capsuleIntersect(this.body(px, this.groundAt(px, pz), pz))) {
        return [dx, dz];
      }
    }
    return [0, 0];
  }

  private jump(): void {
    if (!this.grounded || this.hero.dead) return;
    this.fall = JUMP_SPEED;
    this.grounded = false;
    this.heroActor.play('jump');
  }

  protected override heroRespawned(): void {
    super.heroRespawned();
    this.feet = this.groundAt(...SPAWN);
    this.fall = 0;
    this.velocity.set(0, 0, 0);
  }

  protected control(dt: number): void {
    const { keys } = this.context.input;
    const { hero } = this.battle;
    const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0);
    let ahead = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
    let side = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    if (this.hero.dead) ahead = side = 0;

    const { heading } = this.follow;
    const length = Math.hypot(ahead, side) || 1;
    const vx = ((Math.cos(heading) * ahead - Math.sin(heading) * side) / length) * HERO_SPEED;
    const vz = ((Math.sin(heading) * ahead + Math.cos(heading) * side) / length) * HERO_SPEED;
    // Full control on the ground, only a little in the air.
    const grip = this.grounded ? 1 : Math.min(1, AIR_CONTROL * dt * 12);
    this.velocity.x += (vx - this.velocity.x) * grip;
    this.velocity.z += (vz - this.velocity.z) * grip;
    hero.moving = this.grounded && (ahead !== 0 || side !== 0);
    if (hero.moving) hero.heading = Math.atan2(vz, vx);
    if (this.velocity.lengthSq() > 1e-4) this.move(hero, this.velocity.x * dt, this.velocity.z * dt);
    this.applyGravity(dt);
  }

  private applyGravity(dt: number): void {
    const { hero } = this.battle;
    this.fall -= GRAVITY * dt;
    let feet = this.feet + this.fall * dt;
    const support = this.supportUnder(hero.x, hero.z);
    // Stay glued to gentle slopes instead of hopping down them.
    const snap = this.grounded && this.fall <= 0 ? STEP_UP : 0;
    if (feet <= support + snap && this.fall <= 0) {
      feet = support;
      this.fall = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this.feet = feet;
  }

  /** Highest surface the hero can stand on: the terrain, or a floor of the village. */
  private supportUnder(x: number, z: number): number {
    const ground = this.groundAt(x, z);
    this.raycaster.set(new Vector3(x, this.feet + STEP_UP + 0.05, z), new Vector3(0, -1, 0));
    const hit = this.octree.rayIntersect(this.raycaster.ray);
    const floor = hit && hit.distance < 4 ? hit.position.y : -Infinity;
    return Math.max(ground, floor);
  }

  protected sunBlocked(): boolean {
    // Looking through the triangles of the village is slow: ten times a second is plenty.
    this.blockedAge += 1 / 60;
    if (this.blockedAge > 0.1) {
      this.blockedAge = 0;
      this.raycaster.set(this.follow.camera.position, SUN);
      this.blocked = !!this.octree.rayIntersect(this.raycaster.ray);
    }
    return this.blocked;
  }

  drawMap(size: number): HTMLCanvasElement {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const context = canvas.getContext('2d')!;
    const cell = size / this.extent;
    for (let i = 0; i < this.extent; i++) {
      for (let j = 0; j < this.extent; j++) {
        const h = this.groundAt(i + 0.5, j + 0.5);
        context.fillStyle = h < this.seaLevel ? '#26485c' : `hsl(${105 - h} 30% ${26 + h * 1.6}%)`;
        context.fillRect(i * cell, j * cell, cell + 1, cell + 1);
      }
    }
    context.fillStyle = '#b9b2a2';
    for (const object of this.solids.children) {
      const { min, max } = new Box3().setFromObject(object);
      context.fillRect(min.x * cell, min.z * cell, Math.max(3, (max.x - min.x) * cell), Math.max(3, (max.z - min.z) * cell));
    }
    return canvas;
  }
}

/** Gives a 3DS model the same simple materials as the rest of the scene. */
function prepare(group: Group): Group {
  group.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const convert = (source: Material & { map?: MeshLambertMaterial['map'] }) =>
      new MeshLambertMaterial({ map: source.map ?? null, alphaTest: 0.4, side: 2 });
    object.material = Array.isArray(object.material) ? object.material.map(convert) : convert(object.material);
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return group;
}
