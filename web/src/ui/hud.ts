import type { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { assetUrl } from '../engine/assets';
import type { Sounds } from '../engine/audio';
import type { GraphicsOptions } from '../engine/stage';
import type { MonsterUnit, Unit } from '../game/battle';
import { experienceForAttribute, experienceForLevel, type Hero } from '../game/hero';
import { SLOT, describe, type Item } from '../game/items';
import potionIcon from './potion.svg';

export type LogKind = 'info' | 'good' | 'bad' | 'loot';
export type FloatKind = 'damage' | 'wound' | 'miss' | 'heal';

export interface HudActions {
  attack(): void;
  potion(): void;
  use(index: number): void;
  unequip(slot: number): void;
  drop(index: number): void;
}

export interface HudWorld {
  readonly title: string;
  readonly help: readonly string[];
  readonly extent: number;
  drawMap(size: number): HTMLCanvasElement;
}

export interface HudFrame {
  camera: PerspectiveCamera;
  hero: Unit<Hero>;
  /** Direction the camera looks in. */
  heading: number;
  target: MonsterUnit | null;
  monsters: readonly MonsterUnit[];
  headOf(unit: Unit): Vector3;
  inReach: boolean;
}

export interface Settings extends GraphicsOptions {
  sound: boolean;
}

type WindowName = 'inventory' | 'equipment' | 'chat' | 'options' | 'help';

// Positions, in pixels, of the holes in the original errare2 panels.
const BAR_SLOTS = [86, 124, 162, 199, 236, 273, 310, 347, 384, 421, 463, 501, 538, 575, 612, 649, 686, 723, 760, 797];
const BAG_COLUMNS = [21, 62, 103];
const BAG_ROWS = [228, 268, 308, 348, 388];
const EQUIPMENT_SLOTS: readonly [number, number, number][] = [
  ...Array.from({ length: 8 }, (_, i): [number, number, number] => [i, 13, 72 + 38 * i]),
  ...[46, 87, 128, 169].map((x, i): [number, number, number] => [8 + i, x, 387]),
  ...Array.from({ length: 8 }, (_, i): [number, number, number] => [12 + i, 202, 72 + 38 * i]),
];
const SLOT_NAMES: Record<number, string> = {
  [SLOT.head]: 'Head', [SLOT.ring1]: 'Ring', [SLOT.ring2]: 'Ring', [SLOT.weapon]: 'Weapon',
};
const MINIMAP = 128;
/** World units shown from one side of the minimap to the other. */
const MINIMAP_VIEW = 110;
const LIFE_BAR_DISTANCE = 60;
const LOG_LINES = 60;

const OPTIONS: readonly [keyof Settings, string][] = [
  ['shadows', 'Shadows'],
  ['bloom', 'Bloom'],
  ['reflections', 'Detailed water reflections'],
  ['flare', 'Lens flare'],
  ['sound', 'Music and sounds'],
];

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent?: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
}

const iconUrl = (item: Item) => (item.icon === 'potion' ? potionIcon : assetUrl(`gui/items/${item.icon}.png`));

/** Interface over the 3D view, built from the original errare2 panels. */
export class Hud {
  readonly root = element('div', 'hud');
  private readonly windows: Record<WindowName, HTMLElement>;
  private readonly bar = element('div', 'bar', this.root);
  private readonly minimap = element('canvas', 'minimap', this.bar);
  private readonly zone = element('div', 'zone', this.bar);
  private readonly attackSlot: HTMLButtonElement;
  private readonly potionCount: HTMLElement;
  private readonly logBox = element('div', 'log');
  private readonly floats = element('div', 'floats', this.root);
  private readonly bannerBox = element('div', 'banner', this.root);
  private readonly tip = element('div', 'tip', this.root);
  private readonly bagSlots: HTMLButtonElement[] = [];
  private readonly equipmentSlots = new Map<number, HTMLButtonElement>();
  private readonly stats = element('dl', 'stats');
  private readonly heroFrame = this.frame('hero');
  private readonly targetFrame = this.frame('target');
  private readonly experience = element('div', 'meter xp', this.heroFrame.box);
  private readonly experienceFill = element('i', '', this.experience);
  private readonly experienceText = element('span', '', this.experience);
  private readonly lifeBars = new Map<MonsterUnit, HTMLElement>();
  private readonly helpText = element('ul', 'help-list');
  private readonly moving: { node: HTMLElement; at: Vector3; age: number; shift: number }[] = [];
  private readonly abort = new AbortController();

