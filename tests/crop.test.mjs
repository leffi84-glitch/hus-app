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


// Ujevnt lys på lin-duk (fargene er målt fra et ekte bilde, grovt rutenett 6 × 8):
// duken øverst er lysere enn papiret nederst, som ligger i skygge. Papiret er likevel mindre farget.
{
  const BG = [
    [[163, 138, 118], [184, 161, 140], [204, 181, 159], [194, 173, 152], [198, 173, 150], [190, 166, 144]],
    [[175, 150, 128], [177, 151, 130], [185, 158, 136], [189, 161, 139], [193, 165, 143], [186, 161, 140]],
    [[173, 147, 126], [169, 144, 123], [174, 149, 128], [178, 152, 131], [183, 156, 135], [179, 153, 133]],
    [[169, 143, 121], [161, 136, 115], [165, 140, 119], [169, 144, 123], [173, 148, 128], [173, 146, 127]],
    [[163, 138, 116], [157, 132, 111], [159, 134, 113], [160, 134, 115], [162, 136, 117], [162, 136, 118]],
    [[153, 128, 108], [147, 123, 103], [150, 125, 106], [152, 127, 109], [155, 130, 111], [155, 130, 112]],
    [[145, 122, 103], [141, 118, 100], [144, 120, 102], [147, 124, 106], [147, 123, 105], [146, 122, 105]],
    [[131, 110, 93], [124, 104, 88], [129, 108, 93], [123, 103, 88], [139, 117, 99], [142, 119, 102]],
  ];
  const PAPER = [[214, 196, 179], [212, 193, 177], [207, 188, 171], [210, 189, 172], [189, 170, 153], [186, 167, 150], [179, 160, 144], [178, 160, 144]];
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const at = (G, x, y) => { // bilineær i rutenettet
    const gx = Math.min(G[0].length - 1.001, Math.max(0, x / W * G[0].length - 0.5)), gy = Math.min(G.length - 1.001, Math.max(0, y / H * G.length - 0.5));
    const i = Math.floor(gx), j = Math.floor(gy);
    return lerp(lerp(G[j][i], G[j][i + 1], gx - i), lerp(G[j + 1][i], G[j + 1][i + 1], gx - i), gy - j);
  };
  const img = new Uint8ClampedArray(W * H * 4);
  const q = [{ x: 86, y: 34 }, { x: 206, y: 33 }, { x: 188, y: 365 }, { x: 69, y: 343 }];
  const ins = (x, y) => { let sign = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); } } return true; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, n = ((x * 31 + y * 17) % 17) - 8;
    const c = ins(x + 0.5, y + 0.5) ? at(PAPER.map((r) => [r, r]), x, y) : at(BG, x, y).map((v) => v + n);
    img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; img[o + 3] = 255;
  }
  for (let k = 0; k < 12; k++) for (let x = 100; x < 175; x++) for (let y = 70 + k * 22; y < 74 + k * 22; y++) { const o = (y * W + x) * 4; img[o] = img[o + 1] = img[o + 2] = 50; }
  const r = findReceipt(img, W, H);
  assert(r.found && r.corners.every((c, i) => Math.hypot(c.x - q[i].x, c.y - q[i].y) < 6), 'kvittering på lin-duk med ujevnt lys ' + JSON.stringify(r.corners));
}
