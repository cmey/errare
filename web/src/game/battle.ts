import { chooseStep } from './brain';
import type { AttackResult, Character } from './character';
import type { Hero, Progress } from './hero';
import { rollLoot, type Item } from './items';
import { CALL_HELP_BELOW, FLEE_BELOW, Monster } from './monster';
import type { Rng } from './rng';

/** What a map must provide for characters to move on it. */
export interface Navigation {
  /** Size of the cells the neural network reasons in, in world units. */
  readonly cell: number;
  /** Moves a unit by an offset, sliding along or stopping at whatever is in the way. */
  move(unit: Unit, dx: number, dz: number): void;
  /** Offsets, in cells, from a position to the nearest obstacles. */
  obstacles(x: number, z: number): [number, number][];
  /** Direction to walk in to get around obstacles, not necessarily normalized. */
  wayTo(x: number, z: number, tx: number, tz: number): [number, number];
}

export interface Unit<C extends Character = Character> {
  readonly id: number;
  character: C;
  x: number;
  z: number;
  /** Direction faced, in radians: 0 looks along +x, a quarter turn along +z. */
  heading: number;
  moving: boolean;
  cooldown: number;
  /** Blow in progress, resolved when its delay runs out. */
  swing: { target: Unit | null; delay: number } | null;
}

export interface MonsterUnit extends Unit<Monster> {
  model: string;
  home: [number, number];
  state: 'idle' | 'chase' | 'flee' | 'dead';
  timer: number;
  thinkIn: number;
  direction: [number, number];
  closest: number;
  stuckFor: number;
  detour: number;
  calledHelp: boolean;
  /** A monster runs away once per fight at most, or killing it would become a chase. */
  fled: boolean;
}

export type BattleEvent =
  | { type: 'swing'; unit: Unit }
  | { type: 'blow'; from: Unit; to: Unit; result: AttackResult }
  | { type: 'death'; unit: Unit }
  | { type: 'progress'; progress: Progress }
  | { type: 'loot'; item: Item; x: number; z: number }
  | { type: 'flee'; unit: MonsterUnit }
  | { type: 'help'; unit: MonsterUnit; answered: number }
  | { type: 'respawn'; unit: Unit };

export interface BattleOptions {
  monsterSpeed: number;
  /** Seconds before a dead monster comes back; never when omitted. */
  monsterRespawn?: number;
}

export const REACH = 3.2;
const SPACING = 1.7;
const SIGHT_CELLS = 15;
const HELP_CELLS = 40;
const SWING_DELAY = 0.3;
const HERO_COOLDOWN = 0.75;
const MONSTER_COOLDOWN = 1.4;
const THINK_EVERY = 1 / 6;
const FLEE_CHANCE = 25;
const HERO_RESPAWN = 4;
const CALM_AFTER = 5;
const REGENERATION = 0.04;

const distance = (a: Unit, b: Unit) => Math.hypot(a.x - b.x, a.z - b.z);

/** Real-time fights between the hero and the monsters of a map. */
export class Battle {
  readonly hero: Unit<Hero>;
  readonly monsters: MonsterUnit[] = [];
  private nextId = 1;
  private heroDeadFor = 0;
  private calm = CALM_AFTER;

  constructor(
    hero: Hero,
    private readonly spawn: readonly [number, number],
    private readonly nav: Navigation,
    private readonly rng: Rng,
    private readonly options: BattleOptions,
    private readonly emit: (event: BattleEvent) => void,
  ) {
    this.hero = this.unit(hero, spawn[0], spawn[1]);
  }

  private unit<C extends Character>(character: C, x: number, z: number): Unit<C> {
    return { id: this.nextId++, character, x, z, heading: 0, moving: false, cooldown: 0, swing: null };
  }

  addMonster(monster: Monster, model: string, x: number, z: number): MonsterUnit {
    const unit: MonsterUnit = {
      ...this.unit(monster, x, z),
      heading: this.rng.next() * Math.PI * 2,
      model,
      home: [x, z],
      state: 'idle',
      timer: 0,
      thinkIn: this.rng.next() * THINK_EVERY,
      direction: [0, 0],
      closest: Infinity,
      stuckFor: 0,
      detour: 0,
      calledHelp: false,
      fled: false,
    };
    this.monsters.push(unit);
    return unit;
  }

  inReach(a: Unit, b: Unit): boolean {
    return distance(a, b) <= REACH;
  }

