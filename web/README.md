# Errare in the browser

A TypeScript and Three.js port of the old Java game, with two demos sharing one codebase:

- **Demo 1** is the 2006/2007 game: random islands, a hundred monsters, played with the mouse.
- **Demo 2** is the errare2 village, explored with the keyboard.

Both use the errare2 look (sky, water, shadows, bloom, lens flare) and its interface panels.

## Run it

```sh
npm install
npm run dev      # then open the address it prints
npm test
npm run build    # static site in dist/
```

The models, sounds and textures are not copied into this folder: `scripts/prepare-assets.mjs` takes them
from the `errare2` jars and from `snapshots/` into `public/assets`. `dev` and `build` run it for you.

Every change merged to `master` is tested, built and published to GitHub Pages by `.github/workflows/web.yml`.

Address parameters: `?demo=1` or `?demo=2` skips the menu, `seed=7` fixes the random map of demo 1, and
`webgl` uses WebGL 2 even where WebGPU is available.

## Where things are

- `src/game`: rules without any graphics (combat, experience, monster AI, map generation, path finding).
- `src/engine`: rendering, MD2 animation, camera, sound.
- `src/demos`: the two demos and what they share.
- `src/ui`: the interface.

## What differs from the Java rules

- Experience from melee now raises the melee level (it went to the ranged level), and attributes raise life
  and damage (gains were ignored).
- A level takes 500 experience plus 250 per level, instead of a flat 10000 (100 kills).
- Bonuses are no longer lost to integer division, so a few points of strength or armor count.
- The hero and the monsters each strike at their own rhythm, the hero can die, and potions heal.
- Monster levels are used, growing with the distance from the start. Weak monsters may flee once, and a
  wounded boss calls every idle monster around.
- Monsters still move with the original neural network, helped by path finding when they get stuck.
- errare2 never had monsters in its world. Demo 2 adds eight, using the goblin models of its data pack.
