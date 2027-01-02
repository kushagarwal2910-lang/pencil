/**
 * The sketchpad in the page: an endless sheet of paper on which each lesson is
 * a row of drawings and models, made while a voice explains.
 *
 *   const pad = mountSketchpad(element);
 *   pad.begin({ title, language });   a new lesson, on a fresh row
 *   pad.add(scene);                   as each scene arrives; the first one starts at once
 *   pad.finish();                     no more to come
 *   pad.load(lesson);                 or a whole lesson together
 *
 * The voice is the clock. A drawing never runs on a timer of its own: how far
 * a sentence has been said is how far its part of the drawing has been made.
 */
const WIDE = 1600, HIGH = 900, GAP = 150, ROW = 1330;
/** Seconds a sentence was given when the drawing was timed. The same sum as in check.html. */
const slotOf = (s) => Math.max(2.1, s.split(/\s+/).length / 2.05 + 0.55);
const ICON = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', pause: '<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" fill="currentColor"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.500 9.500z" fill="currentColor"/><path d="M15.500 9a4.200 4.200 0 010 6M18 6.500a7.700 7.700 0 010 11"/>', mute: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

export function mountSketchpad(host, options = {}) {
  host.classList.add('sketchpad');
  const stage = el('div', 'sp-stage'), world = el('div', 'sp-world'), bar = el('div', 'sp-bar'), start = el('button', 'sp-start', `${icon('play')}<span>Play</span>`), caption = el('p', 'sp-say'), dots = el('div', 'sp-dots'), note = el('p', 'sp-note');
  const button = (name, label, run) => { const b = el('button', 'sp-btn', icon(name)); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.onclick = run; return b; };
  const back = button('back', 'Back one sentence', () => jump(-1)), play = button('play', 'Play', () => (playing ? pause() : resume())), next = button('next', 'Next sentence', () => jump(1));
  const sound = button('sound', 'Turn the voice off', () => { heard = !heard; sound.innerHTML = icon(heard ? 'sound' : 'mute'); sound.setAttribute('aria-label', heard ? 'Turn the voice off' : 'Turn the voice on'); sound.title = sound.getAttribute('aria-label'); if (playing) enter(at); });
  const rates = [1, 1.25, 1.5, 0.75], speed = el('button', 'sp-btn sp-speed', '1×'), fit = button('fit', 'Show the drawing being explained', () => { following = true; look(); });
  speed.type = 'button'; speed.setAttribute('aria-label', 'Speed'); speed.title = 'Speed';
  speed.onclick = () => { rate = rates[(rates.indexOf(rate) + 1) % rates.length]; speed.textContent = `${rate}×`; if (playing) enter(at); };
  play.classList.add('sp-play'); caption.setAttribute('aria-live', 'polite'); note.setAttribute('role', 'status'); start.type = 'button'; start.hidden = true; bar.hidden = true; note.hidden = true;
  const middle = el('div', 'sp-mid'); middle.append(caption, dots); bar.append(back, play, next, middle, sound, speed, fit);
  stage.append(world); host.append(stage, note, start, bar); host.tabIndex = -1;

  /** Every sentence of every lesson, in order: { part, k, say, sound, from, slot, dot }. */
  const lines = [], rows = [];
  let row, at = -1, playing = false, heard = options.sound !== false, rate = 1, following = true, t = 0, shown = null, waiting = false, rest = 0, turn = null, ended = false, gone = false;
  const voiceEngine = options.voiceEngine ?? null;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const cam = { x: WIDE / 2, y: HIGH / 2, k: 0.5 }, aim = { x: WIDE / 2, y: HIGH / 2, k: 0.5 };

  /* ---- the paper ---- */

  const room = () => ({ w: stage.clientWidth || 800, h: stage.clientHeight || 600 });
  function look(card = shown?.card ?? row?.pending, now = false) {
    if (!card) return;
    const { w, h } = room(), foot = bar.hidden ? 24 : bar.offsetHeight + 28, head = 118, k = Math.max(0.05, Math.min((w - 32) / WIDE, (h - foot - 14) / (HIGH + head)));
    aim.k = k; aim.x = card._x + WIDE / 2; aim.y = card._y + (HIGH - head) / 2 + (foot - 14) / 2 / k;
    if (now || still.matches) Object.assign(cam, aim);
    if (shown?.frame) size(shown);
  }
  /** A model's own page is laid out at the size it is seen, so its names stay readable on a small screen. */
  function size(part) { const f = part.frame, k = aim.k; f.style.width = `${WIDE * k}px`; f.style.height = `${HIGH * k}px`; f.style.transform = `scale(${1 / k})`; }
  function place(card, r, n) { card._x = n * (WIDE + GAP); card._y = r.y; card.style.left = `${card._x}px`; card.style.top = `${card._y}px`; world.append(card); }
  const pointers = new Map(); let pinch = 0;
  stage.addEventListener('pointerdown', (e) => { if (e.target.closest('button,details,iframe')) return; pointers.set(e.pointerId, e); stage.setPointerCapture(e.pointerId); pinch = 0; });
  stage.addEventListener('pointermove', (e) => {
    const old = pointers.get(e.pointerId); if (!old) return;
    if (pointers.size === 1) { const dx = e.clientX - old.clientX, dy = e.clientY - old.clientY; if (dx || dy) { following = false; aim.x -= dx / cam.k; aim.y -= dy / cam.k; cam.x -= dx / cam.k; cam.y -= dy / cam.k; } }
    pointers.set(e.pointerId, e);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()], far = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(far / pinch, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); pinch = far; }
  });
  for (const over of ['pointerup', 'pointercancel']) stage.addEventListener(over, (e) => { pointers.delete(e.pointerId); pinch = 0; });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || e.metaKey || !e.shiftKey && !e.deltaX && Math.abs(e.deltaY) >= 40) zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) / 500), e.clientX, e.clientY); else { following = false; aim.x += e.deltaX / cam.k; aim.y += e.deltaY / cam.k; } }, { passive: false });
  function zoom(by, sx, sy) {
    following = false; const box = stage.getBoundingClientRect(), px = sx - box.left - box.width / 2, py = sy - box.top - box.height / 2, k = Math.max(0.04, Math.min(6, aim.k * by));
    aim.x += px / aim.k - px / k; aim.y += py / aim.k - py / k; aim.k = k;
  }
  const sizes = new ResizeObserver(() => { if (following) look(undefined, true); }); sizes.observe(stage);

  /* ---- what comes in ---- */

  function begin({ title = '', language = 'en' } = {}) {
    if (row && !row.done) finish();
    row = { y: rows.length * ROW, title, language, parts: [], done: false }; rows.push(row);
    const name = el('h2', 'sp-title'); name.textContent = title; name.style.top = `${row.y - 98}px`; world.append(name); row.name = name;
    row.pending = el('div', 'sp-card sp-pending', '<span>Drawing</span>'); place(row.pending, row, 0);
    if (!playing) { following = true; look(row.pending); }
    return row;
  }
  function add(scene) {
    if (!row || row.done) begin();
    const r = row, n = r.parts.length, card = el('figure', `sp-card ${scene.kind === 'model' ? 'sp-model' : 'drawing'}`), part = { card, kind: scene.kind, row: r, length: 0 };
    if (scene.kind === 'model') { part.page = scene.page.replace('</head>', '<style>#bar{display:none!important}</style></head>'); const img = el('img'); img.alt = ''; if (scene.picture) img.src = `data:image/jpeg;base64,${scene.picture}`; card.append(img); } else {
      part.svg = sanitizePreparedSvg(scene.svg); if (!part.svg) return false;
      part.svg.setAttribute('role', 'img'); part.svg.setAttribute('aria-label', scene.say.join(' ')); card.append(part.svg); paintAt(part.svg, 0);
    }
    if (scene.doubts?.length) { const d = el('details', 'sp-doubt', '<summary>This part may have a mistake</summary><p></p>'); d.lastChild.textContent = scene.doubts.join(' '); card.append(d); }
    place(card, r, n); r.parts.push(part); r.name.hidden = false;
    let from = 0; const had = lines.length;
    scene.say.forEach((say, k) => {
      const line = { part, k, say, sound: scene.sounds?.[k] ?? null, from, slot: slotOf(say), dot: el('button', 'sp-dot') }; from += line.slot;
      line.dot.type = 'button'; line.dot.setAttribute('aria-label', `Sentence: ${say}`); line.dot.onclick = () => { following = true; go(lines.indexOf(line)); }; lines.push(line);
    });
    part.length = from;
    // The drawing carries its own length; if it was timed another way, the sentences share it out.
    const own = parseFloat(part.svg?.getAttribute('data-duration')); if (own && Math.abs(own - from) > 0.2) { for (const l of lines.slice(had)) { l.from *= own / from; l.slot *= own / from; } part.length = own; }
    if (r.pending) { if (r.done) r.pending.remove(); else place(r.pending, r, n + 1); }
    bar.hidden = false; marks();
    if (waiting || at < 0 || ended) { const first = had; ended = false; if (waiting || options.autoplay !== false && allowed()) { waiting = false; following = following || at < 0; playing = true; go(first); } else { show(first, 0); start.hidden = false; } }
    buttons();
    return true;
  }
  function finish() {
    if (!row) return; row.done = true; row.pending?.remove(); row.pending = null; if (!row.parts.length) row.name.remove();
    if (waiting) { waiting = false; if (at === lines.length - 1) { playing = false; ended = true; } }
    if (shown && following) look(); buttons();
  }
  function load(lesson) { begin({ title: lesson.title, language: lesson.language }); for (const p of lesson.parts) add(p); finish(); }
  /** A browser lets nothing be heard before the first click or key press. */
  const allowed = () => navigator.userActivation?.hasBeenActive ?? false;

  /* ---- the voice ---- */

  const player = new Audio(); player.preload = 'auto';
  /** Each says how much of the sentence has been said, 0 to 1, and when it is over. */
  function silent(line) { const began = performance.now(), long = line.slot * 1000 / rate * 0.92; return { said: () => Math.min(1, (performance.now() - began) / long), get over() { return performance.now() - began >= long; }, stop() {} }; }
  function recorded(line) {
    let failed = null, over = false;
    player.onended = () => { over = true; }; player.onerror = () => { failed ??= silent(line); };
    player.src = `data:${line.sound.type};base64,${line.sound.data}`; player.playbackRate = rate; player.play().catch((e) => { if (e.name !== 'AbortError') failed ??= silent(line); });
    return { kind: 'recorded', said: () => (failed ? failed.said() : player.duration > 0 && Number.isFinite(player.duration) ? player.currentTime / player.duration : 0), get over() { return failed ? failed.over : over; }, stop() { player.onended = player.onerror = null; player.pause(); } };
  }
  let voices = []; const learn = () => { voices = window.speechSynthesis?.getVoices() ?? []; }; learn(); window.speechSynthesis?.addEventListener?.('voiceschanged', learn);
  const told = new Set();
  function voiceFor(language) {
    const base = language.toLowerCase().split('-')[0], rank = (v) => { const l = v.lang.toLowerCase().replace('_', '-'); return (l === language.toLowerCase() ? 4 : 0) + (/natural|neural|premium|enhanced/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 2 : 0) + (v.default ? 1 : 0); };
    return voices.filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === base).sort((a, b) => rank(b) - rank(a))[0];
  }
  function spoken(line) {
    const { language } = line.part.row, voice = voiceFor(language);
    if (!window.speechSynthesis || (voices.length && !voice)) {
      if (!told.has(language)) { told.add(language); let name = language; try { name = new Intl.DisplayNames(['en'], { type: 'language' }).of(language) ?? language; } catch { /* the tag will do */ } tell(`This device has no ${name} voice, so the words are shown instead.`); }
      return silent(line);
    }
    // Spoken by the browser, which never says how long it will take: the words it reports as it goes correct the guess.
    const u = new SpeechSynthesisUtterance(line.say), made = performance.now(); let began = 0, long = line.slot * 780 / rate, over = false, failed = null, most = 0;
    u.lang = voice?.lang ?? language; if (voice) u.voice = voice; u.rate = rate;
    u.onstart = () => { began = performance.now(); }; u.onend = () => { over = true; }; u.onerror = (e) => { if (e.error !== 'canceled' && e.error !== 'interrupted') failed ??= silent(line); };
    u.onboundary = (e) => { const part = e.charIndex / line.say.length, gone = performance.now() - began; if (began && part > 0.12) long = long * 0.4 + 0.6 * gone / part; };
    speechSynthesis.cancel(); speechSynthesis.speak(u); player._u = u;
    return {
      kind: 'spoken', stop() { u.onend = u.onerror = null; speechSynthesis.cancel(); },
      said() { if (failed) return failed.said(); if (!began) { if (performance.now() - made > 4000) { speechSynthesis.cancel(); failed = silent(line); } return 0; } most = Math.max(most, over ? 1 : Math.min(0.985, (performance.now() - began) / long)); return most; },
      get over() { return failed ? failed.over : over || (began > 0 && performance.now() - began > line.slot * 3000 / rate + 5000); },
    };
  }

  /* ---- playing ---- */

  /** Puts sentence i in front of the student, its drawing as it stands when the sentence begins. */
  function show(i, within = 0) {
    const line = lines[i], { part } = line, last = shown; at = i; t = line.from + within;
    if (last && last !== part) { if (last.svg) paintAt(last.svg, last.length + 1e-3); if (last.frame) { last.frame.remove(); last.frame = null; last.ready = false; } last.card.classList.remove('sp-on'); }
    shown = part; part.card.classList.add('sp-on');
    for (const l of lines) if (l.k === 0 && l.part.svg && l.part !== part) paintAt(l.part.svg, lines.indexOf(l) < i ? l.part.length : 0);
    if (part.svg) paintAt(part.svg, t);
    if (part.page && !part.frame) { const f = el('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.title = '3D model'; part.frame = f; part.ready = false; f.srcdoc = part.page; part.card.append(f); size(part); }
    if (part.ready) part.frame.contentWindow.postMessage({ type: 'scene-go', index: line.k }, '*');
    caption.textContent = line.say; caption.lang = part.row.language; marks(); if (following) look();
    options.onSentence?.({ index: i, say: line.say });
  }
  /** Begins to say sentence i from its beginning. */
  function enter(i) { turn?.stop(); turn = null; rest = 0; show(i); }
  function go(i) { if (i < 0 || i >= lines.length) return; ended = waiting = false; start.hidden = true; enter(i); buttons(); }
  function jump(by) { following = true; go(Math.max(0, Math.min(lines.length - 1, at + by))); }
  function pause() { playing = false; turn?.stop(); turn = null; buttons(); }
  function resume() { if (!lines.length) return; voiceEngine?.unlock?.(); start.hidden = true; following = true; playing = true; if (ended) { ended = false; go(lines.findIndex((l) => l.part.row === shown.row)); } else { ended = false; enter(Math.max(0, at)); } buttons(); }
  function buttons() {
    play.innerHTML = icon(playing ? 'pause' : 'play'); play.setAttribute('aria-label', playing ? 'Pause' : ended ? 'Play again' : 'Play'); play.title = play.getAttribute('aria-label');
    back.disabled = at <= 0; next.disabled = at >= lines.length - 1; host.dataset.state = waiting ? 'waiting' : playing ? 'playing' : ended ? 'ended' : 'paused';
  }
  function marks() {
    const r = shown?.row ?? row, mine = lines.filter((l) => l.part.row === r); if (dots._row !== r || dots.childElementCount !== mine.length) { dots.replaceChildren(...mine.map((l) => l.dot)); dots._row = r; }
    for (const l of mine) { const i = lines.indexOf(l); l.dot.className = `sp-dot${i === at ? ' on' : i < at ? ' done' : ''}${l.k === 0 ? ' first' : ''}`; }
  }
  function tell(text) { note.textContent = text; note.hidden = !text; clearTimeout(tell.timer); tell.timer = setTimeout(() => { note.hidden = true; }, 7000); }

  let before = performance.now();
  function frame(now) {
    if (gone) return; requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - before) / 1000); before = now;
    const ease = 1 - Math.exp(-dt * 7); cam.k *= (aim.k / cam.k) ** ease; cam.x += (aim.x - cam.x) * ease; cam.y += (aim.y - cam.y) * ease;
    const { w, h } = room(), moved = `translate(${w / 2 - cam.x * cam.k}px,${h / 2 - cam.y * cam.k}px) scale(${cam.k})`; if (moved !== world._t) { world._t = moved; world.style.transform = moved; }
    const line = lines[at]; if (!line) return;
    const { part } = line, end = line.from + line.slot, lastOfPart = line.k === lines.filter((l) => l.part === part).length - 1;
    if (playing && !waiting) {
      if (!turn) {
        // Nothing is said of a model before it is there to be seen.
        part.since ??= now; if (part.frame && !part.ready && now - part.since < 6000) return;
        turn = voiceEngine ? voiceEngine.speak(line, { heard, rate, language: line.part.row.language }) : (!heard ? silent(line) : line.sound ? recorded(line) : spoken(line));
      }
      const p = still.matches ? 1 : turn.said();
      t = Math.max(t, Math.min(end - 0.01, turn.over ? t + dt * line.slot / 0.4 : line.from + p * line.slot));
      if (turn.over && t >= end - 0.02 && (rest += dt) > (lastOfPart ? 0.55 : 0.18) / rate) {
        if (at < lines.length - 1) { const nextRow = lines[at + 1].part.row; if (nextRow !== part.row) following = true; enter(at + 1); buttons(); return; }
        turn = null; if (part.row.done && row.done) { playing = false; ended = true; } else waiting = true; buttons();
      }
    } else if ((waiting || ended) && lastOfPart) t += dt; // what turns or flows goes on turning and flowing
    else return;
    if (part.svg) paintAt(part.svg, t);
  }
  requestAnimationFrame(frame);

  const heardFrom = (e) => {
    const part = shown; if (!part?.frame || e.source !== part.frame.contentWindow || !e.data) return;
    if (e.data.type === 'scene-ready') { part.ready = true; part.frame.contentWindow.postMessage({ type: 'scene-go', index: lines[at].k }, '*'); }
    if (e.data.type === 'scene-error') { part.ready = true; part.frame.remove(); part.frame = null; part.page = null; }
    // The student stepped with the arrow keys inside the model.
    if (e.data.type === 'scene-step' && part.ready && e.data.index !== lines[at].k && performance.now() - (part.went ?? 0) > 400) { const i = lines.findIndex((l) => l.part === part && l.k === e.data.index); if (i >= 0) { part.went = performance.now(); go(i); } }
  };
  addEventListener('message', heardFrom);
  start.onclick = resume;
  host.addEventListener('keydown', (e) => { if (e.target.closest('input,textarea,select,button,summary') && e.key === ' ') return; if (e.target.closest('input,textarea,select')) return; if (e.key === ' ') { e.preventDefault(); playing ? pause() : resume(); } if (e.key === 'ArrowRight') jump(1); if (e.key === 'ArrowLeft') jump(-1); });
  return {
    begin, add, finish, load, play: resume, pause, go, tell,
    refit: () => look(undefined, true),
    elements: { stage, world, bar, caption, dots },
    isHeard: () => heard,
    setHeard: (v) => { heard = Boolean(v); sound.innerHTML = icon(heard ? 'sound' : 'mute'); sound.setAttribute('aria-label', heard ? 'Turn the voice off' : 'Turn the voice on'); sound.title = sound.getAttribute('aria-label'); if (playing) enter(at); },
    hasRecordedAudio: () => lines.some((l) => Boolean(l.sound?.data)),
    setLineSound: (index, sound) => { if (lines[index]) lines[index].sound = sound; },
    getLines: () => lines.map((l) => ({ k: l.k, say: l.say, sound: l.sound, from: l.from, slot: l.slot, part: l.part })),
    getLessons: () => rows.map((r) => ({ title: r.title || '', language: r.language, parts: r.parts, firstLine: Math.max(0, lines.findIndex((l) => l.part.row === r)) })),
    paintAt, playMotion,
    /** For tests and for apps that keep their own controls. */
    state: () => ({ at, playing, waiting, ended, sentences: lines.length, t, line: lines[at] && { from: lines[at].from, slot: lines[at].slot, k: lines[at].k, say: lines[at].say }, said: turn?.said() ?? null, voice: turn?.kind ?? (turn ? 'silent' : null), camera: { ...cam } }),
    remove() { gone = true; turn?.stop(); voiceEngine?.destroy?.(); sizes.disconnect(); removeEventListener('message', heardFrom); host.replaceChildren(); host.classList.remove('sketchpad'); },
  };
}

