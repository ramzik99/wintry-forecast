import { LEVELS } from './fog.mjs';

export const UNAVAILABLE = 255;

/** Paint each forecast cell without interpolating its category into its neighbors. */
export function renderFogRaster(frame, viewportWidth, viewportHeight) {
  const scale = Math.min(1, 1600 / viewportWidth, 1000 / viewportHeight);
  const width = Math.max(1, Math.round(viewportWidth * scale));
  const height = Math.max(1, Math.round(viewportHeight * scale));
  const image = new Uint8ClampedArray(width * height * 4);
  const hatchSpacing = Math.max(6, Math.round(13 * scale));
  const { cols, rows, classes } = frame;
  const columns = Array.from({ length:width }, (_, x) => Math.floor((x + 0.5) * cols / width));
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y + 0.5) * rows / height) * cols;
    for (let x = 0; x < width; x++) {
      const category = classes[row + columns[x]];
      if (category === 0) continue;
      const pixel = (y * width + x) * 4;
      if (category === UNAVAILABLE) {
        const stripe = (x + y) % hatchSpacing;
        if (stripe > 1) continue;
        const tone = stripe === 0 ? 25 : 240;
        image[pixel] = tone;
        image[pixel + 1] = tone;
        image[pixel + 2] = tone;
        image[pixel + 3] = stripe === 0 ? 78 : 63;
      } else {
        image.set(LEVELS[category].rgba, pixel);
      }
    }
  }
  return { image, width, height };
}
