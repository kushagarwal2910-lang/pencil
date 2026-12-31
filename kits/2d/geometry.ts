/**
 * The arithmetic a drawing needs and a language model should never do.
 *
 * Paths in, exact points out: smooth curves through points, tapered limbs,
 * where a line meets an outline, what lies inside a shape, where the light
 * falls. No DOM, no dependency, so it runs the same on the server, in the
 * browser and in a test.
 */
export type P = [number, number];
export type M = [number, number, number, number, number, number];
/** One absolute path command: M and L carry a point, C three points, Z none. */
export interface Seg { c: 'M' | 'L' | 'C' | 'Z'; p: number[] }
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const n = (v: number) => String(Math.round(v * 10) / 10);
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const RAD = Math.PI / 180;

// ---- transforms ------------------------------------------------------------
export const ID: M = [1, 0, 0, 1, 0, 0];
export const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const apply = (m: M, p: P): P => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
export const shift = (x: number, y: number): M => [1, 0, 0, 1, x, y];
export const scaled = (x: number, y = x): M => [x, 0, 0, y, 0, 0];
export const turned = (deg: number, cx = 0, cy = 0): M => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return mul(shift(cx, cy), mul([c, s, -s, c, 0, 0], shift(-cx, -cy))); };
export function inverse(m: M): M {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-9;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
/** An SVG transform attribute, so a model that writes one is understood rather than misplaced. */
export function parseTransform(text: string): M {
  let m = ID;
  for (const [, name, body] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = (body!.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
    if (name === 'translate') m = mul(m, shift(v[0] ?? 0, v[1] ?? 0));
    else if (name === 'scale') m = mul(m, scaled(v[0] ?? 1, v[1] ?? v[0] ?? 1));
    else if (name === 'rotate') m = mul(m, turned(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0));
    else if (name === 'matrix' && v.length === 6) m = mul(m, v as unknown as M);
    else if (name === 'skewX') m = mul(m, [1, 0, Math.tan((v[0] ?? 0) * RAD), 1, 0, 0]);
    else if (name === 'skewY') m = mul(m, [1, Math.tan((v[0] ?? 0) * RAD), 0, 1, 0, 0]);
  }
  return m;
}
/** Every point of a path through any function. */
export const mapSegs = (segs: Seg[], f: (p: P) => P): Seg[] => segs.map((s) => { const p: number[] = []; for (let i = 0; i + 1 < s.p.length; i += 2) p.push(...f([s.p[i]!, s.p[i + 1]!])); return { c: s.c, p }; });
export const moveSegs = (segs: Seg[], m: M): Seg[] => segs.map((s) => {
  const p: number[] = [];
  for (let i = 0; i + 1 < s.p.length; i += 2) p.push(...apply(m, [s.p[i]!, s.p[i + 1]!]));
  return { c: s.c, p };
});

// ---- paths -----------------------------------------------------------------
/** An elliptical arc as cubic curves. */
function arcTo(x1: number, y1: number, rx: number, ry: number, phi: number, large: boolean, sweep: boolean, x2: number, y2: number): Seg[] {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [{ c: 'L', p: [x2, y2] }];
  const cp = Math.cos(phi * RAD), sp = Math.sin(phi * RAD), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cp * dx + sp * dy, yp = -sp * dx + cp * dy;
  const over = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (over > 1) { rx *= Math.sqrt(over); ry *= Math.sqrt(over); }
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / (den || 1e-9)));
  const cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const a0 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let da = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const m: M = mul([cp, sp, -sp, cp, cx, cy], scaled(rx, ry));
  return moveSegs(unitArc(a0, a0 + da), m).slice(1);
}
/** Part of the unit circle, from angle a to b (radians), starting with an M. */
function unitArc(a: number, b: number): Seg[] {
  const parts = Math.max(1, Math.ceil(Math.abs(b - a) / (Math.PI / 2) - 1e-6)), step = (b - a) / parts, k = 4 / 3 * Math.tan(step / 4);
  const out: Seg[] = [{ c: 'M', p: [Math.cos(a), Math.sin(a)] }];
  for (let i = 0; i < parts; i++) {
    const t = a + i * step, u = t + step;
    out.push({ c: 'C', p: [Math.cos(t) - k * Math.sin(t), Math.sin(t) + k * Math.cos(t), Math.cos(u) + k * Math.sin(u), Math.sin(u) - k * Math.cos(u), Math.cos(u), Math.sin(u)] });
  }
  return out;
}
/** An arc by clock angles: 0 is twelve o'clock, 90 three o'clock. */
export const clockArc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Seg[] => moveSegs(unitArc((from - 90) * RAD, (to - 90) * RAD), [rx, 0, 0, ry, cx, cy]);
export const ellipse = (cx: number, cy: number, rx: number, ry = rx): Seg[] => [...clockArc(cx, cy, rx, ry, 0, 360), { c: 'Z', p: [] }];
export const poly = (pts: P[], closed = true): Seg[] => [...pts.map((p, i): Seg => ({ c: i ? 'L' : 'M', p: [p[0], p[1]] })), ...(closed ? [{ c: 'Z', p: [] } as Seg] : [])];
export function rect(x: number, y: number, w: number, h: number, r = 0): Seg[] {
  r = clamp(r, 0, Math.min(w, h) / 2);
  if (!r) return poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  const k = r * 0.45, L = (a: number, b: number): Seg => ({ c: 'L', p: [a, b] }), C = (...p: number[]): Seg => ({ c: 'C', p });
  return [{ c: 'M', p: [x + r, y] }, L(x + w - r, y), C(x + w - k, y, x + w, y + k, x + w, y + r), L(x + w, y + h - r), C(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h), L(x + r, y + h), C(x + k, y + h, x, y + h - k, x, y + h - r), L(x, y + r), C(x, y + k, x + k, y, x + r, y), { c: 'Z', p: [] }];
}

