// Cuts an object out of a photograph taken on a plain ground (a museum's grey, a white table). Pure arithmetic on pixels:
// no model to download. The `remove-background` of HyperFrames only knows people; this one only knows plain grounds.

/** sRGB bytes → three planes of Oklab, lightness 0..100 and the two colour axes on the same scale. */
function lab(rgba, n) {
  const lin = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const L = new Float32Array(n), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = lin[rgba[i * 4]], g = lin[rgba[i * 4 + 1]], u = lin[rgba[i * 4 + 2]];
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * u), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * u), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * u);
    L[i] = 100 * (0.2105 * l + 0.7936 * m - 0.0041 * s); a[i] = 100 * (1.978 * l - 2.4286 * m + 0.4506 * s); b[i] = 100 * (0.026 * l + 0.7828 * m - 0.8088 * s);
  }
  return [L, a, b];
}

/** Least squares: the coefficients of a surface of degree 2 through the points where `keep` holds. A lamp makes a ground brighter on one side. */
function surface(plane, w, h, keep) {
  const N = 6, A = Array.from({ length: N }, () => new Float64Array(N + 1)), step = Math.max(1, Math.round(Math.sqrt((w * h) / 60000)));
  const basis = (x, y) => { const u = (2 * x) / w - 1, v = (2 * y) / h - 1; return [1, u, v, u * u, u * v, v * v]; };
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = y * w + x; if (!keep(i, x, y)) continue;
    const f = basis(x, y); for (let r = 0; r < N; r++) { for (let c = 0; c < N; c++) A[r][c] += f[r] * f[c]; A[r][N] += f[r] * plane[i]; }
  }
  for (let r = 0; r < N; r++) A[r][r] += 1e-3; // a ground seen on one side only stays flat on the other
  for (let p = 0; p < N; p++) {
    let best = p; for (let r = p + 1; r < N; r++) if (Math.abs(A[r][p]) > Math.abs(A[best][p])) best = r;
    [A[p], A[best]] = [A[best], A[p]];
    for (let r = 0; r < N; r++) if (r !== p) { const k = A[r][p] / A[p][p]; for (let c = p; c <= N; c++) A[r][c] -= k * A[p][c]; }
  }
  const k = A.map((row, i) => row[N] / row[i]);
  return (x, y) => { const f = basis(x, y); let v = 0; for (let i = 0; i < N; i++) v += k[i] * f[i]; return v; };
}

const share = (v, q) => v.sort((a, b) => a - b)[Math.floor((v.length - 1) * q)];

/** The ground as the rim of the picture tells it: a smooth surface, fitted once on all of it, then again without what stands out (an object that touches
 *  the edge). → { off(i, x, y): how far a pixel is from it, at: the three surfaces, rough: what is left over on the rim }. */
function ground(P, w, h) {
  const rim = Math.max(3, Math.round(Math.min(w, h) * 0.04)), onRim = (x, y) => x < rim || y < rim || x >= w - rim || y >= h - rim;
  let at = P.map((p) => surface(p, w, h, (_, x, y) => onRim(x, y)));
  const off = (i, x, y) => Math.hypot(P[0][i] - at[0](x, y), P[1][i] - at[1](x, y), P[2][i] - at[2](x, y));
  const left = () => { const v = []; for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (onRim(x, y)) v.push(off(y * w + x, x, y)); return v; };
  const again = (keep) => { const was = at; at = P.map((p) => surface(p, w, h, (i, x, y) => keep(x, y) && Math.hypot(P[0][i] - was[0](x, y), P[1][i] - was[1](x, y), P[2][i] - was[2](x, y)) < near)); };
  let near = 0; for (let k = 0; k < 3; k++) { near = Math.max(3, 2 * share(left(), 0.5)); again(onRim); }
  const rough = share(left(), 0.85);
  for (near of [12, 8]) again(() => true); // now with the middle of the picture, where the surface had only been guessed
  return { at, off, rough };
}

/** How far the rim of a picture is from a plain ground, lit evenly or not: under 4 it can be cut out, over 9 it is a scene. */
export const busy = (rgba, w, h) => ground(lab(rgba, w * h), w, h).rough;

/**
 * silhouette(rgba, w, h, { reach, shade, vivid, holes, around }) → alpha, one byte per pixel.
 * The ground is a smooth surface fitted on the rim. It is then flooded from the edges of the picture: a pixel belongs to it when it has its colour (within
 * `reach`), or when it is a shadow of it: the same hue, darker by up to `shade`, without an edge. `holes`: what is enclosed and has its colour goes too.
 * `vivid`: for a thing of a strong colour, which tints the shadow at its foot: around it, all that is less colourful than that (0 grey, 25 a pure red) goes.
 * `around`: [[x, y], …], an outline drawn by hand. What is outside goes; inside, the ground still does, unless `reach` is 0.
 */
