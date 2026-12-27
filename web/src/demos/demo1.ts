import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, Vector3 } from 'three/webgpu';
import { loadObject, loadTexture } from '../engine/assets';
import { FollowCamera } from '../engine/followCamera';
import { SUN, Stage } from '../engine/stage';
import { terrainMesh } from '../engine/terrain';
import { Battle, REACH } from '../game/battle';
import { GridNavigation } from '../game/gridNavigation';
import { Monster } from '../game/monster';
import { Rng } from '../game/rng';
import { SCALE, generateWorld, largestArea, type RandomWorld } from '../game/worldgen';
import { Demo, type DemoContext, type Progress } from './demo';

const MONSTERS: readonly [string, string][] = [
  ['awolf', 'Werewolf'], ['centaur', 'Centaur'], ['cobra', 'Cobra'], ['darkness', 'Darkness'],
  ['demoness', 'Demoness'], ['gnore', 'Gnore'], ['goblin', 'Goblin'], ['hobgoblin', 'Hobgoblin'],
  ['hydralisk', 'Hydralisk'], ['insect', 'Insect'], ['jd', 'Dark knight'], ['necro', 'Necromancer'],
  ['ogre', 'Ogre'], ['ogro', 'Ogro'], ['ontra', 'Ontra'], ['orc', 'Orc'], ['phantom', 'Phantom'],
  ['purgator', 'Purgator'], ['rat', 'Rat'], ['wraith2', 'Wraith'],
];
const MONSTER_COUNT = 100;
const BOSS_EVERY = 16;
const SAFE_DISTANCE = 45;
/** Distance from the start at which monsters gain one level. */
const LEVEL_DISTANCE = 50;
const HERO_SPEED = 15;
const VIEW_DISTANCE = 480;
const CHUNK = 160;
const SEA_LEVEL = -2 * SCALE;

/** The 2006/2007 game: a random map, a hundred monsters, and everything done with the mouse. */
export class Demo1 extends Demo {
  readonly title = 'Demo 1: the random islands (2006-2007)';
  readonly track = 'demo1';
  readonly help = [
    'Left click: walk there, or attack a monster',
    'Hold the left button: keep walking',
    'Right button drag: turn the camera',
    'Wheel, or Q / W: zoom',
  ];
  extent = 0;

