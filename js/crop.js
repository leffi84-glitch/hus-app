// Beskjæring av kvitteringsbilder: finner papiret i bildet og retter det opp.
// Ren logikk på pikseldata (ingen DOM og ingen bibliotek), så den kan testes med node.
// Alt skjer på telefonen; ingen AI og ingen kostnad per bilde.
//
// Hjørner er alltid i rekkefølgen [øverst venstre, øverst høyre, nederst høyre, nederst venstre],
// som { x, y } i pikslene til bildet de hører til.

// Gråtoner fra RGBA.
export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return g;
}

// Otsu: terskelen som skiller lyst (papir) fra mørkt (bord) best.
export function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}

// Største sammenhengende lyse område (papiret). Gir en liste med pikselindekser.
export function largestBright(gray, w, h, threshold) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let best = null;
  for (let s = 0; s < gray.length; s++) {
    if (seen[s] || gray[s] <= threshold) continue;
    let n = 0, top = 0;
    stack[top++] = s; seen[s] = 1;
    const comp = [];
    while (top) {
      const p = stack[--top]; comp.push(p); n++;
      const x = p % w, y = (p - x) / w;
      if (x > 0 && !seen[p - 1] && gray[p - 1] > threshold) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && gray[p + 1] > threshold) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && gray[p - w] > threshold) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !seen[p + w] && gray[p + w] > threshold) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    if (!best || comp.length > best.length) best = comp;
  }
  return best || [];
}

// «Papirhet»: lyst og lite farget. Kvitteringspapir er nesten hvitt, mens bord, tekstil og tre
// har farge (f.eks. beige lin) eller er mørke. Gir én verdi per piksel (0–255).
// k = hvor hardt farge straffes. Høy k skiller papir i skygge fra lys, beige duk; lav k passer for grå underlag.
export function paperness(rgba, w, h, k = 1) {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    out[i] = Math.max(0, Math.round(mn - k * (mx - mn)));
  }
  return out;
}

// Foreslå hjørner for kvitteringen ut fra et lite RGBA-bilde (ca. 400 px).
// Prøver mange terskler: for hver finnes det største papirområdet, dets omsluttende form (konveks innhylling)
// og den største firkanten inni den. Vi velger terskelen der området er mest firkantet, ikke lekker ut til
// bildekantene, og der svaret er stabilt (nesten likt ved naboterskelen). Dette gjøres for tre fargestraffer
// (k = 1, 2, 3), og den beste av dem brukes. Finner den ingenting, foreslås hele bildet.
export function findReceipt(rgba, w, h) {
  let best = null;
  for (const k of [1, 2, 3]) { const r = findK(rgba, w, h, k); if (r && (!best || r.score > best.score)) best = r; }
  const area = best ? quadArea(best.corners) : 0;
  if (!best || best.score < 0.05 || area < w * h * 0.04 || area > w * h * 0.97) return { corners: defaultCorners(w, h), found: false };
  return { corners: best.corners, found: true };
}
// Beste forslag for én fargestraff k: { score, corners } eller null.
function findK(rgba, w, h, k) {
  const g = paperness(rgba, w, h, k);
  const t0 = otsu(g);
  const cand = [];
  for (let t = Math.max(10, t0 - 40); t < 245; t += 5) {
    const comp = largestBright(g, w, h, t);
    if (comp.length < w * h * 0.03) break;
    const touched = new Set();
    const rows = new Map();
    for (const p of comp) {
      const x = p % w, y = (p - x) / w;
      if (x === 0) touched.add('v'); if (x === w - 1) touched.add('h'); if (y === 0) touched.add('o'); if (y === h - 1) touched.add('n');
      const r = rows.get(y);
      if (!r) rows.set(y, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; }
    }
    // Rører området tre eller fire bildekanter, har det lekket ut i underlaget. (En lang kvittering i deler rører to.)
    if (touched.size >= 3) continue;
    const hull = rowHull(rows);
    const hullArea = polygonArea(hull);
    const q = maxQuad(hull);
    if (!q) continue;
    let filled = 0;
    for (const [a, b] of rows.values()) filled += b - a + 1; // tekst er hull i papiret; fyll radene
    const solidity = filled / hullArea, rect = quadArea(q) / hullArea;
    const score = (solidity * rect) ** 3 * Math.sqrt(comp.length / (w * h)) * (touched.size ? 0.9 : 1);
    cand.push({ score, corners: orderCorners(q) });
  }
  let best = null;
  const shift = (a, b) => Math.max(...a.corners.map((p, i) => Math.hypot(p.x - b.corners[i].x, p.y - b.corners[i].y)));
  for (let i = 0; i < cand.length; i++) {
    const nb = [cand[i - 1], cand[i + 1]].filter(Boolean);
    const moved = nb.length ? Math.min(...nb.map((n) => shift(cand[i], n))) : Math.max(w, h) * 0.05;
    const score = cand[i].score * Math.exp(-moved / (Math.max(w, h) * 0.03));
    if (!best || score > best.score) best = { score, corners: cand[i].corners };
  }
  return best;
}