  private hero: Hero | null = null;
  private world: HudWorld | null = null;
  private actions: HudActions | null = null;
  private map: HTMLCanvasElement | null = null;
  private gained = 0;
  private bannerFor = 0;
  private slowTimer = 0;
  private tipFor: { node: HTMLElement; text: () => string } | null = null;

  constructor(
    private readonly sounds: Sounds,
    private readonly settings: Settings,
    private readonly onSettings: () => void,
    private readonly onLeave: () => void,
  ) {
    this.bar.style.backgroundImage = `url(${assetUrl('gui/actionBar.png')})`;
    this.minimap.width = this.minimap.height = MINIMAP;
    this.minimap.setAttribute('aria-label', 'Map around you');

    this.barButton(8, 122, 'gui/quest_01.png', 'Help (H)', () => this.toggle('help'));
    this.barButton(45, 122, 'gui/option_01.png', 'Options (O)', () => this.toggle('options'));
    this.barButton(971, 10, 'gui/world01.png', 'Back to the menu', () => this.onLeave());
    this.attackSlot = this.barButton(BAR_SLOTS[0], 122, 'gui/attack.png', 'Attack (1)', () => this.actions?.attack());
    const potion = this.barButton(BAR_SLOTS[1], 122, potionIcon, 'Drink a potion (2)', () => this.actions?.potion());
    this.potionCount = element('b', 'count', potion);
    BAR_SLOTS.slice(0, 2).forEach((x, i) => {
      element('kbd', 'key', this.bar, String(i + 1)).style.left = `${x + 2}px`;
    });
    const text = (x: number, label: string, tip: string, name: WindowName) => {
      const button = this.barButton(x, 122, null, tip, () => this.toggle(name));
      button.textContent = label;
    };
    text(BAR_SLOTS[17], 'C', 'Messages (C)', 'chat');
    text(BAR_SLOTS[18], 'E', 'Equipment (E)', 'equipment');
    text(BAR_SLOTS[19], 'I', 'Inventory (I)', 'inventory');

    this.windows = {
      inventory: this.panel('inventory', 'Inventory', 137),
      equipment: this.panel('equipment', 'Equipment', 222),
      chat: this.panel('chat', 'Messages', 357),
      options: this.panel('options', 'Options'),
      help: this.panel('help', 'How to play'),
    };
    this.windows.chat.append(this.logBox);
    this.windows.chat.hidden = false;
    this.buildInventory();
    this.buildEquipment();
    this.buildOptions();
    this.windows.help.append(this.helpText);
    this.targetFrame.box.hidden = true;

    addEventListener('keydown', (e) => this.key(e), { signal: this.abort.signal });
    addEventListener('resize', () => this.fit(), { signal: this.abort.signal });
    this.fit();
  }

  /** The original interface was drawn for a 1024 pixel wide screen. */
  private fit(): void {
    this.root.style.setProperty('--scale', String(Math.min(1.25, Math.max(0.35, Math.min(innerWidth / 1024, innerHeight / 660)))));
  }

  attach(hero: Hero, world: HudWorld, actions: HudActions): void {
    this.hero = hero;
    this.world = world;
    this.actions = actions;
    this.map = world.drawMap(512);
    this.zone.textContent = world.title.split(':')[0];
    const keys = ['1 or the sword: attack', '2 or the flask: drink a potion', 'I inventory, E equipment, C messages, O options, H help'];
    this.helpText.replaceChildren(...[...world.help, ...keys].map((line) => element('li', '', undefined, line)));
    this.refresh();
  }

  // ---- Building ----

  private barButton(x: number, y: number, image: string | null, tip: string, action: () => void): HTMLButtonElement {
    const button = element('button', 'slot', this.bar);
    button.style.left = `${x}px`;
    button.style.top = `${y}px`;
    if (image) this.setIcon(button, image.startsWith('gui/') ? assetUrl(image) : image);
    button.setAttribute('aria-label', tip);
    button.addEventListener('click', () => {
      // Otherwise the space bar would press the button again.
      button.blur();
      action();
    });
    this.tooltip(button, () => tip);
    return button;
  }

  private setIcon(button: HTMLElement, url: string | null): void {
    button.style.backgroundImage = url ? `url("${url}")` : '';
  }

