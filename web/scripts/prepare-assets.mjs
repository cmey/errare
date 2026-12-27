// Copies the original models, textures and sounds out of the Java projects into public/assets,
// so that they are stored only once in the repository.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(web, '..');
const out = join(web, 'public/assets');
const snapshot = join(repo, 'snapshots/errare-20070701/Errare/data');
const errare2 = join(repo, 'errare2');

rmSync(out, { recursive: true, force: true });
let count = 0;

function target(path) {
  const file = join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  count++;
  return file;
}

function copy(from, to) {
  if (!existsSync(from)) throw new Error(`Missing original asset: ${from}`);
  copyFileSync(from, target(to));
}

const jars = ['Errare_datapack.jar', 'Errare_freeworldpack.jar'].map((name) =>
  unzipSync(readFileSync(join(errare2, 'libs', name))),
);
function extract(from, to) {
  const data = jars.map((jar) => jar[from]).find(Boolean);
  if (!data) throw new Error(`Missing in the errare2 data packs: ${from}`);
  writeFileSync(target(to), data);
}

// Characters
const monsters = [
  'awolf', 'centaur', 'cobra', 'darkness', 'demoness', 'gnore', 'goblin', 'hobgoblin', 'hydralisk',
  'insect', 'jd', 'necro', 'ogre', 'ogro', 'ontra', 'orc', 'phantom', 'purgator', 'rat', 'wraith2',
];
for (const name of ['pknight', ...monsters]) {
  copy(join(snapshot, `md2/${name}/tris.md2`), `md2/${name}.md2`);
  copy(join(snapshot, `md2/${name}/tris.png`), `md2/${name}.png`);
}
for (const name of ['cobra', 'demoness', 'gnore', 'hydralisk', 'necro', 'ogre', 'ogro', 'ontra', 'orc', 'phantom', 'wraith2']) {
  for (const sound of ['death1', 'pain50_1', 'pain100_1']) {
    copy(join(snapshot, `md2/${name}/${sound}.wav`), `sounds/${name}/${sound}.wav`);
  }
}

// Objects of the random map
for (const name of [
  'tree2', 'tree3', 'tree4', 'tree5', 'plant1', 'plant2', 'plant3', 'plant4', 'plant5',
  'money', 'potion', 'armor',
]) {
  copy(join(snapshot, `objects/${name}.md2`), `objects/${name}.md2`);
  copy(join(snapshot, `objects/${name}.png`), `objects/${name}.png`);
}
copy(join(snapshot, 'images/floor/grass1.png'), 'terrain/grass.png');
copy(join(snapshot, 'sounds/music/02_fanatic-conquerer.ogg'), 'sounds/demo1.ogg');

// The errare2 world
const world = 'freeworld';
extract(`${world}/world.xml`, 'world/world.xml');
extract(`${world}/terrain/heightmap.bmp`, 'world/heightmap.bmp');
extract(`${world}/terrain/NewLayer2.jpg`, 'world/terrain.jpg');
extract(`${world}/vegetation/NewLayer.dat`, 'world/vegetation.dat');
for (const file of ['grass.3ds', 'grass.png']) extract(`${world}/vegetation/${file}`, `world/${file}`);
for (const file of [
  'maison01.3ds', 'Colonne.3ds', 'm02.3ds', 'vase.3ds', 'palm1.3ds',
  'm01.png', 'olonne01.jpg', 'm022.png', 'vase1.png', 'palm1.png',
]) {
  extract(`${world}/meshes/unsorted/${file}`, `world/${file}`);
}
extract('data/sounds/music/Ville.ogg', 'sounds/demo2.ogg');
for (const name of ['drop', 'select', 'openWindow', 'openActionBar']) {
  extract(`data/sounds/gui/${name}.ogg`, `sounds/gui/${name}.ogg`);
}

// Sky, water and light effects of errare2
extract('data/images/skydome/sky2.jpg', 'sky/sky.jpg');
for (const name of ['glow', 'big_glow', 'halo', 'streaks']) extract(`data/images/sky/${name}.jpg`, `sky/${name}.jpg`);
copy(join(errare2, 'src/graphicsEngine/glsl/water_nmap.png'), 'sky/water_normals.png');

// Interface of errare2
const gui = 'data/images/gui';
extract(`${gui}/actionBar/actionBar.png`, 'gui/actionBar.png');
extract(`${gui}/inventory/inventory.png`, 'gui/inventory.png');
extract(`${gui}/equipement/equipement.png`, 'gui/equipment.png');
extract(`${gui}/chat/chat.png`, 'gui/chat.png');
for (const name of ['option_01', 'option_02', 'quest_01', 'quest_02', 'world01', 'zone01']) {
  extract(`${gui}/actionBar/${name}.png`, `gui/${name}.png`);
}
for (const icon of ['1501', '1601', '1603', '1802', '1803', '1805']) extract(`${gui}/${icon}.png`, `gui/items/${icon}.png`);
extract(`${gui}/icons/weapons/longue.png`, 'gui/attack.png');
extract(`${gui}/close01.png`, 'gui/close01.png');
extract(`${gui}/close02.png`, 'gui/close02.png');
copy(join(errare2, 'webstart/jnlp_splashscreen.jpg'), 'gui/splash.jpg');

console.log(`Copied ${count} original assets to public/assets`);
