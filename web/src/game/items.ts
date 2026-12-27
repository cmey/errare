import type { Rng } from './rng';

/** Equipment slots, numbered like the errare2 equipment window (Inventory.java). */
export const SLOT = { head: 0, chest: 2, ring1: 11, ring2: 12, weapon: 16 } as const;

export interface Bonuses {
  life?: number;
  mana?: number;
  strength?: number;
  dexterity?: number;
  mind?: number;
  armor?: number;
  physicalMin?: number;
  physicalMax?: number;
  fireMin?: number;
  fireMax?: number;
}

export interface Item {
  id: number;
  name: string;
  kind: 'weapon' | 'head' | 'ring' | 'potion';
  icon: string;
  model: string;
  bonuses: Bonuses;
  /** Share of maximum life restored, for potions. */
  heal?: number;
}

type Template = Omit<Item, 'id'>;

const SWORD_OF_FIRE: Template = {
  name: 'Sword of fire',
  kind: 'weapon',
  icon: '1501',
  model: 'money',
  bonuses: { physicalMin: 5, physicalMax: 10, fireMin: 10, fireMax: 11 },
};

const POTION: Template = { name: 'Potion', kind: 'potion', icon: 'potion', model: 'potion', bonuses: {}, heal: 0.5 };

const GEAR: readonly Template[] = [
  SWORD_OF_FIRE,
  { name: 'Battle axe', kind: 'weapon', icon: '1603', model: 'money', bonuses: { physicalMin: 9, physicalMax: 18 } },
  { name: 'Viking helmet', kind: 'head', icon: '1802', model: 'armor', bonuses: { armor: 60, life: 20 } },
  { name: 'Horned helmet', kind: 'head', icon: '1803', model: 'armor', bonuses: { armor: 100 } },
  { name: 'Crown', kind: 'head', icon: '1805', model: 'armor', bonuses: { armor: 30, mind: 2, strength: 2 } },
  { name: 'Ring of life', kind: 'ring', icon: '1601', model: 'money', bonuses: { life: 35 } },
];

let nextId = 1;

function create(template: Template): Item {
  return { ...template, bonuses: { ...template.bonuses }, id: nextId++ };
}

export const createPotion = () => create(POTION);

/** Every monster drops something, as in Monster.drop; bosses always drop gear. */
export function rollLoot(rng: Rng, boss: boolean): Item {
  return boss || rng.chance(45) ? create(rng.pick(GEAR)) : createPotion();
}

export function describe(item: Item): string {
  const b = item.bonuses;
  const lines = [item.name];
  const plus = (label: string, value?: number) => value && lines.push(`${label} +${value}`);
  if (b.physicalMax) lines.push(`Physical damage ${b.physicalMin} - ${b.physicalMax}`);
  if (b.fireMax) lines.push(`Fire damage ${b.fireMin} - ${b.fireMax}`);
  plus('Armor', b.armor);
  plus('Life', b.life);
  plus('Mana', b.mana);
  plus('Strength', b.strength);
  plus('Dexterity', b.dexterity);
  plus('Mind', b.mind);
  if (item.heal) lines.push(`Restores ${item.heal * 100}% of your life`);
  return lines.join('\n');
}