/** Any path data, made absolute and reduced to M, L, C and Z. Stops quietly at the first thing it cannot read. */
export function parsePath(d: string): Seg[] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [], out: Seg[] = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, last = '';
  const more = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]!);
  const num = () => { const v = Number(tokens[i++]); return Number.isFinite(v) ? v : 0; };
  // An arc's two flags may be run together with what follows them: "a5 5 0 0110 10".
  const flag = () => { const t = tokens[i] ?? '0'; if (t.length > 1 && /^[01]/.test(t)) { tokens[i] = t.slice(1); return t[0] === '1'; } i++; return t === '1'; };
  while (i < tokens.length) {
    if (!more()) { cmd = tokens[i++]!; if (/[zZ]/.test(cmd)) { out.push({ c: 'Z', p: [] }); x = sx; y = sy; last = 'Z'; continue; } if (!more()) continue; }
    const rel = cmd === cmd.toLowerCase(), up = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (up === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; out.push({ c: 'M', p: [x, y] }); cmd = rel ? 'l' : 'L'; }
    else if (up === 'L') { x = ox + num(); y = oy + num(); out.push({ c: 'L', p: [x, y] }); }
    else if (up === 'H') { x = ox + num(); out.push({ c: 'L', p: [x, y] }); }
    else if (up === 'V') { y = oy + num(); out.push({ c: 'L', p: [x, y] }); }
    else if (up === 'C' || up === 'S') {
      let a = x, b = y;
      if (up === 'C') { a = ox + num(); b = oy + num(); } else if (/[CS]/.test(last)) { a = 2 * x - px; b = 2 * y - py; }
      const c = ox + num(), e = oy + num(), nx = ox + num(), ny = oy + num();
      out.push({ c: 'C', p: [a, b, c, e, nx, ny] }); px = c; py = e; x = nx; y = ny;
    } else if (up === 'Q' || up === 'T') {
      let a = x, b = y;
      if (up === 'Q') { a = ox + num(); b = oy + num(); } else if (/[QT]/.test(last)) { a = 2 * x - px; b = 2 * y - py; }
      const nx = ox + num(), ny = oy + num();
      out.push({ c: 'C', p: [x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, nx + (a - nx) * 2 / 3, ny + (b - ny) * 2 / 3, nx, ny] }); px = a; py = b; x = nx; y = ny;
    } else if (up === 'A') {
      const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), nx = ox + num(), ny = oy + num();
      out.push(...arcTo(x, y, rx, ry, rot, large, sweep, nx, ny)); x = nx; y = ny;
    } else break;
    last = up;
  }
  if (out.length && out[0]!.c !== 'M') out.unshift({ c: 'M', p: [0, 0] });
  return out;
}
export const writePath = (segs: Seg[]) => segs.map((s) => s.c + s.p.map(n).join(' ')).join('');

