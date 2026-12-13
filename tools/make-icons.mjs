// Génère les icônes PNG de l'app (sans dépendance) : node tools/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'icons');
mkdirSync(outDir, { recursive: true });

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = buf => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const C1 = [255, 122, 89], C2 = [255, 179, 107]; // dégradé corail → abricot
const BG = [14, 16, 20];

// Icône : fond sombre arrondi + anneau de progression dégradé (comme dans l'app)
function draw(size, { maskable }) {
  const SS = 4;
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2, cy = size / 2;
  const radius = maskable ? 0 : size * 0.22;          // coins arrondis (icône "any")
  const ringR = size * (maskable ? 0.25 : 0.3);
  const ringW = size * (maskable ? 0.085 : 0.1);
  const startA = -Math.PI / 2, sweep = Math.PI * 2 * 0.78;
  const endA = startA + sweep;
  const capS = [cx + ringR * Math.cos(startA), cy + ringR * Math.sin(startA)];
  const capE = [cx + ringR * Math.cos(endA), cy + ringR * Math.sin(endA)];
  const inRoundRect = (x, y) => {
    if (!radius) return true;
    const rx = Math.max(radius - x, 0, x - (size - radius));
    const ry = Math.max(radius - y, 0, y - (size - radius));
    return rx * rx + ry * ry <= radius * radius;
  };
  const inRing = (x, y) => {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    let a = Math.atan2(dy, dx);
    if (a < startA) a += Math.PI * 2;
    if (Math.abs(d - ringR) <= ringW / 2 && a >= startA && a <= endA) return a;
    if (Math.hypot(x - capS[0], y - capS[1]) <= ringW / 2) return startA;
    if (Math.hypot(x - capE[0], y - capE[1]) <= ringW / 2) return endA;
    return null;
  };
  const inTrack = (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - ringR) <= ringW / 2;
  const inDot = (x, y) => Math.hypot(x - cx, y - cy) <= size * (maskable ? 0.06 : 0.07);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = px + (sx + 0.5) / SS, y = py + (sy + 0.5) / SS;
        if (!inRoundRect(x, y)) continue;
        let col = BG;
        if (inTrack(x, y)) col = [40, 45, 56];
        const ang = inRing(x, y);
        if (ang !== null) {
          const t = (ang - startA) / sweep;
          col = [lerp(C1[0], C2[0], t), lerp(C1[1], C2[1], t), lerp(C1[2], C2[2], t)];
        } else if (inDot(x, y)) col = [242, 244, 248];
        r += col[0]; g += col[1]; b += col[2]; a += 255;
      }
      const n = SS * SS, i = (py * size + px) * 4;
      if (a) { buf[i] = r / (a / 255); buf[i + 1] = g / (a / 255); buf[i + 2] = b / (a / 255); }
      buf[i + 3] = a / n;
    }
  }
  return png(size, buf);
}

writeFileSync(join(outDir, 'icon-192.png'), draw(192, { maskable: false }));
writeFileSync(join(outDir, 'icon-512.png'), draw(512, { maskable: false }));
writeFileSync(join(outDir, 'icon-maskable-512.png'), draw(512, { maskable: true }));
console.log('Icônes générées dans', outDir);
