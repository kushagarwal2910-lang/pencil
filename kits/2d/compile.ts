/**
 * From what a model says to what a pencil draws.
 *
 * A model is good at saying WHAT is in a picture and HOW its parts relate, and
 * poor at the arithmetic of it. So the kit is a small language of ways to build
 * things - an outline through points, a limb, a part placed many times, a line
 * from this to that, a plotted formula - and this file does the arithmetic. It
 * holds no pictures of things: nothing here knows what a heart or a castle is.
 *
 * What comes out is only the plain classed shapes the paper already accepts
 * (path, g, text and data- attributes), so nothing after it has to change.
 *
 * It never refuses. A tag left open, a drawing running off the paper, an id
 * misspelt, a transform where none was allowed: each is put right and written
 * down in `notes`, because a second try costs the student twenty seconds.
 */
import {
  type Box, type M, type P, type Seg, ID, RAD, apply, boxOf, clamp, clipLine, clockArc, ellipse, flatten, formula, inside, inverse, joinBoxes,
  lastCrossing, lengthOf, light, limb, mapSegs, moveSegs, mul, n, parsePath, parseTransform, poly, rect, scaled, seeded, shift, smooth, spaced, squareCorners, squareRun, turned, writePath,
} from './geometry.ts';

export interface Compiled { svg: string; notes: string[]; ids: string[]; shapes: number }
export interface CompileOptions {
  /** How many sentences are spoken over the drawing: used when the model forgot to say what is drawn when. */
  says?: number;
  /** The drawing is still arriving: compile what is there and do not refit it to the paper. */
  partial?: boolean;
}

interface El { tag: string; a: Record<string, string>; kids: El[]; text: string }
interface Out { tag: 'g' | 'path' | 'text'; cls: string; id?: string; segs?: Seg[]; data: Record<string, string>; kids: Out[]; text?: string; pivot?: P; by?: P; way?: P[]; own?: number }
interface Ctx { m: M; at?: string; plot?: Plot }
interface Known { box: Box; rings: P[][]; plot?: Plot }
interface Plot { x: (v: number) => number; y: (v: number) => number; x0: number; x1: number; y0: number; y1: number; box: Box; id: string }

// ---- reading -----------------------------------------------------------------
const LEAF = new Set(['path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect', 'shape', 'limb', 'link', 'wave', 'solid', 'pie', 'tex', 'put', 'use', 'stamp', 'person', 'curve', 'area', 'dot', 'bars', 'cells', 'net']);
const plainText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
const escaped = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A forgiving reader: unclosed and mismatched tags are closed where they must have ended, and a half-arrived tag is left out. */
function read(src: string): El {
  const root: El = { tag: '#', a: {}, kids: [], text: '' }, stack = [root];
  let i = 0;
  while (i < src.length) {
    const top = stack[stack.length - 1]!;
    if (src[i] !== '<') { let j = src.indexOf('<', i); if (j < 0) j = src.length; top.text += plainText(src.slice(i, j)); i = j; continue; }
    if (src.startsWith('<!--', i)) { const j = src.indexOf('-->', i); i = j < 0 ? src.length : j + 3; continue; }
    if (!/[a-zA-Z/]/.test(src[i + 1] ?? '')) { top.text += '<'; i++; continue; }
    let j = i + 1, quote = '';
    for (; j < src.length; j++) { const ch = src[j]!; if (quote) { if (ch === quote) quote = ''; } else if (ch === '"' || ch === "'") quote = ch; else if (ch === '>') break; }
    if (j >= src.length) break;
    const body = src.slice(i + 1, j); i = j + 1;
    if (body[0] === '/') {
      const name = body.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k]!.tag === name) { stack.length = k; break; }
      continue;
    }
    const tag = (/^[\w-]+/.exec(body)?.[0] ?? '').toLowerCase(), a: Record<string, string> = {};
    for (const [, name, x, y, z] of body.slice(tag.length).matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) a[name!.replace(/^data-/, '').toLowerCase()] = plainText(x ?? y ?? z ?? '');
    const el: El = { tag, a, kids: [], text: '' };
    top.kids.push(el);
    if (!/\/\s*$/.test(body) && !LEAF.has(tag)) stack.push(el);
  }
  return root;
}

const CLASSES = 'blue|red|orange|green|yellow|grey|purple|brown|pink|white|dark';
const COLOUR: Record<string, string> = { gray: 'grey', black: 'dark', cyan: 'blue', teal: 'green', gold: 'yellow', violet: 'purple', tan: 'brown', beige: 'brown', magenta: 'pink', navy: 'blue', lime: 'green', silver: 'grey', skin: 'orange' };
/** f-colours a model reached for that the paper does not have become the nearest it does. */
const tidyClass = (c: string) => c.replace(/\b([fa])-([a-z]+)\b/g, (all, k: string, name: string) => (new RegExp(`^(?:${CLASSES}|own|ink)$`).test(name) ? all : COLOUR[name] ? `${k}-${COLOUR[name]}` : k === 'f' ? 'f-grey' : 'a-ink'))
  // A line has six colours; the others become the nearest of them.
  .replace(/\ba-(purple|pink|brown|yellow|white|dark)\b/g, (_, name: string) => `a-${LINE[name]}`);
const LINE: Record<string, string> = { purple: 'blue', pink: 'red', brown: 'orange', yellow: 'orange', white: 'grey', dark: 'ink' };
/** Formulae get their little numbers: CO2 is CO₂. Only what is surely chemistry. */
const ATOMS = '(?:He|Li|Be|Ne|Na|Mg|Al|Si|Cl|Ar|Ca|Mn|Fe|Cu|Zn|Br|Ag|Au|Hg|Pb|[HBCNOFPSKI])';
const chemistry = (t: string) => t.replace(new RegExp(`(?<![\\w₀-₉])(\\d*)((?:${ATOMS}\\d*){1,6})(?![\\w])`, 'g'), (all, many: string, f: string) => (/\d/.test(f) && ((f.match(new RegExp(ATOMS, 'g')) ?? []).length > 1 || /^(?:H2|O2|O3|N2|F2|Cl2|Br2|I2)$/.test(f)) ? many + f.replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]!) : all));

const POSES: Record<string, { lean?: number; side?: boolean; arm1: P; arm2: P; leg1: P; leg2: P; head?: number; turn?: number }> = {
  // Angles from hanging straight down; forward is positive. Upper then lower limb.
  stand: { arm1: [14, 8], arm2: [-14, -8], leg1: [4, 3], leg2: [-4, -3] },
  walk: { side: true, lean: 3, arm1: [-26, -8], arm2: [24, 44], leg1: [24, 8], leg2: [-16, -34] },
  run: { side: true, lean: 14, arm1: [-52, 32], arm2: [40, 124], leg1: [64, -14], leg2: [-24, -84] },
  sit: { side: true, arm1: [22, 72], arm2: [16, 62], leg1: [86, 2], leg2: [80, -4] },
  point: { arm1: [88, 90], arm2: [-14, -8], leg1: [5, 4], leg2: [-5, -4] },
  wave: { arm1: [118, 172], arm2: [-14, -8], leg1: [4, 3], leg2: [-4, -3] },
  cheer: { arm1: [146, 166], arm2: [-146, -166], leg1: [10, 8], leg2: [-10, -8] },
  think: { arm1: [28, 156], arm2: [4, 78], leg1: [4, 3], leg2: [-4, -3], head: 6 },
  push: { side: true, lean: 22, arm1: [70, 86], arm2: [60, 78], leg1: [30, 2], leg2: [-34, -40] },
  pull: { side: true, lean: -18, arm1: [74, 80], arm2: [66, 74], leg1: [36, 28], leg2: [6, -20] },
  carry: { side: true, lean: -4, arm1: [26, 92], arm2: [20, 86], leg1: [8, 4], leg2: [-8, -10] },
  kneel: { side: true, arm1: [30, 60], arm2: [20, 50], leg1: [86, 0], leg2: [0, -88] },
  bend: { side: true, lean: 62, arm1: [18, 24], arm2: [6, 14], leg1: [6, -2], leg2: [-6, -10] },
  jump: { arm1: [138, 158], arm2: [-138, -158], leg1: [42, -34], leg2: [-24, -72] },
  kick: { side: true, lean: -12, arm1: [-46, -20], arm2: [52, 70], leg1: [78, 66], leg2: [-6, -12] },
  throw: { side: true, lean: -8, arm1: [-124, 160], arm2: [70, 80], leg1: [28, 10], leg2: [-24, -34] },
  climb: { side: true, lean: 8, arm1: [140, 164], arm2: [104, 150], leg1: [78, 4], leg2: [10, -24] },
  lie: { side: true, arm1: [10, 6], arm2: [-6, -4], leg1: [4, 2], leg2: [-3, -4], turn: -90 },
  swim: { side: true, arm1: [168, 172], arm2: [-20, -8], leg1: [12, 4], leg2: [-14, -22], turn: 78 },
  dance: { arm1: [108, 160], arm2: [-70, -20], leg1: [8, 4], leg2: [-46, 24] },
};

