import { BASE_LIFE, BASE_MANA, Character, type DamageRange } from './character';
import { SLOT, type Bonuses, type Item } from './items';
import type { Monster } from './monster';

const LIFE_PER = { strength: 25, dexterity: 15, mind: 5 };
const MANA_PER = { strength: 5, dexterity: 15, mind: 25 };

/** How a melee fighter's experience feeds the attributes (Hero.EXPERIENCE_MELEE_*). */
const MELEE_SHARE = { strength: 0.7, dexterity: 0.2, mind: 0.1 };

export const BAG_SIZE = 15;

/**
 * Experience needed for the next level. The original asked for a flat 10000, i.e. 100 kills
 * per level; this starts at 5 kills and grows.
 */
export const experienceForLevel = (level: number) => 500 + 250 * level;

/** Experience needed for the next point of an attribute (a flat 5000 originally). */
export const experienceForAttribute = (points: number) => 300 + 100 * points;

type Attribute = keyof typeof MELEE_SHARE;

export interface Progress {
  experience: number;
  levels: number;
  attributes: Partial<Record<Attribute, number>>;
}

export class Hero extends Character {
  meleeLevel = 0;
  experience = 0;
  kills = 0;
  gold = 0;
  readonly base: Record<Attribute, number> = { strength: 0, dexterity: 0, mind: 0 };
  readonly attributeExperience: Record<Attribute, number> = { strength: 0, dexterity: 0, mind: 0 };
  readonly bag: (Item | null)[] = Array(BAG_SIZE).fill(null);
  readonly equipment = new Map<number, Item>();

  private bonus(key: keyof Bonuses): number {
    let sum = 0;
    for (const item of this.equipment.values()) sum += item.bonuses[key] ?? 0;
    return sum;
  }

  get level() {
    return this.meleeLevel;
  }
  get strength() {
    return this.base.strength + this.bonus('strength');
  }
  get dexterity() {
    return this.base.dexterity + this.bonus('dexterity');
  }
  get mind() {
    return this.base.mind + this.bonus('mind');
  }
  get armor() {
    return this.bonus('armor');
  }
  get lifeMax() {
    return this.pool(BASE_LIFE, LIFE_PER) + this.bonus('life');
  }
  get manaMax() {
    return this.pool(BASE_MANA, MANA_PER) + this.bonus('mana');
  }
  get damage(): DamageRange {
    return {
      physicalMin: 20 + this.bonus('physicalMin'),
      physicalMax: 25 + this.bonus('physicalMax'),
      fireMin: this.bonus('fireMin'),
      fireMax: this.bonus('fireMax'),
    };
  }

  private pool(base: number, per: Record<Attribute, number>): number {
    return base + this.strength * per.strength + this.dexterity * per.dexterity + this.mind * per.mind;
  }

  /** Experience for damage dealt to a monster: 10% more or less per level of difference. */
  gainFrom(monster: Monster, damage: number): Progress {
    const share = damage / monster.lifeMax;
    const factor = Math.max(0, 1 + (monster.level - this.level) * 0.1);
    return this.gain(monster.experienceValue * share * factor);
  }

  gain(experience: number): Progress {
    const progress: Progress = { experience, levels: 0, attributes: {} };
    this.experience += experience;
    while (this.experience >= experienceForLevel(this.meleeLevel)) {
      this.experience -= experienceForLevel(this.meleeLevel);
      this.meleeLevel++;
      progress.levels++;
    }
    for (const key of Object.keys(MELEE_SHARE) as Attribute[]) {
      this.attributeExperience[key] += experience * MELEE_SHARE[key];
      while (this.attributeExperience[key] >= experienceForAttribute(this.base[key])) {
        this.attributeExperience[key] -= experienceForAttribute(this.base[key]);
        const before = { life: this.lifeMax, mana: this.manaMax };
        this.base[key]++;
        // A larger pool comes filled, otherwise a gain would look like a wound.
        this.life += this.lifeMax - before.life;
        this.mana += this.manaMax - before.mana;
        progress.attributes[key] = (progress.attributes[key] ?? 0) + 1;
      }
    }
    if (progress.levels > 0) {
      this.life = this.lifeMax;
      this.mana = this.manaMax;
    }
    return progress;
  }

  /** @returns false when the bag is full */
  pick(item: Item): boolean {
    const free = this.bag.indexOf(null);
    if (free < 0) return false;
    this.bag[free] = item;
    return true;
  }

  /** Drinks or equips the item in a bag slot; equipped gear goes back to the bag. */
  use(index: number): Item | null {
    const item = this.bag[index];
    if (!item || this.dead) return null;
    if (item.kind === 'potion') {
      if (this.life >= this.lifeMax) return null;
      this.bag[index] = null;
      this.heal(this.lifeMax * (item.heal ?? 0));
      return item;
    }
    const slot = this.slotFor(item);
    this.bag[index] = this.equipment.get(slot) ?? null;
    this.equipment.set(slot, item);
    this.clampPools();
    return item;
  }

  unequip(slot: number): boolean {
    const item = this.equipment.get(slot);
    if (!item || !this.pick(item)) return false;
    this.equipment.delete(slot);
    this.clampPools();
    return true;
  }

  drinkPotion(): Item | null {
    const index = this.bag.findIndex((item) => item?.kind === 'potion');
    return index < 0 ? null : this.use(index);
  }

  respawn(): void {
    this.life = this.lifeMax;
    this.mana = this.manaMax;
  }

  private slotFor(item: Item): number {
    if (item.kind === 'weapon') return SLOT.weapon;
    if (item.kind === 'head') return SLOT.head;
    return this.equipment.has(SLOT.ring1) && !this.equipment.has(SLOT.ring2) ? SLOT.ring2 : SLOT.ring1;
  }

  private clampPools(): void {
    this.life = Math.min(this.life, this.lifeMax);
    this.mana = Math.min(this.mana, this.manaMax);
  }
}
