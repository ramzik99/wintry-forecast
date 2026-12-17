import { LEVELS } from './fog.mjs';

export const UNAVAILABLE = 255;
// Native-endian packed pixels allow a single store per output pixel.
function packed(rgba) { return new Uint32Array(Uint8ClampedArray.from(rgba).buffer)[0]; }
const COLOURS = new Uint32Array(256);
for (let i = 0; i < LEVELS.length; i++) COLOURS[i] = packed(LEVELS[i].rgba);
const DARK = packed([25, 25, 25, 78]), LIGHT = packed([240, 240, 240, 63]);

/** Paint each forecast cell without interpolating its category into its neighbors. */
export function renderFogRaster(frame, viewportWidth, viewportHeight) {
  const scale = Math.min(1, 1600 / viewportWidth, 1000 / viewportHeight);
  const width = Math.max(1, Math.round(viewportWidth * scale));
  const height = Math.max(1, Math.round(viewportHeight * scale));
  const image = new Uint8ClampedArray(width * height * 4);
  const pixels = new Uint32Array(image.buffer);
  const hatchSpacing = Math.max(6, Math.round(13 * scale));
  const { cols, rows, classes } = frame;
  const columns = Array.from({ length:width }, (_, x) => Math.floor((x + 0.5) * cols / width));
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y + 0.5) * rows / height) * cols;
    for (let x = 0; x < width; x++) {
      const category = classes[row + columns[x]];
      if (category === UNAVAILABLE) {
        const stripe = (x + y) % hatchSpacing;
        if (stripe < 2) pixels[y * width + x] = stripe === 0 ? DARK : LIGHT;
      } else {
        pixels[y * width + x] = COLOURS[category];
      }
    }
  }
  return { image, width, height };
}
