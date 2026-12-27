import { GENOME } from './genome';

const INPUTS = 8;
const HIDDEN_LAYERS = 3;
const NEURONS = 4;
const OUTPUTS = 2;

type Layer = number[][]; // one weight list per neuron, bias last

function buildLayers(genome: readonly number[]): Layer[] {
  let at = 0;
  const layer = (count: number, inputs: number): Layer =>
    Array.from({ length: count }, () => {
      const weights = genome.slice(at, at + inputs + 1);
      at += inputs + 1;
      return weights;
    });
  const layers = [layer(NEURONS, INPUTS)];
  for (let i = 1; i < HIDDEN_LAYERS; i++) layers.push(layer(NEURONS, NEURONS));
  layers.push(layer(OUTPUTS, NEURONS));
  return layers;
}

const LAYERS = buildLayers(GENOME);

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x)) - 0.5;

/** Runs the monsters' neural network (aiEngine.ReseauNeural). */
export function think(inputs: readonly number[]): number[] {
  let values = inputs as number[];
  for (const layer of LAYERS) {
    values = layer.map((weights) => {
      let sum = -weights[weights.length - 1];
      for (let i = 0; i < weights.length - 1; i++) sum += weights[i] * values[i];
      return sigmoid(sum);
    });
  }
  return values;
}

/**
 * One step on the 8-neighbour grid, as in Monster.think.
 * @param target offset to the enemy, in cells
 * @param obstacles offsets to the nearest obstacles, in cells (up to three)
 */
export function chooseStep(
  target: readonly [number, number],
  obstacles: readonly (readonly [number, number])[],
): [number, number] {
  const inputs = [target[0], target[1]];
  for (let i = 0; i < 3; i++) inputs.push(obstacles[i]?.[0] ?? 0, obstacles[i]?.[1] ?? 0);
  const step = (v: number) => (v > 0.25 ? 1 : v < -0.25 ? -1 : 0);
  const [x, y] = think(inputs);
  return [step(x), step(y)];
}
