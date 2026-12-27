import { describe, expect, it } from 'vitest';
import { Battle, REACH, type BattleEvent } from '../src/game/battle';
import { chooseStep } from '../src/game/brain';
import { Grid } from '../src/game/grid';
import { GridNavigation } from '../src/game/gridNavigation';
import { Hero, experienceForLevel } from '../src/game/hero';
import { SLOT, createPotion, type Item } from '../src/game/items';
import { Monster } from '../src/game/monster';
import { Rng } from '../src/game/rng';
import { generateWorld, largestArea } from '../src/game/worldgen';

const helmet = (armor: number): Item => ({
  id: 1, name: 'Helmet', kind: 'head', icon: '', model: '', bonuses: { armor, strength: 2 },
});

function fight(monsters: [Monster, number, number][], options = {}) {
  const events: BattleEvent[] = [];
  const grid = new Grid(200, 2.5);
  const battle = new Battle(
    new Hero('Errare'), [250, 250], new GridNavigation(grid), new Rng(3),
    { monsterSpeed: 9, ...options }, (e) => events.push(e),
  );
  const units = monsters.map(([m, dx, dz]) => battle.addMonster(m, 'goblin', 250 + dx, 250 + dz));
  const run = (seconds: number, each: () => unknown = () => {}) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      each();
      battle.update(1 / 60);
    }
  };
  return { battle, events, grid, units, run };
}

describe('experience', () => {
  it('raises the melee level, which the original credited to ranged combat', () => {
    const hero = new Hero('Errare');
    const progress = hero.gain(experienceForLevel(0) + 10);
    expect(progress.levels).toBe(1);
    expect(hero.meleeLevel).toBe(1);
    expect(hero.experience).toBeCloseTo(10);
  });

  it('can grant several levels at once', () => {
    const hero = new Hero('Errare');
    expect(hero.gain(experienceForLevel(0) + experienceForLevel(1)).levels).toBe(2);
  });

  it('feeds the attributes, and strength raises life and damage', () => {
    const hero = new Hero('Errare');
    const life = hero.lifeMax;
    hero.gain(450);
    expect(hero.strength).toBe(1);
    expect(hero.lifeMax).toBe(life + 25);
    expect(hero.life).toBe(hero.lifeMax);
  });

  it('is worth less against weaker monsters and more against stronger ones', () => {
    const gain = (level: number) => {
      const hero = new Hero('Errare');
      hero.meleeLevel = 3;
      const monster = new Monster('Mob', level);
      return hero.gainFrom(monster, monster.lifeMax).experience;
    };
    expect(gain(3)).toBeCloseTo(100);
    expect(gain(5)).toBeCloseTo(120);
    expect(gain(1)).toBeCloseTo(80);
  });

  it('never exceeds the value of the monster, however strong the last blow', () => {
    const hero = new Hero('Errare');
    const monster = new Monster('Mob', 0);
    const rng = new Rng(1);
    let total = 0;
    while (!monster.dead) {
      const { damage } = hero.attack(monster, rng);
      if (damage) total += hero.gainFrom(monster, damage).experience;
    }
    expect(total).toBeCloseTo(100);
  });
});

describe('equipment', () => {
  it('reduces damage before 300 points of armor', () => {
    const hero = new Hero('Errare');
    hero.pick(helmet(100));
    hero.use(0);
    expect(hero.armorReduction).toBeGreaterThan(5);
  });

  it('swaps gear, and gives everything back when removed', () => {
    const hero = new Hero('Errare');
    const before = hero.lifeMax;
    hero.pick(helmet(100));
    hero.pick(helmet(50));
    hero.use(0);
    expect(hero.lifeMax).toBe(before + 50);
    hero.use(1);
    expect(hero.armor).toBe(50);
    expect(hero.bag[1]?.bonuses.armor).toBe(100);
    hero.life = hero.lifeMax;
    hero.unequip(SLOT.head);
    expect(hero.lifeMax).toBe(before);
    expect(hero.life).toBe(before);
  });

  it('drinks a potion only when hurt', () => {
    const hero = new Hero('Errare');
    hero.pick(createPotion());
    expect(hero.drinkPotion()).toBeNull();
    hero.life = 10;
    expect(hero.drinkPotion()).not.toBeNull();
    expect(hero.life).toBe(35);
    expect(hero.bag[0]).toBeNull();
  });
});

