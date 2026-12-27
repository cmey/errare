import { Group, Mesh, MeshBasicMaterial, RingGeometry, Vector3, type BufferGeometry, type MeshLambertMaterial } from 'three/webgpu';
import { Actor } from '../engine/actor';
import { loadCharacter, loadObject, type CharacterModel } from '../engine/assets';
import type { Sounds } from '../engine/audio';
import { FollowCamera } from '../engine/followCamera';
import { LensFlare } from '../engine/lensFlare';
import { Stage, type GraphicsOptions } from '../engine/stage';
import type { Battle, BattleEvent, MonsterUnit, Unit } from '../game/battle';
import { Hero } from '../game/hero';
import { createPotion, type Item } from '../game/items';
import { SCALE } from '../game/worldgen';
import type { Hud } from '../ui/hud';
import type { Input } from './input';

export type Progress = (label: string) => void;

export interface DemoContext {
  hud: Hud;
  sounds: Sounds;
  input: Input;
  options: GraphicsOptions;
}

interface Drop {
  item: Item;
  object: Group;
  x: number;
  z: number;
  age: number;
  /** Set on what the hero threw away, until they have walked off. */
  unwanted: boolean;
}

const BODY_TIME = 5;
/** A little more than the reach of a weapon, so that loot does not need another walk. */
const PICK_DISTANCE = 3.4;
const BOSS_SIZE = 1.45;

/** What both demos share: characters on screen, loot, the interface and the frame loop. */
export abstract class Demo {
  abstract readonly title: string;
  abstract readonly help: readonly string[];
  abstract readonly track: string;
  abstract readonly extent: number;

  protected stage!: Stage;
  protected battle!: Battle;
  protected readonly hero = new Hero('Errare');
  protected readonly follow: FollowCamera;
  protected readonly models = new Map<string, CharacterModel>();
  protected target: MonsterUnit | null = null;
  protected heroActor!: Actor;
  protected readonly focus = new Vector3();
  readonly flare = new LensFlare();