  private panel(name: WindowName, title: string, closeX?: number): HTMLElement {
    const original = closeX !== undefined;
    const box = element('section', `window ${name}${original ? '' : ' plain'}`, this.root);
    box.hidden = true;
    box.setAttribute('aria-label', title);
    if (original) box.style.backgroundImage = `url(${assetUrl(`gui/${name}.png`)})`;
    // The original panels have their title engraved.
    const handle = element('header', 'handle', box, original ? '' : title);
    this.draggable(box, handle);
    const close = element('button', 'close', box);
    close.setAttribute('aria-label', `Close ${title.toLowerCase()}`);
    this.setIcon(close, assetUrl('gui/close01.png'));
    if (original) close.style.left = `${closeX}px`;
    close.addEventListener('click', () => this.toggle(name, false));
    return box;
  }

  private draggable(box: HTMLElement, handle: HTMLElement): void {
    let from: { x: number; y: number; left: number; top: number } | null = null;
    handle.addEventListener('pointerdown', (e) => {
      const rect = box.getBoundingClientRect();
      from = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!from) return;
      const left = Math.min(innerWidth - 60, Math.max(60 - box.offsetWidth, from.left + e.clientX - from.x));
      const top = Math.min(innerHeight - 30, Math.max(0, from.top + e.clientY - from.y));
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto', transformOrigin: '0 0' });
    });
    const end = () => (from = null);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  private frame(kind: string) {
    const box = element('div', `frame ${kind}`, this.root);
    const name = element('strong', '', box);
    const life = element('div', 'meter life', box);
    const lifeFill = element('i', '', life);
    const lifeText = element('span', '', life);
    return { box, name, lifeFill, lifeText };
  }

  private buildInventory(): void {
    BAG_ROWS.forEach((y, row) =>
      BAG_COLUMNS.forEach((x, column) => {
        const index = row * 3 + column;
        const slot = this.itemSlot(this.windows.inventory, x, y, () => {
          const item = this.hero?.bag[index];
          if (!item) return '';
          return `${describe(item)}\n\nClick: ${item.kind === 'potion' ? 'drink' : 'equip'}\nRight click: drop`;
        });
        slot.addEventListener('click', () => this.after(() => this.actions?.use(index)));
        slot.addEventListener('contextmenu', () => this.after(() => this.actions?.drop(index)));
        this.bagSlots.push(slot);
      }),
    );
  }

  private buildEquipment(): void {
    for (const [index, x, y] of EQUIPMENT_SLOTS) {
      const slot = this.itemSlot(this.windows.equipment, x, y, () => {
        const item = this.hero?.equipment.get(index);
        return item ? `${describe(item)}\n\nClick: take off` : (SLOT_NAMES[index] ?? '');
      });
      slot.addEventListener('click', () => this.after(() => this.hero?.equipment.has(index) && this.actions?.unequip(index)));
      this.equipmentSlots.set(index, slot);
    }
    this.windows.equipment.append(this.stats);
  }

  private itemSlot(parent: HTMLElement, x: number, y: number, tip: () => string): HTMLButtonElement {
    const slot = element('button', 'slot', parent);
    slot.style.left = `${x}px`;
    slot.style.top = `${y}px`;
    this.tooltip(slot, tip);
    return slot;
  }

  private after(action: () => void): void {
    action();
    this.refresh();
    this.showTip();
  }

  private buildOptions(): void {
    for (const [key, label] of OPTIONS) {
      const row = element('label', 'option', this.windows.options);
      const box = element('input', '', row);
      box.type = 'checkbox';
      box.checked = this.settings[key];
      row.append(label);
      box.addEventListener('change', () => {
        this.settings[key] = box.checked;
        box.blur();
        this.onSettings();
      });
    }
    const leave = element('button', 'text-button', this.windows.options, 'Back to the menu');
    leave.addEventListener('click', () => this.onLeave());
  }

  private tooltip(node: HTMLElement, text: () => string): void {
    node.addEventListener('pointerenter', () => {
      this.tipFor = { node, text };
      this.showTip();
    });
    node.addEventListener('pointerleave', () => {
      this.tipFor = null;
      this.showTip();
    });
  }

  private showTip(): void {
    const text = this.tipFor?.text();
    this.tip.hidden = !text;
    if (!text) return;
    this.tip.textContent = text;
    const { left, top, right } = this.tipFor!.node.getBoundingClientRect();
    const { offsetWidth, offsetHeight } = this.tip;
    const x = right + offsetWidth + 8 < innerWidth ? right + 6 : left - offsetWidth - 6;
    const y = Math.max(6, Math.min(innerHeight - offsetHeight - 6, top - offsetHeight / 2));
    this.tip.style.transform = `translate(${Math.max(6, x)}px, ${y}px)`;
  }

  // ---- Windows ----

  toggle(name: WindowName, open = this.windows[name].hidden): void {
    this.windows[name].hidden = !open;
    this.tipFor = null;
    this.showTip();
    this.sounds.gui('openWindow');
    this.refresh();
  }