/** The path as straight runs, one list of points per sub-path. */
export function flatten(segs: Seg[], step = 10): P[][] {
  const runs: P[][] = [];
  let run: P[] = [], at: P = [0, 0];
  for (const s of segs) {
    const q = s.p;
    if (s.c === 'M') { if (run.length > 1) runs.push(run); at = [q[0]!, q[1]!]; run = [at]; }
    else if (s.c === 'L') { at = [q[0]!, q[1]!]; run.push(at); }
    else if (s.c === 'C') {
      const [a, b] = at, size = Math.hypot(q[0]! - a, q[1]! - b) + Math.hypot(q[2]! - q[0]!, q[3]! - q[1]!) + Math.hypot(q[4]! - q[2]!, q[5]! - q[3]!);
      const parts = clamp(Math.ceil(size / step), 4, 60);
      for (let i = 1; i <= parts; i++) {
        const t = i / parts, u = 1 - t, w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
        run.push([w0 * a + w1 * q[0]! + w2 * q[2]! + w3 * q[4]!, w0 * b + w1 * q[1]! + w2 * q[3]! + w3 * q[5]!]);
      }
      at = [q[4]!, q[5]!];
    } else if (run.length) { at = run[0]!; run.push([at[0], at[1]]); }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}
export function boxOf(points: P[]): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); }
  return b;
}
export const joinBoxes = (boxes: Box[]): Box => boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export function lengthOf(pts: P[]): number { let sum = 0; for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]); return sum; }
/** `count` points evenly spaced along a line, each with the direction it is heading (degrees). */
export function spaced(pts: P[], count: number, closed = false): Array<{ p: P; deg: number }> {
  const total = lengthOf(pts), out: Array<{ p: P; deg: number }> = [];
  if (pts.length < 2 || total === 0) return [...Array(count)].map(() => ({ p: pts[0] ?? [0, 0], deg: 0 }));
  let i = 1, before = 0;
  for (let k = 0; k < count; k++) {
    const want = total * (closed ? k / count : count === 1 ? 0.5 : k / (count - 1));
    let len = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    while (before + len < want - 1e-6 && i < pts.length - 1) { before += len; i++; len = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]); }
    const a = pts[i - 1]!, b = pts[i]!, t = len ? clamp((want - before) / len, 0, 1) : 0;
    out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], deg: Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD });
  }
  return out;
}
export function inside(p: P, ring: P[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
/** Where the straight line from a to b last crosses any of these outlines: the edge a line drawn out of the middle must start from. */
export function lastCrossing(a: P, b: P, rings: P[][]): P | undefined {
  let best = -1;
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const c = ring[i - 1]!, d = ring[i]!, rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
    if (t >= 0 && t <= 1 && u >= -1e-6 && u <= 1 + 1e-6 && t > best) best = t;
  }
  return best < 0 ? undefined : [a[0] + (b[0] - a[0]) * best, a[1] + (b[1] - a[1]) * best];
}

// ---- building outlines -------------------------------------------------------
/**
 * A smooth line through every point, with a sharp corner wherever one is asked
 * for. Centripetal in spirit: each handle is held to a third of its own span,
 * so uneven points never make it loop or bulge.
 */
export function smooth(pts: P[], sharp: boolean[], closed: boolean): Seg[] {
  const list = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) > 0.5), corner = sharp.filter((_, i) => !i || Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]) > 0.5);
  if (closed && list.length > 2 && Math.hypot(list[0]![0] - list[list.length - 1]![0], list[0]![1] - list[list.length - 1]![1]) < 0.5) { corner[0] = corner[0]! || corner[list.length - 1]!; list.pop(); corner.pop(); }
  const k = list.length;
  if (k < 3) return poly(list, false);
  const at = (i: number) => list[closed ? (i + k) % k : clamp(i, 0, k - 1)]!;
  const tangent = (i: number): P => {
    const a = at(i - 1), b = at(i), c = at(i + 1), d1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
    // The heading at a point leans toward its nearer neighbour.
    const x = (b[0] - a[0]) / d1 * d2 + (c[0] - b[0]) / d2 * d1, y = (b[1] - a[1]) / d1 * d2 + (c[1] - b[1]) / d2 * d1, len = Math.hypot(x, y) || 1;
    return [x / len, y / len];
  };
  const out: Seg[] = [{ c: 'M', p: [...list[0]!] }];
  for (let i = 0; i < (closed ? k : k - 1); i++) {
    const j = closed ? (i + 1) % k : i + 1, a = list[i]!, b = list[j]!, span = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.36;
    if (corner[i] && corner[j]) { out.push({ c: 'L', p: [...b] }); continue; }
    const ta = tangent(i), tb = tangent(j), one = corner[i] || (!closed && i === 0), two = corner[j] || (!closed && j === k - 1);
    const h1: P = one ? [a[0] + (b[0] - a[0]) * 0.33, a[1] + (b[1] - a[1]) * 0.33] : [a[0] + ta[0] * span, a[1] + ta[1] * span];
    const h2: P = two ? [b[0] - (b[0] - a[0]) * 0.33, b[1] - (b[1] - a[1]) * 0.33] : [b[0] - tb[0] * span, b[1] - tb[1] * span];
    out.push({ c: 'C', p: [...h1, ...h2, ...b] });
  }
  if (closed) out.push({ c: 'Z', p: [] });
  return out;
}

