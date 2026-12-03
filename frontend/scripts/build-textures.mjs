// Renders pre-rasterized WebP paper grain textures from the SVG turbulence sources.
// Run from frontend/: node scripts/build-textures.mjs
import sharp from "sharp";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const texturesDir = join(frontendDir, "public", "textures");

for (const name of ["paper-day", "paper-night"]) {
  const src = join(texturesDir, `${name}.svg`);
  const dst = join(texturesDir, `${name}.webp`);
  await sharp(src, { density: 72 })
    .resize(240, 240)
    .webp({ quality: 30, effort: 6 })
    .toFile(dst);
}

console.log("Paper WebP textures written");
