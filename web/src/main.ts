import './style.css';
import type { Demo, DemoContext } from './demos/demo';
import { Demo1 } from './demos/demo1';
import { Demo2 } from './demos/demo2';
import { Input } from './demos/input';
import { Sounds } from './engine/audio';
import { assetUrl } from './engine/assets';
import { getRenderer } from './engine/stage';
import { Hud, type Settings } from './ui/hud';

const STORAGE = 'errare-settings';
const LONGEST_STEP = 0.05;

const query = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const menu = query<HTMLElement>('#menu');
const loading = query<HTMLElement>('#loading');
const loadingText = query<HTMLElement>('#loading p');
const game = query<HTMLElement>('#game');

const settings: Settings = { shadows: true, bloom: true, reflections: true, flare: true, sound: true };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(STORAGE) ?? '{}'));
} catch {
  // Private browsing or damaged settings: keep the defaults.
}

const sounds = new Sounds();
sounds.enabled = settings.sound;

let leaveCurrent: (() => void) | null = null;

async function start(name: string): Promise<void> {
  menu.hidden = true;
  loading.hidden = false;
  loadingText.textContent = 'Loading';
  try {
    await run(name);
  } catch (error) {
    console.error(error);
    leaveCurrent?.();
    loading.hidden = false;
    loadingText.textContent = `This demo could not start: ${error instanceof Error ? error.message : error}`;
  }
}

async function run(name: string): Promise<void> {
  const { domElement: canvas } = await getRenderer();
  const input = new Input(canvas);
  let demo: Demo;
  const hud = new Hud(
    sounds,
    settings,
    () => {
      sounds.enabled = settings.sound;
      demo.applyOptions(settings);
      try {
        localStorage.setItem(STORAGE, JSON.stringify(settings));
      } catch {
        // Settings are then only kept for this visit.
      }
    },
    () => {
      leaveCurrent?.();
      menu.hidden = false;
      remember(null);
    },
  );
  const context: DemoContext = { hud, sounds, input, options: settings };
  const seed = Number(new URLSearchParams(location.search).get('seed')) || Math.floor(Math.random() * 1e6);
  demo = name === '1' ? new Demo1(context, seed) : new Demo2(context);
  const resize = () => demo.resize(innerWidth, innerHeight);
  let frame = 0;
  leaveCurrent = () => {
    leaveCurrent = null;
    cancelAnimationFrame(frame);
    removeEventListener('resize', resize);
    sounds.stopMusic();
    input.dispose();
    hud.dispose();
    demo.dispose();
    canvas.remove();
    game.hidden = true;
  };

  await demo.load((label) => (loadingText.textContent = label));
  game.append(canvas, demo.flare.element, hud.root);
  game.hidden = false;
  resize();
  addEventListener('resize', resize);
  sounds.playMusic(demo.track);
  demo.update(0);
  demo.render();
  loading.hidden = true;
  hud.toggle('help', true);

  if (import.meta.env.DEV) {
    Object.assign(window, { demo });
    // Lets automated checks step the game themselves.
    if (new URLSearchParams(location.search).has('manual')) return;
  }
  let last = performance.now();
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    demo.update(Math.min(LONGEST_STEP, Math.max(0, now - last) / 1000));
    last = now;
    demo.render();
  };
  frame = requestAnimationFrame(loop);
}

/** Keeps the demo in the address, so that reloading the page returns to it. */
function remember(name: string | null): void {
  const url = new URL(location.href);
  if (name) url.searchParams.set('demo', name);
  else url.searchParams.delete('demo');
  try {
    history.replaceState(null, '', url);
  } catch {
    // Not allowed inside some embedded frames.
  }
}

menu.style.setProperty('--splash', `url("${new URL(assetUrl('gui/splash.jpg'), document.baseURI).href}")`);
for (const button of menu.querySelectorAll<HTMLButtonElement>('[data-demo]')) {
  button.addEventListener('click', () => {
    remember(button.dataset.demo!);
    void start(button.dataset.demo!);
  });
}
const asked = new URLSearchParams(location.search).get('demo');
if (asked === '1' || asked === '2') void start(asked);