/**
 * Corners nobody marked but anybody would see. Four points of an upright
 * rectangle with no word about its corners are a phone or a door, not an egg;
 * three points are a triangle; and where a level edge meets an upright one the
 * corner is meant. Once a model has marked any corner itself, it is believed.
 */
export function squareCorners(pts: P[], sharp: boolean[], closed: boolean): boolean[] {
  if (sharp.some(Boolean)) return sharp;
  const list = closed && pts.length > 2 && Math.hypot(pts[0]![0] - pts.at(-1)![0], pts[0]![1] - pts.at(-1)![1]) < 0.5 ? pts.slice(0, -1) : pts, k = list.length;
  const way = (i: number) => { const a = list[(i + k) % k]!, b = list[(i + 1 + k) % k]!, dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]); return dy <= dx * 0.03 ? 'level' : dx <= dy * 0.03 ? 'upright' : ''; };
  if (closed && (k === 3 || (k === 4 && list.some((_, i) => way(i))))) return pts.map(() => true);
  return pts.map((_, i) => { const at = i % k, before = closed || at > 0 ? way(at - 1) : '', after = closed || at < k - 1 ? way(at) : ''; return Boolean(before && after && before !== after); });
}

/** A body of changing thickness along a line: an arm, a root, a river, a neck, a tail. Widths are full widths. */
/** The same width all along and only right-angled turns: a wire, a pipe, a duct. Its corners are corners. */
export const squareRun = (pts: P[], widths: number[]) => pts.length > 2 && widths.every((w) => Math.abs(w - widths[0]!) < 1)
  && pts.every((p, i) => !i || Math.abs(p[0] - pts[i - 1]![0]) < 2 !== Math.abs(p[1] - pts[i - 1]![1]) < 2)
  && pts.some((p, i) => i > 1 && Math.abs((p[0] - pts[i - 1]![0]) * (pts[i - 1]![0] - pts[i - 2]![0]) + (p[1] - pts[i - 1]![1]) * (pts[i - 1]![1] - pts[i - 2]![1])) < 40);

/** A band of one width along straight pieces, mitred at each corner given as sharp. */
export function band(pts: P[], width: number): Seg[] {
  const w = Math.max(1, width / 2), side = (sign: number): P[] => pts.map((p, i) => {
    const q = pts[i - 1] ?? p, r = pts[i + 1] ?? p, unit = (a: P, b: P): P => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const a = i ? unit(q, p) : unit(p, r), b = i < pts.length - 1 ? unit(p, r) : a, m: P = [-(a[1] + b[1]), a[0] + b[0]], l = Math.hypot(m[0], m[1]) || 1, reach = Math.min(2.4, 1 / Math.max(0.2, (-a[1] * m[0] + a[0] * m[1]) / l)) * w * sign;
    return [p[0] + m[0] / l * reach, p[1] + m[1] / l * reach];
  });
  return poly([...side(1), ...side(-1).reverse()], true);
}

