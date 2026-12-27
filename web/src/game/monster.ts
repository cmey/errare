import { BASE_LIFE, Character, type DamageRange } from './character';

const BASE_EXPERIENCE = 100;
const BOSS_EXPERIENCE = 5;
/** Below this share of life a monster may run away. */
export const FLEE_BELOW = 0.5;
/** Below this share of life a boss calls the monsters around it. */
export const CALL_HELP_BELOW = 0.75;

export class Monster extends Character {
  constructor(
    name: string,
    readonly level: number,
    readonly boss = false,
  ) {
    super(name);
    this.life = this.lifeMax;
  }

  get lifeMax() {
    return Math.round(BASE_LIFE * (1 + 0.25 * this.level) * (this.boss ? 4 : 1));
  }
  get manaMax() {
    return 0;
  }
  get strength() {
    return 0;
  }
  get armor() {
    return this.level * 10;
  }
  get damage(): DamageRange {
    const factor = this.boss ? 1.6 : 1;
    return {
      physicalMin: Math.round((3 + this.level) * factor),
      physicalMax: Math.round((6 + 1.6 * this.level) * factor),
      fireMin: 0,
      fireMax: 0,
    };
  }

  /** Experience for the whole kill; bosses are worth five times more. */
  get experienceValue() {
    return BASE_EXPERIENCE * (this.boss ? BOSS_EXPERIENCE : 1);
  }
}
