/**
 * The illustrator's brief: how any model writes a drawing.
 *
 * This is a kit, not a library. It holds no hearts, engines or castles; it
 * holds ways of building - an outline through points, a limb, a part made once
 * and placed many times, a line from this to that, a formula plotted - and
 * compile.ts does the arithmetic of them. The model decides what is true and
 * what it looks like; the kit makes it meet, line up, balance and catch the
 * light. That division is what makes a first try good, and a short one fast.
 *
 * PAPER is the brief, shared by whoever draws: the solo teacher, the artist
 * and a redraw. Its wording was settled on first tries by models that had
 * never seen it: change it only with fresh first tries to measure by.
 */
import { compile, type Compiled } from './compile.ts';

export const PAPER = `THE PAPER - every <svg viewBox="0 0 1600 900">
Paper, hand-drawn wobble, colours, line widths, light and shadow, arrowheads, handwriting and where labels stand are all done for you. You say WHAT is there and HOW its parts relate; the kit does the arithmetic. Use ONLY classes, never style, stroke, fill or font attributes.
- Colour: class="f-blue" fills a shape: f-blue f-red f-orange f-green f-yellow f-grey f-purple f-brown f-pink f-white f-dark. Every filled shape is outlined and lit for you: never draw highlights or shadows. Add "flat" for no light (a sky, a floor, a screen).
- Lines: class="ink" plus a colour a-blue a-red a-orange a-green a-grey a-ink; "thin" for fine detail; "dash" for hidden or imagined.
- Later elements cover earlier ones: draw the back first.

TIME - wrap what is drawn during each sentence in <beat n="0">, <beat n="1">... (n counts this scene's own <say> sentences from 0; so do gone and when). Every sentence has a beat that draws something new. gone="2" on anything makes it vanish when sentence 2 begins, so a scene can change state and not only fill up: to recolour or reshape a thing, let the old one go and draw the new one in that beat.

BUILD ANYTHING - you are given ways to make things, not ready-made things. Coordinates are whole numbers.
<shape pts="x,y x,y ..." class="f-red"/>  a smooth closed outline through your points; put ! after a point for a sharp corner (400,200!). 6 to 14 points round the real silhouette make anything organic: a heart, a leaf, a whale, a coastline, a flame. mirror="800": give only one half, top to bottom, and it is mirrored about x=800 (vase, face, insect, rocket). No fill, or open="1": a smooth line. What is round - a sun, a ball, a wheel, a cell - is a circle or ellipse; what is square is a rect or has its corners marked.
<limb pts="x,y,width x,y,width ..." class="f-brown"/>  a body whose thickness changes along its path: arm, leg, neck, tail, trunk, branch, root, river, road, vessel, finger, snake.
<solid kind="box|can|cone|pyramid|ball" foot="x,y" w="" h="" d="" class=""/>  a block, cylinder, cone or ball with depth. level="0.6" on a can fills it with its colour like a glass.
<pie at="x,y" r="200" r0="0" start="0" end="90" class=""/>  a slice or, with r0, a ring segment; clock degrees, 0 at the top, and start="-30" end="30" goes over the top. parts="Rent:40:f-red; Food:30:f-blue" makes a whole labelled pie.
<wave from="x,y" to="x,y" kind="sine|square|saw|zigzag|coil" n="6" amp="40" class="ink a-red"/>  light, sound, a string, a resistor, a spring; n whole waves. fade="3" dies away.
path, rect (rx), circle, ellipse, line, polygon and polyline also work, and transform on a <g>.
<tex in="ID" kind="lines|cross|grid|dots|bubbles|bricks|waves|scales|grass|wood" gap="30"/>  texture cut exactly to a shape already drawn: brick, water, fur, soil, wood, metal. One or two make a picture rich.

MAKE ONCE, PLACE MANY - for anything that appears twice or is easier to draw on its own
<part id="wheel"> ...shapes in any handy coordinates, say around 0,0... </part>   then
<put part="wheel" id="w1" at="500,700" size="160" rot="0" flip="x" class="f-red"/>  at is its middle; foot="x,y" is the middle of its base instead. size is its longer side (or give w or h). class recolours shapes marked class="f-own". A part made in one scene can be put in the later ones.
<repeat n="8" dx="60" dy="0"> ... </repeat>  a row. cols="5" rows="3" dx="80" dy="80": a grid. ring="800,450": turned evenly about a point (petals, teeth, spokes, seats; turn="no" keeps them upright; step="45" to say the turn between them yourself, as for equal slices or hours; sweep="180" spreads them from one end of a half circle to the other). along="ID" or along="x,y x,y ...": spaced along a line. in="ID": scattered inside a shape. grow="0.9": each smaller than the last. {i} inside is the copy's number: <circle on="{i*10}" .../>.

JOIN BY NAME, NOT BY SUM - wherever a point is wanted you may write a place on something that has an id: ID.top .bottom .left .right .center .tl .tr .bl .br, ID.start .end .mid of a line, ID@0.3,0.7 (across, down), and an offset: ID.top+0,-40. So foot="table.top" stands on the table, and pts="tank.right 700,300 tap.left" is a pipe that really meets both. Prefer this to working numbers out. A circuit, a pipe run, a chain is built piece by piece, each beginning where the last ends: <limb id="w1" pts="battery.top,8 300,200,8 500,200,8"/> <wave id="r1" from="500,200" to="700,200" kind="zigzag"/> <limb pts="r1.end,8 1000,200,8 lamp.top,8"/>.
<link from="sun" to="leaf" class="arrow a-orange"/>  an arrow (class="ink" for a plain line, rope or bond) from edge to edge. bend="60" bows it, via="x,y" routes it, both="1" has two heads. Arrows point the way things really go.

PEOPLE - <person id="p" foot="x,y" h="300" pose="stand|walk|run|sit|point|wave|cheer|think|push|pull|carry|kneel|bend|jump|kick|throw|climb|lie|swim|dance" facing="left|right" mood="happy|sad|angry|surprised|neutral" class="f-blue" legs="f-dark" skin="f-brown" hair="short|long|bun|none" dress="1" child="1"/>
reach="ID" (and reach2) makes a hand really touch something. Any other pose: arm1="upper,fore" arm2 leg1 leg2 in degrees from hanging down, forward positive, and lean. Dress them for who they are by drawing on ID-head.top, ID-hand1, ID-hand2, ID-body, ID-foot1: a crown, a helmet, a spear, a stethoscope. These are points like any other: pts="p-hand1,10 700,400,4" is a rod from the hand, 10 wide there. Give each person room of their own, at least 0.6 of their height from the next, unless they touch on purpose; nobody stands in front of the thing being explained.

EXACT THINGS - never plot, divide or space these by eye
<plot id="g" box="x,y,width,height" x="0..10" y="0..50" xname="time" yname="speed"> <curve fn="4x^2-3" class="ink a-blue"/> <curve data="0,1 2,5 4,9"/> <area fn="sin(x)" from="0" to="pi" class="f-yellow"/> (strips="8" makes it slices) <dot at="2,13" drop="1" label="peak"/> <bars data="Tea:30:f-green, Coffee:45:f-brown" values="1"/> </plot>  a true graph with its axes. Leave y out and it fits. xticks and yticks: "0,1,2" or "pi:π" or "none". g:2,13 is that point of the graph anywhere a point is wanted. A <beat> may stand inside a <plot>, and a later curve, area or dot outside it says plot="g".
<cells x="" y="" values="3 1 4 1 5" size="110" mark="2:f-red"/>  x,y is the top left corner of the first square (at="x,y" instead: the middle of the whole row); a row or grid whose squares matter: an array, a matrix (cols="3"), memory, a board (cols="8" rows="8" checker="1"), a calendar, a gene. Square k is ID-k, counted from 1.
<net box="x,y,width,height" nodes="a:Sun:f-yellow; b:Grass:f-green" edges="a>b b>c" layout="tree|layers|ring|spring" dir="right"/>  things joined to things, laid out for you: a family, a food web, a network, a molecule. edges: > arrow, - line, = double, # triple, ~ dashed; "a>b:eats" labels one. A node may be a part: "a:sunpart". Give your own places with "a:O:f-red@400,300".
<measure from="" to="" off="40">5 m</measure>  a length, drawn 40 to the right hand of someone walking from -> to (off="-40" the left).  <angle at="corner" a="point" b="point" r="70">30°</angle>  an angle; 90 degrees draws its square.
<inset at="1250,380" r="230" of="ID.center"> ...shapes in any coordinates... </inset>  a magnifier: what is inside a thing, drawn large beside it.
<bubble at="x,y" to="ID-head" kind="say|think">Hola!</bubble>  what someone says, only when the words themselves are the point.

MOTION - what makes it an explanation. anim="..." on any element, <g>, <put> or <person>; nearly every scene has at least one.
- anim="flow" on a line, limb or link: dots travel from its first point to its last (current, blood, heat, light, traffic, money, data). count, speed.
- anim="spin" about="ID.center" (wheels, planets round a star: put the planet in a <g>), "swing" about="x,y" deg="20" (pendulum, door, arm), "move" by="0,-80" (to and fro), "follow" along="ID" (one thing travels a path), "float", "shake", "pulse", "blink", "grow". secs="3" is the time one round takes.
- anim="go" by="300,0" when="2": once, when sentence 2 begins, it goes there and stays; also deg="90" to turn, scale="0.5" to shrink, to="ID.top" to arrive with its middle there. This is how a card is swapped, a door opens, a rocket leaves, an atom joins. One element has one anim: for a second move wrap it in a <g> with its own.
- anim="cycle" on a <g>: its children are shown one at a time, over and over (a walk, a valve, a blinking sign).

WORDS - almost none; the voice explains
- label="Left lung" on any element names it: 1 to 3 words in the lesson's language (पत्ती, not Leaf, in a Hindi lesson), placed for you in clear paper beside it. 2 to 5 a scene, on the parts the sentences name. A value is a label too: "5 m", "1789". To name something in a later beat: <label for="ID">Left lung</label>. Only when a name must stand on one side: side="left", right, above or below.
- on="7" writes ON a shape: the number on a card, a letter on a block, a price on a tag.
- ONLY for a problem to be worked out: <eq>v² = u² + 2as</eq>, at most 3 a scene, 36 characters each, set at the foot of the paper; keep that scene's drawing above y 610. The picture of the situation comes first; the last eq is the answer with its unit. A number the question did not give is named in a <say> as an example.

FIRST, one short XML comment at the top of the <svg>: the view; where each main thing stands; what moves and which way; "true:" the one or two facts of place, order, count or direction this picture must get right. Then draw exactly that.

DRAW LIKE AN ILLUSTRATOR, NOT A DIAGRAM TOOL
- Draw the real thing, known from its outline alone, in its setting: what it stands on, what is round it. Not boxes standing for things. Ground, sea and sky run from x 0 to 1600. The main object gets 3 to 8 details that belong to it: windows, veins, rivets, folds, seams.
- ONE subject, big: at least 800 wide or 500 tall, centred, inside x 80..1520, y 60..840, with clear paper beside what is labelled. 12 to 35 elements.
- An idea with no shape - justice, inflation, recursion, grief - becomes a scene of people, objects and a place, where cause is something done to somebody and an amount is a size, a height or a count, and equal steps or shares are drawn equal so the eye can compare them. Never boxes of words joined by arrows, never bullet lists, titles or captions. cells, net and plot are for when the grid, the network or the graph IS the subject.
- Each scene is a fresh sheet and the next step of the answer: a new state, a close-up, a cutaway, a before and after. A thing that returns keeps its shape and colours; one colour means one kind of thing throughout. When a scene changes place or time half way, lay a new full-paper sky in that beat: everything under it goes.
- The voice and the paper agree. Every thing, action, place, colour and number a sentence names is drawn in its beat, and drawn that way: what is called green is green, what is said to pass behind passes behind. What you will not draw, do not say. Said and not shown is the commonest way a lesson fails.
- The point stays on the paper. The one moment the answer hangs on is drawn large, caught while it happens, and still there when the scene ends: nothing that explains it is taken away with gone.
- True before pretty. What touches in reality touches; what is inside is drawn inside; order, count, proportion and direction are right. A line, a wire, a rope is followed from end to end: where it starts, what it passes over and under, what it is joined to. If unsure of a detail, leave it out. Where people really disagree - why an empire fell, what art means - show the main views as views.

A SMALL EXAMPLE of the manner, not a subject to copy (say 0: "A windmill catches the wind." say 1: "The turning sails drive a stone that grinds the grain."):
<svg viewBox="0 0 1600 900">
<!-- side view, tower cut open. Tower 640-960 on the ground at 800; sails turn about its cap. true: sails, shaft and stone are joined; grain goes in above the stone. -->
<beat n="0">
<shape pts="0,800! 500,780 1100,790 1600,800! 1600,900! 0,900!" class="f-green flat"/>
<shape id="tower" pts="720,330! 800,300 880,330! 960,800! 640,800!" class="f-brown" label="Windmill"/>
<tex in="tower" kind="bricks" gap="34"/>
<part id="sail"><limb pts="0,0,14 0,-250,10" class="f-dark"/><shape id="cloth" pts="8,-60! 70,-60! 70,-250! 8,-250!" class="f-white"/><tex in="cloth" kind="grid" gap="26"/></part>
<g id="sails" anim="spin" about="800,340" speed="50"><repeat n="4" ring="800,340"><put part="sail" foot="816,340" h="250"/></repeat></g>
<wave from="120,300" to="480,300" n="3" amp="16" class="ink a-blue" anim="flow" label="Wind"/>
</beat>
<beat n="1">
<shape id="room" pts="710,560! 890,560! 915,770! 685,770!" class="f-yellow flat"/>
<limb id="shaft" pts="800,360,16 800,690,16" class="f-grey" label="Shaft"/>
<solid id="stone" kind="can" foot="800,760" w="170" h="70" class="f-grey" anim="shake" label="Stone"/>
<link from="720,590" to="stone.tl+20,0" class="arrow a-orange" label="Grain"/>
</beat>
</svg>`;