export function limb(pts: P[], widths: number[]): Seg[] {
  if (squareRun(pts, widths)) return band(pts, widths[0]!);
  if (pts.length < 2) return ellipse(pts[0]?.[0] ?? 0, pts[0]?.[1] ?? 0, (widths[0] ?? 20) / 2);
  const runs = pts.map((_, i) => lengthOf(pts.slice(0, i + 1))), total = runs[runs.length - 1] || 1;
  const spine = flatten(smooth(pts, pts.map(() => false), false), 8)[0] ?? pts, count = clamp(Math.round(total / 22), 6, 40);
  const mid = spaced(spine, count), left: P[] = [], right: P[] = [];
  const widthAt = (t: number) => {
    let i = 1; while (i < runs.length - 1 && runs[i]! / total < t) i++;
    const a = runs[i - 1]! / total, b = runs[i]! / total, f = clamp((t - a) / (b - a || 1), 0, 1), e = f * f * (3 - 2 * f);
    return widths[i - 1]! + (widths[i]! - widths[i - 1]!) * e;
  };
  mid.forEach(({ p }, i) => {
    const a = mid[Math.max(0, i - 1)]!.p, b = mid[Math.min(count - 1, i + 1)]!.p, len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = Math.max(1, widthAt(i / (count - 1)) / 2);
    const nx = -(b[1] - a[1]) / len * w, ny = (b[0] - a[0]) / len * w;
    left.push([p[0] + nx, p[1] + ny]); right.push([p[0] - nx, p[1] - ny]);
  });
  const cap = (p: P, toward: P, w: number): P => { const len = Math.hypot(p[0] - toward[0], p[1] - toward[1]) || 1; return [p[0] + (p[0] - toward[0]) / len * w, p[1] + (p[1] - toward[1]) / len * w]; };
  const end = cap(mid[count - 1]!.p, mid[count - 2]!.p, Math.max(1, widths[widths.length - 1]! / 2)), start = cap(mid[0]!.p, mid[1]!.p, Math.max(1, widths[0]! / 2));
  const ring = [...left, end, ...right.reverse(), start];
  return smooth(ring, ring.map(() => false), true);
}

/**
 * Where the light falls on a flat shape. It comes from the upper left, so a
 * crescent along the lower-right edge is in shadow and a slim one along the
 * upper left catches it. Worked out from the outline itself, so every shape
 * in every drawing is lit the same way and nobody has to draw it.
 */
export function light(ring: P[]): { shade: Seg[]; shine: Seg[] } {
  const b = boxOf(ring), small = Math.min(b.x1 - b.x0, b.y1 - b.y0);
  if (!(small > 34) || ring.length < 3) return { shade: [], shine: [] };
  const count = 84, pts = spaced(ring, count, true).map((s) => s.p);
  let area = 0;
  for (let i = 0; i < count; i++) { const a = pts[i]!, c = pts[(i + 1) % count]!; area += a[0] * c[1] - c[0] * a[1]; }
  // Long thin outlines have a small area for their box; the light must not be wider than they are.
  const thick = Math.min(small, Math.abs(area) / Math.max(1, lengthOf([...pts, pts[0]!])) * 2), depth = clamp(thick * 0.24, 4, 34), way = area > 0 ? 1 : -1;
  const normal = pts.map((_, i): P => { const a = pts[(i + count - 2) % count]!, c = pts[(i + 2) % count]!, len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [way * (c[1] - a[1]) / len, -way * (c[0] - a[0]) / len]; });
  const facing = normal.map((v) => v[0] * 0.5 + v[1] * 0.866);
  const band = (test: (f: number) => boolean, near: (f: number, t: number) => number, far: (f: number, t: number) => number): Seg[][] => {
    const start = facing.findIndex((f, i) => test(f) && !test(facing[(i + count - 1) % count]!));
    if (start < 0) return [];
    const runs: number[][] = []; let run: number[] = [];
    for (let s = 0; s <= count; s++) { const i = (start + s) % count; if (s < count && test(facing[i]!)) run.push(i); else if (run.length) { runs.push(run); run = []; } }
    return runs.filter((r) => r.length > 4).map((r) => {
      const inner = (depthAt: (f: number, t: number) => number) => r.map((i, k): P => {
        let d = depthAt(facing[i]!, k / (r.length - 1));
        const p = pts[i]!, v = normal[i]!, to = (q: number): P => [p[0] - v[0] * q, p[1] - v[1] * q];
        for (let tries = 0; tries < 3 && d > 0.5 && !inside(to(d * 1.6), ring); tries++) d *= 0.5;
        return to(d);
      });
      return poly([...inner(near), ...inner(far).reverse()]);
    }).sort((x, y) => y.length - x.length);
  };
  const shade = band((f) => f > 0.05, () => 0, (f) => depth * Math.pow(Math.max(0, f), 0.7));
  const shine = band((f) => f < -0.5, () => depth * 0.5, (_, t) => depth * (0.5 + 0.42 * Math.sin(Math.PI * t)));
  return { shade: shade.slice(0, 3).flat(), shine: shine[0] ?? [] };
}