  /** Swings at a monster, or at whatever stands in front of the hero when none is given. */
  heroAttack(target: MonsterUnit | null = this.monsterInFront()): boolean {
    const { hero } = this;
    if (hero.character.dead || hero.cooldown > 0) return false;
    if (target) this.face(hero, target);
    this.swing(hero, target, HERO_COOLDOWN);
    return true;
  }

  private monsterInFront(): MonsterUnit | null {
    const { hero } = this;
    let best: MonsterUnit | null = null;
    let bestDistance = REACH;
    for (const monster of this.monsters) {
      const d = distance(hero, monster);
      if (monster.state === 'dead' || d > bestDistance) continue;
      const facing =
        ((monster.x - hero.x) * Math.cos(hero.heading) + (monster.z - hero.z) * Math.sin(hero.heading)) / (d || 1);
      if (facing < 0.2) continue;
      best = monster;
      bestDistance = d;
    }
    return best;
  }

  private face(unit: Unit, target: Unit): void {
    unit.heading = Math.atan2(target.z - unit.z, target.x - unit.x);
  }

  private swing(unit: Unit, target: Unit | null, cooldown: number): void {
    unit.cooldown = cooldown;
    unit.swing = { target, delay: SWING_DELAY };
    this.emit({ type: 'swing', unit });
  }

  update(dt: number): void {
    const { hero } = this;
    this.calm += dt;
    this.advanceSwing(hero, dt);
    for (const monster of this.monsters) {
      if (monster.state !== 'dead') this.advanceSwing(monster, dt);
      this.updateMonster(monster, dt);
    }
    this.separate();

    const character = hero.character;
    if (character.dead) {
      this.heroDeadFor += dt;
      if (this.heroDeadFor >= HERO_RESPAWN) this.respawnHero();
    } else if (this.calm >= CALM_AFTER) {
      character.heal(character.lifeMax * REGENERATION * dt);
    }
  }

  private respawnHero(): void {
    const { hero } = this;
    this.heroDeadFor = 0;
    hero.character.respawn();
    [hero.x, hero.z] = this.spawn;
    hero.swing = null;
    for (const monster of this.monsters) if (monster.state !== 'dead') this.calmDown(monster);
    this.emit({ type: 'respawn', unit: hero });
  }

  private advanceSwing(unit: Unit, dt: number): void {
    unit.cooldown = Math.max(0, unit.cooldown - dt);
    const { swing } = unit;
    if (!swing) return;
    swing.delay -= dt;
    if (swing.delay > 0) return;
    unit.swing = null;
    // The target had time to step away or die.
    const { target } = swing;
    if (!target || unit.character.dead || target.character.dead || distance(unit, target) > REACH * 1.25) return;
    this.resolve(unit, target);
  }

  private resolve(from: Unit, to: Unit): void {
    const result = from.character.attack(to.character, this.rng);
    this.calm = 0;
    this.emit({ type: 'blow', from, to, result });
    if (from === this.hero) {
      const monster = to as MonsterUnit;
      if (result.damage > 0) {
        const progress = this.hero.character.gainFrom(monster.character, result.damage);
        this.emit({ type: 'progress', progress });
      }
      if (result.killed) this.killMonster(monster);
      else this.provoke(monster);
    } else if (result.killed) {
      this.hero.moving = false;
      this.heroDeadFor = 0;
      this.emit({ type: 'death', unit: this.hero });
    }
  }

  private killMonster(unit: MonsterUnit): void {
    unit.state = 'dead';
    unit.moving = false;
    unit.swing = null;
    unit.timer = this.options.monsterRespawn ?? Infinity;
    this.hero.character.kills++;
    this.emit({ type: 'death', unit });
    this.emit({ type: 'loot', item: rollLoot(this.rng, unit.character.boss), x: unit.x, z: unit.z });
  }

  /** Reaction of a monster that survived a blow, or was merely missed. */
  private provoke(unit: MonsterUnit): void {
    const { character } = unit;
    const life = character.life / character.lifeMax;
    if (unit.state === 'idle') this.chase(unit);
    if (character.boss) {
      if (life < CALL_HELP_BELOW && !unit.calledHelp) this.callHelp(unit);
    } else if (life < FLEE_BELOW && !unit.fled && unit.state === 'chase' && this.rng.chance(FLEE_CHANCE)) {
      unit.state = 'flee';
      unit.fled = true;
      unit.timer = 1.5 + this.rng.next() * 1.5;
      this.emit({ type: 'flee', unit });
    }
  }

