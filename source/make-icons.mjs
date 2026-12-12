import sharp from 'sharp';
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url));
const out = (n) => new URL('../public/icons/' + n, import.meta.url).pathname;
await sharp(svg, { density: 384 }).resize(192, 192).png().toFile(out('icon-192.png'));
await sharp(svg, { density: 384 }).resize(512, 512).png().toFile(out('icon-512.png'));
await sharp(svg, { density: 384 }).resize(180, 180).flatten({ background: '#0b1220' }).png().toFile(out('apple-touch-icon.png'));
await sharp(svg, { density: 384 }).resize(32, 32).png().toFile(out('favicon-32.png'));
// maskable: full-bleed background with the mark inside the 80% safe zone
const inner = await sharp(svg, { density: 384 }).resize(384, 384).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#0b1220' } }).composite([{ input: inner, top: 64, left: 64 }]).png().toFile(out('icon-maskable-512.png'));
console.log('icons ok');