/* ==== The 2D kit's player (kits/2d): how a drawing looks at a moment in time. ==== */

/**
 * Everything on the paper that moves, at a moment in time.
 *
 * One function for the checking page, the live board and the video export, so
 * what a student sees moving is what was checked. It reads only the data-
 * attributes the page wrote on the prepared drawing, and sets only transform
 * and opacity, so it is cheap enough to run on every frame of a phone.
 *
 * Going round and round: spin, swing, move, float, shake, pulse, blink, grow,
 * follow (a thing along a path), flow (dots along a line), cycle (one child at
 * a time). Happening once, at a sentence, and staying: go. Leaving: data-gone-t.
 */
function playMotion(root               , t        , still = false)       {
  var num = function (e, name, d) { var v = parseFloat(e.getAttribute('data-' + name)); return isFinite(v) ? v : d; };
  var ease = function (f) { f = Math.max(0, Math.min(1, f)); return f * f * (3 - 2 * f); };
  var list = root.querySelectorAll('[data-anim]');
  for (var i = 0; i < list.length; i++) {
    var e = list[i], kind = e.getAttribute('data-anim'), live = t - num(e, 'ready', 0), T = '';
    var cx = num(e, 'acx', num(e, 'cx', 0)), cy = num(e, 'acy', num(e, 'cy', 0)), dx = num(e, 'dx', 0), dy = num(e, 'dy', 0), speed = num(e, 'speed', NaN), secs = Math.max(0.1, num(e, 'secs', NaN)), deg = num(e, 'deg', NaN);
    if (kind === 'go') {
      var f = ease((t - num(e, 'go-t', 0)) / (secs || 1.2)), s = 1 + (num(e, 'grow', 100) / 100 - 1) * f;
      T = f <= 0 ? '' : 'translate(' + dx * f + ' ' + dy * f + ')' + (deg ? ' rotate(' + deg * f + ' ' + cx + ' ' + cy + ')' : '') + (s !== 1 ? ' translate(' + cx + ' ' + cy + ') scale(' + s + ') translate(' + -cx + ' ' + -cy + ')' : '');
      if (T) e.setAttribute('transform', T); else e.removeAttribute('transform');
      continue;
    }
    if (kind === 'cycle') {
      var kids = [];
      for (var c = 0; c < e.children.length; c++) if (!e.children[c].hasAttribute('data-dot')) kids.push(e.children[c]);
      var on = kids.length - 1;
      if (!still && live >= 0) on = Math.floor(live / (num(e, 'period', NaN) || secs || 1)) % kids.length;
      if (still || live >= 0) for (c = 0; c < kids.length; c++) kids[c].style.display = c === on ? '' : 'none';
      else for (c = 0; c < kids.length; c++) kids[c].style.display = c ? 'none' : '';
      continue;
    }
    if (kind === 'flow') {
      var len = num(e, 'flowlen', 0), dots = len > 0 ? root.querySelectorAll('[data-dot="' + e.getAttribute('data-flow') + '"]') : [], left = goneAt(e, t);
      for (var k = 0; k < dots.length; k++) {
        if (live < 0 || left) { dots[k].style.opacity = 0; continue; }
        try {
          var at = e.getPointAtLength((((live * (speed || 160) + num(dots[k], 'i', 0) * len / num(dots[k], 'n', 1)) % len) + len) % len);
          dots[k].setAttribute('cx', at.x); dots[k].setAttribute('cy', at.y); dots[k].style.opacity = 1;
        } catch (err) { /* left where it is */ }
      }
      continue;
    }
    if (still) { e.removeAttribute('transform'); continue; }
    if (live < 0) { if (e.hasAttribute('transform')) e.removeAttribute('transform'); continue; }
    // Every loop begins where the thing was drawn, so nothing jumps when it starts.
    if (kind === 'spin') T = 'rotate(' + (live * (speed || 40)) % 360 + ' ' + cx + ' ' + cy + ')';
    else if (kind === 'swing') T = 'rotate(' + (deg || 20) * Math.sin(live * 2 * Math.PI / (secs || 2.4)) + ' ' + cx + ' ' + cy + ')';
    else if (kind === 'move') { var m = (1 - Math.cos(live * 2 * Math.PI / (secs || 2.8))) / 2; T = 'translate(' + dx * m + ' ' + dy * m + ')'; }
    else if (kind === 'float') T = 'translate(0 ' + (dy || -12) * Math.sin(live * 2 * Math.PI / (secs || 3)) + ')';
    else if (kind === 'shake') T = 'translate(' + (dx || 5) * Math.sin(live * (speed || 38)) + ' ' + (dy || 0) * Math.sin(live * (speed || 38)) + ')';
    else if (kind === 'pulse') { var p = 1 + 0.055 * Math.sin(live * 2 * Math.PI / (secs || 1.25)); T = 'translate(' + cx + ' ' + cy + ') scale(' + p + ') translate(' + -cx + ' ' + -cy + ')'; }
    else if (kind === 'grow') { var full = secs || 4, u = (live % full) / full, g = live < full * 0.25 ? 1 : 0.35 + 0.65 * ease(u / 0.7); T = 'translate(' + cx + ' ' + cy + ') scale(' + g + ') translate(' + -cx + ' ' + -cy + ')'; }
    else if (kind === 'blink') { e.style.opacity = Math.sin(live * 2 * Math.PI / (secs || 1.4)) > -0.3 ? 1 : 0.12; continue; }
    else if (kind === 'follow') {
      var way = e.__way || (e.__way = (e.getAttribute('data-way') || '').split(' ').map(function (q) { return q.split(',').map(Number); }));
      if (way.length < 2) continue;
      var total = 0, seg = [];
      for (k = 1; k < way.length; k++) { var d = Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]); seg.push(d); total += d; }
      var want = (live * (speed || total / (secs || Math.max(2.5, total / 220)))) % (total || 1);
      for (k = 0; k < seg.length - 1 && want > seg[k]; k++) want -= seg[k];
      var q = seg[k] ? want / seg[k] : 0;
      T = 'translate(' + (way[k][0] + (way[k + 1][0] - way[k][0]) * q - cx) + ' ' + (way[k][1] + (way[k + 1][1] - way[k][1]) * q - cy) + ')';
    }
    if (T) e.setAttribute('transform', T);
  }
  var going = root.querySelectorAll('[data-gone-t]');
  for (i = 0; i < going.length; i++) {
    var past = t - num(going[i], 'gone-t', 1e9);
    if (past > 0) going[i].style.opacity = still ? 0 : Math.max(0, 1 - past / 0.45);
    else if (going[i].tagName === 'g') going[i].style.opacity = 1;
  }
  function goneAt(e, now) { for (var o = e; o && o.getAttribute; o = o.parentNode) if (o.hasAttribute('data-gone-t') && now > parseFloat(o.getAttribute('data-gone-t'))) return true; return false; }
}