  private world!: RandomWorld;
  private path: [number, number][] = [];
  private readonly chunks: { group: Group; x: number; z: number }[] = [];
  private repath = 0;
  private readonly marker = new Mesh(
    new RingGeometry(0.35, 0.55, 24).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: '#ffe9a0', transparent: true, depthWrite: false }),
  );

  constructor(
    context: DemoContext,
    private readonly seed: number,
  ) {
    super(context, new FollowCamera(26, 6, 90));
    this.follow.tilt = 0.7;
    context.input.onClick = (x, y) => this.click(x, y);
  }

  groundAt(x: number, z: number): number {
    return this.world.terrain.heightAt(x, z);
  }

  protected async build(progress: Progress): Promise<void> {
    progress('Random map');
    const rng = new Rng(this.seed);
    this.world = generateWorld(rng);
    const { terrain, grid } = this.world;
    this.extent = terrain.extent;
    this.stage = await Stage.create(this.follow.camera, SEA_LEVEL, this.extent / 2, VIEW_DISTANCE);

    const grass = await loadTexture('terrain/grass.png', { repeat: true });
    this.stage.scene.add(terrainMesh(terrain, grass, 100, (h) => Math.min(1.6, 1 + h * 0.012)));
    this.marker.visible = false;
    this.stage.scene.add(this.marker);

    progress('Trees and plants');
    await this.plant();

    progress('Monsters');
    await this.loadMonsters(MONSTERS.map(([model]) => model));
    const area = largestArea(grid);
    const at = (cell: number): [number, number] => [
      grid.center(cell % grid.size),
      grid.center(Math.floor(cell / grid.size)),
    ];
    const spawn = at(rng.pick(area));
    this.battle = new Battle(this.hero, spawn, new GridNavigation(grid), rng, { monsterSpeed: 9 }, this.onBattle);
    const away = area.filter((cell) => {
      const [x, z] = at(cell);
      return Math.hypot(x - spawn[0], z - spawn[1]) > SAFE_DISTANCE;
    });
    for (let n = 0; n < MONSTER_COUNT && away.length; n++) {
      const [x, z] = at(rng.pick(away));
      const boss = n % BOSS_EVERY === BOSS_EVERY - 1;
      const level = Math.min(12, Math.floor(Math.hypot(x - spawn[0], z - spawn[1]) / LEVEL_DISTANCE));
      const [model, name] = MONSTERS[n % MONSTERS.length];
      this.battle.addMonster(new Monster(boss ? `${name} (boss)` : name, level, boss), model, x, z);
    }
  }

  /** One instanced mesh per plant and per square of the map, so that far ones cost nothing. */
  private async plant(): Promise<void> {
    const names = [...new Set(this.world.plants.map((plant) => plant.model))];
    const objects = new Map(
      await Promise.all(names.map(async (name) => [name, await loadObject(name, true)] as const)),
    );
    const groups = new Map<string, typeof this.world.plants>();
    for (const plant of this.world.plants) {
      const key = `${Math.floor(plant.x / CHUNK)},${Math.floor(plant.z / CHUNK)}`;
      const list = groups.get(key) ?? [];
      list.push(plant);
      groups.set(key, list);
    }
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const scale = new Vector3().setScalar(SCALE);
    for (const [key, plants] of groups) {
      const [cx, cz] = key.split(',').map(Number);
      const group = new Group();
      for (const name of names) {
        const same = plants.filter((plant) => plant.model === name);
        if (!same.length) continue;
        const { geometry, material } = objects.get(name)!;
        const mesh = new InstancedMesh(geometry, material, same.length);
        same.forEach((plant, i) => {
          const y = this.groundAt(plant.x, plant.z) - 0.1;
          mesh.setMatrixAt(i, matrix.compose(new Vector3(plant.x, y, plant.z), turn.setFromAxisAngle(up, plant.angle), scale));
        });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
      this.stage.scene.add(group);
      this.chunks.push({ group, x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK });
    }
  }

  private click(x: number, y: number): void {
    if (this.hero.dead) return;
    const monster = this.monsterAt(x, y);
    this.target = monster;
    this.path = [];
    this.repath = 0;
    if (monster) return;
    const ground = this.pick(x, y);
    if (ground) this.walkTo(ground.x, ground.z);
  }

  private walkTo(x: number, z: number): void {
    const { hero } = this.battle;
    this.path = this.world.grid.findPath(hero.x, hero.z, x, z);
    const end = this.path.at(-1);
    if (!end) return;
    this.marker.position.set(end[0], this.groundAt(end[0], end[1]) + 0.12, end[1]);
    this.marker.material.opacity = 1;
    this.marker.visible = true;
  }

  /** Where the ray through a point of the screen meets the ground or the sea. */
  private pick(x: number, y: number): Vector3 | null {
    const { clientWidth, clientHeight } = this.context.input.element;
    const { camera } = this.follow;
    const direction = new Vector3((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2, 0.5)
      .unproject(camera)
      .sub(camera.position)
      .normalize();
    const point = camera.position.clone();
    for (let travelled = 0; travelled < VIEW_DISTANCE; ) {
      const above = point.y - Math.max(SEA_LEVEL, this.groundAt(point.x, point.z));
      if (above < 0.05) return point;
      const step = Math.max(0.05, above * 0.35);
      point.addScaledVector(direction, step);
      travelled += step;
    }
    return null;
  }

  protected override attack(): void {
    // The action bar button picks the closest monster around when none is selected.
    if (!this.target) {
      const { hero, monsters } = this.battle;
      const distance = (m: { x: number; z: number }) => Math.hypot(m.x - hero.x, m.z - hero.z);
      const close = monsters.filter((m) => m.state !== 'dead' && distance(m) < 40);
      this.target = close.sort((a, b) => distance(a) - distance(b))[0] ?? null;
      this.path = [];
    }
  }

  protected override heroRespawned(): void {
    super.heroRespawned();
    this.path = [];
  }

  protected control(dt: number): void {
    const { input } = this.context;
    const { hero } = this.battle;
    if (input.keys.has('KeyQ')) this.follow.zoom(1 - dt * 1.5);
    if (input.keys.has('KeyW')) this.follow.zoom(1 + dt * 1.5);
    this.marker.material.opacity -= dt * 1.2;
    if (this.marker.material.opacity <= 0) this.marker.visible = false;
    for (const { group, x, z } of this.chunks) {
      group.visible = Math.hypot(x - hero.x, z - hero.z) < VIEW_DISTANCE + CHUNK * 0.7;
    }

    hero.moving = false;
    if (this.hero.dead) return;
    this.repath -= dt;
    if (input.held && performance.now() - input.held.since > 250 && this.repath <= 0) {
      const ground = this.pick(input.held.x, input.held.y);
      this.target = null;
      this.repath = 0.15;
      if (ground) this.walkTo(ground.x, ground.z);
    }

    const { target } = this;
    if (target) {
      if (this.battle.inReach(hero, target)) {
        this.path = [];
        this.battle.heroAttack(target);
        return;
      }
      if (this.repath <= 0) {
        this.repath = 0.25;
        this.path = this.world.grid.findPath(hero.x, hero.z, target.x, target.z, 20000);
      }
    }
    if (hero.swing) return;
    this.walk(HERO_SPEED * dt, target ? REACH * 0.8 : 0);
  }

  private walk(step: number, stopAt: number): void {
    const { hero } = this.battle;
    while (step > 0 && this.path.length) {
      const [x, z] = this.path[0];
      const dx = x - hero.x;
      const dz = z - hero.z;
      const left = Math.hypot(dx, dz);
      if (left <= Math.max(1e-3, this.path.length === 1 ? stopAt : 0)) {
        this.path.shift();
        continue;
      }
      const move = Math.min(step, left);
      hero.x += (dx / left) * move;
      hero.z += (dz / left) * move;
      hero.heading = Math.atan2(dz, dx);
      hero.moving = true;
      step -= move;
    }
  }

  protected sunBlocked(): boolean {
    const point = this.follow.camera.position.clone();
    for (let i = 0; i < 60; i++) {
      point.addScaledVector(SUN, 3);
      if (this.groundAt(point.x, point.z) > point.y) return true;
    }
    return false;
  }

  drawMap(size: number): HTMLCanvasElement {
    const { grid, terrain } = this.world;
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(size, size);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const x = ((px + 0.5) / size) * this.extent;
        const z = ((py + 0.5) / size) * this.extent;
        const h = terrain.heightAt(x, z);
        const lit = 1 + Math.max(-0.4, Math.min(0.5, (terrain.heightAt(x - 6, z - 6) - h) * -0.06));
        const color = h < 0 ? [38, 72, 92] : grid.walkableAt(x, z) ? [74 + h, 112 + h, 58 + h * 0.8] : [44, 78, 40];
        image.data.set([...color.map((c) => c * (h < 0 ? 1 : lit)), 255], (py * size + px) * 4);
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }
}
