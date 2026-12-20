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

// Foreslå hjørner for kvitteringen. Virker best når kvitteringen ligger på et mørkere underlag.
// Finner den ikke noe fornuftig, foreslås hele bildet med litt marg.
export function findReceipt(gray, w, h) {
  const fallback = defaultCorners(w, h);
  const t = otsu(gray);
  const comp = largestBright(gray, w, h, t);
  if (comp.length < w * h * 0.05) return { corners: fallback, found: false };
  // Hjørnene er punktene lengst ut i hver diagonal retning.
  let tl, tr, br, bl, sMin = Infinity, sMax = -Infinity, dMin = Infinity, dMax = -Infinity;
  for (const p of comp) {
    const x = p % w, y = (p - x) / w, s = x + y, d = x - y;
    if (s < sMin) { sMin = s; tl = { x, y }; }
    if (s > sMax) { sMax = s; br = { x: x + 1, y: y + 1 }; }
    if (d > dMax) { dMax = d; tr = { x: x + 1, y }; }
    if (d < dMin) { dMin = d; bl = { x, y: y + 1 }; }
  }
  const corners = [tl, tr, br, bl];
  const area = quadArea(corners);
  // Papiret dekker nesten hele bildet (lyst bord) eller er en tynn strek: bruk hele bildet.
  if (area > w * h * 0.97 || area < w * h * 0.05) return { corners: fallback, found: false };
  return { corners, found: true };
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