/**
 * Playing a drawn beat's drawing at a moment in time.
 *
 * The server's sandbox writes onto each element of the drawing when it is
 * drawn (`data-t0`, `data-t1`), how long its stroke is and what moves. Given
 * a time, `paintAt` sets every element to how it looks at that moment - a
 * stroke part-drawn, a word part-written, dots along a flow - and says where
 * the pencil tip is. The live board and the video export both
 * play drawings through this, so the video shows exactly what was taught.
 */


const num = (e         , name        , fallback = 0) => { const v = parseFloat(e.getAttribute(name) ?? ''); return Number.isFinite(v) ? v : fallback; };

const UNSAFE_SVG = /<\s*(script|iframe|object|embed|foreignObject|image|img|use|a|style|link|animate|animateTransform|animateMotion|set|feImage|handler|math)\b|[\s/]on\w*\s*=|href\s*=|javascript:/i;

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'filter', 'feTurbulence', 'feDisplacementMap', 'marker',
  'path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect', 'text', 'tspan',
]);
const SAFE_SVG_ATTRS = new Set([
  'xmlns', 'viewBox', 'preserveAspectRatio', 'class', 'id', 'd', 'points',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height',
  'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap',
  'filter', 'filterUnits', 'markerWidth', 'markerHeight', 'refX', 'refY', 'orient',
  'marker-end', 'marker-start', 'type', 'baseFrequency', 'numOctaves', 'seed',
  'result', 'in', 'in2', 'scale', 'xChannelSelector', 'yChannelSelector', 'style',
]);
const SAFE_STYLE_PROPS = new Set([
  'opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-width', 'fill-opacity', 'font-size',
]);