/** The parts of a line that lie inside a shape. */
export function clipLine(pts: P[], ring: P[], step = 7): P[][] {
  const count = Math.max(2, Math.ceil(lengthOf(pts) / step)), out: P[][] = [];
  let run: P[] = [];
  for (const { p } of spaced(pts, count)) { if (inside(p, ring)) run.push(p); else { if (run.length > 1) out.push(run); run = []; } }
  if (run.length > 1) out.push(run);
  return out;
}

/** The same scatter every time: a drawing must not change between its check and its showing. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- formulas ----------------------------------------------------------------
type Fn = (vars: Record<string, number>) => number;
const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, log2: Math.log2, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, sign: Math.sign, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  min: Math.min, max: Math.max, pow: Math.pow, mod: (a, b) => ((a % b) + b) % b, if: (c, a, b) => (c ? a : b), step: (v) => (v >= 0 ? 1 : 0), gauss: (v, m = 0, s = 1) => Math.exp(-((v - m) ** 2) / (2 * s * s)),
};
/**
 * A formula as a function, read by hand and never by eval: "2x^2 - 3sin(x)",
 * "x<0 ? 0 : x". Undefined when it cannot be read.
 */
export function formula(text: string): Fn | undefined {
  const src = text.replace(/^\s*(?:[a-z]\s*(?:\(\s*[a-z]\s*\))?\s*=(?!=))/i, '').replace(/\*\*/g, '^').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'pi').replace(/²/g, '^2').replace(/³/g, '^3').replace(/√/g, 'sqrt').replace(/Math\./g, '');
  const tokens = src.match(/\d+\.?\d*(?:e[-+]?\d+)?|\.\d+|[a-zA-Z_]\w*|<=|>=|==|!=|&&|\|\||[-+*/^(),<>?:%]/g) ?? [];
  let i = 0;
  const eat = (t: string) => (tokens[i] === t ? (i++, true) : false);
  const two = (next: () => Fn, ops: Record<string, (a: number, b: number) => number>) => (): Fn => {
    let left = next();
    while (tokens[i] !== undefined && Object.hasOwn(ops, tokens[i]!)) { const op = ops[tokens[i++]!]!, a = left, b = next(); left = (v) => op(a(v), b(v)); }
    return left;
  };
  const atom = (): Fn => {
    const t = tokens[i++];
    if (t === undefined) throw new Error('ends early');
    if (t === '(') { const e = pick(); if (!eat(')')) throw new Error('unclosed'); return e; }
    if (/^[\d.]/.test(t)) { const v = Number(t); return () => v; }
    if (/^[a-zA-Z_]/.test(t)) {
      if (Object.hasOwn(FUNCS, t)) {
        const f = FUNCS[t]!;
        if (!eat('(')) { const a = power(); return (v) => f(a(v)); }
        const args = [pick()]; while (eat(',')) args.push(pick());
        if (!eat(')')) throw new Error('unclosed');
        return (v) => f(...args.map((a) => a(v)));
      }
      if (t === 'pi' || t === 'PI') return () => Math.PI;
      if (t === 'e' || t === 'E') return () => Math.E;
      return (v) => v[t] ?? v.x ?? NaN;
    }
    throw new Error(`unexpected ${t}`);
  };
  const power = (): Fn => { const a = atom(); if (eat('^')) { const b = unary(); return (v) => Math.pow(a(v), b(v)); } return a; };
  const unary = (): Fn => { if (eat('-')) { const a = unary(); return (v) => -a(v); } if (eat('+')) return unary(); return power(); };
  const times = (): Fn => {
    let left = unary();
    for (;;) {
      const t = tokens[i], a = left;
      if (t === '*') { i++; const b = unary(); left = (v) => a(v) * b(v); }
      else if (t === '/') { i++; const b = unary(); left = (v) => a(v) / b(v); }
      else if (t === '%') { i++; const b = unary(); left = (v) => a(v) % b(v); }
      else if (t !== undefined && /^(?:[\d.a-zA-Z_]|\($)/.test(t)) { const b = power(); left = (v) => a(v) * b(v); }
      else return left;
    }
  };
  const sum = two(times, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const compare = two(sum, { '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) });
  const both = two(compare, { '&&': (a, b) => +(a && b), '||': (a, b) => +(a || b) });
  const pick = (): Fn => { const c = both(); if (!eat('?')) return c; const a = pick(); if (!eat(':')) throw new Error('no else'); const b = pick(); return (v) => (c(v) ? a(v) : b(v)); };
  try { const f = pick(); return i === tokens.length && tokens.length ? f : undefined; } catch { return undefined; }
}
