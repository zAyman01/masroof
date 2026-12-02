// Renders Masroof Daftar Folio & Note vector, favicon, PWA, HD emblem, and OG assets.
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

const PALETTES = {
  paperDay: { fg: "#0f5f51", ink: "#2a241a", acc: "#a83a2a", gld: "#8a4a08", sft: "#ecdfb8", rl: "#c9c3a2", slp: "#f4e9c8", bg: "#f4e9c8", stamp: "#a3324a" },
  paperNight: { fg: "#86c6a4", ink: "#eee9dc", acc: "#d98b7e", gld: "#e0b872", sft: "#1c221f", rl: "#29312d", slp: "#151a18", bg: "#151a18", stamp: "#e39aa6" },
  badgeDay: { t: "#0f4f44", tb: "#c8b77e", fg: "#f4e9c8", ink: "#dbe9e1", acc: "#e88b7a", gld: "#d8c68a", sft: "#186355", rl: "#3a7d6f", slp: "#0f4f44" },
  badgeNight: { t: "#151a18", tb: "#c9b77c", fg: "#86c6a4", ink: "#eee9dc", acc: "#d98b7e", gld: "#c9b77c", sft: "#212925", rl: "#333d38", slp: "#151a18" },
};

const fullShapes = (p) => `
  <rect x="14" y="10" width="34" height="17" rx="3" fill="${p.fg}" stroke="${p.ink}" stroke-width="2.1"/>
  <rect x="17" y="13" width="28" height="11" rx="1.5" fill="none" stroke="${p.slp}" stroke-width="1.2" opacity="0.65"/>
  <circle cx="31" cy="18.5" r="4" fill="${p.gld}"/>
  <rect x="10" y="21" width="42" height="31" rx="4" fill="${p.sft}" stroke="${p.ink}" stroke-width="2.2"/>
  <line x1="14" y1="26" x2="48" y2="26" stroke="${p.acc}" stroke-width="1.8" stroke-dasharray="4 2.5" stroke-linecap="round"/>
  <line x1="15" y1="34" x2="34" y2="34" stroke="${p.rl}" stroke-width="1.8" stroke-linecap="round"/>
  <line x1="15" y1="41" x2="34" y2="41" stroke="${p.rl}" stroke-width="1.8" stroke-linecap="round"/>
  <rect x="39" y="31" width="16" height="11" rx="3" fill="${p.gld}" stroke="${p.ink}" stroke-width="2"/>
  <circle cx="45.5" cy="36.5" r="2.2" fill="${p.ink}"/>`;

const microShapes = (p) => `
  <rect x="7" y="5" width="17" height="10" rx="1.8" fill="${p.fg}" stroke="${p.ink}" stroke-width="1.4"/>
  <rect x="5" y="11.5" width="21" height="15" rx="2.5" fill="${p.sft}" stroke="${p.ink}" stroke-width="1.7"/>
  <line x1="7.5" y1="14.8" x2="21.5" y2="14.8" stroke="${p.acc}" stroke-width="1.8" stroke-linecap="round"/>
  <rect x="19" y="16.5" width="8.5" height="6" rx="2" fill="${p.gld}" stroke="${p.ink}" stroke-width="1.2"/>`;

const badgeSvg = (p, { micro = false, scale = 1, rx = 14, border = true } = {}) => {
  if (micro) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7" fill="${p.t}" stroke="${p.tb}" stroke-width="1.5"/>
      ${microShapes(p)}
    </svg>`;
  }
  const inner = `<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${fullShapes(p)}</g>`;
  const bg = border
    ? `<rect x="1.5" y="1.5" width="61" height="61" rx="${rx}" fill="${p.t}" stroke="${p.tb}" stroke-width="2.2"/>`
    : `<rect width="64" height="64" rx="${rx}" fill="${p.t}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${bg}${inner}</svg>`;
};