/** A model's drawing as the plain classed shapes the paper accepts, with a note of everything that had to be put right. */
export function compileDrawing(svg: string, says?: number, partial = false): Compiled {
  return compile(oldStamps(svg), { says, partial });
}
/**
 * A drawing with the parts it borrows from earlier scenes of the same lesson
 * written into it. A model that made a chess king in scene 1 puts it in scene 2
 * without making it again, and it is right to: it saves the student seconds.
 */
export function withParts(svg: string, earlier: readonly string[]): string {
  if (!earlier.length || !/<(?:put|use|net)\b/i.test(svg)) return svg;
  const known = new Map<string, string>(), has = (text: string, id: string) => new RegExp(`<(?:part|symbol)\\b[^>]*\\bid\\s*=\\s*["']${id.replace(/[^\w-]/g, '.')}["']`, 'i').test(text);
  for (const scene of earlier) for (const m of scene.matchAll(/<(part|symbol)\b[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/\1>/gi)) known.set(m[2]!, m[0]);
  let borrowed = '';
  // A borrowed part may itself be made of parts.
  for (let more = true, turn = 0; more && turn < 6; turn++) {
    more = false;
    const text = svg + borrowed;
    for (const [id, part] of known) if (!has(text, id) && new RegExp(`(?:part|href)\\s*=\\s*["']#?${id.replace(/[^\w-]/g, '.')}["']|[:;"\\s]${id.replace(/[^\w-]/g, '.')}[;"@]`).test(text) && !borrowed.includes(part)) { borrowed += `${part}\n`; more = true; }
  }
  return borrowed ? svg.replace(/<svg\b[^>]*>/i, (tag) => `${tag}\n${borrowed}`) : svg;
}
/** The same, as text. Kept under its first name so that whatever called it still can. */
export const expandStamps = (svg: string, says?: number): string => (/<svg\b/i.test(svg) ? compileDrawing(svg, says).svg : oldStamps(svg));

const n = (v: number) => String(Math.round(v * 10) / 10);
/** The props of the first kit. No brief mentions them now; they are kept so that a lesson drawn before still draws. */
function oldStamps(svg: string): string {
  return svg.replace(/<stamp\b([^>]*?)\/?>(\s*<\/stamp>)?/g, (_, attrs: string) => {
    const get = (k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(attrs)?.[1];
    const num = (k: string, d: number) => { const v = parseFloat(get(k) ?? ''); return Number.isFinite(v) ? v : d; };
    const fill = /\bf-\w+/.exec(get('class') ?? '')?.[0];
    const pass = [...attrs.matchAll(/\b(id|data-[\w-]+)="[^"]*"/g)].map((m) => m[0]).join(' ');
    const x = num('x', num('cx', 800)), y = num('y', num('cy', 450));
    let b = '';
    switch (get('kind')) {
      case 'person': {
        const h = num('h', 220), r = h * 0.13, top = y - h, sh = top + 2 * r + 4, hip = y - h * 0.4;
        b = `<path class="ink" d="M${n(x - h * 0.07)} ${n(hip)} L${n(x - h * 0.1)} ${n(y)} M${n(x + h * 0.07)} ${n(hip)} L${n(x + h * 0.1)} ${n(y)}"/>`
          + `<path class="ink" d="M${n(x - h * 0.15)} ${n(sh + h * 0.08)} L${n(x - h * 0.24)} ${n(hip - h * 0.03)} M${n(x + h * 0.15)} ${n(sh + h * 0.08)} L${n(x + h * 0.24)} ${n(hip - h * 0.03)}"/>`
          + `<path class="ink ${fill ?? 'f-blue'}" d="M${n(x - h * 0.16)} ${n(sh + h * 0.07)} Q${n(x)} ${n(sh - h * 0.05)} ${n(x + h * 0.16)} ${n(sh + h * 0.07)} L${n(x + h * 0.12)} ${n(hip)} L${n(x - h * 0.12)} ${n(hip)} Z"/>`
          + `<circle class="ink f-orange" cx="${n(x)}" cy="${n(top + r)}" r="${n(r)}"/>`;
        break;
      }
      case 'tree': {
        const h = num('h', 300), w = h * 0.1;
        b = `<rect class="ink f-brown" x="${n(x - w / 2)}" y="${n(y - h * 0.5)}" width="${n(w)}" height="${n(h * 0.5)}"/>`
          + `<path class="ink f-green" d="M${n(x - h * 0.3)} ${n(y - h * 0.45)} Q${n(x - h * 0.42)} ${n(y - h * 0.7)} ${n(x - h * 0.2)} ${n(y - h * 0.8)} Q${n(x - h * 0.12)} ${n(y - h * 1.02)} ${n(x + h * 0.08)} ${n(y - h * 0.95)} Q${n(x + h * 0.36)} ${n(y - h * 0.95)} ${n(x + h * 0.3)} ${n(y - h * 0.7)} Q${n(x + h * 0.42)} ${n(y - h * 0.5)} ${n(x + h * 0.2)} ${n(y - h * 0.44)} Z"/>`;
        break;
      }
      case 'house': {
        const w = num('w', 240), hh = w * 0.6;
        b = `<rect class="ink ${fill ?? 'f-orange'}" x="${n(x - w / 2)}" y="${n(y - hh)}" width="${n(w)}" height="${n(hh)}"/>`
          + `<polygon class="ink f-red" points="${n(x - w * 0.58)},${n(y - hh)} ${n(x)},${n(y - hh - w * 0.4)} ${n(x + w * 0.58)},${n(y - hh)}"/>`
          + `<rect class="ink f-brown" x="${n(x - w * 0.09)}" y="${n(y - hh * 0.55)}" width="${n(w * 0.18)}" height="${n(hh * 0.55)}"/>`
          + `<rect class="ink f-blue" x="${n(x + w * 0.2)}" y="${n(y - hh * 0.7)}" width="${n(w * 0.16)}" height="${n(w * 0.16)}"/>`;
        break;
      }
      case 'sun': {
        const r = num('r', 80);
        b = [...Array(8)].map((__, i) => { const a = i * Math.PI / 4; return `<line class="ink thin" x1="${n(x + Math.cos(a) * r * 1.25)}" y1="${n(y + Math.sin(a) * r * 1.25)}" x2="${n(x + Math.cos(a) * r * 1.65)}" y2="${n(y + Math.sin(a) * r * 1.65)}"/>`; }).join('')
          + `<circle class="ink f-yellow" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
        break;
      }
      case 'cloud': {
        const w = num('w', 260);
        b = `<path class="ink ${fill ?? 'f-white'}" d="M${n(x - w * 0.42)} ${n(y + w * 0.16)} Q${n(x - w * 0.6)} ${n(y + w * 0.02)} ${n(x - w * 0.36)} ${n(y - w * 0.06)} Q${n(x - w * 0.3)} ${n(y - w * 0.3)} ${n(x - w * 0.04)} ${n(y - w * 0.2)} Q${n(x + w * 0.16)} ${n(y - w * 0.36)} ${n(x + w * 0.3)} ${n(y - w * 0.1)} Q${n(x + w * 0.58)} ${n(y - w * 0.04)} ${n(x + w * 0.42)} ${n(y + w * 0.16)} Z"/>`;
        break;
      }
      case 'coins': {
        const w = num('w', 70), count = Math.min(14, Math.max(1, Math.round(num('n', 4))));
        b = [...Array(count)].map((__, i) => `<ellipse class="ink f-yellow" cx="${n(x)}" cy="${n(y - w / 6 - i * w * 0.22)}" rx="${n(w / 2)}" ry="${n(w / 6)}"/>`).join('');
        break;
      }
      case 'gear': {
        const r = num('r', 90), teeth = Math.min(24, Math.max(6, Math.round(num('teeth', 10))));
        const pts = [...Array(teeth * 4)].map((__, i) => { const a = (i + 0.5) * Math.PI / (teeth * 2), rad = i % 4 < 2 ? r : r * 0.8; return `${n(x + Math.cos(a) * rad)},${n(y + Math.sin(a) * rad)}`; }).join(' ');
        b = `<polygon class="ink ${fill ?? 'f-grey'}" points="${pts}"/><circle class="ink f-white" cx="${n(x)}" cy="${n(y)}" r="${n(r * 0.25)}"/>`;
        break;
      }
      case 'spring': {
        const x1 = num('x1', x), y1 = num('y1', y), x2 = num('x2', x), y2 = num('y2', y + 120), turns = Math.min(14, Math.max(3, Math.round(num('turns', 6))));
        const len = Math.hypot(x2 - x1, y2 - y1) || 1, px = -(y2 - y1) / len * 18, py = (x2 - x1) / len * 18;
        const pts = [`${n(x1)},${n(y1)}`, ...[...Array(turns * 2)].map((__, i) => { const t = (i + 0.5) / (turns * 2), s = i % 2 ? -1 : 1; return `${n(x1 + (x2 - x1) * t + px * s)},${n(y1 + (y2 - y1) * t + py * s)}`; }), `${n(x2)},${n(y2)}`];
        b = `<polyline class="ink" points="${pts.join(' ')}"/>`;
        break;
      }
      case 'flame': {
        const h = num('h', 120);
        b = `<path class="ink f-orange" d="M${n(x)} ${n(y)} Q${n(x - h * 0.42)} ${n(y - h * 0.3)} ${n(x - h * 0.1)} ${n(y - h * 0.62)} Q${n(x - h * 0.02)} ${n(y - h * 0.8)} ${n(x + h * 0.04)} ${n(y - h)} Q${n(x + h * 0.46)} ${n(y - h * 0.42)} ${n(x)} ${n(y)} Z"/>`
          + `<path class="ink f-yellow" d="M${n(x)} ${n(y - h * 0.05)} Q${n(x - h * 0.18)} ${n(y - h * 0.25)} ${n(x + h * 0.02)} ${n(y - h * 0.5)} Q${n(x + h * 0.2)} ${n(y - h * 0.25)} ${n(x)} ${n(y - h * 0.05)} Z"/>`;
        break;
      }
      case 'drop': {
        const h = num('h', 60);
        b = `<path class="ink ${fill ?? 'f-blue'}" d="M${n(x)} ${n(y - h)} Q${n(x + h * 0.5)} ${n(y - h * 0.3)} ${n(x)} ${n(y)} Q${n(x - h * 0.5)} ${n(y - h * 0.3)} ${n(x)} ${n(y - h)} Z"/>`;
        break;
      }
      default: return '';
    }
    return `<g ${pass}>${b}</g>`;
  });
}
