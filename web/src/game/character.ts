import type { Rng } from './rng';

export const BASE_LIFE = 50;
export const BASE_MANA = 25;
export const HIT_CHANCE = 75;
export const HIT_CHANCE_PER_LEVEL = 5;

export interface DamageRange {
  physicalMin: number;
  physicalMax: number;
  fireMin: number;
  fireMax: number;
}

export interface AttackResult {
  hit: boolean;
  /** Life actually removed: a killing blow is worth only the life that was left. */
  damage: number;
  killed: boolean;
}

/** Rules shared by the hero and the monsters (gameEngine.Characters). */
export abstract class Character {
  life = BASE_LIFE;
  mana = BASE_MANA;

  constructor(readonly name: string) {}

  abstract get level(): number;
  abstract get lifeMax(): number;
  abstract get manaMax(): number;
  abstract get strength(): number;
  abstract get armor(): number;
  abstract get damage(): DamageRange;

  get dead(): boolean {
    return this.life <= 0;
  }

  /** Percentage of physical damage absorbed: 25 ln((armor + 300) / 300). */
  get armorReduction(): number {
    return 25 * Math.log((Math.max(0, this.armor) + 300) / 300);
  }

  heal(amount: number): void {
    if (!this.dead) this.life = Math.min(this.lifeMax, this.life + amount);
  }

  /** 75%, plus or minus 5% per level of difference, never certain either way. */
  hitChance(enemy: Character): number {
    const chance = HIT_CHANCE + HIT_CHANCE_PER_LEVEL * (this.level - enemy.level);
    return Math.min(95, Math.max(20, chance));
  }

  attack(enemy: Character, rng: Rng): AttackResult {
    if (this.dead || enemy.dead || !rng.chance(this.hitChance(enemy))) {
      return { hit: false, damage: 0, killed: false };
    }
    const range = this.damage;
    const physical = rng.between(range.physicalMin, range.physicalMax) * (1 + this.strength / 100);
    const fire = rng.between(range.fireMin, range.fireMax);
    const total = Math.max(1, Math.round(physical * (1 - enemy.armorReduction / 100) + fire));
    const damage = Math.min(enemy.life, total);
    enemy.life -= damage;
    return { hit: true, damage, killed: enemy.dead };
  }
}