export function silhouette(rgba, w, h, { reach = 5, shade = 34, vivid = 0, holes = true, around } = {}) {
  const n = w * h, P = lab(rgba, n), { at: fit, off } = ground(P, w, h);
  // A shadow has no edge: around each of its pixels the lightness hardly changes. The side of a steel blade on a white table does.
  const calm = (x, y) => { let lo = 1e3, hi = -1e3; for (let q = Math.max(0, y - 2); q <= Math.min(h - 1, y + 2); q++) for (let p = Math.max(0, x - 2); p <= Math.min(w - 1, x + 2); p++) { const v = P[0][q * w + p]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo < 5; };
  const same = new Uint8Array(n), shadow = new Uint8Array(n); // has the colour of the ground; could be a shadow on it
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, dark = fit[0](x, y) - P[0][i], hue = Math.hypot(P[1][i] - fit[1](x, y), P[2][i] - fit[2](x, y));
    if (off(i, x, y) < reach) same[i] = 1; else if (Math.hypot(P[1][i], P[2][i]) < vivid || (dark > 0 && dark < shade && hue < reach * 0.7 && calm(x, y))) shadow[i] = 1;
  }
  // The flood only goes where it has room: it does not leak into a silver thing through a gap of its outline. What is narrow is won back by `creep`.
  const r = Math.max(1, Math.round(Math.max(w, h) / 700)), sums = new Int32Array((w + 1) * (h + 1)), wide = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += same[y * w + x] || shadow[y * w + x]; sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.max(0, x - r), b = Math.min(w, x + r + 1), c = Math.max(0, y - r) * (w + 1), d = Math.min(h, y + r + 1) * (w + 1);
    wide[y * w + x] = sums[d + b] - sums[d + a] - sums[c + b] + sums[c + a] === (b - a) * ((d - c) / (w + 1)) ? 1 : 0;
  }
  const out = new Uint8Array(n), stack = new Int32Array(n), sides = (i) => { const x = i % w; return [x > 0 ? i - 1 : i, x < w - 1 ? i + 1 : i, i >= w ? i - w : i, i < n - w ? i + w : i]; };
  let top = 0;
  const take = (i) => { if (!out[i]) { out[i] = 1; stack[top++] = i; } };
  const spread = () => { while (top) for (const j of sides(stack[--top])) if (wide[j]) take(j); };
  const creep = () => { let front = []; for (let i = 0; i < n; i++) if (out[i]) front.push(i); for (let k = 0; k < 2 * r; k++) { const next = []; for (const i of front) for (const j of sides(i)) if (!out[j] && (same[j] || shadow[j])) { out[j] = 1; next.push(j); } front = next; } };
  for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (wide[i]) take(i);
  for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (wide[i]) take(i);
  if (around) for (let y = 0; y < h; y++) {
    const hits = around.flatMap(([x0, y0], k) => { const [x1, y1] = around[(k + 1) % around.length]; return y0 <= y !== y1 <= y ? [x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)] : []; });
    for (let x = 0; x < w; x++) if (hits.filter((s) => s > x).length % 2 === 0) take(y * w + x);
  }
  spread();

  /* Islands of one value, 4-connected: → [first pixel, area] of each, and what to do with the small ones. */
  const islands = (value, each) => {
    const seen = new Uint8Array(n);
    for (let s = 0; s < n; s++) if (!seen[s] && out[s] === value) {
      let t = 0, k = 0; const list = [s]; seen[s] = 1;
      while (k < list.length) { const i = list[k++]; t++; for (const j of sides(i)) if (!seen[j] && out[j] === value) { seen[j] = 1; list.push(j); } }
      each(list, t);
    }
  };
  if (holes) islands(0, (list) => { // inside the object: patches of the exact colour of the ground, large enough to be a hole and not a highlight
    const left = new Set(list.filter((i) => same[i]));
    for (const s of left) {
      const patch = [s]; left.delete(s);
      for (let k = 0; k < patch.length; k++) for (const j of sides(patch[k])) if (left.delete(j)) patch.push(j);
      if (patch.length > n * 0.0008) { patch.forEach(take); spread(); }
    }
  });
  creep();
  const atEdge = (list) => list.some((i) => i < w || i >= n - w || i % w === 0 || i % w === w - 1); // a corner darker than the rest, a scale bar
  let largest = 0, inside = 0; islands(0, (list, t) => { largest = Math.max(largest, t); if (!atEdge(list)) inside = Math.max(inside, t); });
  islands(0, (list, t) => { if (t < largest * 0.02 || (inside > n * 0.02 && atEdge(list))) list.forEach((i) => { out[i] = 1; }); });
  islands(1, (list, t) => { if (t < n * 0.0002) list.forEach((i) => { out[i] = 0; }); });       // pinholes

  // One pixel in, then a soft edge two pixels wide: nothing of the ground is left around the object.
  const alpha = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const p = x + dx, q = y + dy; sum += p < 0 || q < 0 || p >= w || q >= h ? 1 - out[y * w + x] : 1 - out[q * w + p]; }
    alpha[y * w + x] = Math.max(0, Math.min(255, Math.round(((sum - 4.5) / 4) * 255)));
  }
  return alpha;
}
