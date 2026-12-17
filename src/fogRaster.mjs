import { LEVELS } from './fog.mjs';

export const UNAVAILABLE = 255;
// Native-endian packed pixels allow a single store per output pixel.
function packed(rgba) { return new Uint32Array(Uint8ClampedArray.from(rgba).buffer)[0]; }
const COLOURS = new Uint32Array(256);
for (let i = 0; i < LEVELS.length; i++) COLOURS[i] = packed(LEVELS[i].rgba);
const MISSING_DOT = packed([228, 232, 239, 77]);

/** Paint each forecast cell without interpolating its category into its neighbors. */
export function renderFogRaster(frame, viewportWidth, viewportHeight) {
  const scale = Math.min(1, 1600 / viewportWidth, 1000 / viewportHeight);
  const width = Math.max(1, Math.round(viewportWidth * scale));
  const height = Math.max(1, Math.round(viewportHeight * scale));
  const image = new Uint8ClampedArray(width * height * 4);
  const pixels = new Uint32Array(image.buffer);
  const dotSpacing = Math.max(6, Math.round(14 * scale));
  const { cols, rows, classes } = frame;
  // If the whole view is missing, the UI states that explicitly. Don't cover
  // the basemap with a full-viewport pattern that looks like a drawing error.
  if (frame.available === 0) return { image, width, height };
  const columns = Array.from({ length:width }, (_, x) => Math.floor((x + 0.5) * cols / width));
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y + 0.5) * rows / height) * cols;
    for (let x = 0; x < width; x++) {
      const category = classes[row + columns[x]];
      if (category === UNAVAILABLE) {
        const yy = y % dotSpacing;
        const xx = (x + (Math.floor(y / dotSpacing) % 2) * Math.floor(dotSpacing / 2)) % dotSpacing;
        if (yy < 2 && xx < 2) pixels[y * width + x] = MISSING_DOT;
      } else {
        pixels[y * width + x] = COLOURS[category];
      }
    }
  }
  return { image, width, height };
}