export function compile(source: string, options: CompileOptions = {}): Compiled {
  const open = source.search(/<svg\b/i), tree = read(open < 0 ? source : source.slice(open));
  const svg = tree.kids.find((k) => k.tag === 'svg') ?? tree;
  const notes = new Set<string>(), parts = new Map<string, El>(), handDrawnLight = /class\s*=\s*["'][^"']*\b(?:shade|shine)\b/.test(source);
  let known = new Map<string, Known>(), auto = 0, last = false;
  const note = (s: string) => { if (last) notes.add(s); };

  // Parts may be used before the line that defines them.
  const gather = (el: El) => { for (const k of el.kids) { if ((k.tag === 'part' || k.tag === 'symbol') && k.a.id) parts.set(k.a.id, k); gather(k); } };
  gather(svg);

  // ---- small readers -----------------------------------------------------------
  const num = (el: El, k: string, d: number) => { const s = el.a[k]; if (s === undefined) return d; const v = parseFloat(s); if (Number.isFinite(v)) return v; const f = formula(s)?.({}); return f !== undefined && Number.isFinite(f) ? f : d; };
  const colourOf = (el: El) => new RegExp(`\\b[fa]-(${CLASSES}|ink)\\b`).exec(tidyClass(el.a.class ?? ''))?.[1];
  const classes = (el: El, fallback = 'ink') => {
    let c = tidyClass(el.a.class ?? fallback).replace(/\b(?:flat|solid)\b/g, '').replace(/\s+/g, ' ').trim();
    if (!/\b(?:ink|arrow|shade|shine)\b/.test(c)) c = `ink ${c}`.trim();
    return c;
  };
  const filled = (c: string) => /\bf-/.test(c) && !/\b(?:shade|shine)\b/.test(c);
  const lookup = (id: string): Known | undefined => {
    const hit = known.get(id);
    if (hit) return hit;
    const want = id.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const [k, v] of known) if (k.toLowerCase().replace(/[^a-z0-9]/g, '') === want) return v;
    note(`nothing has the id "${id}"`);
    return undefined;
  };
  const middle = (b: Box): P => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  function sideOf(k: Known, side: string): P {
    const b = k.box, c = middle(b), far = 5;
    if (side === 'start') return k.rings[0]?.[0] ?? c;
    if (side === 'end') { const r = k.rings[0]; return r?.[r.length - 1] ?? c; }
    if (side === 'mid') { const r = k.rings[0]; return r ? spaced(r, 3)[1]!.p : c; }
    const to: Record<string, P> = { top: [c[0], b.y0 - far], bottom: [c[0], b.y1 + far], left: [b.x0 - far, c[1]], right: [b.x1 + far, c[1]] };
    const corner: Record<string, P> = { tl: [b.x0, b.y0], tr: [b.x1, b.y0], bl: [b.x0, b.y1], br: [b.x1, b.y1] };
    if (corner[side]) return corner[side]!;
    if (!to[side]) return c;
    // The point on the outline itself, so what is joined there touches. A hollow side falls back to the box.
    const box: Record<string, P> = { top: [c[0], b.y0], bottom: [c[0], b.y1], left: [b.x0, c[1]], right: [b.x1, c[1]] };
    return lastCrossing(c, to[side]!, k.rings) ?? box[side]!;
  }
  interface Spot { p: P; w?: number; sharp: boolean }
  /** One point: "x,y", "x,y,w", "ID.side", "ID.side+dx,dy", "ID@u,v" or "plot:x,y"; "!" after it makes a sharp corner. */
  function spot(token: string, ctx: Ctx): Spot | undefined {
    const sharp = token.endsWith('!'), t = token.replace(/!+$/, '');
    const plain = /^([-+]?[\d.]+),([-+]?[\d.]+)(?:,([\d.]+))?$/.exec(t);
    if (plain) return { p: [Number(plain[1]), Number(plain[2])], w: plain[3] === undefined ? undefined : Number(plain[3]), sharp };
    const back = (p: P): P => apply(inverse(ctx.m), p);
    const onPlot = /^([A-Za-z][\w-]*):(-?[\d.]+),(-?[\d.]+)$/.exec(t);
    if (onPlot) { const k = lookup(onPlot[1]!)?.plot; return k ? { p: back([k.x(Number(onPlot[2])), k.y(Number(onPlot[3]))]), sharp } : undefined; }
    // "ID,12" is a place and a width; a step away from it always begins with its sign.
    const wide = /^([A-Za-z][\w-]*),([\d.]+)$/.exec(t);
    const m = wide && known.has(wide[1]!) ? [t, wide[1], undefined, undefined, undefined, undefined, undefined, wide[2]] : /^([A-Za-z][\w-]*?)(?:\.([a-z]+)|@(-?[\d.]+),(-?[\d.]+))?(?:([-+]{1,2}[\d.]+),([-+]?[\d.]+))?(?:,([\d.]+))?$/.exec(t);
    if (!m) return undefined;
    const k = lookup(m[1]!);
    if (!k) return undefined;
    const at: P = m[3] !== undefined ? [k.box.x0 + (k.box.x1 - k.box.x0) * Number(m[3]), k.box.y0 + (k.box.y1 - k.box.y0) * Number(m[4])] : sideOf(k, m[2] ?? 'center'), p = back(at);
    return { p: [p[0] + Number((m[5] ?? '0').replace(/^\+(?=[-+])/, '')), p[1] + Number(m[6] ?? 0)], w: m[7] === undefined ? undefined : Number(m[7]), sharp };
  }
  function spots(text: string | undefined, ctx: Ctx, stride = 2): Spot[] {
    if (!text) return [];
    const tokens = text.replace(/\s*,\s*/g, ',').replace(/,(?=\s|$)/g, '').trim().split(/[\s;]+/).filter(Boolean);
    const loose = tokens.every((t) => /^[-+\d.,]+$/.test(t)) && (tokens.every((t) => !t.includes(',')) || tokens.some((t) => t.split(',').length > 3));
    if (loose) { const v = (text.match(/-?\d+\.?\d*/g) ?? []).map(Number), out: Spot[] = []; for (let i = 0; i + 1 < v.length; i += stride) out.push({ p: [v[i]!, v[i + 1]!], w: stride > 2 ? v[i + 2] : undefined, sharp: false }); return out; }
    return tokens.map((t) => spot(t, ctx)).filter((s): s is Spot => Boolean(s));
  }
  const point = (text: string | undefined, ctx: Ctx): P | undefined => spots(text, ctx)[0]?.p;
  /** A number, or one coordinate of a named place: cx="p-hand1". */
  const coord = (el: El, k: string, d: number, ctx: Ctx): number => (/^\s*[A-Za-z][\w-]*[.@\d+-]|^\s*[A-Za-z][\w-]+$/.test(el.a[k] ?? '') && known.has(/^\s*([A-Za-z][\w-]*)/.exec(el.a[k]!)![1]!) ? point(el.a[k], ctx)?.[/y/.test(k) ? 1 : 0] ?? d : num(el, k, d));

  // ---- making marks --------------------------------------------------------------
  const leaf = (segs: Seg[], cls: string, ctx: Ctx): Out => ({ tag: 'path', cls, segs: moveSegs(segs, ctx.m), data: {}, kids: [] });
  const group = (kids: Out[], cls = ''): Out => ({ tag: 'g', cls, data: {}, kids });
  const words = (cls: string, text: string, target: string, size?: number, side?: Record<string, string>): Out => ({ tag: 'text', cls, text: chemistry(text), data: { for: target, ...(size ? { size: n(size) } : {}), ...side }, kids: [] });
  /** Where a name should stand, if the writer says: a wish, never at the price of standing on something. */
  const wanted = (a: Record<string, string>): Record<string, string> => { const s = /^(left|right|above|below|top|bottom)$/.exec(a.side?.trim().toLowerCase() ?? '')?.[1]; return s ? { side: s === 'top' ? 'above' : s === 'bottom' ? 'below' : s } : {}; };
  /** A shape and the light on it. */
  function lit(segs: Seg[], cls: string, ctx: Ctx, flat = false): Out[] {
    const one = leaf(segs, cls, ctx);
    // What spans the paper is the setting, not a thing: a pale wash, and only its upper edge is drawn.
    if (filled(cls) && !ctx.plot) {
      const all = flatten(one.segs!, 12)[0] ?? [], w = boxOf(all), across = w.x1 - w.x0;
      if (all.length > 2 && ((w.x0 <= 20 && w.x1 >= 1580) || (flat && w.x0 <= 100 && w.x1 >= 1500))) {
        one.cls += ' wash';
        // It runs off the paper on every side it nearly reaches.
        pin(one, w, 100);
        all.splice(0, all.length, ...(flatten(one.segs!, 12)[0] ?? []));
        if (w.y0 < 60 || /\bf-white\b/.test(cls)) return [one];
        // Along the top: from its left end to its right end, whichever way round is higher.
        const lie = (x: number) => all.reduce((k, p, i) => (Math.abs(p[0] - x) + p[1] * 0.01 < Math.abs(all[k]![0] - x) + all[k]![1] * 0.01 ? i : k), 0), ends = boxOf(all), a = lie(ends.x0), b = lie(ends.x1), walk = (from: number, to: number) => { const out: P[] = []; for (let i = from; ; i = (i + 1) % all.length) { out.push(all[i]!); if (i === to) return out; } };
        const mean = (r: P[]) => r.reduce((sum, p) => sum + p[1], 0) / r.length, there = walk(a, b), back = walk(b, a).reverse(), top = mean(there) <= mean(back) ? there : back;
        const tint = /\bf-(blue|green|red|orange|yellow)\b/.exec(cls)?.[1] ?? 'grey';
        if (across > 0 && top.length > 1) return [one, { ...leaf([], `ink a-${LINE[tint] ?? tint}`, ctx), segs: poly(top, false) }];
        return [one];
      }
    }
    if (flat || handDrawnLight || !filled(cls) || /\bdash\b/.test(cls)) return [one];
    const ring = flatten(one.segs!, 9)[0];
    if (!ring || Math.hypot(ring[0]![0] - ring[ring.length - 1]![0], ring[0]![1] - ring[ring.length - 1]![1]) > 2) return [one];
    const b = boxOf(ring);
    if (b.x1 - b.x0 > 1400 && b.y1 - b.y0 > 500) return [one]; // a sky, not an object
    const { shade, shine } = light(ring);
    return [one, ...(shade.length ? [{ ...leaf([], 'shade', ctx), segs: shade }] : []), ...(shine.length ? [{ ...leaf([], 'shine', ctx), segs: shine }] : [])];
  }
  /** Points at the edge of the paper go past it; the rest stay where they are. */
  function pin(o: Out, was: Box, near: number): void {
    const x = (v: number) => (v <= was.x0 + 4 && was.x0 <= near ? -12 : v >= was.x1 - 4 && was.x1 >= 1600 - near ? 1612 : v), y = (v: number) => (v >= was.y1 - 4 && was.y1 >= 830 ? 912 : v <= was.y0 + 4 && was.y0 <= 60 ? -12 : v);
    o.segs = mapSegs(o.segs!, (p) => [x(p[0]), y(p[1])]);
  }
  const isFlat = (el: El) => /\bflat\b/.test(el.a.class ?? '') || el.a.flat !== undefined;
  /** Writing that must stand exactly here: a tick's number, a line in a speech bubble. */
  function written(text: string, x: number, y: number, w: number, h: number, size: number, ctx: Ctx): Out[] {
    const id = `k${++auto}`, seat = leaf(rect(x - w / 2, y - h / 2, w, h), 'shine ghost', ctx);
    seat.id = id;
    return [seat, words('on', text, id, size)];
  }
  const leaves = (list: Out[]): Out[] => list.flatMap((o) => (o.tag === 'path' ? [o] : o.kids.length ? leaves(o.kids) : []));
  const ringsOf = (list: Out[]) => leaves(list).filter((o) => !/\b(?:shade|shine|ghost)\b/.test(o.cls)).flatMap((o) => flatten(o.segs!, 9));
  function measured(list: Out[]): Known | undefined { const rings = ringsOf(list); return rings.length ? { rings, box: boxOf(rings.flat()) } : undefined; }
  function carry(o: Out, m: M): void {
    if (o.segs) o.segs = moveSegs(o.segs, m);
    if (o.pivot) o.pivot = apply(m, o.pivot);
    if (o.by) o.by = [m[0] * o.by[0] + m[2] * o.by[1], m[1] * o.by[0] + m[3] * o.by[1]];
    if (o.way) o.way = o.way.map((p) => apply(m, p));
    o.kids.forEach((k) => carry(k, m));
  }

  /** What every element may carry: a name, a label, writing on it, motion, a time to come and a time to go. */
  function finish(el: El, ctx: Ctx, made: Out[], bare = false): Out[] {
    if (!made.length) return [];
    const a = el.a, outs: Out[] = [];
    if (!bare && (a.rot || a.flip !== undefined) && el.tag !== 'put') {
      const k = measured(made), c = point(a.about, ctx), at = c ? apply(ctx.m, c) : k ? middle(k.box) : [0, 0] as P;
      let m = turned(num(el, 'rot', 0), at[0], at[1]);
      if (a.flip !== undefined) m = mul(m, mul(shift(...at), mul(/y/.test(a.flip) ? scaled(1, -1) : scaled(-1, 1), shift(-at[0], -at[1]))));
      made.forEach((o) => carry(o, m));
    }
    const kind = (a.anim ?? '').trim().toLowerCase(), needsName = a.label || a.on || kind;
    const id = a.id?.replace(/[^\w-]/g, '-') || (needsName ? `k${++auto}` : '');
    const single = made.length === 1 && made[0]!.tag !== 'text' && !made[0]!.id && !a.on && !made[0]!.data.anim;
    const node = single ? made[0]! : group(made);
    const box = measured([node]);
    if (id) { node.id = id; if (box) known.set(id, { ...box, plot: known.get(id)?.plot }); }
    if (ctx.at !== undefined) node.data.at = ctx.at;
    if (a.gone !== undefined) node.data.gone = String(Math.max(0, Math.round(num(el, 'gone', 99))));
    if (kind) motion(el, ctx, node, kind, box);
    outs.push(node);
    if (a.on) { const size = num(el, 'size', 0); outs.push(words('on', a.on, id, size > 8 ? size : undefined)); }
    if (a.label) outs.push(words('label', a.label, id, undefined, wanted(a)));
    return outs;
  }
  const KINDS = new Set(['flow', 'move', 'spin', 'pulse', 'swing', 'follow', 'grow', 'shake', 'float', 'blink', 'cycle', 'go']);
  const ALSO: Record<string, string> = { rotate: 'spin', orbit: 'spin', turn: 'go', slide: 'move', oscillate: 'swing', pendulum: 'swing', bounce: 'float', bob: 'float', vibrate: 'shake', flash: 'blink', frames: 'cycle', path: 'follow', beat: 'pulse', scale: 'grow', once: 'go' };
  function motion(el: El, ctx: Ctx, node: Out, asked: string, box: Known | undefined): void {
    const kind = KINDS.has(asked) ? asked : ALSO[asked] ?? '';
    if (!kind) { note(`no motion is called "${asked}"`); return; }
    const a = el.a, d = node.data, b = box?.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    let on = node;
    // Dots travel along a line, never around the outline of a body.
    if (kind === 'flow' && node.tag === 'g') on = leaves([node]).find((o) => !/\b(?:shade|shine)\b/.test(o.cls) && (/\bghost\b/.test(o.cls) || !filled(o.cls))) ?? node;
    if (on !== node && !on.id) on.id = `k${++auto}`;
    on.data.anim = kind;
    for (const k of ['speed', 'count', 'color', 'secs', 'deg', 'period'] as const) if (a[k] !== undefined) on.data[k] = k === 'color' ? a[k]!.replace(/^[fa]-/, '') : n(num(el, k, 0));
    if (kind === 'flow' && a.count === undefined) { const line = ringsOf([on]).sort((p, q) => q.length - p.length)[0]; if (line) on.data.count = String(Math.round(clamp(line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1]![0], p[1] - line[i - 1]![1]) : 0), 0) / 95, 2, 10))); }
    if (a.when !== undefined) d.when = String(Math.max(0, Math.round(num(el, 'when', 0))));
    const by = a.by ? spots(a.by, { m: ID })[0]?.p : a.dx || a.dy ? [num(el, 'dx', 0), num(el, 'dy', 0)] as P : undefined;
    const to = a.to && kind !== 'flow' && el.tag !== 'link' && el.tag !== 'bubble' ? point(a.to, ctx) : undefined;
    if (to && box) { const p = apply(ctx.m, to), c = middle(b); node.by = [p[0] - c[0], p[1] - c[1]]; }
    else if (by) node.by = [ctx.m[0] * by[0] + ctx.m[2] * by[1], ctx.m[1] * by[0] + ctx.m[3] * by[1]];
    else if (kind === 'move') node.by = [60, 0];
    if (kind === 'go' && a.scale !== undefined) d.grow = n(clamp(num(el, 'scale', 1), 0.05, 12) * 100);
    const about = point(a.about, ctx), given: P | undefined = a.cx !== undefined && a.cy !== undefined && !['circle', 'ellipse', 'stamp'].includes(el.tag) ? [num(el, 'cx', 0), num(el, 'cy', 0)] : undefined;
    if (about || given) node.pivot = apply(ctx.m, (about ?? given)!);
    else if (box) node.pivot = kind === 'swing' ? [(b.x0 + b.x1) / 2, b.y0] : kind === 'grow' ? [(b.x0 + b.x1) / 2, b.y1] : middle(b);
    if (kind === 'follow') {
      const k = a.along && !/[\s,]/.test(a.along) ? lookup(a.along) : undefined, line = k ? k.rings[0] : spots(a.along, ctx).map((s) => apply(ctx.m, s.p));
      if (line && line.length > 1) node.way = spaced(line.length > 2 ? line : [...line], 48).map((s) => s.p); else { note('follow needs along="ID" or points'); delete on.data.anim; }
    }
  }

  // ---- copies ---------------------------------------------------------------------
  const REFS = ['for', 'from', 'to', 'in', 'of', 'reach', 'reach2', 'along', 'about', 'at', 'foot', 'pts', 'a', 'b'];
  /** The same marks again: {i} counts the copies, and every name inside becomes the copy's own. */
  function copy(kids: El[], vars: Record<string, number>, rename: (id: string) => string): El[] {
    const own = new Set<string>(), find = (el: El) => { if (el.a.id) own.add(el.a.id); el.kids.forEach(find); };
    kids.forEach(find);
    const fill = (s: string) => s.replace(/\{([^{}]+)\}/g, (all, e: string) => { const v = formula(e)?.(vars); return v === undefined || !Number.isFinite(v) ? all : String(Math.round(v * 100) / 100); });
    const names = (s: string) => s.replace(/(^|[\s;])([A-Za-z][\w-]*)(?=$|[\s.@+:;])/g, (all, pre: string, id: string) => (own.has(id) ? pre + rename(id) : all));
    const one = (el: El): El => {
      const a: Record<string, string> = {};
      for (const [k, v] of Object.entries(el.a)) a[k] = REFS.includes(k) ? names(fill(v)) : k === 'id' ? (v.includes('{') ? fill(v) : rename(v)) : fill(v);
      return { tag: el.tag, a, kids: el.kids.map(one), text: fill(el.text) };
    };
    return kids.map(one);
  }
  /** Compile without leaving a trace, only to learn how big something is. */
  function dry(kids: El[], ctx: Ctx): Known | undefined { const keep = new Map(known), count = auto, was = last; last = false; const k = measured(kids.flatMap((c) => draw(c, ctx))); known = keep; auto = count; last = was; return k; }

  function put(el: El, ctx: Ctx, part: El): Out[] {
    const a = el.a, flat: Ctx = { ...ctx, m: ID }, id = a.id ?? `${part.a.id}-${++auto}`, size = dry(part.kids, flat);
    if (!size) return [];
    const b = size.box, w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0);
    let sx = a.w ? num(el, 'w', w) / w : 0, sy = a.h ? num(el, 'h', h) / h : 0;
    if (!sx && !sy) sx = sy = a.size ? num(el, 'size', Math.max(w, h)) / Math.max(w, h) : a.anim === 'go' ? 1 : num(el, 'scale', 1);
    sx ||= sy; sy ||= sx;
    // Both given: it is fitted inside them, never squashed.
    if (a.w && a.h) sx = sy = Math.min(sx, sy);
    const foot = point(a.foot, ctx), at = foot ?? point(a.at, ctx) ?? (a.x || a.y ? [num(el, 'x', 0), num(el, 'y', 0)] as P : middle(b));
    const hold: P = foot ? [(b.x0 + b.x1) / 2, b.y1] : middle(b);
    let m = mul(shift(...at), mul(turned(num(el, 'rot', 0)), mul(scaled(sx * (a.flip !== undefined && !/y/.test(a.flip) ? -1 : 1), sy * (/y/.test(a.flip ?? '') ? -1 : 1)), shift(-hold[0], -hold[1]))));
    m = mul(ctx.m, m);
    const colour = /\bf-[a-z]+\b/.exec(tidyClass(a.class ?? ''))?.[0];
    let kids = copy(part.kids, { i: num(el, 'i', 1) }, (k) => `${id}-${k}`), painted = false;
    const paint = (k: El): El => {
      let c = k.a.class ?? '';
      if (/\bf-own\b/.test(c)) { c = c.replace(/\bf-own\b/, colour ?? 'f-blue'); painted = true; }
      return { ...k, a: { ...k.a, ...(k.a.class ? { class: c } : {}) }, kids: k.kids.map(paint) };
    };
    kids = kids.map(paint);
    if (colour && !painted) { let done = false; const first = (k: El): El => { if (!done && /\bf-/.test(k.a.class ?? '')) { done = true; return { ...k, a: { ...k.a, class: tidyClass(k.a.class!).replace(/\bf-[a-z]+/, colour) } }; } return { ...k, kids: k.kids.map(first) }; }; kids = kids.map(first); }
    return finish({ ...el, tag: 'put', a: { ...a, id } }, ctx, kids.flatMap((k) => draw(k, { ...ctx, m, at: undefined })));
  }

  function repeat(el: El, ctx: Ctx): Out[] {
    const a = el.a, by = a.by ? spots(a.by, { m: ID })[0]?.p : undefined, dx = num(el, 'dx', by?.[0] ?? 0), dy = num(el, 'dy', by?.[1] ?? 0);
    const cols = a.cols ? clamp(Math.round(num(el, 'cols', 1)), 1, 40) : 0, rows = a.rows ? clamp(Math.round(num(el, 'rows', 1)), 1, 40) : 0;
    const count = clamp(Math.round(cols || rows ? (cols || 1) * (rows || 1) : num(el, 'n', num(el, 'count', 3))), 1, 240), grow = num(el, 'grow', 1);
    const places: M[] = [], ring = point(a.ring ?? a.around, ctx), inner = { ...ctx, at: undefined };
    const body = (k: number) => copy(el.kids, { i: k + 1, n: count, c: cols ? k % cols + 1 : k + 1, r: cols ? Math.floor(k / cols) + 1 : 1 }, (id) => (k ? `${id}-${k + 1}` : id));
    if (ring) {
      const sweep = num(el, 'sweep', 360), full = Math.abs(sweep) >= 360, step = a.step !== undefined ? num(el, 'step', 0) : sweep / (full ? count : Math.max(1, count - 1)), k = a.turn === 'no' ? dry(body(0), { m: ID }) : undefined, c = k ? middle(k.box) : ring;
      for (let i = 0; i < count; i++) { const m = turned(step * i, ...ring); if (a.turn !== 'no') places.push(m); else { const p = apply(m, c); places.push(shift(p[0] - c[0], p[1] - c[1])); } }
    } else if (a.in || a.along) {
      const size = dry(body(0), { m: ID }), c = size ? middle(size.box) : [0, 0] as P, local = (p: P) => apply(inverse(ctx.m), p), jitter = num(el, 'jitter', 0), rnd = seeded(num(el, 'seed', 5) * 131 + count);
      if (a.along) {
        const k = /[\s,]/.test(a.along) ? undefined : lookup(a.along), line = k ? k.rings[0]!.map(local) : flatten(smooth(spots(a.along, ctx).map((s) => s.p), spots(a.along, ctx).map((s) => s.sharp), false))[0] ?? [];
        const loop = line.length > 2 && Math.hypot(line[0]![0] - line[line.length - 1]![0], line[0]![1] - line[line.length - 1]![1]) < 3;
        for (const { p, deg } of spaced(line, count, loop)) places.push(mul(shift(...p), mul(a.turn === 'no' ? ID : turned(deg), shift(-c[0], -c[1]))));
      } else {
        const host = lookup(a.in!), area = host?.rings[0]?.map(local);
        if (area) {
          // Best of many tries: each lands as far as it can from those already placed and from the edge.
          const b = boxOf(area), half = size ? Math.min(size.box.x1 - size.box.x0, size.box.y1 - size.box.y0) / 2 : 10, set: P[] = [];
          const edge = (p: P) => Math.min(...area.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
          for (let i = 0; i < count; i++) {
            let best: P | undefined, score = -Infinity;
            for (let t = 0; t < 46; t++) {
              const p: P = [b.x0 + rnd() * (b.x1 - b.x0), b.y0 + rnd() * (b.y1 - b.y0)];
              if (!inside(p, area)) continue;
              const near = set.length ? Math.min(...set.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))) : 200, e = edge(p), s = Math.min(near / 2, e * 0.7) - (e < half ? 400 : 0);
              if (s > score) { score = s; best = p; }
            }
            if (best) set.push(best);
          }
          for (const p of set) places.push(mul(shift(...p), mul(turned(jitter ? (rnd() - 0.5) * 2 * jitter : a.turn === 'yes' ? rnd() * 360 : 0), shift(-c[0], -c[1]))));
        }
      }
    } else if (cols || rows) for (let i = 0; i < count; i++) places.push(shift((cols ? i % cols : 0) * dx, Math.floor(i / (cols || 1)) * dy));
    else for (let i = 0; i < count; i++) places.push(shift(dx * i, dy * i));
    if (grow !== 1) { const k = dry(body(0), { m: ID }), c = k ? middle(k.box) : [0, 0] as P; places.forEach((m, i) => { const s = Math.pow(grow, i); places[i] = mul(m, mul(shift(...c), mul(scaled(s), shift(-c[0], -c[1])))); }); }
    return finish(el, ctx, places.flatMap((m, k) => body(k).flatMap((c) => draw(c, { ...inner, m: mul(ctx.m, m) }))));
  }

  // ---- the parts of the language ---------------------------------------------------
  /** Where a thing w by h goes: at = its middle, foot = the middle of its base, x,y = its top left corner. */
  function corner(el: El, ctx: Ctx, w: number, h: number): P {
    const foot = point(el.a.foot, ctx), at = point(el.a.at, ctx);
    if (foot) return [foot[0] - w / 2, foot[1] - h];
    if (at) return [at[0] - w / 2, at[1] - h / 2];
    return [num(el, 'x', 800 - w / 2), num(el, 'y', 450 - h / 2)];
  }

  function shape(el: El, ctx: Ctx): Out[] {
    const list = spots(el.a.pts ?? el.a.points, ctx), c = classes(el);
    let pts = list.map((s) => s.p), sharp = list.map((s) => s.sharp || el.a.straight !== undefined);
    if (pts.length < 2) { note('a shape has fewer than two points'); return []; }
    if (el.a.mirror !== undefined) {
      const axis = point(el.a.mirror, ctx)?.[0] ?? num(el, 'mirror', pts[0]![0]);
      const half = pts.map((p, i) => ({ p: [2 * axis - p[0], p[1]] as P, s: sharp[i]! })).reverse();
      // A point on the fold is one point, not two; a smooth one stays level across it.
      pts = [...pts, ...half.filter((h, i) => !((i === 0 || i === half.length - 1) && Math.abs(h.p[0] - axis) < 2)).map((h) => h.p)];
      sharp = [...sharp, ...half.filter((h, i) => !((i === 0 || i === half.length - 1) && Math.abs(h.p[0] - axis) < 2)).map((h) => h.s)];
    }
    const isOpen = el.a.open !== undefined || el.tag === 'polyline' || (!filled(c) && el.a.closed === undefined && el.a.mirror === undefined);
    return finish(el, ctx, lit(smooth(pts, squareCorners(pts, sharp, !isOpen), !isOpen), c, ctx, isFlat(el) || isOpen));
  }

  function limbs(el: El, ctx: Ctx): Out[] {
    const list = spots(el.a.pts, ctx, 3), base = num(el, 'w', 30);
    if (list.length < 2) { note('a limb needs at least two points'); return []; }
    const widths = list.map((s, i) => s.w ?? list.slice(0, i).reverse().find((q) => q.w !== undefined)?.w ?? base), pts = list.map((s) => s.p);
    // A body has a body, even when only a line's colour was given.
    const c = classes(el, 'ink f-grey').replace(/\barrow\b/, 'ink'), made = lit(limb(pts, widths), filled(c) || /\bdash\b/.test(c) ? c : `${c.replace(/\ba-[a-z]+\b/, '')} f-${{ ink: 'dark' }[colourOf(el) ?? ''] ?? colourOf(el) ?? 'grey'}`.replace(/\s+/g, ' ').trim(), ctx, isFlat(el));
    if (el.a.anim === 'flow') made.push(leaf(squareRun(pts, widths) ? poly(pts, false) : smooth(pts, pts.map(() => false), false), `ink thin ghost a-${colourOf(el) ?? 'blue'}`, ctx));
    return finish(el, ctx, made);
  }

  function link(el: El, ctx: Ctx): Out[] {
    const back = (p: P) => apply(inverse(ctx.m), p), named = (t: string | undefined) => (t && /^[A-Za-z][\w-]*$/.test(t.trim()) ? lookup(t.trim()) : undefined);
    const a = named(el.a.from), b = named(el.a.to), c = classes(el, 'arrow a-ink');
    let p = a ? back(middle(a.box)) : point(el.a.from, ctx), q = b ? back(middle(b.box)) : point(el.a.to, ctx);
    if (!p || !q) { note('a link is missing an end'); return []; }
    const via = spots(el.a.via, ctx).map((s) => s.p), gap = num(el, 'gap', /\barrow\b/.test(c) ? 9 : 0);
    const far = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, bend = num(el, 'bend', 0);
    if (bend && !via.length) via.push([(p[0] + q[0]) / 2 + (q[1] - p[1]) / far * bend, (p[1] + q[1]) / 2 - (q[0] - p[0]) / far * bend]);
    const edge = (k: Known, from: P, toward: P): P => {
      const f = apply(ctx.m, from), t = apply(ctx.m, toward), hit = lastCrossing(f, t, k.rings) ?? f, len = Math.hypot(t[0] - hit[0], t[1] - hit[1]) || 1, g = Math.min(gap, len / 3);
      return back([hit[0] + (t[0] - hit[0]) / len * g, hit[1] + (t[1] - hit[1]) / len * g]);
    };
    const p0 = p, q0 = q;
    if (a) p = edge(a, p0, via[0] ?? q0);
    if (b) q = edge(b, q0, via[via.length - 1] ?? p0);
    const pts = [p, ...via, q];
    const made = [leaf(el.a.square !== undefined || /\bsquare\b/.test(el.a.class ?? '') ? poly(pts.length > 2 ? pts : [p, [(p[0] + q[0]) / 2, p[1]], [(p[0] + q[0]) / 2, q[1]], q], false) : smooth(pts, pts.map(() => false), false), c.replace(/\bsquare\b/, '').trim(), ctx)];
    if (el.a.both !== undefined && /\barrow\b/.test(c)) made.push(leaf(smooth([...pts].reverse(), pts.map(() => false), false), c, ctx));
    return finish(el, ctx, made);
  }

  function wave(el: El, ctx: Ctx): Out[] {
    const p = point(el.a.from, ctx) ?? [200, 450], q = point(el.a.to, ctx) ?? [p[0] + 800, p[1]], amp = num(el, 'amp', 40), count = clamp(num(el, 'n', 5), 0.25, 80), kind = el.a.kind ?? 'sine', len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const u: P = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], at = (t: number, s: number): P => [p[0] + u[0] * t * len + u[1] * s, p[1] + u[1] * t * len - u[0] * s], fade = num(el, 'fade', /damp/.test(kind) ? 3 : 0), size = (t: number) => amp * Math.exp(-fade * t);
    let segs: Seg[];
    const lead = /zigzag|coil|spring|resistor/.test(kind) ? Math.min(0.12, 40 / len) : 0;
    if (/square|digital/.test(kind)) { const pts: P[] = []; for (let i = 0; i < count * 2; i++) { const s = i % 2 ? -1 : 1, t0 = i / (count * 2), t1 = Math.min(1, (i + 1) / (count * 2)); pts.push(at(t0, s * size(t0)), at(t1, s * size(t1))); } segs = poly(pts, false); }
    else if (/saw/.test(kind)) { const pts: P[] = []; for (let i = 0; i < count; i++) pts.push(at(i / count, -size(i / count)), at(Math.min(1, (i + 1) / count), size(i / count))); segs = poly(pts, false); }
    else if (/zigzag|resistor/.test(kind)) { const pts: P[] = [p, at(lead, 0)]; for (let i = 0; i < count * 2; i++) { const t = lead + (1 - 2 * lead) * (i + 0.5) / (count * 2); pts.push(at(t, (i % 2 ? -1 : 1) * size(t))); } pts.push(at(1 - lead, 0), q); segs = poly(pts, false); }
    else if (/coil|spring|loop/.test(kind)) {
      const pts: P[] = [p], steps = Math.round(count * 18), r = Math.min(amp * 0.5, len / count * 0.8);
      for (let i = 0; i <= steps; i++) { const f = i / steps, t = lead + (1 - 2 * lead) * f, th = f * count * 2 * Math.PI; const c = at(t, amp * Math.sin(th)); pts.push([c[0] + u[0] * r * (1 - Math.cos(th)) * (f < 1 ? 1 : 0), c[1] + u[1] * r * (1 - Math.cos(th)) * (f < 1 ? 1 : 0)]); }
      pts.push(q); segs = smooth(pts, pts.map(() => false), false);
    } else { const steps = Math.round(clamp(count * 14, 12, 500)); segs = poly([...Array(steps + 1)].map((_, i) => at(i / steps, Math.sin(i / steps * count * 2 * Math.PI) * size(i / steps))), false); }
    return finish(el, ctx, [leaf(segs, classes(el), ctx)]);
  }

  function solid(el: El, ctx: Ctx): Out[] {
    const kind = el.a.kind ?? 'box', c = classes(el, 'ink f-grey'), w = num(el, 'w', num(el, 'r', 90) * 2), h = num(el, 'h', /ball|sphere/.test(kind) ? w : w * 0.7), d = num(el, 'd', w * 0.35), [x, y] = corner(el, ctx, w, h), made: Out[] = [];
    const shadow = (segs: Seg[]) => made.push(leaf(segs, 'shade', ctx)), gleam = (segs: Seg[]) => made.push(leaf(segs, 'shine', ctx));
    if (/ball|sphere/.test(kind)) made.push(...lit(ellipse(x + w / 2, y + h / 2, w / 2, h / 2), c, ctx));
    else if (/can|cylinder|tank|pipe/.test(kind)) {
      const e = num(el, 'd', Math.min(w * 0.17, h * 0.4)), level = el.a.level === undefined ? undefined : clamp(num(el, 'level', 0.6) > 1 ? num(el, 'level', 60) / 100 : num(el, 'level', 0.6), 0, 1), body = (top: number): Seg[] => [...clockArc(x + w / 2, top, w / 2, e, 270, 450), { c: 'L', p: [x + w, y + h - e] }, ...clockArc(x + w / 2, y + h - e, w / 2, e, 90, 270).slice(1), { c: 'Z', p: [] }];
      const wall = (top: number): Seg[] => [{ c: 'M', p: [x, top] }, ...clockArc(x + w / 2, top, w / 2, e, 270, 90).slice(1), { c: 'L', p: [x + w, y + h - e] }, ...clockArc(x + w / 2, y + h - e, w / 2, e, 90, 270).slice(1), { c: 'Z', p: [] }];
      made.push(leaf(body(y + e), level === undefined ? c : 'ink f-white', ctx));
      if (level !== undefined) { const top = y + e + (h - 2 * e) * (1 - level); if (level > 0) { made.push(leaf(wall(top), c, ctx), leaf(ellipse(x + w / 2, top, w / 2, e), `${c} thin`, ctx)); } made.push(leaf(ellipse(x + w / 2, y + e, w / 2, e), 'ink', ctx)); }
      const band = (u0: number, u1: number): Seg[] => poly([[x + w * u0, y + e * 1.9], [x + w * u1, y + e * 1.9], [x + w * u1, y + h - e * 0.9], [x + w * u0, y + h - e * 0.9]]);
      shadow(poly([[x + w * 0.74, y + e * 1.75], [x + w, y + e], [x + w, y + h - e], [x + w * 0.9, y + h - e * 0.45], [x + w * 0.74, y + h - e * 0.16]])); gleam(band(0.1, 0.19));
      if (level === undefined) { made.push(leaf(ellipse(x + w / 2, y + e, w / 2, e), c, ctx)); gleam(ellipse(x + w / 2, y + e, w * 0.44, e * 0.76)); }
    } else if (/cone|pyramid/.test(kind)) {
      const e = Math.min(w * 0.15, h * 0.3), cx = x + w / 2;
      if (/cone/.test(kind)) { made.push(leaf([{ c: 'M', p: [cx, y] }, { c: 'L', p: [x + w, y + h - e] }, ...clockArc(cx, y + h - e, w / 2, e, 90, 270).slice(1), { c: 'Z', p: [] }], c, ctx)); shadow(poly([[cx, y], [x + w, y + h - e], [x + w * 0.86, y + h - e * 0.3], [x + w * 0.66, y + h]])); }
      else { const s = x + w * 0.64; made.push(leaf(poly([[cx, y], [s, y + h], [x, y + h - e]]), c, ctx), leaf(poly([[cx, y], [x + w, y + h - e * 1.3], [s, y + h]]), c, ctx)); shadow(poly([[cx, y], [x + w, y + h - e * 1.3], [s, y + h]])); }
    } else {
      // A block seen from the front, a little from the right and above. w by h is its front face.
      const ox = d * 0.72, oy = d * 0.42, top = poly([[x, y], [x + ox, y - oy], [x + w + ox, y - oy], [x + w, y]]), side = poly([[x + w, y], [x + w + ox, y - oy], [x + w + ox, y + h - oy], [x + w, y + h]]);
      made.push(leaf(side, c, ctx), leaf(side, 'shade', ctx), leaf(top, c, ctx), leaf(top, 'shine', ctx));
      const front = leaf(rect(x, y, w, h), c, ctx);
      made.push(front);
      if (el.a.on) { const id = `k${++auto}`; front.id = id; const text = words('on', el.a.on, id, num(el, 'size', 0) > 8 ? num(el, 'size', 0) : undefined); return finish({ ...el, a: { ...el.a, on: '' } }, ctx, [...made, text]); }
    }
    return finish(el, ctx, made);
  }

  function pie(el: El, ctx: Ctx): Out[] {
    const at = point(el.a.at, ctx) ?? [num(el, 'cx', 800), num(el, 'cy', 450)], r = num(el, 'r', 220), r0 = num(el, 'r0', 0);
    const wedge = (a0: number, a1: number, cls: string, r1 = r, r2 = r0): Out[] => {
      const all = Math.abs(a1 - a0) >= 359.9;
      return lit(r2 > 0 ? [...clockArc(at[0], at[1], r1, r1, a0, a1), { c: 'L', p: [...clockArc(at[0], at[1], r2, r2, a1, a0)[0]!.p] }, ...clockArc(at[0], at[1], r2, r2, a1, a0).slice(1), { c: 'Z', p: [] }] : all ? ellipse(at[0], at[1], r1) : [{ c: 'M', p: [...at] }, { c: 'L', p: [...clockArc(at[0], at[1], r1, r1, a0, a1)[0]!.p] }, ...clockArc(at[0], at[1], r1, r1, a0, a1).slice(1), { c: 'Z', p: [] }], cls, ctx, true);
    };
    if (!el.a.parts) return finish(el, ctx, wedge(num(el, 'start', 0), num(el, 'end', 360), classes(el, 'ink f-yellow')));
    const id = el.a.id ?? `pie${++auto}`, tint = ['f-blue', 'f-orange', 'f-green', 'f-red', 'f-purple', 'f-yellow', 'f-pink', 'f-brown', 'f-grey'];
    const rows = el.a.parts.split(/[;,\n]+/).map((s) => s.trim()).filter(Boolean).map((s, i) => { const [name = '', value = '1', cls] = s.split(':').map((q) => q.trim()); return { name, value: Math.max(0, parseFloat(value) || 0), cls: cls ? tidyClass(cls) : tint[i % tint.length]! }; });
    const total = rows.reduce((s, q) => s + q.value, 0) || 1;
    let turn = num(el, 'start', 0);
    const made = rows.flatMap((q, i) => { const a0 = turn, a1 = turn + q.value / total * 360; turn = a1; return finish({ tag: 'pie', a: { id: `${id}-${i + 1}`, ...(q.name ? { label: q.name } : {}) }, kids: [], text: '' }, { ...ctx, at: undefined }, wedge(a0, a1, `ink ${q.cls}`)); });
    return finish({ ...el, a: { ...el.a, id } }, ctx, made);
  }

  function cells(el: El, ctx: Ctx): Out[] {
    const split = (s: string) => (/[|,]/.test(s) ? s.split(/[|,]/) : s.trim().split(/\s+/)).map((v) => v.trim()), values = el.a.values !== undefined ? el.a.values.split(/[;\n]/).filter((row) => row.trim()).flatMap(split) : [];
    const given = el.a.cols ? clamp(Math.round(num(el, 'cols', 1)), 1, 40) : 0, lines = (el.a.values ?? '').split(/[;\n]/).filter((row) => row.trim()).length, cols = given || (lines > 1 ? Math.ceil(values.length / lines) : Math.max(1, values.length || 5)), rows = clamp(Math.round(num(el, 'rows', Math.ceil(Math.max(1, values.length) / cols))), 1, 40);
    const size = num(el, 'size', Math.min(130, 1300 / cols, 620 / rows)), w = num(el, 'w', size), h = num(el, 'h', size), gap = num(el, 'gap', 0), [x, y] = corner(el, ctx, cols * (w + gap) - gap, rows * (h + gap) - gap), id = el.a.id ?? `cells${++auto}`, c = classes(el, 'ink f-white');
    const mark = new Map<string, string>();
    for (const m of (el.a.mark ?? '').split(/[;,\s]+/).filter(Boolean)) { const at = m.lastIndexOf(':'); if (at > 0) mark.set(m.slice(0, at), tidyClass(m.slice(at + 1).replace(/^(?!f-)/, 'f-'))); }
    const checker = el.a.checker !== undefined, made: Out[] = [];
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const i = r * cols + k, tint = mark.get(String(i + 1)) ?? mark.get(`${r + 1}-${k + 1}`) ?? mark.get(`r${r + 1}`) ?? mark.get(`c${k + 1}`) ?? (checker && (r + k) % 2 ? 'f-dark' : undefined), text = (values[i] ?? '').replace(/^[_.]$/, '');
      made.push(...finish({ tag: 'cell', a: { id: `${id}-${i + 1}`, ...(text ? { on: text, size: n(clamp(Math.min(h * 0.6, w * 1.5 / Math.max(1, text.length)), 16, 58)) } : {}) }, kids: [], text: '' }, { ...ctx, at: undefined }, [leaf(rect(x + k * (w + gap), y + r * (h + gap), w, h, num(el, 'round', 0)), tint ? c.replace(/\bf-\w+/, tint) : c, ctx)]));
    }
    return finish({ ...el, a: { ...el.a, id, on: '' } }, ctx, made);
  }

  /** Lines, dots, bricks, waves: what a surface is made of, cut exactly to the shape it is on. */
  function texture(el: El, ctx: Ctx): Out[] {
    const host = lookup(el.a.in ?? el.a.for ?? ''), ring = host?.rings.slice().sort((p, q) => lengthOf(q) - lengthOf(p))[0];
    if (!ring || !host) return [];
    const kind = el.a.kind ?? el.a.with ?? 'lines', b = host.box, gap = clamp(num(el, 'gap', 30), 8, 300), w = b.x1 - b.x0, h = b.y1 - b.y0, lines: P[][] = [], rnd = seeded(Math.round(w * 7 + h)), marks: Seg[] = [], flat: Ctx = { ...ctx, m: ID };
    const fits = (x: number, y: number, r: number) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([p, q]) => inside([x + p!, y + q!], ring));
    if (/dot|sand|grain|bubble|spot|seed/.test(kind)) {
      const r = num(el, 'r', /bubble|spot/.test(kind) ? gap * 0.28 : 3);
      for (let y = b.y0 + gap / 2, row = 0; y < b.y1; y += gap * 0.86, row++) for (let x = b.x0 + (row % 2 ? gap : gap / 2); x < b.x1; x += gap) { const px = x + (rnd() - 0.5) * gap * 0.5, py = y + (rnd() - 0.5) * gap * 0.5, q = r * (0.7 + rnd() * 0.6); if (fits(px, py, q + 4)) marks.push(...ellipse(px, py, q)); }
    } else if (/brick|stone/.test(kind)) {
      for (let y = b.y0 + gap, row = 0; y < b.y1 + gap; y += gap, row++) { lines.push([[b.x0, y], [b.x1, y]]); for (let x = b.x0 + (row % 2 ? gap : 0); x < b.x1; x += gap * 2) lines.push([[x, y - gap], [x, y]]); }
    } else if (/wave|water|sea/.test(kind)) {
      for (let y = b.y0 + gap * 0.7, row = 0; y < b.y1; y += gap, row++) lines.push([...Array(Math.ceil(w / 8) + 1)].map((_, i): P => [b.x0 + i * 8, y + Math.sin(i * 8 / gap * 1.7 + row * 1.9) * gap * 0.16]));
    } else if (/scale|feather|tile/.test(kind)) {
      for (let y = b.y0, row = 0; y < b.y1 + gap; y += gap * 0.6, row++) for (let x = b.x0 - gap + (row % 2 ? gap / 2 : 0); x < b.x1 + gap; x += gap) lines.push(flatten(clockArc(x, y, gap / 2, gap / 2, 90, 270), 6)[0]!);
    } else if (/grass|fur|hair/.test(kind)) {
      for (let y = b.y0 + gap, row = 0; y < b.y1; y += gap, row++) for (let x = b.x0 + (row % 2 ? gap / 2 : 0); x < b.x1; x += gap) { const lean = (rnd() - 0.5) * gap * 0.5; if (fits(x + lean, y - gap * 0.5, 2) && fits(x, y, 2)) lines.push([[x, y], [x + lean, y - gap * 0.55]]); }
    } else {
      const angles = /cross|grid|net/.test(kind) ? (/grid|net/.test(kind) ? [0, 90] : [45, 135]) : [num(el, 'deg', /wood|layer/.test(kind) ? 0 : 45)], c = middle(b), reach = Math.hypot(w, h) / 2 + gap;
      for (const deg of angles) { const u: P = [Math.cos(deg * RAD), Math.sin(deg * RAD)]; for (let s = -reach + gap / 2; s < reach; s += gap) { const o: P = [c[0] - u[1] * s, c[1] + u[0] * s]; lines.push([[o[0] - u[0] * reach, o[1] - u[1] * reach], [o[0] + u[0] * reach, o[1] + u[1] * reach]]); } }
    }
    for (const line of lines) for (const run of clipLine(line, ring)) if (lengthOf(run) > 5) marks.push(...poly(run.length > 40 && !/wave|water|sea/.test(kind) ? [run[0]!, run[run.length - 1]!] : run, false));
    return marks.length ? finish(el, ctx, [leaf(marks.slice(0, 2600), classes(el, 'ink thin').replace(/^(?!.*\bthin\b)ink/, 'ink thin'), flat)]) : [];
  }

  function gauge(el: El, ctx: Ctx): Out[] {
    const label = (el.a.label ?? el.text).trim(), given = { ...el, a: { ...el.a, label: '' } }, size = num(el, 'size', 40), say = (x: number, y: number) => (label ? written(label, x, y, label.length * size * 0.62 + 14, size * 1.2, size, ctx) : []);
    if (el.tag === 'angle') {
      const o = point(el.a.at, ctx), p = point(el.a.a ?? el.a.from, ctx), q = point(el.a.b ?? el.a.to, ctx);
      if (!o || !p || !q) { note('an angle needs at, a and b'); return []; }
      const a0 = Math.atan2(p[1] - o[1], p[0] - o[0]), r = num(el, 'r', 70);
      let da = Math.atan2(q[1] - o[1], q[0] - o[0]) - a0;
      while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const ray = (t: number, s: number): P => [o[0] + Math.cos(t) * s, o[1] + Math.sin(t) * s], square = Math.abs(Math.abs(da) - Math.PI / 2) < 0.03 && el.a.round === undefined, s = r * 0.5;
      const e = ray(a0, s), f = ray(a0 + da, s);
      const m0 = ray(a0 + da / 2, square ? s * 1.42 + size * 0.75 : Math.abs(da) < 0.6 ? r + 14 + label.length * size * 0.32 : r + size * 0.85);
      return finish(given, ctx, [leaf(square ? poly([e, [e[0] + f[0] - o[0], e[1] + f[1] - o[1]], f], false) : poly([...Array(25)].map((_, i) => ray(a0 + da * i / 24, r)), false), classes(el, 'ink a-orange'), ctx), ...say(m0[0], m0[1])]);
    }
    const p = point(el.a.from, ctx), q = point(el.a.to, ctx);
    if (!p || !q) { note('a measure needs from and to'); return []; }
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u: P = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], off = num(el, 'off', 0), a: P = [p[0] - u[1] * off, p[1] + u[0] * off], b: P = [q[0] - u[1] * off, q[1] + u[0] * off], t = 15;
    const tick = (c: P): Seg[] => poly([[c[0] - u[1] * t, c[1] + u[0] * t], [c[0] + u[1] * t, c[1] - u[0] * t]], false);
    const away = off < 0 ? -1 : 1, clear = Math.abs(u[1]) * (label.length * size * 0.29 + 12) + Math.abs(u[0]) * size * 0.72 + 8;
    // Written in a gap of its own line where there is room, so it is never on top of anything else.
    const fits = Math.min(size, Math.abs(u[1]) > 0.7 ? size : (len - 64) / Math.max(1, label.length * 0.5)), gap = Math.abs(u[0]) * (label.length * fits * 0.5 + 24) + Math.abs(u[1]) * (fits * 1.25), mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (label && fits >= 24 && len > gap + 36) return finish(given, ctx, [leaf([...poly([a, [mid[0] - u[0] * gap / 2, mid[1] - u[1] * gap / 2]], false), ...poly([[mid[0] + u[0] * gap / 2, mid[1] + u[1] * gap / 2], b], false), ...tick(a), ...tick(b)], classes(el, 'ink a-ink'), ctx), ...written(label, mid[0], mid[1], label.length * fits * 0.62 + 14, fits * 1.2, fits, ctx)]);
    return finish(given, ctx, [leaf([...poly([a, b], false), ...tick(a), ...tick(b)], classes(el, 'ink a-ink'), ctx), ...say((a[0] + b[0]) / 2 - u[1] * away * clear, (a[1] + b[1]) / 2 + u[0] * away * clear)]);
  }

  /** Words broken into lines that fit a width, and the size they fit at. */
  function lines(text: string, w: number, size: number): string[] {
    const out: string[] = []; let line = '';
    for (const word of text.trim().split(/\s+/)) { if (line && (line.length + word.length + 1) * size * 0.46 > w) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word; }
    if (line) out.push(line);
    return out;
  }
  function bubble(el: El, ctx: Ctx): Out[] {
    const text = (el.a.text ?? el.text).trim(), size = num(el, 'size', 40), w = num(el, 'w', clamp(text.length * size * 0.5 + 70, 150, 460)), rows = lines(text, w - 50, size), h = Math.max(num(el, 'h', 0), rows.length * size * 1.15 + 46), [x, y] = corner(el, ctx, w, h), cx = x + w / 2, cy = y + h / 2, made: Out[] = [];
    const k = el.a.to && /^[A-Za-z][\w-]*$/.test(el.a.to) ? lookup(el.a.to) : undefined, to = k ? apply(inverse(ctx.m), lastCrossing(middle(k.box), apply(ctx.m, [cx, cy]), k.rings) ?? middle(k.box)) : point(el.a.to, ctx);
    if (/think|thought/.test(el.a.kind ?? '')) {
      if (to) for (const [t, r] of [[0.32, 9], [0.55, 14], [0.8, 20]] as const) { const edge: P = [cx + (to[0] - cx) * 0.5, y + h]; made.push(leaf(ellipse(to[0] + (edge[0] - to[0]) * t, to[1] + (edge[1] - to[1]) * t, r), 'ink f-white', ctx)); }
      const puffs = 11; const pts = [...Array(puffs * 2)].map((_, i): P => { const a = i / puffs * Math.PI, r = i % 2 ? 0.93 : 1.09; return [cx + Math.cos(a) * w * 0.55 * r, cy + Math.sin(a) * h * 0.6 * r]; });
      made.push(leaf(smooth(pts, pts.map((_, i) => i % 2 === 1), true), 'ink f-white', ctx));
    } else {
      // The tail grows out of the edge that faces the speaker.
      const body = flatten(rect(x, y, w, h, 34), 8)[0]!;
      if (to) { const hit = lastCrossing([cx, cy], to, [body]); if (hit) { const len = Math.hypot(to[0] - cx, to[1] - cy) || 1, reach = Math.min(1, Math.max(0, Math.hypot(to[0] - hit[0], to[1] - hit[1]) - 10) / (Math.hypot(to[0] - hit[0], to[1] - hit[1]) || 1)), tip: P = [hit[0] + (to[0] - hit[0]) * reach, hit[1] + (to[1] - hit[1]) * reach], i = body.reduce((best, p, j) => (Math.hypot(p[0] - hit[0], p[1] - hit[1]) < Math.hypot(body[best]![0] - hit[0], body[best]![1] - hit[1]) ? j : best), 0); void len; const keep = body.filter((p) => Math.hypot(p[0] - hit[0], p[1] - hit[1]) > 24), at = keep.findIndex((p) => body.indexOf(p) > i); keep.splice(at < 0 ? keep.length : at, 0, tip); made.push(leaf(poly(keep), 'ink f-white', ctx)); } else made.push(leaf(poly(body), 'ink f-white', ctx)); }
      else made.push(leaf(poly(body), 'ink f-white', ctx));
    }
    rows.forEach((line, i) => made.push(...written(line, cx, cy + (i - (rows.length - 1) / 2) * size * 1.15, w - 30, size * 1.2, size, ctx)));
    return finish({ ...el, a: { ...el.a, on: '' } }, ctx, made);
  }

  /** A magnifier: what is inside `of`, drawn large in a circle beside it. */
  function inset(el: El, ctx: Ctx): Out[] {
    const at = point(el.a.at, ctx) ?? [1200, 420], r = num(el, 'r', 230), of = point(el.a.of, ctx), spot = num(el, 'spot', 26), size = dry(el.kids, { m: ID }), made: Out[] = [];
    if (of) {
      const len = Math.hypot(at[0] - of[0], at[1] - of[1]) || 1, u: P = [(at[0] - of[0]) / len, (at[1] - of[1]) / len];
      for (const s of [-1, 1]) made.push(leaf(poly([[of[0] - u[1] * spot * s, of[1] + u[0] * spot * s], [at[0] - u[1] * r * s * 0.96 - u[0] * r * 0.28, at[1] + u[0] * r * s * 0.96 - u[1] * r * 0.28]], false), 'ink thin', ctx));
      made.push(leaf(ellipse(of[0], of[1], spot), 'ink', ctx));
    }
    const lens = leaf(ellipse(at[0], at[1], r), `ink ${/\bf-\w+/.exec(tidyClass(el.a.class ?? ''))?.[0] ?? 'f-white'}`, ctx);
    made.push(lens);
    if (size) {
      const b = size.box, m = mul(ctx.m, mul(shift(...at), mul(scaled(r * 1.52 / Math.max(1, Math.hypot(b.x1 - b.x0, b.y1 - b.y0))), shift(-(b.x0 + b.x1) / 2, -(b.y0 + b.y1) / 2))));
      made.push(...el.kids.flatMap((k) => draw(k, { ...ctx, m, at: undefined })));
    }
    return finish(el, ctx, made);
  }

  function person(el: El, ctx: Ctx): Out[] {
    const a = el.a, h = num(el, 'h', 260), dir = a.facing === 'left' || (a.flip !== undefined && a.flip !== 'y') ? -1 : 1, pose = POSES[a.pose ?? 'stand'] ?? POSES.stand!, id = a.id ?? `person${++auto}`;
    if (a.pose && !POSES[a.pose]) note(`no pose is called "${a.pose}"`);
    const own = (k: string, d: P): P => { const v = (a[k] ?? '').match(/-?[\d.]+/g)?.map(Number); return v?.length ? [v[0]!, v[1] ?? v[0]!] : d; };
    const arm1 = own('arm1', pose.arm1), arm2 = own('arm2', pose.arm2), leg1 = own('leg1', pose.leg1), leg2 = own('leg2', pose.leg2), lean = num(el, 'lean', pose.lean ?? 0), child = a.child !== undefined, r = h * (child ? 0.13 : 0.098), side = Boolean(pose.side);
    const go = (deg: number, len: number): P => [dir * Math.sin(deg * RAD) * len, Math.cos(deg * RAD) * len], add = (p: P, q: P): P => [p[0] + q[0], p[1] + q[1]];
    const upper = h * 0.165, fore = h * 0.155, thigh = h * (child ? 0.2 : 0.235), shin = thigh, trunk = h * 0.29, sw = h * (side ? 0.025 : 0.082), hw = h * (side ? 0.012 : 0.044);
    const hip: P = [0, 0], neck: P = [dir * Math.sin(lean * RAD) * trunk, -Math.cos(lean * RAD) * trunk], tilt = lean * 0.7 + (pose.head ?? 0) + num(el, 'nod', 0), head = add(neck, [dir * Math.sin(tilt * RAD) * (r * 1.32), -Math.cos(tilt * RAD) * (r * 1.32)]);
    const s1 = add(neck, [dir * sw, h * 0.028]), s2 = add(neck, [-dir * sw, h * 0.028]), h1 = add(hip, [dir * hw, 0]), h2 = add(hip, [-dir * hw, 0]);
    const chain = (o: P, [p, q]: P, l1: number, l2: number): [P, P, P] => { const k = add(o, go(p, l1)); return [o, k, add(k, go(q, l2))]; };
    let A1 = chain(s1, arm1, upper, fore), A2 = chain(s2, arm2, upper, fore); const L1 = chain(h1, leg1, thigh, shin), L2 = chain(h2, leg2, thigh, shin);
    const all = () => [...A1, ...A2, ...L1, ...L2, hip, neck, head];
    const foot = point(a.foot ?? a.at, ctx) ?? [num(el, 'x', num(el, 'cx', 800)), num(el, 'y', num(el, 'cy', 760))];
    const spin = num(el, 'rot', pose.turn ?? 0);
    if (spin) { const m = turned(spin * dir); for (const p of new Set(all())) { const q = apply(m, p); p[0] = q[0]; p[1] = q[1]; } }
    const low = spin ? Math.max(...all().map((p) => p[1])) + h * 0.06 : Math.max(L1[2][1], L2[2][1]) + h * 0.022, mid = spin ? (Math.min(...all().map((p) => p[0])) + Math.max(...all().map((p) => p[0]))) / 2 : 0;
    const move = (dx: number, dy: number) => { for (const p of new Set(all())) { p[0] += dx; p[1] += dy; } };
    move(foot[0] - mid, foot[1] - low);
    // A hand that reaches for something touches it: the arm is solved for the spot, and the body steps closer if it stands too far.
    const grab = (text: string | undefined, arm: [P, P, P]): [P, P, P] => {
      if (!text) return arm;
      const s = arm[0], k = /^[A-Za-z][\w-]*$/.test(text.trim()) ? lookup(text.trim()) : undefined;
      const to = k ? apply(inverse(ctx.m), lastCrossing(middle(k.box), apply(ctx.m, s), k.rings) ?? middle(k.box)) : point(text, ctx);
      if (!to) return arm;
      const reach = (upper + fore) * 0.985, dx = to[0] - s[0], dy = to[1] - s[1];
      if (Math.hypot(dx, dy) > reach) { const want = Math.abs(dy) < reach ? Math.abs(dx) - Math.sqrt(reach * reach - dy * dy) : 0; if (want > 0 && want < h * 0.9) move(Math.sign(dx) * want, 0); else if (want >= h * 0.9) note(`${id} stands too far away to reach`); }
      const d = clamp(Math.hypot(to[0] - s[0], to[1] - s[1]), Math.abs(upper - fore) + 1, reach), t = Math.atan2(to[1] - s[1], to[0] - s[0]), c = Math.acos(clamp((upper * upper + d * d - fore * fore) / (2 * upper * d), -1, 1));
      const one: P = [s[0] + Math.cos(t + c) * upper, s[1] + Math.sin(t + c) * upper], two: P = [s[0] + Math.cos(t - c) * upper, s[1] + Math.sin(t - c) * upper];
      return [s, one[1] > two[1] ? one : two, [s[0] + Math.cos(t) * d, s[1] + Math.sin(t) * d]];
    };
    A1 = grab(a.reach, A1); A2 = grab(a.reach2, A2);
    if (a.reach && a.reach2) A1 = grab(a.reach, A1);
    if (a.pose === 'think' && !a.reach && !a.arm1) A1 = grab(`${n(head[0] + dir * r * 0.35)},${n(head[1] + r * 0.98)}`, A1);
    const top = /\bf-\w+/.exec(tidyClass(a.class ?? ''))?.[0] ?? 'f-blue', skin = tidyClass(a.skin ?? 'f-orange').split(/\s/)[0]!.replace(/^(?!f-)/, 'f-'), trousers = tidyClass(a.legs ?? 'f-dark').replace(/^(?!f-)/, 'f-'), locks = tidyClass(a.haircolor ?? 'f-dark').replace(/^(?!f-)/, 'f-'), w = h * (child ? 0.9 : 1);
    const bone = (p: P[], widths: number[], c: string) => leaf(limb(p, widths), `ink ${c}`, ctx), named = (o: Out, k: string) => { o.id = `${id}-${k}`; known.set(o.id, measured([o])!); return o; };
    const shoe = (leg: [P, P, P], k: string) => { const [x, y] = leg[2], m = mul(shift(x, y), turned(spin * dir)); return named(leaf(moveSegs(poly([[-w * 0.022, -w * 0.022], [dir * w * 0.03, -w * 0.03], [dir * w * 0.078, w * 0.004], [dir * w * 0.078, w * 0.022], [-dir * w * 0.026, w * 0.022]]), m), 'ink f-dark', ctx), k); };
    const hand = (arm: [P, P, P], k: string) => named(leaf(ellipse(arm[2][0], arm[2][1], w * 0.026), `ink ${skin}`, ctx), k), arm = (q: [P, P, P], k: string) => [bone(q, [w * 0.058, w * 0.048, w * 0.036], top), hand(q, k)], leg = (q: [P, P, P], k: string) => [bone(q, [w * 0.085, w * 0.066, w * 0.05], a.dress === undefined ? trousers : skin), shoe(q, k)];
    const made: Out[] = [...arm(A2, 'hand2'), ...leg(L2, 'foot2'), ...leg(L1, 'foot1')];
    const chest: P = [neck[0] * 0.75 + hip[0] * 0.25, neck[1] * 0.75 + hip[1] * 0.25], hem = a.dress === undefined ? hip : add(hip, [(hip[0] - neck[0]) * 0.55, (hip[1] - neck[1]) * 0.55]);
    const down: P = [(hip[0] - neck[0]) / trunk, (hip[1] - neck[1]) / trunk], over = (t: number, half: number): P => [neck[0] + down[0] * trunk * t - down[1] * half * w, neck[1] + down[1] * trunk * t + down[0] * half * w], full = a.dress !== undefined, wide = side ? 0.062 : 0.09;
    void chest; void hem;
    const cut: Array<[number, number, boolean]> = full ? [[0, 0.03, false], [0.1, wide, false], [0.55, wide * 0.8, false], [1.62, 0.15, true]] : [[0, 0.03, false], [0.1, wide, false], [0.6, wide * 0.92, false], [1.1, wide * 0.94, true]];
    const edge = [...cut, ...cut.map(([t, half, hard]): [number, number, boolean] => [t, -half, hard]).reverse()];
    made.push(named(group(lit(smooth(edge.map(([t, half]) => over(t, half)), edge.map((q) => q[2]), true), `ink ${top}`, ctx)), 'body'));
    const [x, y] = head, face = dir * r * (side ? 0.34 : 0.14), mood = a.mood ?? a.look ?? 'happy', m = mul(shift(x, y), turned((spin + tilt * 0.6) * dir)), eye = (k: number) => moveSegs(ellipse(face + k * r * 0.3, -r * 0.06, r * 0.075, r * (/surprise|shock|scare/.test(mood) ? 0.17 : 0.11)), m);
    made.push(named(leaf(ellipse(x, y, r), `ink ${skin}`, ctx), 'head'));
    if (a.hair !== 'none') { const long = /long/.test(a.hair ?? ''), back = -dir, cap: P[] = [[back * r * 1.02, r * (long ? 1.25 : 0.12)], [back * r * 1.1, -r * 0.5], [0, -r * 1.2], [-back * r * 0.98, -r * 0.5], [-back * r * 0.62, -r * 0.42], [back * r * 0.1, -r * 0.5], [back * r * 0.62, r * (long ? 0.7 : 0)]]; made.push(leaf(moveSegs(smooth(cap, [true, false, false, true, false, false, true], true), m), `ink ${locks}`, ctx)); if (/bun/.test(a.hair ?? '')) made.push(leaf(moveSegs(ellipse(back * r * 0.8, -r * 1.05, r * 0.4), m), `ink ${locks}`, ctx)); }
    const smile = /sad|angry|scare|tired|worr/.test(mood) ? -0.2 : /neutral|calm|think/.test(mood) ? 0 : 0.24, mouth: Seg[] = /surprise|shock/.test(mood) ? ellipse(face, r * 0.46, r * 0.13, r * 0.17) : [{ c: 'M', p: [face - r * 0.24, r * (0.42 - smile * 0.3)] }, { c: 'C', p: [face - r * 0.1, r * (0.42 + smile), face + r * 0.1, r * (0.42 + smile), face + r * 0.24, r * (0.42 - smile * 0.3)] }];
    if (h > 110) made.push(leaf([...eye(-1), ...eye(1)], 'ink thin f-dark', ctx), leaf(moveSegs(mouth, m), 'ink thin a-ink', ctx));
    if (h > 110 && /angry/.test(mood)) made.push(leaf(moveSegs(poly([[face - r * 0.5, -r * 0.42], [face - r * 0.12, -r * 0.26]], false).concat(poly([[face + r * 0.5, -r * 0.42], [face + r * 0.12, -r * 0.26]], false)), m), 'ink thin a-ink', ctx));
    made.push(...arm(A1, 'hand1'));
    return finish({ ...el, a: { ...a, id, rot: '', flip: undefined as unknown as string } }, ctx, made, true);
  }

  // ---- exact graphs ---------------------------------------------------------------
  const value = (s: string | undefined, d: number) => { if (s === undefined) return d; const v = formula(s)?.({}); return v !== undefined && Number.isFinite(v) ? v : d; };
  const range = (s: string | undefined, d: P): P => { if (!s) return d; const [a, b] = s.split(/\.\.|\bto\b|,|\s+(?=-?[\d.])/).map((q) => q.trim()); const lo = value(a, d[0]), hi = value(b, d[1]); return hi > lo ? [lo, hi] : d; };
  function steps(lo: number, hi: number, want: number): number[] {
    const raw = (hi - lo) / want, p = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw - 1e-9) ?? raw, out: number[] = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    return out;
  }
  const shortNumber = (v: number) => (Math.abs(v) >= 1e9 ? `${+(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e4 ? `${+(v / 1e3).toFixed(1)}k` : String(+v.toPrecision(4)).replace('-', '−'));
  const pairs = (s: string): P[] => { const v = (s.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number), out: P[] = []; for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i]!, v[i + 1]!]); return out; };
  function graph(el: El, ctx: Ctx): Out[] {
    // A graph may be drawn in beats: what stands in one keeps its sentence.
    if (el.kids.some((k) => k.tag === 'beat' || k.tag === 'g')) el = { ...el, kids: el.kids.flatMap((k) => (k.tag === 'beat' || k.tag === 'g' ? k.kids.map((c) => ({ ...c, a: { ...c.a, ...(k.a.n ? { beat: k.a.n } : {}) } })) : [k])) };
    const box = (el.a.box ?? '').match(/-?[\d.]+/g)?.map(Number) ?? [], [bx = num(el, 'x0', 260), by = 110, bw = num(el, 'w', 1080), bh = num(el, 'h', 600)] = box, id = el.a.id ?? `plot${++auto}`, inner = { ...ctx, at: undefined };
    // Ranges the model left out are read off what it asked to be plotted.
    const bars = el.kids.find((k) => k.tag === 'bars'), rows = (bars?.a.data ?? '').split(/[;,\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => { const [name = '', v = '0', cls] = s.split(':').map((q) => q.trim()); return { name, v: value(v, 0), cls }; });
    const data = el.kids.filter((k) => k.a.data && k.tag !== 'bars').flatMap((k) => pairs(k.a.data!)), dots = el.kids.filter((k) => k.tag === 'dot' && k.a.at).flatMap((k) => pairs(k.a.at!)), every = [...data, ...dots];
    const [x0, x1] = range(el.a.x, bars ? [0, Math.max(1, rows.length)] : every.length ? [Math.min(0, ...every.map((p) => p[0])), Math.max(...every.map((p) => p[0])) || 1] : [-5, 5]);
    let [y0, y1]: P = [0, 1];
    if (el.a.y) [y0, y1] = range(el.a.y, [0, 1]);
    else {
      const seen = [...every.map((p) => p[1]), ...rows.map((q) => q.v)];
      for (const k of el.kids) for (const src of [k.a.fn, k.a.fn2]) { const f = src ? formula(src) : undefined; if (f) for (let i = 0; i <= 60; i++) { const v = f({ x: x0 + (x1 - x0) * i / 60, t: x0 + (x1 - x0) * i / 60 }); if (Number.isFinite(v)) seen.push(v); } }
      seen.sort((p, q) => p - q);
      const lo = seen[Math.floor(seen.length * 0.02)] ?? 0, hi = seen[Math.ceil(seen.length * 0.98) - 1] ?? 1, pad = (hi - lo || 1) * 0.08;
      y0 = lo >= 0 && lo < hi * 0.6 ? 0 : lo - pad; y1 = hi <= 0 ? 0 : hi + pad;
      if (y1 <= y0) y1 = y0 + 1;
    }
    const plot: Plot = { x: (v) => bx + (v - x0) / (x1 - x0) * bw, y: (v) => by + bh - (v - y0) / (y1 - y0) * bh, x0, x1, y0, y1, box: { x0: bx, y0: by, x1: bx + bw, y1: by + bh }, id }, made: Out[] = [];
    known.set(id, { box: plot.box, rings: [flatten(rect(bx, by, bw, bh))[0]!], plot });
    const ox = clamp(0, x0, x1), oy = clamp(0, y0, y1), zeroY = plot.y(oy), zeroX = plot.x(ox);
    const names = (s: string | undefined) => (s && !/^(no|none|off|0)$/i.test(s) ? s.trim().split(/[;,]+|\s+/).filter(Boolean).map((q) => { const [v = '', t] = q.split(':'); return { v: value(v, NaN), t: t ?? v }; }) : undefined), none = (s: string | undefined) => s !== undefined && /^(no|none|off|0)?$/i.test(s) || el.a.ticks !== undefined && /^(no|none|off|0)$/i.test(el.a.ticks);
    const xt = bars || none(el.a.xticks) ? [] : names(el.a.xticks)?.filter((q) => Number.isFinite(q.v)) ?? steps(x0, x1, 6).map((v) => ({ v, t: shortNumber(v) })), yt = none(el.a.yticks) ? [] : names(el.a.yticks)?.filter((q) => Number.isFinite(q.v)) ?? steps(y0, y1, 5).map((v) => ({ v, t: shortNumber(v) })), size = clamp(bh / 15, 22, 34);
    if (el.a.grid !== undefined) made.push(leaf([...xt.flatMap((q) => poly([[plot.x(q.v), by], [plot.x(q.v), by + bh]], false)), ...yt.flatMap((q) => poly([[bx, plot.y(q.v)], [bx + bw, plot.y(q.v)]], false))], 'ink thin dash', inner));
    const axes = [leaf(poly([[bx - 6, zeroY], [bx + bw + 28, zeroY]], false), 'arrow a-ink', inner), leaf(poly([[zeroX, by + bh + 6], [zeroX, by - 28]], false), 'arrow a-ink', inner)];
    const xs = xt.filter((q) => q.v <= x1 + 1e-9 && q.v >= x0 - 1e-9 && (Math.abs(q.v) > 1e-9 || oy === y0)), ys = yt.filter((q) => q.v <= y1 + 1e-9 && q.v >= y0 - 1e-9 && (Math.abs(q.v) > 1e-9 || ox === x0));
    if (xs.length || ys.length) axes.push(leaf([...xs.flatMap((q) => poly([[plot.x(q.v), zeroY - 8], [plot.x(q.v), zeroY + 8]], false)), ...ys.flatMap((q) => poly([[zeroX - 8, plot.y(q.v)], [zeroX + 8, plot.y(q.v)]], false))], 'ink', inner));
    made.push(group(axes));
    for (const q of xs) made.push(...written(q.t, plot.x(q.v), zeroY + 14 + size * 0.6, Math.max(60, bw / Math.max(1, xs.length) - 8), size * 1.2, size, inner));
    for (const q of ys) { const w = Math.max(34, q.t.length * size * 0.56); made.push(...written(q.t, zeroX - 16 - w / 2, plot.y(q.v), w, size * 1.2, size, inner)); }
    const xn = el.a.xname, yn = el.a.yname, title = size * 1.18;
    if (xn) { const w = xn.length * title * 0.56 + 10; made.push(...(xn.length < 4 && bx + bw + 44 + w < 1590 ? written(xn, bx + bw + 44 + w / 2, zeroY, w, title * 1.2, title, inner) : written(xn, bx + bw + 28 - w / 2, zeroY + (xs.length || bars ? size * 1.25 : 0) + 18 + title * 0.62, w, title * 1.2, title, inner))); }
    if (yn) { const w = yn.length * title * 0.56 + 10; made.push(...written(yn, Math.max(w / 2 + 20, zeroX), by - 40 - title * 0.6, w, title * 1.2, title, inner)); }
    const main = finish({ tag: 'plot', a: { id }, kids: [], text: '' }, { ...ctx }, made);
    known.set(id, { box: plot.box, rings: [flatten(rect(bx, by, bw, bh))[0]!], plot });
    if (bars) {
      const slot = bw / Math.max(1, rows.length), tint = colourOf(bars), hue = ['f-blue', 'f-orange', 'f-green', 'f-red', 'f-purple', 'f-yellow'], own: Out[] = [];
      rows.forEach((q, i) => {
        const cx = bx + slot * (i + 0.5), w = slot * 0.62, top = plot.y(clamp(Math.max(q.v, oy), y0, y1)), bottom = plot.y(clamp(Math.min(q.v, oy), y0, y1)), bar = finish({ tag: 'bar', a: { id: `${bars.a.id ?? id + '-bar'}-${i + 1}`, ...(bars.a.anim ? { anim: bars.a.anim } : {}) }, kids: [], text: '' }, inner, lit(rect(cx - w / 2, top, w, Math.max(1, bottom - top)), `ink ${q.cls ? tidyClass(q.cls.replace(/^(?!f-)/, 'f-')) : /^(blue|red|green|yellow|orange|purple|brown|grey)\b/i.test(q.name) ? `f-${/^\w+/.exec(q.name)![0].toLowerCase()}` : tint ? `f-${tint}` : hue[i % hue.length]}`, ctx));
        own.push(...bar, ...written(q.name, cx, by + bh + 14 + size * 0.65, slot - 6, size * 1.25, size * 1.05, inner));
        if (bars.a.values !== undefined) own.push(...written(shortNumber(q.v), cx, top - size * 0.8, slot - 6, size * 1.2, size, inner));
      });
      main.push(...finish({ ...bars, a: { id: bars.a.id ?? `${id}-bars`, ...(bars.a.gone !== undefined ? { gone: bars.a.gone } : {}) } }, ctx, own));
    }
    main.push(...el.kids.filter((k) => k !== bars).flatMap((k) => draw(k, { ...ctx, plot, ...(k.a.beat ? { at: k.a.beat } : {}) })));
    return finish({ ...el, a: { ...(el.a.gone ? { gone: el.a.gone } : {}), ...(el.a.label ? { label: el.a.label, id: `${id}-all` } : {}) } }, ctx, main);
  }
  /** A formula or a table of points on the graph it sits in, cut where it leaves the frame. */
  function curve(el: El, ctx: Ctx): Out[] {
    // Outside its graph: the one it names, or the last one drawn.
    const g = ctx.plot ?? known.get(el.a.plot ?? el.a.in ?? /^\s*([A-Za-z][\w-]*):/.exec(el.a.at ?? '')?.[1] ?? '')?.plot ?? [...known.values()].reverse().find((k) => k.plot)?.plot;
    if (!g) { note(`<${el.tag}> belongs inside a <plot>`); return []; }
    const sample = (src: string | undefined): P[] | undefined => {
      const f = src ? formula(src) : undefined;
      if (src && !f) note(`the formula "${src}" could not be read`);
      if (!f) return undefined;
      const a = value(el.a.from, g.x0), b = value(el.a.to, g.x1);
      return [...Array(241)].map((_, i): P => { const x = a + (b - a) * i / 240; return [x, f({ x, t: x })]; });
    };
    if (el.tag === 'dot') {
      const at = el.a.fn && el.a.x !== undefined ? [[value(el.a.x, 0), formula(el.a.fn)?.({ x: value(el.a.x, 0) }) ?? 0] as P] : pairs((el.a.at ?? el.a.data ?? '').replace(/[A-Za-z][\w-]*:/g, ''));
      if (!at.length) return [];
      const made = at.map((p) => leaf(ellipse(g.x(p[0]), g.y(p[1]), num(el, 'r', 11)), classes(el, 'ink f-red'), ctx));
      if (el.a.drop !== undefined) made.unshift(leaf(at.flatMap((p) => poly([[g.x(p[0]), g.y(clamp(0, g.y0, g.y1))], [g.x(p[0]), g.y(p[1])], [g.x(clamp(0, g.x0, g.x1)), g.y(p[1])]], false)), 'ink thin dash', ctx));
      return finish(el, ctx, made);
    }
    if (el.tag === 'area') {
      const strips = clamp(Math.round(num(el, 'strips', 0)), 0, 80), f = strips && el.a.fn ? formula(el.a.fn) : undefined;
      if (f) {
        const a = value(el.a.from, g.x0), b = value(el.a.to, g.x1), w = (b - a) / strips, zero = g.y(clamp(0, g.y0, g.y1)), side = el.a.side === 'left' ? 0 : el.a.side === 'right' ? 1 : 0.5;
        return finish(el, ctx, [...Array(strips)].map((_, i) => { const x = a + (i + side) * w, y = g.y(clamp(f({ x, t: x }), g.y0, g.y1)); return leaf(rect(g.x(a + i * w), Math.min(y, zero), g.x(a + (i + 1) * w) - g.x(a + i * w), Math.max(1, Math.abs(zero - y))), classes(el, 'ink f-yellow'), ctx); }));
      }
      const top = sample(el.a.fn) ?? pairs(el.a.data ?? ''), under = sample(el.a.fn2) ?? [...top].map((p): P => [p[0], 0]), ok = top.filter((p, i) => Number.isFinite(p[1]) && Number.isFinite(under[i]?.[1] ?? NaN)), low = under.filter((p, i) => Number.isFinite(p[1]) && Number.isFinite(top[i]?.[1] ?? NaN));
      if (ok.length < 2) return [];
      const to = (p: P): P => [g.x(p[0]), g.y(clamp(p[1], g.y0, g.y1))];
      return finish(el, ctx, [leaf(poly([...ok.map(to), ...low.map(to).reverse()]), classes(el, 'ink thin f-yellow'), ctx)]);
    }
    const table = el.a.data ? pairs(el.a.data) : undefined, pts = sample(el.a.fn) ?? table ?? [], runs: P[][] = [];
    let run: P[] = [], span = (g.y1 - g.y0);
    if (el.a.data && !el.a.fn) { const at = pts.map((p): P => [g.x(p[0]), g.y(p[1])]); return at.length > 1 ? finish(el, ctx, [leaf(el.a.straight !== undefined ? poly(at, false) : smooth(at, at.map(() => false), false), classes(el, 'ink a-blue'), ctx)]) : []; }
    pts.forEach((p, i) => {
      const y = p[1], ok = Number.isFinite(y) && y >= g.y0 - span * 1e-6 && y <= g.y1 + span * 1e-6, was = pts[i - 1];
      const edge = (q: P, o: P): P | undefined => { const lim = o[1] > g.y1 ? g.y1 : g.y0; if (!Number.isFinite(o[1]) || Math.abs(o[1] - q[1]) > span * 4) return undefined; const t = (lim - q[1]) / (o[1] - q[1]); return [q[0] + (o[0] - q[0]) * t, lim]; };
      if (ok) { if (!run.length && was && Number.isFinite(was[1])) { const e = edge(p, was); if (e) run.push(e); } run.push(p); } else { if (run.length && was) { const e = edge(was, p); if (e) run.push(e); } if (run.length > 1) runs.push(run); run = []; }
    });
    if (run.length > 1) runs.push(run);
    if (!runs.length) { note('a curve never enters its graph'); return []; }
    return finish(el, ctx, [leaf(runs.flatMap((q) => poly(q.map((p): P => [g.x(p[0]), g.y(p[1])]), false)), classes(el, 'ink a-blue'), ctx)]);
  }

  // ---- things joined to things ------------------------------------------------------
  function net(el: El, ctx: Ctx): Out[] {
    interface Node { id: string; text: string; cls: string; p: P; fixed: boolean; w: number; h: number; part?: El }
    const cut = (s: string) => s.split(/[;\n]+/).length > 1 ? s.split(/[;\n]+/) : s.split(/,(?![^@]*,?\d*$)|,/), id = el.a.id ?? `net${++auto}`, base = /\bf-\w+/.exec(tidyClass(el.a.class ?? ''))?.[0] ?? 'f-blue', inner = { ...ctx, at: undefined }, nodes = new Map<string, Node>();
    const add = (raw: string) => {
      const pos = /@\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(raw), bits = raw.replace(/@\s*-?[\d.]+\s*,\s*-?[\d.]+/, '').split(':').map((s) => s.trim()), key = (bits[0] ?? '').replace(/[^\w-]/g, '-');
      if (!key || nodes.has(key)) return;
      const cls = bits.slice(1).find((s) => /^f-/.test(s)), use = bits.find((s) => parts.has(s)), text = use ? '' : bits.slice(1).find((s) => !/^f-/.test(s)) ?? bits[0]!;
      nodes.set(key, { id: key, text, cls: cls ? tidyClass(cls) : base, p: pos ? [Number(pos[1]), Number(pos[2])] : [0, 0], fixed: Boolean(pos), w: 0, h: 0, part: use ? parts.get(use) : undefined });
    };
    cut(el.a.nodes ?? '').map((s) => s.trim()).filter(Boolean).forEach(add);
    const edges = (el.a.edges ?? '').split(/[;,\n]+|\s+(?=[\w-]+\s*(?:<?->?|[>=#~]))/).map((s) => s.trim()).filter(Boolean).flatMap((s) => {
      const [body = '', text] = s.split(':'), chain = body.split(/\s*(->|=>|<->|[->=#~])\s*/), out: Array<{ a: string; b: string; kind: string; text?: string }> = [];
      for (let i = 0; i + 2 < chain.length; i += 2) if (chain[i] && chain[i + 2]) { add(chain[i]!); add(chain[i + 2]!); out.push({ a: chain[i]!.replace(/[^\w-]/g, '-'), b: chain[i + 2]!.replace(/[^\w-]/g, '-'), kind: chain[i + 1]!, text: text?.trim() }); }
      return out;
    }).filter((e) => nodes.has(e.a) && nodes.has(e.b) && e.a !== e.b);
    const list = [...nodes.values()], box = (el.a.box ?? '').match(/-?[\d.]+/g)?.map(Number) ?? [], [bx = 160, by = 100, bw = 1280, bh = 700] = box;
    if (!list.length) return [];
    const size = num(el, 'size', 0), room = Math.sqrt(bw * bh / list.length), type = clamp(room * 0.13, 24, 44), word = Math.max(...list.map((q) => Math.min(12, q.text.length)));
    for (const q of list) { q.h = size || clamp(room * 0.42, 54, 130); q.w = q.part ? q.h * 1.3 : Math.max(q.h, Math.min(word, 12) * type * 0.62 + 26); if (q.text.length <= 3 && word <= 3) q.w = q.h; }
    const outOf = (k: string) => edges.filter((e) => e.a === k).map((e) => e.b), into = (k: string) => edges.filter((e) => e.b === k).map((e) => e.a);
    const isTree = edges.length === list.length - 1 && list.every((q) => into(q.id).length <= 1), wanted = el.a.layout ?? (isTree ? 'tree' : 'layers'), asked = /right|across|lr/i.test(el.a.dir ?? '');
    let right = asked;
    const place = (u: Map<string, P>) => { // into the box, from whatever units the layout used
      const free = list.filter((q) => !q.fixed), b = boxOf(free.map((q) => u.get(q.id)!)), W = Math.max(...list.map((q) => q.w)), H = Math.max(...list.map((q) => q.h));
      for (const q of free) { let [x, y] = u.get(q.id)!; x = b.x1 > b.x0 ? (x - b.x0) / (b.x1 - b.x0) : 0.5; y = b.y1 > b.y0 ? (y - b.y0) / (b.y1 - b.y0) : 0.5; if (right) [x, y] = [y, x]; q.p = [bx + W / 2 + x * (bw - W), by + H / 2 + y * (bh - H)]; }
    };
    const at = new Map<string, P>();
    if (/ring|circle|cycle/.test(wanted)) list.forEach((q, i) => { const t = i / list.length * 2 * Math.PI; at.set(q.id, right ? [-Math.cos(t), Math.sin(t)] : [Math.sin(t), -Math.cos(t)]); });
    else if (/spring|force|free/.test(wanted)) {
      const rnd = seeded(list.length * 77 + edges.length); list.forEach((q, i) => at.set(q.id, [Math.cos(i * 2.4) * (1 + rnd()), Math.sin(i * 2.4) * (1 + rnd())]));
      for (let k = 0; k < 260; k++) { const f = new Map(list.map((q) => [q.id, [0, 0] as P])), cool = 0.12 * (1 - k / 260); for (const p of list) for (const q of list) if (p !== q) { const a = at.get(p.id)!, b = at.get(q.id)!, dx = a[0] - b[0], dy = a[1] - b[1], d = Math.max(0.05, Math.hypot(dx, dy)); f.get(p.id)![0] += dx / d / d; f.get(p.id)![1] += dy / d / d; } for (const e of edges) { const a = at.get(e.a)!, b = at.get(e.b)!, dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy); f.get(e.a)![0] += dx * d; f.get(e.a)![1] += dy * d; f.get(e.b)![0] -= dx * d; f.get(e.b)![1] -= dy * d; } for (const q of list) { const v = f.get(q.id)!, d = Math.hypot(...v) || 1, p = at.get(q.id)!; p[0] += v[0] / d * Math.min(d, cool * 4); p[1] += v[1] / d * Math.min(d, cool * 4); } }
    } else {
      // Rows by longest way from a start; a loop's last edge is not followed. Then each row is ordered to keep its lines from crossing.
      const depth = new Map<string, number>(), busy = new Set<string>();
      const deep = (k: string): number => { if (depth.has(k)) return depth.get(k)!; if (busy.has(k)) return 0; busy.add(k); const d = Math.max(-1, ...into(k).filter((q) => !busy.has(q)).map(deep)) + 1; busy.delete(k); depth.set(k, d); return d; };
      const starts = list.filter((q) => !into(q.id).length); (starts.length ? starts : list.slice(0, 1)).forEach((q) => deep(q.id)); if (!starts.length) { let ring = [list[0]!.id], d = 0; const seen = new Set(ring); while (ring.length) { ring.forEach((k) => depth.set(k, d)); d++; ring = ring.flatMap(outOf).filter((k) => !seen.has(k) && seen.add(k)); } }
      list.forEach((q) => deep(q.id));
      const rowsOf: string[][] = []; for (const q of list) (rowsOf[depth.get(q.id)!] ??= []).push(q.id);
      const rowsAll = rowsOf.filter(Boolean);
      if (/tree/.test(wanted) || isTree) {
        let next = 0; const done = new Set<string>(); const lay = (k: string): number => { done.add(k); const kids = outOf(k).filter((q) => !done.has(q)); const xs = kids.map(lay), x = xs.length ? (xs[0]! + xs[xs.length - 1]!) / 2 : next++; at.set(k, [x, depth.get(k)!]); return x; };
        list.filter((q) => !into(q.id).length).forEach((q) => { if (!done.has(q.id)) lay(q.id); }); list.forEach((q) => { if (!done.has(q.id)) lay(q.id); });
      } else {
        for (let k = 0; k < 6; k++) for (const [i, row] of rowsAll.entries()) { const near = rowsAll[k % 2 ? i + 1 : i - 1]; if (!near) continue; const mid = (q: string) => { const v = (k % 2 ? outOf(q) : into(q)).map((z) => near.indexOf(z)).filter((z) => z >= 0); return v.length ? v.reduce((s, z) => s + z, 0) / v.length / near.length : row.indexOf(q) / row.length; }; const key = new Map(row.map((q) => [q, mid(q)])); row.sort((p, q) => key.get(p)! - key.get(q)!); }
        const widest = Math.max(...rowsAll.map((row) => row.length)); rowsAll.forEach((row, y) => row.forEach((q, i) => at.set(q, [(i + 0.5) / row.length * widest, y])));
      }
    }
    if (!/ring|circle|cycle|spring|force|free/.test(wanted)) {
      const free = list.filter((q) => !q.fixed && at.has(q.id)), deepest = new Set(free.map((q) => at.get(q.id)![1])).size, across = Math.max(1, ...[...new Set(free.map((q) => at.get(q.id)![1]))].map((y) => free.filter((q) => at.get(q.id)![1] === y).length));
      if (!el.a.dir && !isTree && bh / deepest < 170 && bw / deepest > bh / deepest) right = true;
      const tall = right ? bh / across * 0.7 : bh / deepest * 0.52, wide = right ? bw / deepest * 0.62 : bw / across * 0.86;
      for (const q of list) { const s = Math.min(1, tall / q.h), t = Math.min(1, wide / q.w); q.h *= s; q.w = q.w * t; if (q.w < q.h) q.h = q.w; }
    }
    place(at);
    const drawnNodes = list.flatMap((q) => {
      const e: El = { tag: 'node', a: { id: `${id}-${q.id}`, ...(q.text && !q.part ? { on: q.text, size: n(Math.min(type * (q.text.length <= 3 && word <= 3 ? 1.25 : 1), q.w * 1.7 / Math.max(3, q.text.length))) } : {}) }, kids: [], text: '' };
      const made = q.part ? put({ tag: 'put', a: { at: `${q.p[0]},${q.p[1]}`, size: n(q.h * 1.3), id: `${id}-${q.id}` }, kids: [], text: '' }, inner, q.part) : finish(e, inner, lit(q.w > q.h * 1.15 ? rect(q.p[0] - q.w / 2, q.p[1] - q.h / 2, q.w, q.h, q.h * 0.42) : ellipse(q.p[0], q.p[1], q.w / 2, q.h / 2), `ink ${q.cls}`, ctx));
      if (!known.has(q.id) || known.get(q.id) === undefined) { const k = known.get(`${id}-${q.id}`); if (k) known.set(q.id, k); } else if (known.has(`${id}-${q.id}`)) known.set(q.id, known.get(`${id}-${q.id}`)!);
      return made;
    });
    const twice = new Set(edges.map((e) => `${e.a}>${e.b}`)), hue = colourOf({ tag: '', a: { class: el.a.line ?? 'a-ink' }, kids: [], text: '' }) ?? 'ink';
    const joins = edges.flatMap((e, i) => {
      const arrow = />/.test(e.kind), lines = e.kind === '=' ? [-7, 7] : e.kind === '#' ? [-12, 0, 12] : [0], bent = twice.has(`${e.b}>${e.a}`) ? '46' : '0', p = nodes.get(e.a)!.p, q = nodes.get(e.b)!.p, len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return lines.flatMap((o, k) => link({ tag: 'link', a: { from: o ? `${n(p[0] - (q[1] - p[1]) / len * o)},${n(p[1] + (q[0] - p[0]) / len * o)}` : `${id}-${e.a}`, to: o ? `${n(q[0] - (q[1] - p[1]) / len * o)},${n(q[1] + (q[0] - p[0]) / len * o)}` : `${id}-${e.b}`, class: arrow ? `arrow a-${hue}` : `ink a-${hue}${e.kind === '~' ? ' dash' : ''}`, bend: bent, id: `${id}-e${i + 1}${k ? `-${k}` : ''}`, ...(e.text && !k ? { label: e.text } : {}), ...(el.a.flow !== undefined && !o ? { anim: 'flow', count: '3' } : {}) }, kids: [], text: '' }, inner));
    });
    const behind = (o: Out) => { const line = o.segs ? flatten(o.segs, 20)[0] ?? [] : []; return line.slice(2, -2).some((p) => list.some((q) => { const k = known.get(`${id}-${q.id}`)?.box; return k && p[0] > k.x0 + 6 && p[0] < k.x1 - 6 && p[1] > k.y0 + 6 && p[1] < k.y1 - 6; })); }, under = joins.filter(behind);
    return finish({ ...el, a: { ...el.a, id, on: '' } }, ctx, [...under, ...drawnNodes, ...joins.filter((o) => !under.includes(o))]);
  }

  // ---- one element --------------------------------------------------------------------
  function draw(el: El, given: Ctx): Out[] {
    const a = el.a;
    let ctx = given;
    // When it is drawn: data-at="2", or at="2" where a place would be "x,y".
    if (a.at !== undefined && /^\s*\d+\s*$/.test(a.at)) { ctx = { ...ctx, at: a.at.trim() }; el = { ...el, a: { ...a } }; delete el.a.at; } else if (a.n !== undefined && el.tag === 'beat') ctx = { ...ctx, at: String(Math.max(0, Math.round(num(el, 'n', 0)))) };
    if (el.a.transform) ctx = { ...ctx, m: mul(ctx.m, parseTransform(el.a.transform)) };
    const e = el.a, one = (segs: Seg[]) => { const c = classes(el); return finish(el, ctx, lit(segs, c, ctx, isFlat(el))); };
    switch (el.tag) {
      case 'beat': case 'g': case 'svg': case 'a': case 'layer': {
        let m = ctx.m;
        if (el.tag !== 'beat' && e.at) { const p = point(e.at, ctx); if (p) m = mul(m, shift(...p)); }
        if (e.scale && e.anim !== 'go') m = mul(m, scaled(num(el, 'scale', 1)));
        const made = el.kids.flatMap((k) => draw(k, { ...ctx, m, at: undefined }));
        // A beat's label for something drawn earlier belongs to this beat, not to that one.
        const texts = made.filter((o) => o.tag === 'text' && o.own), rest = made.filter((o) => !(o.tag === 'text' && o.own));
        for (const t of texts) if (ctx.at !== undefined && t.data.at === undefined) t.data.at = ctx.at;
        // It leaves with its group too.
        if (e.gone !== undefined) { const gone = Math.max(0, Math.round(num(el, 'gone', 99))); for (const t of texts) if (!(Number(t.data.gone) <= gone)) t.data.gone = String(gone); }
        if (!rest.length) return texts;
        const g = finish({ ...el, a: { ...e, at: '' } }, ctx, [group(rest)]);
        return [...g, ...texts];
      }
      case 'part': case 'symbol': case 'defs': case 'title': case 'desc': case 'style': case 'script': return [];
      case 'rect': { const w = num(el, 'width', num(el, 'w', 100)), h = num(el, 'height', num(el, 'h', 100)), p = e.at || e.foot ? corner(el, ctx, w, h) : [coord(el, 'x', 0, ctx), coord(el, 'y', 0, ctx)]; return one(rect(p[0]!, p[1]!, w, h, num(el, 'rx', num(el, 'ry', 0)))); }
      case 'circle': case 'ellipse': { const p = point(e.at, ctx) ?? [coord(el, 'cx', 0, ctx), coord(el, 'cy', coord({ ...el, a: { cy: el.a.cx ?? '' } }, 'cy', 0, ctx), ctx)]; return one(ellipse(p[0], p[1], num(el, 'rx', num(el, 'r', 40)), num(el, 'ry', num(el, 'r', num(el, 'rx', 40))))); }
      case 'line': { const p = point(e.from, ctx) ?? [coord(el, 'x1', 0, ctx), coord(el, 'y1', 0, ctx)], q = point(e.to, ctx) ?? [coord(el, 'x2', 0, ctx), coord(el, 'y2', 0, ctx)]; return one(poly([p, q], false)); }
      case 'polyline': case 'polygon': { const pts = spots(e.points ?? e.pts, ctx).map((s) => s.p); return pts.length > 1 ? one(poly(pts, el.tag === 'polygon')) : []; }
      case 'path': { const segs = parsePath(e.d ?? ''); return segs.length > 1 ? one(segs) : []; }
      case 'shape': return shape(el, ctx);
      case 'limb': return limbs(el, ctx);
      case 'link': case 'arrow': return link(el, ctx);
      case 'wave': return wave(el, ctx);
      case 'solid': return solid(el, ctx);
      case 'pie': case 'sector': return pie(el, ctx);
      case 'cells': case 'grid': return cells(el, ctx);
      case 'tex': return texture(el, ctx);
      case 'measure': case 'angle': return gauge(el, ctx);
      case 'bubble': return bubble(el, ctx);
      case 'inset': return inset(el, ctx);
      case 'person': return person(el, ctx);
      case 'plot': return graph(el, ctx);
      case 'curve': case 'area': case 'dot': return curve(el, ctx);
      case 'net': return net(el, ctx);
      case 'repeat': return repeat(el, ctx);
      case 'put': case 'use': {
        const name = (e.part ?? e.href ?? e['xlink:href'] ?? '').replace(/^#/, ''), part = parts.get(name);
        if (!part) { note(`no part is called "${name}"`); return []; }
        return put(el, ctx, part);
      }
      case 'text': case 'label': case 'on': case 'eq': {
        const c = el.tag === 'text' ? /\b(eq|on)\b/.exec(e.class ?? '')?.[1] ?? 'label' : el.tag, body = el.text.trim() || el.kids.map((k) => k.text).join(' ').trim() || e.text || '', target = (e.for ?? '').replace(/^#/, '');
        if (!body) return [];
        // Writing leaves when it is told to, like anything else.
        const gone: Record<string, string> = e.gone !== undefined ? { gone: String(Math.max(0, Math.round(num(el, 'gone', 99)))) } : {};
        if (c === 'eq') return [{ tag: 'text', cls: 'eq', text: chemistry(body).replace(/\s{3,}/g, '\u2003\u2003'), data: { ...gone, ...(ctx.at !== undefined ? { at: ctx.at } : {}) }, kids: [], own: 1 }];
        // A name for a place on the paper rather than for a part stands beside that place.
        const spotted = target && !known.has(target) && /[\d.@:]/.test(target) && !/^[A-Za-z][\w-]*$/.test(target) ? point(target, ctx) : undefined;
        if (spotted && c === 'label') { const id = `k${++auto}`; return finish({ tag: 'g', a: { id, label: body, ...wanted(e), ...gone }, kids: [], text: '' }, ctx, [leaf(ellipse(spotted[0], spotted[1], 6, 6), 'ink ghost', ctx)]); }
        const k = target ? lookup(target) : undefined;
        // A word given a place instead of a part is written there.
        if (!k) { const p = point(e.at, ctx) ?? (e.x && e.y ? [num(el, 'x', 0), num(el, 'y', 0)] as P : undefined); if (!p) { note(`"${body}" names nothing that is drawn`); return []; } const s = num(el, 'size', 40); return finish({ tag: 'g', a: gone, kids: [], text: '' }, ctx, written(body, p[0], p[1], body.length * s * 0.6 + 16, s * 1.25, s, ctx)); }
        const real = known.has(target) ? target : [...known.keys()].find((q) => q.toLowerCase().replace(/[^a-z0-9]/g, '') === target.toLowerCase().replace(/[^a-z0-9]/g, '')) ?? target;
        return [{ ...words(c, body, real, num(el, 'size', 0) > 8 ? num(el, 'size', 0) : undefined), own: 1, data: { for: real, ...wanted(e), ...gone, ...(num(el, 'size', 0) > 8 ? { size: n(num(el, 'size', 0)) } : {}), ...(ctx.at !== undefined ? { at: ctx.at } : {}) } }];
      }
      default: {
        // A part's own name used as a tag is that part.
        const part = parts.get(el.tag) ?? [...parts].find(([k]) => k.toLowerCase() === el.tag)?.[1];
        if (part) return put(el, ctx, part);
        note(`<${el.tag}> is not part of the kit`);
        return el.kids.length ? el.kids.flatMap((k) => draw(k, ctx)) : [];
      }
    }
  }

  // Twice: the second time every name is known, so a line may point at something drawn after it.
  let made: Out[] = [];
  for (const pass of [0, 1]) { last = pass === 1; auto = 0; made = svg.kids.flatMap((k) => draw(k, { m: ID })); }

  // Nobody said what is drawn when: share it out over the sentences, in order.
  const says = options.says ?? 0, timed = (o: Out): boolean => o.data.at !== undefined && o.data.at !== '0' || o.kids.some(timed);
  if (says > 1 && made.length > 1 && !made.some(timed)) { const art = made.filter((o) => o.tag !== 'text'); art.forEach((o, i) => { o.data.at = String(Math.min(says - 1, Math.floor(i * says / art.length))); }); notes.add('no beats were given; the drawing was shared out over the sentences'); }

  // A new sky or floor laid over the whole paper is a new scene: what it covers goes, and its names with it.
  made.forEach((o, i) => {
    const at = Number(o.data.at ?? 0), cover = at > 0 && !options.partial && leaves([o]).some((l) => {
      if (!/\bwash\b/.test(l.cls)) return false;
      const b = boxOf(flatten(l.segs!, 24).flat());
      return b.x0 <= 20 && b.x1 >= 1580 && b.y0 <= 60 && b.y1 >= 680;
    });
    if (cover) for (const was of made.slice(0, i)) if (was.cls !== 'eq' && Number(was.data.at ?? 0) < at && !(Number(was.data.gone) <= at)) was.data.gone = String(at);
  });

  // Whatever ran off the paper, or down into the working, is brought back as one piece.
  // Five lines of working stand at once, in the room of three: a sixth takes the place of the first, and one that has left leaves its line free.
  const working = made.filter((o) => o.cls === 'eq').sort((p, q) => Number(p.data.at ?? 0) - Number(q.data.at ?? 0)), slots: Out[] = [];
  for (const o of working) {
    const at = Number(o.data.at ?? 0); let k = slots.findIndex((was) => Number(was.data.gone) <= at);
    if (k < 0 && slots.length === 5) { k = slots.reduce((best, was, i) => (Number(was.data.at ?? 0) < Number(slots[best]!.data.at ?? 0) ? i : best), 0); slots[k]!.data.gone = String(at); }
    if (k < 0) k = slots.length;
    slots[k] = o; o.data.line = String(k);
  }
  const eqs = Math.min(3, slots.length), all = leaves(made).filter((o) => !/\bghost\b/.test(o.cls));
  if (!options.partial && all.length) {
    const box = (o: Out) => boxOf(flatten(o.segs!, 24).flat()), whole = all.map(box).filter((b) => Number.isFinite(b.x0));
    const things = all.filter((o) => !/\bwash\b/.test(o.cls)).map(box).filter((b) => Number.isFinite(b.x0) && b.x1 - b.x0 < 1420 && b.y1 - b.y0 < 860), b = joinBoxes(things.length ? things : whole), floor = eqs ? 900 - 14 - eqs * 74 - 24 : 880;
    const w = b.x1 - b.x0, h = b.y1 - b.y0, bottom = eqs ? floor : 846, out = b.x0 < 14 || b.y0 < 14 || b.x1 > 1586 || b.y1 > floor;
    // Too far out is brought back; too small to see is brought closer, leaving paper for the names.
    const s = out ? Math.min(1, 1500 / w, (bottom - 50) / h) : clamp(Math.min(1260 / w, (bottom - 170) / h), 1, 1.45), moves = made.some(function goes(o: Out): boolean { return o.data.anim === 'go' || o.data.anim === 'follow' || o.data.anim === 'move' || o.kids.some(goes); });
    if (out || (s > 1.1 && !moves)) {
      const m: M = out ? [s, 0, 0, s, clamp(b.x0 * s + 800 * (1 - s), 50, 1550 - w * s) - b.x0 * s, clamp(b.y0 * s + (bottom / 2) * (1 - s), 50, bottom - h * s) - b.y0 * s] : [s, 0, 0, s, 800 - (b.x0 + b.x1) / 2 * s, clamp((bottom + 90 - h * s) / 2, 100, bottom - h * s) - b.y0 * s];
      const washes = all.filter((o) => /\bwash\b/.test(o.cls)).map((o) => ({ o, was: box(o) }));
      made.forEach((o) => carry(o, m));
      for (const { o, was } of washes) { const now = box(o); o.segs = mapSegs(o.segs!, (p) => [was.x0 < 0 && p[0] <= now.x0 + 4 ? -12 : was.x1 > 1600 && p[0] >= now.x1 - 4 ? 1612 : p[0], was.y1 > 900 && p[1] >= now.y1 - 4 ? 912 : was.y0 < 0 && p[1] <= now.y0 + 4 ? -12 : p[1]]); }
      notes.add(`the drawing was ${out ? (s < 1 ? 'made smaller' : 'moved') : 'brought closer'} to fit the paper`);
    }
  }

  let shapes = 0;
  const seen = new Set<string>();
  const write = (o: Out): string => {
    const d: Record<string, string> = { ...o.data };
    if (o.pivot) { d.cx = n(o.pivot[0]); d.cy = n(o.pivot[1]); }
    if (o.by) { d.dx = n(o.by[0]); d.dy = n(o.by[1]); }
    if (o.way) d.way = o.way.map((p) => `${n(p[0])},${n(p[1])}`).join(' ');
    // Two things may not share a name: the later one keeps its drawing and loses the name.
    const name = o.id && !seen.has(o.id) ? (seen.add(o.id), ` id="${escaped(o.id)}"`) : '';
    const attrs = `${o.cls ? ` class="${escaped(o.cls)}"` : ''}${name}${Object.entries(d).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => ` data-${k}="${escaped(v)}"`).join('')}`;
    if (o.tag === 'text') return `<text${attrs}>${escaped(o.text ?? '')}</text>`;
    if (o.tag === 'path') { if (!o.segs?.length) return ''; shapes++; return `<path${attrs} d="${writePath(o.segs)}"/>`; }
    const body = o.kids.map(write).join('');
    return !body ? '' : attrs ? `<g${attrs}>${body}</g>` : body;
  };
  const body = made.map(write).join('\n');
  return { svg: `<svg viewBox="0 0 1600 900">\n${body}\n</svg>`, notes: [...notes], ids: [...seen], shapes };
}
