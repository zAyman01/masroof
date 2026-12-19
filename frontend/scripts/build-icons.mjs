// Renders the simplified Folio & Note Masroof vector, favicon, PWA, HD emblem, and OG assets.
// Run from frontend/: node scripts/build-icons.mjs
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(frontendDir, "public");
const appDir = join(frontendDir, "src", "app");
mkdirSync(join(pub, "icons"), { recursive: true });
mkdirSync(join(pub, "brand"), { recursive: true });

// Folio & Note mark (ADR 0007 concept, simplified by ADR 0008): green folio cover with a gold clasp,
// crimson stitch seam, a ruled paper body and a gold currency slip. Same geometry as LogoMark in
// src/components/Logo.tsx, flat shapes only, no inner stitch frame.
const PALETTES = {
  paperDay: { fg: "#0f5f51", ink: "#2a241a", acc: "#a83a2a", gld: "#8a4a08", sft: "#ecdfb8", rl: "#c9c3a2", bg: "#f4e9c8", stamp: "#a3324a" },
  paperNight: { fg: "#86c6a4", ink: "#eee9dc", acc: "#d98b7e", gld: "#e0b872", sft: "#1c221f", rl: "#29312d", bg: "#151a18", stamp: "#e39aa6" },
};

// `micro` drops the rule line and the seam dashes so 16-32px sizes stay readable.
const folioShapes = (p, { micro = false } = {}) => `
  <rect x="10" y="24" width="44" height="30" rx="5" fill="${p.sft}" stroke="${p.ink}" stroke-width="2.4"/>
  <line x1="15" y1="36" x2="49" y2="36" stroke="${p.acc}" stroke-width="2.2" stroke-linecap="round"${micro ? "" : ' stroke-dasharray="4 3"'}/>
  ${micro ? "" : `<line x1="15" y1="45" x2="28" y2="45" stroke="${p.rl}" stroke-width="2" stroke-linecap="round"/>`}
  <rect x="34" y="41" width="15" height="9" rx="2.5" fill="${p.gld}" stroke="${p.ink}" stroke-width="2"/>
  <rect x="14" y="10" width="36" height="20" rx="4" fill="${p.fg}" stroke="${p.ink}" stroke-width="2.4"/>
  <circle cx="32" cy="20" r="4.5" fill="${p.gld}"/>`;

// App tiles (favicon, PWA, Apple touch) sit the folio on the Day paper colour. rx 0 + scale 0.8 is the maskable safe zone.
const tileSvg = ({ micro = false, rx = 14, scale = 1 } = {}) => {
  const p = PALETTES.paperDay;
  const body = scale === 1 ? folioShapes(p, { micro }) : `<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${folioShapes(p, { micro })}</g>`;
  const bg = rx > 0 ? `<rect x="2" y="2" width="60" height="60" rx="${rx}" fill="${p.bg}"/>` : `<rect width="64" height="64" fill="${p.bg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${bg}${body}</svg>`;
};

// Standalone transparent mark: Day palette, Night palette under prefers-color-scheme: dark.
const markSvg = () => {
  const d = PALETTES.paperDay, n = PALETTES.paperNight;
  const vars = (p) => `--fg:${p.fg};--ink:${p.ink};--acc:${p.acc};--gld:${p.gld};--sft:${p.sft};--rl:${p.rl}`;
  const shapes = folioShapes({ fg: "var(--fg)", ink: "var(--ink)", acc: "var(--acc)", gld: "var(--gld)", sft: "var(--sft)", rl: "var(--rl)" });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>:root{${vars(d)}}@media (prefers-color-scheme:dark){:root{${vars(n)}}}</style>${shapes}</svg>`;
};

// HD marks are fixed-theme rasters.
const hdMarkSvg = (p) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${folioShapes(p)}</svg>`;

function wrapPngAsIco(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(1, 4); // 1 image
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, pngBuf]);
}