  private callHelp(boss: MonsterUnit): void {
    boss.calledHelp = true;
    let answered = 0;
    for (const monster of this.monsters) {
      if (monster.state !== 'idle' || distance(boss, monster) > HELP_CELLS * this.nav.cell) continue;
      this.chase(monster);
      answered++;
    }
    this.emit({ type: 'help', unit: boss, answered });
  }

  private chase(unit: MonsterUnit): void {
    unit.state = 'chase';
    unit.closest = Infinity;
    unit.stuckFor = 0;
    unit.detour = 0;
  }

  private calmDown(unit: MonsterUnit): void {
    unit.state = 'idle';
    unit.fled = false;
    unit.moving = false;
    unit.direction = [0, 0];
  }

  private updateMonster(unit: MonsterUnit, dt: number): void {
    if (unit.state === 'dead') {
      unit.timer -= dt;
      if (unit.timer <= 0) this.respawnMonster(unit);
      return;
    }
    const { hero, nav } = this;
    const away = distance(unit, hero);
    const sight = SIGHT_CELLS * nav.cell;
    if (unit.state === 'idle') {
      if (hero.character.dead || away > sight) return;
      this.chase(unit);
    }
    // Monsters called for help start further than they can see.
    if (hero.character.dead || away > HELP_CELLS * nav.cell * 1.2) return this.calmDown(unit);

    if (unit.state === 'flee') {
      unit.timer -= dt;
      if (unit.timer <= 0) this.chase(unit);
    } else if (away <= REACH * 0.85) {
      unit.moving = false;
      unit.closest = Infinity;
      this.face(unit, hero);
      if (unit.cooldown <= 0) this.swing(unit, hero, MONSTER_COOLDOWN);
      return;
    }
    if (unit.swing) {
      unit.moving = false;
      return;
    }

    unit.thinkIn -= dt;
    if (unit.thinkIn <= 0) {
      unit.thinkIn += THINK_EVERY;
      unit.direction = this.steer(unit, away);
    }
    const [dx, dz] = unit.direction;
    const length = Math.hypot(dx, dz);
    unit.moving = length > 0;
    if (!unit.moving) return;
    const step = (this.options.monsterSpeed * dt) / length;
    unit.heading = Math.atan2(dz, dx);
    nav.move(unit, dx * step, dz * step);
  }

  /**
   * The neural network picks the direction. It gets lost around obstacles, so a monster that stops
   * getting closer takes the path finder's advice for a while.
   */
  private steer(unit: MonsterUnit, away: number): [number, number] {
    const { hero, nav } = this;
    if (unit.state === 'chase') {
      if (away < unit.closest - 0.2) {
        unit.closest = away;
        unit.stuckFor = 0;
      } else {
        unit.stuckFor += THINK_EVERY;
      }
      if (unit.stuckFor > 0.7) {
        unit.stuckFor = 0;
        unit.closest = away;
        unit.detour = 2;
      }
      if (unit.detour > 0) {
        unit.detour -= THINK_EVERY;
        return nav.wayTo(unit.x, unit.z, hero.x, hero.z);
      }
    }
    const offset: [number, number] = [
      Math.round((hero.x - unit.x) / nav.cell),
      Math.round((hero.z - unit.z) / nav.cell),
    ];
    const [dx, dz] = chooseStep(offset, nav.obstacles(unit.x, unit.z));
    return unit.state === 'flee' ? [-dx, -dz] : [dx, dz];
  }

  private respawnMonster(unit: MonsterUnit): void {
    const { name, level, boss } = unit.character;
    unit.character = new Monster(name, level, boss);
    [unit.x, unit.z] = unit.home;
    unit.calledHelp = false;
    unit.cooldown = 0;
    this.calmDown(unit);
    this.emit({ type: 'respawn', unit });
  }

  /** Keeps the living from standing inside each other; the hero is never pushed. */
  private separate(): void {
    const crowd = this.monsters.filter((m) => m.state !== 'dead' && m.state !== 'idle');
    for (let i = 0; i < crowd.length; i++) {
      const a = crowd[i];
      for (let j = i; j < crowd.length; j++) {
        const b: Unit = j === i ? this.hero : crowd[j];
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d >= SPACING) continue;
        const push = (SPACING - d) / (b === this.hero ? 1 : 2);
        const ux = d > 1e-4 ? dx / d : Math.cos(a.id);
        const uz = d > 1e-4 ? dz / d : Math.sin(a.id);
        this.nav.move(a, ux * push, uz * push);
        if (b !== this.hero) this.nav.move(b, -ux * push, -uz * push);
      }
    }
  }
}