describe('battle', () => {
  it('lets the hero kill a monster, gain experience and find loot', () => {
    const { battle, events, units, run } = fight([[new Monster('Mob', 0), 10, 0]]);
    run(20, () => battle.inReach(battle.hero, units[0]) && units[0].state !== 'dead' && battle.heroAttack(units[0]));
    expect(units[0].state).toBe('dead');
    expect(battle.hero.character.experience).toBeGreaterThan(90);
    expect(events.filter((e) => e.type === 'death')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'loot')).toHaveLength(1);
  });

  it('gives each side its own rhythm: hero swings never trigger monster blows', () => {
    const { battle, events, units, run } = fight([[new Monster('Mob', 20, true), 2, 0]]);
    run(10, () => {
      battle.hero.character.life = 1e6;
      battle.heroAttack(units[0]);
    });
    const swings = (unit: unknown) => events.filter((e) => e.type === 'swing' && e.unit === unit).length;
    expect(swings(battle.hero)).toBeGreaterThanOrEqual(12);
    expect(swings(units[0])).toBeLessThanOrEqual(8);
  });

  it('kills a passive hero, who comes back at full life', () => {
    const { battle, events, run } = fight([[new Monster('Mob', 12), 5, 0]]);
    run(60);
    expect(events.some((e) => e.type === 'death' && e.unit === battle.hero)).toBe(true);
    expect(events.some((e) => e.type === 'respawn' && e.unit === battle.hero)).toBe(true);
  });

  it('leaves the dead alone', () => {
    const { battle, events, units, run } = fight([[new Monster('Mob', 0), 2, 0]]);
    run(15, () => battle.heroAttack(units[0]));
    const blows = events.filter((e) => e.type === 'blow' && e.from === units[0]).length;
    run(5);
    expect(events.filter((e) => e.type === 'blow' && e.from === units[0])).toHaveLength(blows);
  });

  it('makes a wounded boss call every monster around, not only the first', () => {
    const { battle, events, units, run } = fight([
      [new Monster('Boss', 0, true), 2, 0],
      [new Monster('Mob', 0), 60, 0],
      [new Monster('Mob', 0), 0, 70],
    ]);
    run(12, () => {
      battle.hero.character.life = 1e6;
      battle.heroAttack(units[0]);
    });
    expect(events.find((e) => e.type === 'help')).toMatchObject({ answered: 2 });
  });

  it('gets monsters around a wall', () => {
    const { battle, grid, units, run } = fight([[new Monster('Mob', 0), 25, 0]]);
    for (let y = 92; y <= 108; y++) grid.blocked[grid.index(105, y)] = 1;
    run(20, () => (battle.hero.character.life = 1e6));
    expect(Math.hypot(units[0].x - battle.hero.x, units[0].z - battle.hero.z)).toBeLessThanOrEqual(REACH);
  });

  it('brings monsters back when the map asks for it', () => {
    const { battle, units, run } = fight([[new Monster('Mob', 0), 2, 0]], { monsterRespawn: 5 });
    run(10, () => units[0].state !== 'dead' && battle.heroAttack(units[0]));
    battle.hero.x = 20;
    run(6);
    expect(units[0].character.life).toBe(units[0].character.lifeMax);
    expect(units[0].state).toBe('idle');
  });
});

describe('neural network', () => {
  it('walks up to a target in the open', () => {
    for (const start of [[12, 3], [-9, 9], [0, -14], [-15, -2]]) {
      let [x, y] = start;
      for (let i = 0; i < 80 && Math.max(Math.abs(x), Math.abs(y)) > 1; i++) {
        const [dx, dy] = chooseStep([-x, -y], []);
        x += dx;
        y += dy;
      }
      expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1);
    }
  });
});

describe('random map', () => {
  const world = generateWorld(new Rng(2007));

  it('is the same for the same seed', () => {
    const again = generateWorld(new Rng(2007));
    expect(again.plants).toEqual(world.plants);
    expect(again.terrain.heights).toEqual(world.terrain.heights);
  });

  it('finds paths that stay on walkable ground', () => {
    const { grid } = world;
    const area = largestArea(grid);
    expect(area.length).toBeGreaterThan(20000);
    const at = (i: number) => [grid.center(area[i] % grid.size), grid.center(Math.floor(area[i] / grid.size))];
    const [x0, z0] = at(0);
    const [x1, z1] = at(area.length - 1);
    const path = grid.findPath(x0, z0, x1, z1, Infinity);
    expect(path.at(-1)).toEqual([x1, z1]);
    let [x, z] = [x0, z0];
    for (const [nx, nz] of path) {
      expect(grid.clearLine(x, z, nx, nz)).toBe(true);
      [x, z] = [nx, nz];
    }
  });
});