async function fetchFontBase64(family, weight) {
  const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&display=swap`;
  const css = await fetch(url, { headers: { "User-Agent": "Mozilla/4.0" } }).then((r) => r.text());
  const match = css.match(/url\((https:\/\/[^)]+\.ttf)\)/);
  if (!match) throw new Error(`Font URL not found for ${family} ${weight}`);
  const buf = Buffer.from(await (await fetch(match[1])).arrayBuffer());
  return buf.toString("base64");
}

async function loadFontsCss() {
  try {
    const [alex6, playpen7, playpen8] = await Promise.all([
      fetchFontBase64("Alexandria", 600),
      fetchFontBase64("Playpen Sans Arabic", 700),
      fetchFontBase64("Playpen Sans Arabic", 800),
    ]);
    return `<style>
      @font-face { font-family: AlexandriaOG; font-weight: 600; src: url(data:font/ttf;base64,${alex6}); }
      @font-face { font-family: PlaypenOG; font-weight: 700; src: url(data:font/ttf;base64,${playpen7}); }
      @font-face { font-family: PlaypenOG; font-weight: 800; src: url(data:font/ttf;base64,${playpen8}); }
    </style>`;
  } catch (err) {
    console.warn("Google Fonts fetch failed, falling back to system fonts:", err.message);
    return "";
  }
}

const ogSvg = (theme, fontCss) => {
  const isDark = theme === "dark";
  const p = isDark ? PALETTES.paperNight : PALETTES.paperDay;
  const ink2 = isDark ? "#aab0a5" : "#594f3b";

  const rules = Array.from({ length: 18 }, (_, i) => {
    const y = 42 + i * 36;
    return `<line x1="0" y1="${y}" x2="1200" y2="${y}" stroke="${p.rl}" stroke-width="1"/>`;
  }).join("");

  const waves = [90, 180, 270, 360, 450, 540]
    .map((y) => `<path d="M0 ${y} Q150 ${y - 22} 300 ${y} T600 ${y} T900 ${y} T1200 ${y}" fill="none" stroke="${p.fg}" stroke-width="1.2" opacity="${isDark ? 0.08 : 0.1}"/>`)
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>${fontCss}</defs>
    <rect width="1200" height="630" fill="${p.bg}"/>
    ${rules}
    ${waves}
    <line x1="1125" y1="0" x2="1125" y2="630" stroke="${p.acc}" stroke-width="2"/>
    <line x1="1117" y1="0" x2="1117" y2="630" stroke="${p.acc}" stroke-width="2"/>
    <g transform="translate(105 185) scale(4.0625)">${folioShapes(p)}</g>
    <text x="745" y="210" text-anchor="middle" direction="rtl" font-family="PlaypenOG, Amiri, Segoe UI, sans-serif" font-size="26" font-weight="700" fill="${p.acc}">دفتر مصاريف البيت</text>
    <text x="745" y="302" text-anchor="middle" direction="rtl" font-family="PlaypenOG, Amiri, Segoe UI, sans-serif" font-size="68" font-weight="800" fill="${p.ink}">مصروف · Masroof</text>
    <text x="745" y="372" text-anchor="middle" direction="rtl" font-family="AlexandriaOG, Segoe UI, sans-serif" font-size="25" font-weight="600" fill="${ink2}">قول صرفت إيه، واعرف تقدر تصرف كام النهارده.</text>
    <g transform="translate(745 452) rotate(-3)">
      <rect x="-62" y="-22" width="124" height="44" rx="7" fill="none" stroke="${p.stamp}" stroke-width="2.6"/>
      <rect x="-57" y="-17" width="114" height="34" rx="4.5" fill="none" stroke="${p.stamp}" stroke-width="1"/>
      <text x="0" y="8" text-anchor="middle" direction="rtl" font-family="PlaypenOG, Amiri, Segoe UI, sans-serif" font-size="22" font-weight="700" fill="${p.stamp}">اتسجل</text>
    </g>
  </svg>`;
};

const png = (svg, size, outPath, density = 384) =>
  sharp(Buffer.from(svg), { density }).resize(size, size).png().toFile(outPath);

// 1. Vector marks (micro omits rule line and seam dashes for 16-32px legibility)
writeFileSync(join(appDir, "icon.svg"), `${tileSvg({ micro: true })}
`);
writeFileSync(join(pub, "brand", "mark.svg"), `${markSvg()}
`);

// 2. PWA & Apple Touch Icons + 32px Favicon Fallback
await png(tileSvg(), 192, join(pub, "icons/icon-192.png"));
await png(tileSvg(), 512, join(pub, "icons/icon-512.png"));
await png(tileSvg({ rx: 0, scale: 0.8 }), 512, join(pub, "icons/maskable-512.png"));
await png(tileSvg({ rx: 0 }), 180, join(pub, "icons/apple-touch-icon.png"));
await png(tileSvg({ rx: 0 }), 180, join(appDir, "apple-icon.png"));

const fav32Buf = await sharp(Buffer.from(tileSvg({ micro: true })), { density: 288 })
  .resize(32, 32)
  .png()
  .toBuffer();
writeFileSync(join(appDir, "favicon.ico"), wrapPngAsIco(fav32Buf, 32));

// 3. HD transparent marks (2048x2048), Day and Night
await png(hdMarkSvg(PALETTES.paperDay), 2048, join(pub, "brand/mark-day-2048.png"), 2304);
await png(hdMarkSvg(PALETTES.paperNight), 2048, join(pub, "brand/mark-night-2048.png"), 2304);

// 3b. A small email-safe mark: mail clients drop SVG (and the CSS variables inside it), so the
// email header must point at a PNG with literal colours.
await png(hdMarkSvg(PALETTES.paperDay), 160, join(pub, "brand/mark-day-160.png"), 384);

// 4. Open Graph Cards (1200x630 standard + 2400x1260 Retina Day & Night)
const fontCss = await loadFontsCss();
await sharp(Buffer.from(ogSvg("light", fontCss)), { density: 72 }).png().toFile(join(pub, "og.png"));
await sharp(Buffer.from(ogSvg("light", fontCss)), { density: 144 }).resize(2400, 1260).png().toFile(join(pub, "brand/og-day-2400.png"));
await sharp(Buffer.from(ogSvg("dark", fontCss)), { density: 144 }).resize(2400, 1260).png().toFile(join(pub, "brand/og-night-2400.png"));

console.log("Simplified Masroof icons, favicon.ico, HD marks, and OG images written");
