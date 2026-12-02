// Renders the PWA icons and the Open Graph image from the brand mark. Run: node scripts/build-icons.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
mkdirSync(join(root, "icons"), { recursive: true });

const GREEN = "#0f6b5c";
// The mark spans about x 8..50, y 14..55 of its 64 box; its centre is (31, 34).
const mark = (scale, stroke = "#fff") =>
  `<g transform="translate(32 32) scale(${scale}) translate(-31 -34)" fill="none" stroke="${stroke}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="36" cy="25" r="11"/><path d="M47 25V43q0 9-9 9H14"/><path d="M31 26l4 4 7-9" stroke-width="5"/></g>`;
const square = (scale, rx) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rx}" fill="${GREEN}"/>${mark(scale)}</svg>`;

const png = (svg, size, file) => sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toFile(join(root, file));

await png(square(0.72, 14), 192, "icons/icon-192.png");
await png(square(0.72, 14), 512, "icons/icon-512.png");
// Full bleed for the OS to mask; the mark stays inside the central 80% safe zone.
await png(square(0.56, 0), 512, "icons/maskable-512.png");
await png(square(0.62, 0), 180, "icons/apple-touch-icon.png");

const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="${GREEN}"/>
<g transform="translate(504 104) scale(3)">${mark(1)}</g>
<text x="600" y="430" text-anchor="middle" font-family="IBM Plex Sans Arabic, Segoe UI, Arial, sans-serif" font-size="96" font-weight="700" fill="#fff">مصروف · Masroof</text>
<text x="600" y="520" text-anchor="middle" direction="rtl" font-family="IBM Plex Sans Arabic, Segoe UI, Arial, sans-serif" font-size="44" fill="#d6ece6">قول صرفت إيه، واعرف تصرف كام النهارده</text>
</svg>`;
await sharp(Buffer.from(og), { density: 72 }).png().toFile(join(root, "og.png"));
console.log("icons and og.png written");