// Konveks innhylling av et område gitt som [min x, maks x] per rad.
function rowHull(rows) {
  const pts = [];
  for (const [y, [a, b]] of rows) pts.push({ x: a, y }, { x: b + 1, y }, { x: a, y: y + 1 }, { x: b + 1, y: y + 1 });
  pts.sort((p, q) => p.x - q.x || p.y - q.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function polygonArea(P) {
  let a = 0;
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}
// Største firkant med hjørner på innhyllingen (maks 48 punkter, så det går raskt).
function maxQuad(H) {
  if (H.length < 4) return null;
  let P = H;
  if (H.length > 48) { P = []; for (let i = 0; i < 48; i++) P.push(H[Math.floor(i * H.length / 48)]); }
  const m = P.length;
  let best = null, ba = -1;
  for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) for (let c = b + 1; c < m; c++) for (let d = c + 1; d < m; d++) {
    const q = [P[a], P[b], P[c], P[d]], ar = quadArea(q);
    if (ar > ba) { ba = ar; best = q; }
  }
  return best;
}
// Rekkefølge: øverst venstre, øverst høyre, nederst høyre, nederst venstre.
function orderCorners(q) {
  const s = [...q].sort((a, b) => (a.x + a.y) - (b.x + b.y));
  const tl = s[0], br = s[3], rest = [s[1], s[2]];
  const tr = rest[0].x - rest[0].y > rest[1].x - rest[1].y ? rest[0] : rest[1];
  return [tl, tr, br, rest[0] === tr ? rest[1] : rest[0]];
}

export const defaultCorners = (w, h) => {
  const mx = Math.round(w * 0.03), my = Math.round(h * 0.03);
  return [{ x: mx, y: my }, { x: w - mx, y: my }, { x: w - mx, y: h - my }, { x: mx, y: h - my }];
};

export function quadArea(c) {
  let a = 0;
  for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Størrelsen på det opprettede bildet: lengste av motstående kanter, begrenset til max px på lengste side.
export function outputSize(c, max = 2000) {
  let w = Math.max(dist(c[0], c[1]), dist(c[3], c[2]));
  let h = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

// Perspektivmatrise som tar et punkt i det opprettede bildet (dw × dh) til et punkt i originalen (innenfor hjørnene).
export function homography(c, dw, dh) {
  const src = [[0, 0], [dw, 0], [dw, dh], [0, dh]];
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], { x: u, y: v } = c[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const m = solve(A, b);
  return [...m, 1];
}

// Gauss-eliminasjon for et lite ligningssett.
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// Lag det opprettede bildet (RGBA) fra originalen med bilineær sampling.
export function warp(src, sw, sh, corners, dw, dh) {
  const H = homography(corners, dw, dh);
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const px = x + 0.5, py = y + 0.5;
      const z = H[6] * px + H[7] * py + H[8];
      const u = Math.min(sw - 1.001, Math.max(0, (H[0] * px + H[1] * py + H[2]) / z - 0.5));
      const v = Math.min(sh - 1.001, Math.max(0, (H[3] * px + H[4] * py + H[5]) / z - 0.5));
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * dw + x) * 4;
      for (let k = 0; k < 3; k++) {
        out[o + k] = (src[i00 + k] * (1 - fx) + src[i10 + k] * fx) * (1 - fy) + (src[i01 + k] * (1 - fx) + src[i11 + k] * fx) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

// Skaler hjørner mellom to bildestørrelser (fra det lille analysebildet til originalen).
export const scaleCorners = (c, k) => c.map((p) => ({ x: p.x * k, y: p.y * k }));