const transparentSvg = (p) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${fullShapes(p)}</svg>`;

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
};

const ogSvg = (theme, fontCss) => {
  const isDark = theme === "dark";
  const p = isDark ? PALETTES.paperNight : PALETTES.paperDay;
  const badge = isDark ? PALETTES.badgeNight : PALETTES.badgeDay;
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
    <g transform="translate(105 185) scale(4.0625)">
      <rect x="1.5" y="1.5" width="61" height="61" rx="14" fill="${badge.t}" stroke="${badge.tb}" stroke-width="2.2"/>
      ${fullShapes(badge)}
    </g>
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

// 1. Dynamic Light/Dark SVGs (Single Source of Truth)
writeFileSync(
  join(appDir, "icon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <style>
    :root {
      --t: ${PALETTES.badgeDay.t}; --tb: ${PALETTES.badgeDay.tb}; --fg: ${PALETTES.badgeDay.fg};
      --ink: ${PALETTES.badgeDay.ink}; --acc: ${PALETTES.badgeDay.acc}; --gld: ${PALETTES.badgeDay.gld}; --sft: ${PALETTES.badgeDay.sft};
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --t: ${PALETTES.badgeNight.t}; --tb: ${PALETTES.badgeNight.tb}; --fg: ${PALETTES.badgeNight.fg};
        --ink: ${PALETTES.badgeNight.ink}; --acc: ${PALETTES.badgeNight.acc}; --gld: ${PALETTES.badgeNight.gld}; --sft: ${PALETTES.badgeNight.sft};
      }
    }
  </style>
  <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7" fill="var(--t)" stroke="var(--tb)" stroke-width="1.5"/>
  ${microShapes({ fg: "var(--fg)", ink: "var(--ink)", acc: "var(--acc)", gld: "var(--gld)", sft: "var(--sft)" }).trim()}
</svg>\n`,
);

writeFileSync(
  join(pub, "brand", "mark.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <style>
    :root {
      --fg: ${PALETTES.paperDay.fg}; --ink: ${PALETTES.paperDay.ink}; --acc: ${PALETTES.paperDay.acc};
      --gld: ${PALETTES.paperDay.gld}; --sft: ${PALETTES.paperDay.sft}; --rl: ${PALETTES.paperDay.rl}; --slp: ${PALETTES.paperDay.slp};
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --fg: ${PALETTES.paperNight.fg}; --ink: ${PALETTES.paperNight.ink}; --acc: ${PALETTES.paperNight.acc};
        --gld: ${PALETTES.paperNight.gld}; --sft: ${PALETTES.paperNight.sft}; --rl: ${PALETTES.paperNight.rl}; --slp: ${PALETTES.paperNight.slp};
      }
    }
  </style>
  ${fullShapes({ fg: "var(--fg)", ink: "var(--ink)", acc: "var(--acc)", gld: "var(--gld)", sft: "var(--sft)", rl: "var(--rl)", slp: "var(--slp)" }).trim()}
</svg>\n`,
);

// 2. PWA & Apple Touch Icons + 32px Favicon Fallback
await png(badgeSvg(PALETTES.badgeDay, { scale: 0.9, rx: 14, border: true }), 192, join(pub, "icons/icon-192.png"));
await png(badgeSvg(PALETTES.badgeDay, { scale: 0.9, rx: 14, border: true }), 512, join(pub, "icons/icon-512.png"));
await png(badgeSvg(PALETTES.badgeDay, { scale: 0.72, rx: 0, border: false }), 512, join(pub, "icons/maskable-512.png"));
await png(badgeSvg(PALETTES.badgeDay, { scale: 0.84, rx: 0, border: false }), 180, join(pub, "icons/apple-touch-icon.png"));

const fav32Buf = await sharp(Buffer.from(badgeSvg(PALETTES.badgeDay, { micro: true })), { density: 288 })
  .resize(32, 32)
  .png()
  .toBuffer();
writeFileSync(join(appDir, "favicon.ico"), wrapPngAsIco(fav32Buf, 32));

// 3. HD Transparent Emblems (2048x2048 Day & Night)
await png(transparentSvg(PALETTES.paperDay), 2048, join(pub, "brand/mark-day-2048.png"), 2304);
await png(transparentSvg(PALETTES.paperNight), 2048, join(pub, "brand/mark-night-2048.png"), 2304);

// 4. Open Graph Cards (1200x630 standard + 2400x1260 Retina Day & Night)
const fontCss = await loadFontsCss();
await sharp(Buffer.from(ogSvg("light", fontCss)), { density: 72 }).png().toFile(join(pub, "og.png"));
await sharp(Buffer.from(ogSvg("light", fontCss)), { density: 144 }).resize(2400, 1260).png().toFile(join(pub, "brand/og-day-2400.png"));
await sharp(Buffer.from(ogSvg("dark", fontCss)), { density: 144 }).resize(2400, 1260).png().toFile(join(pub, "brand/og-night-2400.png"));

console.log("All Daftar Folio & Note icons, favicon.ico, HD marks, and OG images written");