  private key(e: KeyboardEvent): void {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !this.actions) return;
    const windows: Record<string, WindowName> = {
      KeyI: 'inventory', KeyE: 'equipment', KeyC: 'chat', KeyO: 'options', KeyH: 'help',
    };
    if (e.code in windows) this.toggle(windows[e.code]);
    else if (e.code === 'Digit1') this.actions.attack();
    else if (e.code === 'Digit2') this.actions.potion();
    else if (e.code === 'Escape') {
      const open = (['inventory', 'equipment', 'options', 'help'] as const).filter((name) => !this.windows[name].hidden);
      if (open.length) open.forEach((name) => this.toggle(name, false));
      else this.toggle('options', true);
    }
  }

  // ---- Messages ----

  log(text: string, kind: LogKind): void {
    this.logBox.append(element('p', kind, undefined, text));
    while (this.logBox.childElementCount > LOG_LINES) this.logBox.firstElementChild!.remove();
    this.logBox.scrollTop = this.logBox.scrollHeight;
  }

  /** Experience comes with every blow, but is announced once per kill. */
  gainExperience(amount: number): void {
    this.gained += amount;
  }

  logKill(name: string): void {
    this.log(`${name} is dead: +${Math.round(this.gained)} experience`, 'good');
    this.gained = 0;
  }

  banner(text: string): void {
    this.bannerBox.textContent = text;
    this.bannerFor = 2.5;
  }

  /** Text rising from a character. */
  float(at: Vector3, text: string, kind: FloatKind): void {
    const node = element('span', `float ${kind}`, this.floats, text);
    this.moving.push({ node, at, age: 0, shift: (Math.random() - 0.5) * 30 });
  }

  // ---- Frame ----

  update(dt: number, frame: HudFrame): void {
    const { hero, target } = frame;
    this.updateFloats(dt, frame.camera);
    this.updateLifeBars(frame);
    this.drawMinimap(frame);
    this.bannerFor -= dt;
    this.bannerBox.style.opacity = String(Math.min(1, Math.max(0, this.bannerFor)));
    this.attackSlot.classList.toggle('ready', frame.inReach && hero.cooldown <= 0);

    this.targetFrame.box.hidden = !target;
    if (target) {
      const { character } = target;
      this.targetFrame.name.textContent = `${character.name}, level ${character.level}`;
      this.meter(this.targetFrame, character.life, character.lifeMax);
    }
    // The rest changes slowly enough to be read ten times a second.
    this.slowTimer -= dt;
    if (this.slowTimer <= 0) {
      this.slowTimer = 0.1;
      this.refresh();
    }
  }

  private meter(frame: { lifeFill: HTMLElement; lifeText: HTMLElement }, value: number, max: number): void {
    frame.lifeFill.style.width = `${(100 * value) / max}%`;
    frame.lifeText.textContent = `${Math.ceil(value)} / ${Math.round(max)}`;
  }

  private refresh(): void {
    const { hero } = this;
    if (!hero) return;
    this.heroFrame.name.textContent = `${hero.name}, level ${hero.level}`;
    this.meter(this.heroFrame, hero.life, hero.lifeMax);
    const needed = experienceForLevel(hero.level);
    this.experienceFill.style.width = `${(100 * hero.experience) / needed}%`;
    this.experienceText.textContent = `XP ${Math.floor(hero.experience)} / ${needed}`;
    const potions = hero.bag.filter((item) => item?.kind === 'potion').length;
    this.potionCount.textContent = String(potions);

    if (!this.windows.inventory.hidden) {
      this.bagSlots.forEach((slot, i) => this.showItem(slot, hero.bag[i]));
    }
    if (!this.windows.equipment.hidden) {
      for (const [index, slot] of this.equipmentSlots) this.showItem(slot, hero.equipment.get(index) ?? null);
      this.showStats(hero);
    }
  }

  private showItem(slot: HTMLButtonElement, item: Item | null): void {
    const id = String(item?.id ?? '');
    if (slot.dataset.item === id) return;
    slot.dataset.item = id;
    this.setIcon(slot, item && iconUrl(item));
    slot.setAttribute('aria-label', item ? item.name : 'Empty');
  }

  private showStats(hero: Hero): void {
    const { damage, attributeExperience: xp, base } = hero;
    const progress = (key: keyof typeof xp) =>
      `${hero[key]} (${Math.floor((100 * xp[key]) / experienceForAttribute(base[key]))}%)`;
    const boost = 1 + hero.strength / 100;
    const lines: [string, string][] = [
      ['Level', String(hero.level)],
      ['Kills', String(hero.kills)],
      ['Strength', progress('strength')],
      ['Dexterity', progress('dexterity')],
      ['Mind', progress('mind')],
      ['Life', `${Math.ceil(hero.life)} / ${hero.lifeMax}`],
      ['Physical', `${Math.round(damage.physicalMin * boost)} - ${Math.round(damage.physicalMax * boost)}`],
      ['Fire', `${damage.fireMin} - ${damage.fireMax}`],
      ['Armor', `${hero.armor} (${hero.armorReduction.toFixed(0)}% off)`],
    ];
    const text = JSON.stringify(lines);
    if (this.stats.dataset.shown === text) return;
    this.stats.dataset.shown = text;
    this.stats.replaceChildren(
      ...lines.flatMap(([label, value]) => [element('dt', '', undefined, label), element('dd', '', undefined, value)]),
    );
  }

  /** @returns null when the point is behind the camera */
  private screen(point: Vector3, camera: PerspectiveCamera): { x: number; y: number } | null {
    const p = point.clone().project(camera);
    if (p.z > 1) return null;
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  }

  private updateFloats(dt: number, camera: PerspectiveCamera): void {
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const float = this.moving[i];
      float.age += dt;
      const at = this.screen(float.at, camera);
      if (float.age > 1.1) {
        float.node.remove();
        this.moving.splice(i, 1);
        continue;
      }
      float.node.hidden = !at;
      if (!at) continue;
      float.node.style.transform = `translate(${at.x + float.shift}px, ${at.y - 14 - float.age * 60}px) translateX(-50%)`;
      float.node.style.opacity = String(Math.min(1, (1.1 - float.age) * 2.5));
    }
  }

  /** Life bars over wounded or fighting monsters. */
  private updateLifeBars({ monsters, hero, headOf, camera, target }: HudFrame): void {
    for (const monster of monsters) {
      const { character } = monster;
      const wanted =
        monster.state !== 'dead' &&
        (monster.state !== 'idle' || character.life < character.lifeMax || monster === target) &&
        Math.hypot(monster.x - hero.x, monster.z - hero.z) < LIFE_BAR_DISTANCE;
      const at = wanted ? this.screen(headOf(monster), camera) : null;
      let bar = this.lifeBars.get(monster);
      if (!at) {
        bar?.remove();
        this.lifeBars.delete(monster);
        continue;
      }
      if (!bar) {
        bar = element('div', 'life-bar', this.floats);
        element('i', '', bar);
        this.lifeBars.set(monster, bar);
      }
      bar.style.transform = `translate(${at.x}px, ${at.y - 10}px) translateX(-50%)`;
      (bar.firstElementChild as HTMLElement).style.width = `${(100 * character.life) / character.lifeMax}%`;
    }
  }

  /** North stays up, as the frame has its cardinal points engraved. */
  private drawMinimap({ hero, monsters, heading }: HudFrame): void {
    if (!this.map || !this.world) return;
    const context = this.minimap.getContext('2d')!;
    const scale = MINIMAP / MINIMAP_VIEW;
    const half = MINIMAP / 2;
    context.fillStyle = '#26485c';
    context.fillRect(0, 0, MINIMAP, MINIMAP);
    const size = this.world.extent * scale;
    context.drawImage(this.map, half - hero.x * scale, half - hero.z * scale, size, size);
    for (const monster of monsters) {
      if (monster.state === 'dead') continue;
      const x = half + (monster.x - hero.x) * scale;
      const y = half + (monster.z - hero.z) * scale;
      if (Math.hypot(x - half, y - half) > half) continue;
      context.fillStyle = monster.state === 'idle' ? '#e8a23c' : '#ff3b28';
      context.beginPath();
      context.arc(x, y, monster.character.boss ? 4 : 2.6, 0, Math.PI * 2);
      context.fill();
    }
    context.save();
    context.translate(half, half);
    context.fillStyle = 'rgb(255 255 255 / 14%)';
    context.beginPath();
    context.moveTo(0, 0);
    context.arc(0, 0, half, heading - 0.45, heading + 0.45);
    context.fill();
    context.rotate(hero.heading);
    context.fillStyle = '#fff';
    context.beginPath();
    context.moveTo(7, 0);
    context.lineTo(-5, 4.5);
    context.lineTo(-3, 0);
    context.lineTo(-5, -4.5);
    context.fill();
    context.restore();
  }

  dispose(): void {
    this.abort.abort();
    this.root.remove();
  }
}