  private readonly actors = new Map<Unit, Actor>();
  private readonly bodies = new Map<Unit, number>();
  private readonly drops: Drop[] = [];
  private readonly objects = new Map<string, { geometry: BufferGeometry; material: MeshLambertMaterial }>();
  private readonly ring = new Mesh(
    new RingGeometry(0.85, 1.05, 40).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: '#ff5a3c', transparent: true, opacity: 0.8, depthWrite: false }),
  );
  private fullBagWarning = 0;

  constructor(
    protected readonly context: DemoContext,
    follow: FollowCamera,
  ) {
    this.follow = follow;
  }

  abstract groundAt(x: number, z: number): number;
  /** Height of the hero's feet, who may be in the air or on top of something. */
  protected heroHeight(): number {
    return this.groundAt(this.battle.hero.x, this.battle.hero.z);
  }
  /** Small map picture for the action bar, north up. */
  abstract drawMap(size: number): HTMLCanvasElement;
  protected abstract build(progress: Progress): Promise<void>;
  protected abstract control(dt: number): void;
  protected abstract sunBlocked(): boolean;

  async load(progress: Progress): Promise<void> {
    progress('Characters');
    const [hero] = await Promise.all([
      loadCharacter('pknight'),
      ...['money', 'potion', 'armor'].map(async (name) => this.objects.set(name, await loadObject(name))),
    ]);
    this.models.set('pknight', hero);
    this.hero.pick(createPotion());
    this.hero.pick(createPotion());
    await this.build(progress);

    this.heroActor = this.addActor(this.battle.hero, 'pknight', SCALE);
    for (const monster of this.battle.monsters) {
      this.addActor(monster, monster.model, SCALE * (monster.character.boss ? BOSS_SIZE : 1));
    }
    this.ring.visible = false;
    this.stage.scene.add(this.ring);
    this.stage.apply(this.context.options);
    this.flare.enabled = this.context.options.flare;

    const { hud } = this.context;
    hud.attach(this.hero, this, {
      attack: () => this.attack(),
      potion: () => this.drink(),
      use: (index) => this.useItem(index),
      unequip: (slot) => this.unequip(slot),
      drop: (index) => this.dropItem(index),
    });
    hud.log(this.title, 'info');
  }

  protected async loadMonsters(names: readonly string[]): Promise<void> {
    await Promise.all(names.map(async (name) => this.models.set(name, await loadCharacter(name))));
  }

  private addActor(unit: Unit, model: string, size: number): Actor {
    const actor = new Actor(this.models.get(model)!, size);
    actor.rotation.y = -unit.heading;
    this.actors.set(unit, actor);
    this.stage.scene.add(actor);
    return actor;
  }

  applyOptions(options: GraphicsOptions): void {
    this.stage.apply(options);
    this.flare.enabled = options.flare;
  }

  resize(width: number, height: number): void {
    this.stage.resize(width, height);
  }

  // ---- Player actions ----

  protected attack(): void {
    this.battle.heroAttack(this.target ?? undefined);
  }

  private drink(): void {
    if (this.hero.drinkPotion()) this.potionDrunk();
    else this.context.hud.log(this.hero.life >= this.hero.lifeMax ? 'You are not hurt.' : 'No potion left.', 'info');
  }

  private potionDrunk(): void {
    this.context.sounds.gui('select');
    this.context.hud.float(this.heroHead(), 'Potion', 'heal');
  }

  private useItem(index: number): void {
    const item = this.hero.use(index);
    if (!item) return;
    if (item.kind === 'potion') this.potionDrunk();
    else {
      this.context.sounds.gui('select');
      this.context.hud.log(`You equip: ${item.name}.`, 'info');
    }
  }

  private unequip(slot: number): void {
    if (this.hero.unequip(slot)) this.context.sounds.gui('select');
    else this.context.hud.log('Your bag is full.', 'info');
  }

  private dropItem(index: number): void {
    const item = this.hero.bag[index];
    if (!item) return;
    this.hero.bag[index] = null;
    const { hero } = this.battle;
    this.addDrop(item, hero.x + Math.cos(hero.heading) * 1.5, hero.z + Math.sin(hero.heading) * 1.5, true);
  }

  private addDrop(item: Item, x: number, z: number, unwanted = false): void {
    const { geometry, material } = this.objects.get(item.model)!;
    const mesh = new Mesh(geometry, material);
    mesh.scale.setScalar(SCALE * 1.3);
    mesh.castShadow = true;
    const object = new Group().add(mesh);
    object.position.set(x, this.groundAt(x, z), z);
    this.stage.scene.add(object);
    this.drops.push({ item, object, x, z, age: 0, unwanted });
    this.context.sounds.gui('drop');
  }

  // ---- Battle events ----

  protected readonly onBattle = (event: BattleEvent): void => {
    const { hud, sounds } = this.context;
    switch (event.type) {
      case 'swing':
        this.actors.get(event.unit)?.play('attack');
        break;
      case 'blow': {
        const { from, to, result } = event;
        const byHero = from === this.battle.hero;
        if (byHero) this.target = to as MonsterUnit;
        const head = byHero ? this.head(to) : this.heroHead();
        if (!result.hit) hud.float(head, 'Miss', 'miss');
        else {
          hud.float(head, String(result.damage), byHero ? 'damage' : 'wound');
          if (byHero && !result.killed) {
            const monster = to as MonsterUnit;
            // Being hit must not cancel the monster's own swing.
            if (!monster.swing) this.actors.get(to)?.play('pain');
            sounds.voice(monster.model, 'pain50_1', this.distance(to));
          }
        }
        break;
      }
      case 'death':
        this.actors.get(event.unit)?.play('death');
        if (event.unit === this.battle.hero) {
          this.target = null;
          hud.log('You have been slain. You will wake up shortly.', 'bad');
          hud.banner('You have been slain');
        } else {
          const monster = event.unit as MonsterUnit;
          sounds.voice(monster.model, 'death1', this.distance(monster));
          this.bodies.set(monster, BODY_TIME);
          if (this.target === monster) this.target = null;
          hud.logKill(monster.character.name);
        }
        break;
      case 'progress': {
        const { progress } = event;
        hud.gainExperience(progress.experience);
        for (const [name, points] of Object.entries(progress.attributes)) {
          hud.log(`${name[0].toUpperCase()}${name.slice(1)} +${points}`, 'good');
        }
        if (progress.levels > 0) {
          hud.log(`Level ${this.hero.level}! Your wounds are healed.`, 'good');
          hud.banner(`Level ${this.hero.level}`);
          sounds.gui('openActionBar');
        }
        break;
      }
      case 'loot':
        this.addDrop(event.item, event.x, event.z);
        break;
      case 'flee':
        hud.log(`${event.unit.character.name} runs away!`, 'info');
        break;
      case 'help':
        hud.log(`${event.unit.character.name} calls for help!`, 'bad');
        sounds.voice(event.unit.model, 'pain100_1', this.distance(event.unit));
        break;
      case 'respawn': {
        const actor = this.actors.get(event.unit);
        actor?.revive();
        if (actor) actor.visible = true;
        this.bodies.delete(event.unit);
        if (event.unit === this.battle.hero) this.heroRespawned();
      }
    }
  };

  protected heroRespawned(): void {
    this.follow.jump();
  }

  private distance(unit: Unit): number {
    return Math.hypot(unit.x - this.battle.hero.x, unit.z - this.battle.hero.z);
  }

  private head(unit: Unit): Vector3 {
    const actor = this.actors.get(unit)!;
    return new Vector3(unit.x, this.groundAt(unit.x, unit.z) + actor.height, unit.z);
  }

  private heroHead(): Vector3 {
    const { hero } = this.battle;
    return new Vector3(hero.x, this.heroHeight() + this.heroActor.height, hero.z);
  }

  /** Living monster whose body is under a point of the screen. */
  protected monsterAt(x: number, y: number): MonsterUnit | null {
    const { clientWidth: width, clientHeight: height } = this.context.input.element;
    const { camera } = this.follow;
    let best: MonsterUnit | null = null;
    let nearest = Infinity;
    for (const monster of this.battle.monsters) {
      if (monster.state === 'dead' || this.distance(monster) > 90) continue;
      const top = this.head(monster).project(camera);
      if (top.z > 1) continue;
      const bottom = new Vector3(monster.x, this.groundAt(monster.x, monster.z), monster.z).project(camera);
      const px = ((top.x + bottom.x) / 2 + 1) * 0.5 * width;
      const topY = (1 - top.y) * 0.5 * height;
      const bottomY = (1 - bottom.y) * 0.5 * height;
      const tall = Math.max(16, bottomY - topY);
      const inside = Math.abs(x - px) < tall * 0.45 + 6 && y > topY - 8 && y < bottomY + 8;
      if (inside && top.z < nearest) {
        best = monster;
        nearest = top.z;
      }
    }
    return best;
  }

  // ---- Frame ----

  update(dt: number): void {
    const { input, hud } = this.context;
    this.follow.rotate(input.takeDragX(), input.takeDragY());
    this.follow.zoom(input.takeZoom());
    this.control(dt);
    this.battle.update(dt);
    if (this.target?.state === 'dead') this.target = null;

    const { hero } = this.battle;
    const feet = this.heroHeight();
    this.focus.set(hero.x, feet + 1.6, hero.z);
    this.follow.update(hero.x, feet + 1.6, hero.z, dt, (x, z) => this.groundAt(x, z));
    this.updateActors(dt, feet);
    this.updateDrops(dt);

    const { target } = this;
    this.ring.visible = !!target;
    if (target) {
      this.ring.position.set(target.x, this.groundAt(target.x, target.z) + 0.12, target.z);
      this.ring.scale.setScalar(target.character.boss ? BOSS_SIZE : 1);
    }
    const { clientWidth, clientHeight } = input.element;
    this.flare.update(this.follow.camera, clientWidth, clientHeight, dt, () => !this.sunBlocked());
    hud.update(dt, {
      camera: this.follow.camera,
      hero,
      heading: this.follow.heading,
      target,
      monsters: this.battle.monsters,
      headOf: (unit) => this.head(unit),
      inReach: !!target && this.battle.inReach(hero, target),
    });
  }

  render(): void {
    this.stage.render(this.focus);
  }

  private updateActors(dt: number, heroFeet: number): void {
    for (const [unit, actor] of this.actors) {
      if (unit === this.battle.hero) {
        actor.place(unit.x, heroFeet, unit.z, unit.heading);
        actor.loop(this.heroAirborne() ? 'jump' : unit.moving ? 'run' : 'stand');
        actor.animate(dt, true);
        continue;
      }
      const near = this.distance(unit) < 220;
      let sink = 0;
      const left = this.bodies.get(unit);
      if (left !== undefined) {
        this.bodies.set(unit, left - dt);
        sink = Math.max(0, 1.5 - left);
        if (left <= 0) {
          this.bodies.delete(unit);
          actor.visible = false;
        }
      } else if ((unit as MonsterUnit).state !== 'dead') {
        actor.visible = near;
      }
      if (!actor.visible) continue;
      actor.place(unit.x, this.groundAt(unit.x, unit.z) - sink, unit.z, unit.heading);
      actor.loop(unit.moving ? 'run' : 'stand');
      actor.animate(dt, near);
    }
  }

  protected heroAirborne(): boolean {
    return false;
  }

  private updateDrops(dt: number): void {
    const { hero } = this.battle;
    this.fullBagWarning -= dt;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      drop.age += dt;
      drop.object.rotation.y += dt;
      const near = Math.hypot(drop.x - hero.x, drop.z - hero.z) <= PICK_DISTANCE;
      if (!near) drop.unwanted = false;
      if (!near || drop.unwanted || drop.age < 0.8 || hero.character.dead) continue;
      if (this.hero.pick(drop.item)) {
        this.stage.scene.remove(drop.object);
        this.drops.splice(i, 1);
        this.context.sounds.gui('select');
        this.context.hud.log(`You pick up: ${drop.item.name}.`, 'loot');
      } else if (this.fullBagWarning <= 0) {
        this.fullBagWarning = 5;
        this.context.hud.log('Your bag is full.', 'info');
      }
    }
  }

  dispose(): void {
    this.flare.element.remove();
    this.stage.dispose();
  }
}