function sanitizeInlineStyle(raw        )         {
  if (/url\s*\(|expression\s*\(|javascript:/i.test(raw)) return '';
  const kept           = [];
  for (const decl of raw.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop) || !val || /[<>]/.test(val)) continue;
    kept.push(`${prop}: ${val}`);
  }
  return kept.join('; ');
}

function cleanSvgNode(source         )                 {
  const tag = source.tagName;
  const canonical = [...SAFE_SVG_TAGS].find((t) => t.toLowerCase() === tag.toLowerCase());
  if (!canonical) return null;
  const clone = document.createElementNS(SVG_NS, canonical);
  for (const attr of [...source.attributes]) {
    const name = attr.name;
    if (name.toLowerCase() === 'style') {
      const cleanStyle = sanitizeInlineStyle(attr.value);
      if (cleanStyle) clone.setAttribute('style', cleanStyle);
      continue;
    }
    if (SAFE_SVG_ATTRS.has(name) || /^data-[a-z0-9-]+$/i.test(name)) {
      if (name === 'filter' || name === 'marker-end' || name === 'marker-start') {
        if (/^url\(#[\w-]+\)$/.test(attr.value.trim())) clone.setAttribute(name, attr.value.trim());
      } else {
        clone.setAttribute(name, attr.value);
      }
    }
  }
  for (const child of [...source.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      clone.appendChild(document.createTextNode(child.textContent ?? ''));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const safeChild = cleanSvgNode(child           );
      if (safeChild) clone.appendChild(safeChild);
    }
  }
  return clone;
}

/**
 * Parse a server-prepared 2D drawing inside an inert `<template>` and rebuild
 * only allowlisted SVG elements and geometric/timing attributes before mounting.
 */
function sanitizePreparedSvg(svg        )                       {
  if (!svg || UNSAFE_SVG.test(svg) || typeof document === 'undefined') return null;
  const tmpl = document.createElement('template');
  tmpl.innerHTML = svg;
  const raw = tmpl.content.querySelector('svg');
  if (!raw) return null;
  const clean = cleanSvgNode(raw);
  return clean instanceof SVGSVGElement ? clean : null;
}

/** Set the drawing to how it looks `t` seconds in. Returns the pencil tip, if a stroke is being drawn. */
function paintAt(root               , t        )                  {
  let tip                  = null;
  for (const e of root.querySelectorAll                    ('[data-t0]')) {
    const t0 = num(e, 'data-t0'), t1 = num(e, 'data-t1', t0);
    if (e.hasAttribute('data-lead')) { e.style.opacity = t > t0 ? '1' : '0'; continue; }
    const p = t <= t0 ? 0 : t >= t1 ? 1 : (t - t0) / (t1 - t0);
    e.style.opacity = p > 0 ? '1' : '0';
    if (e.tagName === 'text') {
      const full = e.getAttribute('data-full') ?? '';
      const shown = full.slice(0, Math.ceil(full.length * p));
      if (e.textContent !== shown) e.textContent = shown;
      continue;
    }
    const len = num(e, 'data-len', 100);
    if (!e.hasAttribute('data-dash')) { e.style.strokeDasharray = `${len} ${len}`; e.style.strokeDashoffset = String(len * (1 - p)); }
    e.style.fillOpacity = String(p < 0.7 ? 0 : (p - 0.7) / 0.3);
    const head = e.getAttribute('data-head');
    if (head) { if (p >= 1) e.setAttribute('marker-end', head); else e.removeAttribute('marker-end'); }
    if (p > 0 && p < 1 && !tip) {
      try { tip = (e                                 ).getPointAtLength(len * p).matrixTransform(root.getCTM() .inverse().multiply(e.getCTM() )); } catch { /* no length, no tip */ }
    }
  }
  const pen = root.querySelector             ('[data-pen]');
  if (pen) {
    if (tip) pen.setAttribute('transform', `translate(${tip.x} ${tip.y})`);
    pen.style.opacity = tip ? '1' : '0';
  }
  playMotion(root, t);
  return tip;
}

