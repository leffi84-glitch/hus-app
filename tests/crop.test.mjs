import { toGray, otsu, findReceipt, outputSize, warp, homography, quadArea } from '../js/crop.js';
const assert = (c, m) => { if (!c) { console.error('FEIL:', m); process.exitCode = 1; } else console.log('ok', m); };

// Syntetisk bilde: mørkt bord med en lys, litt rotert kvittering.
const W = 300, H = 400;
const rgba = new Uint8ClampedArray(W * H * 4);
const quad = [{ x: 90, y: 40 }, { x: 210, y: 60 }, { x: 190, y: 360 }, { x: 70, y: 340 }];
const inside = (x, y) => { // punkt i konveks firkant
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return true;
};
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const o = (y * W + x) * 4, noise = (x * 7 + y * 13) % 20;
  const v = inside(x + 0.5, y + 0.5) ? 225 + noise / 2 : 60 + noise;
  rgba[o] = rgba[o + 1] = rgba[o + 2] = v; rgba[o + 3] = 255;
}
// Svart tekstlinje på kvitteringen skal ikke forstyrre.
for (let x = 110; x < 170; x++) for (let y = 150; y < 154; y++) { const o = (y * W + x) * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = 10; }

const gray = toGray(rgba, W, H);
const t = otsu(gray);
assert(t >= 79 && t < 220, `otsu-terskel mellom bord og papir (${t})`);
const { corners, found } = findReceipt(rgba, W, H);
const near = corners.every((c, i) => Math.hypot(c.x - quad[i].x, c.y - quad[i].y) < 5);
assert(found && near, 'fant de fire hjørnene ' + JSON.stringify(corners));

const flat = new Uint8ClampedArray(W * H * 4).fill(200);
const fb = findReceipt(flat, W, H);
assert(!fb.found && quadArea(fb.corners) > W * H * 0.8, 'ensfarget bilde gir hele bildet som forslag');

const size = outputSize(quad, 2000);
assert(Math.abs(size.w - 122) <= 2 && Math.abs(size.h - 302) <= 2, `størrelse ${size.w}×${size.h}`);
assert(outputSize([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 4000 }, { x: 0, y: 4000 }], 2000).h === 2000, 'begrenset til 2000 px');

const Hm = homography(quad, 100, 200);
const map = (x, y) => { const z = Hm[6] * x + Hm[7] * y + Hm[8]; return [(Hm[0] * x + Hm[1] * y + Hm[2]) / z, (Hm[3] * x + Hm[4] * y + Hm[5]) / z]; };
const [u, v] = map(100, 200);
assert(Math.abs(u - 190) < 1e-6 && Math.abs(v - 360) < 1e-6, 'homografi treffer hjørnet nederst til høyre');

const out = warp(rgba, W, H, corners, size.w, size.h);
let bright = 0;
for (let i = 0; i < out.length; i += 4) if (out[i] > 150) bright++;
assert(bright / (size.w * size.h) > 0.95, `opprettet bilde er nesten bare papir (${Math.round(100 * bright / (size.w * size.h))} %)`);

// Lys, beige og mønstret duk (som lin) med en nesten hvit kvittering: fargen skiller dem, ikke lysstyrken.
const lin = new Uint8ClampedArray(W * H * 4);
const quad2 = [{ x: 80, y: 30 }, { x: 205, y: 35 }, { x: 195, y: 370 }, { x: 75, y: 352 }];
const inside2 = (x, y) => { let sign = 0; for (let i = 0; i < 4; i++) { const a = quad2[i], b = quad2[(i + 1) % 4];
  const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); } } return true; };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const o = (y * W + x) * 4, n = ((x * 31 + y * 17) % 23) - 11;
  const [r, g, b] = inside2(x + 0.5, y + 0.5) ? [222, 203, 186] : [195 + n, 166 + n, 142 + n];
  lin[o] = r; lin[o + 1] = g; lin[o + 2] = b; lin[o + 3] = 255;
}
for (let k = 0; k < 12; k++) for (let x = 95; x < 180; x++) for (let y = 70 + k * 22; y < 74 + k * 22; y++) { const o = (y * W + x) * 4; lin[o] = lin[o + 1] = lin[o + 2] = 60; }
const lr = findReceipt(lin, W, H);
assert(lr.found && lr.corners.every((c, i) => Math.hypot(c.x - quad2[i].x, c.y - quad2[i].y) < 6), 'kvittering på lys beige duk ' + JSON.stringify(lr.corners));
