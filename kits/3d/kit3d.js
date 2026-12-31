/*
 * The kit a 3D model is written against.
 *
 * It is a kit, not a library: there is no engine, heart or castle in it, only
 * ways of building them. A body turned on a lathe, a limb whose thickness
 * changes, a lump grown out of balls, a skin stretched over cross-sections, a
 * surface from a formula, one part placed many times - and ways of saying how
 * parts relate: this stands on that, this pipe joins those two.
 *
 * It takes out of the writer's hands whatever a writer was measured to get
 * wrong, so that the first program written is the one shown:
 *   - whether parts meet. `put` and `join` work out the contact from the parts
 *     themselves, and `spot` gives a point on one;
 *   - what a thing turns about. `spin`, `swing` and `orbit` are given a part
 *     and turn it about the right point, wherever it was modelled;
 *   - the inside. `cut` opens a round body and closes the faces of the cut;
 *   - where a label sits, putting things back between steps, and where the
 *     camera goes, as before;
 *   - its own slips. A call that cannot be understood is left out and noted,
 *     never thrown: one bad washer must not cost the student the whole engine.
 *
 * Everything carries the one look: flat toon shading in four tones and an ink
 * line of the same width however near the camera comes.
 *
 * Pure three.js r128 with no DOM, so the same file runs in the sandboxed page
 * and in the server-side check. `env.labelSprite(text, colour)` is the one
 * thing each host supplies.
 */
/* eslint-disable */
function makeKit(THREE, scene, env) {
  var INK = 0x23252d;
  var GLOW = 0xf59f00;
  var frames = [];
  /** Motion that belongs to the step being shown; cleared when another is entered. */
  var stepFrames = [];
  var steps = [];
  var labels = [];
  var callouts = [];
  var unit = 1;
  var centre = new THREE.Vector3();
  var saved = null;
  var calls = 0;
  // What the step on show is about, as its author listed it.
  var about = [], stepNow = 0;
  /** Ink width as a share of half the picture's height: the same on a phone and a wall. */
  var THIN = 0.0062;
  /** True once the first step has begun: motion asked for from then on belongs to its step. */
  var inStep = false;
  var lit = [];
  var notes = [];
  var ground = null;
  function note(message) { if (notes.length < 40 && notes.indexOf(message) < 0) notes.push(message); }

  function isPoint(p) { return Array.isArray(p) || (p && p.isVector3); }
  function v(p) {
    if (p && p.isVector3) return p.clone();
    if (p && p.isObject3D) return middleOf(p);
    p = p || [];
    return new THREE.Vector3(+p[0] || 0, +p[1] || 0, +p[2] || 0);
  }
  var NAMED_COLOURS = {
    blue: '#6fa3e8', red: '#e56b5a', orange: '#f0a04b', green: '#74bf73', yellow: '#f1cd4a', grey: '#aeb6c2', gray: '#aeb6c2', purple: '#a488de', brown: '#b48a62', pink: '#eb9abd', white: '#e8ecf2', dark: '#4c5262', black: '#3a3f4c',
    gold: '#e8bd45', silver: '#c3cad4', steel: '#9fb0c4', iron: '#7f8896', copper: '#d08a5a', bronze: '#b98950', wood: '#c39465', stone: '#a9a79f', brick: '#c9705a', concrete: '#bcbab3', rubber: '#4a4d57', glass: '#a9d3ee', water: '#5fb0e6', ice: '#bfe3f3', leaf: '#6fb65f', grass: '#83c26c', soil: '#8d6a4b', sand: '#e3c88f', skin: '#efb98f', bone: '#e6dcc4', blood: '#d24a43', flesh: '#e58f86', fire: '#f2803a', lava: '#ea5b2c', teal: '#58b6ab', cyan: '#62c1dc', navy: '#45609c', violet: '#8d78dc', magenta: '#d873b5', lime: '#a5cf56', tan: '#d3b48c', cream: '#e9dfc2', beige: '#dfd0b0',
  };
  function col(c) {
    if (c && c.isColor) return c.clone();
    if (typeof c === 'number' && isFinite(c)) return new THREE.Color(c);
    if (typeof c === 'string') {
      var name = c.trim().toLowerCase(), known = NAMED_COLOURS[name] || NAMED_COLOURS[name.replace(/^(light|dark|pale|deep|bright)[\s-]*/, '')];
      if (known) return new THREE.Color(known);
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(name) || /^(rgb|hsl)a?\(/.test(name)) {
        var made = new THREE.Color(name), hsl = made.getHSL({ h: 0, s: 0, l: 0 });
        // The page is white: a colour as pale as the page would not be seen on it.
        if (hsl.l > 0.93) made.setHSL(hsl.h, hsl.s, 0.91);
        return made;
      }
    }
    return new THREE.Color('#a9b4c4');
  }
  function plain(o) { return o && typeof o === 'object' && !Array.isArray(o) && !o.isObject3D && !o.isVector3 ? o : null; }

  function finite(x, d) { x = +x; return isFinite(x) ? x : d; }
  function place(object, opts) {
    opts = opts || {};
    if (opts.at) object.position.copy(v(opts.at));
    if (opts.rot) {
      var r = [finite(opts.rot[0], 0), finite(opts.rot[1], 0), finite(opts.rot[2], 0)];
      // Nobody means forty turns: a number that large was given in degrees.
      if (Math.max(Math.abs(r[0]), Math.abs(r[1]), Math.abs(r[2])) > 6.6) r = r.map(function (a) { return a * Math.PI / 180; });
      object.rotation.set(r[0], r[1], r[2]);
    }
    if (opts.scale !== undefined) { if (typeof opts.scale === 'number') object.scale.setScalar(finite(opts.scale, 1) || 1); else object.scale.set(finite(opts.scale[0], 1) || 1, finite(opts.scale[1], 1) || 1, finite(opts.scale[2], 1) || 1); }
    if (opts.hidden) object.visible = false;
    (opts.parent && opts.parent.isObject3D ? opts.parent : scene).add(object);
    if (opts.label) kit.callout(String(opts.label), object, { hidden: opts.hidden });
    return object;
  }

  /** Four flat tones, as a figure is coloured by hand. */
  var tones = new THREE.DataTexture(new Uint8Array([96, 150, 196, 232]), 4, 1, THREE.LuminanceFormat);
  tones.minFilter = tones.magFilter = THREE.NearestFilter; tones.needsUpdate = true;

  /** Corners share one direction for their ink, so the line does not split at an edge. */
  function inkNormals(geometry) {
    if (geometry.attributes.inkNormal) return;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    var p = geometry.attributes.position, nrm = geometry.attributes.normal, sums = {}, keys = [], out = new Float32Array(p.count * 3);
    for (var i = 0; i < p.count; i++) {
      var key = Math.round(p.getX(i) * 2000) + ',' + Math.round(p.getY(i) * 2000) + ',' + Math.round(p.getZ(i) * 2000), s = sums[key] || (sums[key] = [0, 0, 0]);
      s[0] += nrm.getX(i); s[1] += nrm.getY(i); s[2] += nrm.getZ(i); keys.push(s);
    }
    for (i = 0; i < p.count; i++) { var q = keys[i], len = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]); if (len < 1e-5) { q = [nrm.getX(i), nrm.getY(i), nrm.getZ(i)]; len = 1; } out[i * 3] = q[0] / len; out[i * 3 + 1] = q[1] / len; out[i * 3 + 2] = q[2] / len; }
    geometry.setAttribute('inkNormal', new THREE.BufferAttribute(out, 3));
  }
  function withInk(shader) {
    shader.uniforms.ink = this.userData.ink;
    shader.vertexShader = 'attribute vec3 inkNormal;\nuniform float ink;\n' + shader.vertexShader.replace('#include <project_vertex>', [
      '#include <project_vertex>',
      // A hair further off along the line of sight, so that a hollow thing never shows its own ink on its inner wall.
      'mvPosition.xyz *= 1.004; gl_Position = projectionMatrix * mvPosition;',
      'vec3 inkView = (modelViewMatrix * vec4(inkNormal, 0.0)).xyz;',
      'vec2 inkWay = inkView.xy; float inkLen = length(inkWay);',
      'if (inkLen > 1e-5) gl_Position.xy += inkWay / inkLen * ink * gl_Position.w * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0);',
    ].join('\n'));
  }
  function inkOf(geometry) {
    inkNormals(geometry);
    var material = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }), ink = { value: THIN };
    material.userData.ink = ink; material.onBeforeCompile = withInk;
    var shell = new THREE.Mesh(geometry, material);
    shell.userData.outline = true; shell.userData.ink = ink;
    return shell;
  }
  /** A mesh in the house style: toon-shaded in four tones, with an ink outline. */
  function solid(geometry, c, opts) {
    opts = opts || {};
    var p = geometry.attributes.position, broken = !p || !p.count;
    for (var i = 0; !broken && i < p.array.length; i++) if (!isFinite(p.array[i])) broken = true;
    if (broken) { note('a part had a size or position that is not a number and was left out'); return place(new THREE.Group(), opts); }
    var see = opts.opacity !== undefined && opts.opacity < 1;
    var material = new THREE.MeshToonMaterial({ color: geometry.attributes.color ? 0xffffff : col(c), vertexColors: Boolean(geometry.attributes.color), gradientMap: tones, transparent: see, opacity: see ? Math.max(0, finite(opts.opacity, 1)) : 1, side: opts.doubleSided || see ? THREE.DoubleSide : THREE.FrontSide, depthWrite: !see });
    var mesh = new THREE.Mesh(geometry, material);
    if (opts.outline !== false && !see) mesh.add(inkOf(geometry));
    return place(mesh, opts);
  }

  /** The solid meshes of a part: what a leader may land on. */
  function meshesOf(part) {
    var list = [];
    part.traverse(function (child) { if (child.isMesh && !child.userData.outline && !child.userData.dot && !child.userData.note && !child.userData.shadow) list.push(child); });
    return list;
  }
  function boxOf(part) {
    part.updateWorldMatrix(true, true);
    var box = new THREE.Box3();
    meshesOf(part).forEach(function (m) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); });
    return box;
  }
  function middleOf(part) {
    var box = boxOf(part);
    if (box.isEmpty()) { part.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(part.matrixWorld); }
    return box.getCenter(new THREE.Vector3());
  }
  /** Shown, and so is everything it hangs from. */
  function shown(object) {
    for (var o = object; o; o = o.parent) if (o.visible === false) return false;
    return true;
  }
  var ray = new THREE.Raycaster();
  /** Where a line arriving from `from` first touches this part; its middle if it touches nothing. */
  function surfacePoint(part, from) {
    var meshes = meshesOf(part);
    var middle = middleOf(part);
    if (!meshes.length) return middle;
    var towards = middle.clone().sub(from);
    var distance = towards.length();
    if (distance < 1e-6) return middle;
    ray.set(from, towards.normalize());
    ray.near = 0; ray.far = distance + boxOf(part).getSize(new THREE.Vector3()).length();
    var hits = ray.intersectObjects(meshes, false);
    return hits.length ? hits[0].point.clone() : middle;
  }

  function curveOf(points) {
    var list = points.map(v);
    if (list.length < 2) list.push(list[0] ? list[0].clone().add(new THREE.Vector3(0, 0.001, 0)) : new THREE.Vector3(0, 0.001, 0));
    return list.length === 2 ? new THREE.LineCurve3(list[0], list[1]) : new THREE.CatmullRomCurve3(list);
  }
  /** An arrowhead at a point, facing along a direction. */
  function head(at, along, size, material) {
    var cone = new THREE.Mesh(new THREE.ConeGeometry(size, size * 2.6, 14), material);
    cone.position.copy(at);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
    cone.userData.dot = true;
    return cone;
  }
  function drawnOn(child) { return Boolean(child.isLine) && !(child.parent && child.parent.userData.callout); }
  function each(args, fn) {
    for (var i = 0; i < args.length; i++) {
      var item = args[i];
      if (Array.isArray(item)) each(item, fn); else if (item && item.isObject3D) fn(item);
    }
  }

  /** A part as it is in its parent's space: where its middle or a side is. */
  var SIDES = { top: [0, 1, 0], bottom: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1], on: [0, 1, 0], under: [0, -1, 0], above: [0, 1, 0], below: [0, -1, 0] };
  function sideOf(part, side) {
    var box = boxOf(part), m = box.isEmpty() ? middleOf(part) : box.getCenter(new THREE.Vector3()), d = SIDES[side];
    if (!d || box.isEmpty()) return m;
    var half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    return m.add(new THREE.Vector3(d[0] * half.x, d[1] * half.y, d[2] * half.z));
  }
  /** The point of a part's surface that is nearest along a line to another place. */
  function edgeToward(part, to) { return part && part.isObject3D ? surfacePoint(part, to) : v(part); }
  var AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  function axisOf(a) { var d = typeof a === 'string' ? v(AXES[a.toLowerCase()] || AXES.y) : a ? v(a) : v(AXES.y); return d.lengthSq() < 1e-9 ? new THREE.Vector3(0, 1, 0) : d.normalize(); }
  /** Into the space a part is placed in, which is not the world's when it hangs in a group. */
  function intoParent(part, world) { if (part.parent) { part.parent.updateWorldMatrix(true, false); return part.parent.worldToLocal(world.clone()); } return world.clone(); }
  /** Turn a part about any point and axis from how it stands now: what a wheel modelled off its own middle needs. */
  function turner(part, about, axis) {
    var c = intoParent(part, about ? v(about) : middleOf(part)), p0 = part.position.clone().sub(c), q0 = part.quaternion.clone(), d = axisOf(axis), q = new THREE.Quaternion();
    return function (angle) { q.setFromAxisAngle(d, angle); part.position.copy(p0).applyQuaternion(q).add(c); part.quaternion.copy(q).multiply(q0); };
  }
  function moving(fn) { (inStep ? stepFrames : frames).push(fn); return fn; }
  function eased(f) { f = Math.max(0, Math.min(1, f)); return f * f * (3 - 2 * f); }
  /** A second one of a part, its paint its own, so that fading one leaves the other. */
  function twin(part) {
    var made = part.clone(true), from = [], to = [];
    part.traverse(function (o) { from.push(o); }); made.traverse(function (o) { to.push(o); });
    for (var i = 0; i < to.length; i++) {
      if (!to[i].material || !from[i]) continue;
      to[i].material = from[i].material.clone();
      if (from[i].userData.ink) { var ink = { value: from[i].userData.ink.value }; to[i].userData = Object.assign({}, from[i].userData, { ink: ink }); to[i].material.userData = { ink: ink }; to[i].material.onBeforeCompile = withInk; }
    }
    return made;
  }
  function mesh3(positions, index) { var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setIndex(index); g.computeVertexNormals(); return g; }
  /** Rings of points joined into a skin, closed at both ends. */
  function skin(rings, close) {
    var n = rings[0].length, pos = [], idx = [], i, j;
    rings.forEach(function (ring) { ring.forEach(function (p) { pos.push(p.x, p.y, p.z); }); });
    for (i = 0; i < rings.length - 1; i++) for (j = 0; j < n; j++) { var a = i * n + j, b = i * n + (j + 1) % n; idx.push(a, b, a + n, b, b + n, a + n); }
    if (close !== false) [0, rings.length - 1].forEach(function (k) {
      var m = new THREE.Vector3(); rings[k].forEach(function (p) { m.add(p); }); m.multiplyScalar(1 / n);
      // The end has its own points, so its edge stays crisp.
      var base = pos.length / 3; rings[k].forEach(function (p) { pos.push(p.x, p.y, p.z); }); pos.push(m.x, m.y, m.z);
      for (var q = 0; q < n; q++) if (k) idx.push(base + q, base + (q + 1) % n, base + n); else idx.push(base + (q + 1) % n, base + q, base + n);
    });
    // Which way round the rings run decides which side is out; the volume says whether it came out inside out.
    var vol = 0;
    for (i = 0; i < idx.length; i += 3) { var A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3; vol += pos[A] * (pos[B + 1] * pos[C + 2] - pos[B + 2] * pos[C + 1]) - pos[A + 1] * (pos[B] * pos[C + 2] - pos[B + 2] * pos[C]) + pos[A + 2] * (pos[B] * pos[C + 1] - pos[B + 1] * pos[C]); }
    if (vol < 0) for (i = 0; i < idx.length; i += 3) { var t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
    return mesh3(pos, idx);
  }
  /**
   * The inside of a round body. `cut` degrees are taken out of it on the side
   * the viewer stands, and the faces of the cut are closed with its own colour,
   * so nested bodies cut alike show as layers.
   */
  /**
   * An outline given by a handful of points, made round where it was meant to
   * be: where it turns gently the curve runs through the points, where it turns
   * sharply the corner stays. opts.straight leaves it as it is.
   */
  function rounded(p, opts) {
    if ((opts && opts.straight) || p.length < 5 || p.length > 22) return p;
    var n = p.length, dir = function (i, j) { var x = p[j][0] - p[i][0], y = p[j][1] - p[i][1], d = Math.sqrt(x * x + y * y) || 1; return [x / d, y / d]; }, out = [], i, k;
    var soft = p.map(function (_, i) { if (!i || i === n - 1) return false; var a = dir(i - 1, i), b = dir(i, i + 1); return a[0] * b[0] + a[1] * b[1] > 0.62; });
    if (soft.filter(Boolean).length < 2) return p;
    // The way through a soft point is along its neighbours; a corner is entered and left straight.
    var way = function (i, j) { if (soft[i]) return dir(i - 1, i + 1); var d = dir(i, j); return i < j ? d : [-d[0], -d[1]]; };
    for (i = 0; i < n - 1; i++) {
      out.push(p[i]);
      if (!soft[i] && !soft[i + 1]) continue;
      var len = Math.sqrt(Math.pow(p[i + 1][0] - p[i][0], 2) + Math.pow(p[i + 1][1] - p[i][1], 2)), a = way(i, i + 1), b = soft[i + 1] ? way(i + 1, i + 2) : dir(i, i + 1);
      for (k = 1; k < 6; k++) { var t = k / 6, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = 3 * t2 - 2 * t3, h3 = t3 - t2; out.push([Math.max(0, h0 * p[i][0] + h1 * a[0] * len + h2 * p[i + 1][0] + h3 * b[0] * len), h0 * p[i][1] + h1 * a[1] * len + h2 * p[i + 1][1] + h3 * b[1] * len]); }
    }
    out.push(p[n - 1]);
    return out;
  }
  function turnedBody(profile, c, opts) {
    var cut = opts.cut === true ? 90 : Math.max(0, Math.min(350, finite(opts.cut, 0))), points = rounded(profile.map(function (p) { return [Math.max(0, finite(p[0], 0)), finite(p[1], 0)]; }), opts).map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    if (!cut) return solid(new THREE.LatheGeometry(points, 48), c, Object.assign({ doubleSided: true }, opts));
    var gap = cut * Math.PI / 180, middle = opts.cutAt !== undefined ? finite(opts.cutAt, 0) * Math.PI / 180 : cut >= 150 ? 0 : 0.56, from = middle + gap / 2, group = new THREE.Group();
    solid(new THREE.LatheGeometry(points, 40, from, 2 * Math.PI - gap), c, { parent: group, doubleSided: true, opacity: opts.opacity });
    if (opts.hollow !== true) {
      var size = 0; points.forEach(function (p) { size = Math.max(size, p.x, Math.abs(p.y)); });
      var outline = points.slice(), first = outline[0], last = outline[outline.length - 1];
      if (last.x > 1e-4 && first.x > 1e-4 && first.distanceTo(last) > 1e-3 || last.x > 1e-4 !== first.x > 1e-4) { if (last.x > 1e-4) outline.push(new THREE.Vector2(0, last.y)); if (first.x > 1e-4) outline.push(new THREE.Vector2(0, first.y)); }
      [from, from - gap].forEach(function (angle) {
        var face = solid(new THREE.ShapeGeometry(new THREE.Shape(outline)), c, { parent: group, outline: false, doubleSided: true, opacity: opts.opacity });
        // A smaller body lies inside a larger one, so its cut face is drawn over the larger one's.
        face.material.polygonOffset = true; face.material.polygonOffsetFactor = -1; face.material.polygonOffsetUnits = -Math.min(4000, 260 / Math.max(0.05, size));
        face.rotation.y = angle - Math.PI / 2;
        var rim = outline.map(function (p) { return new THREE.Vector3(p.x, p.y, 0); }); rim.push(rim[0]);
        var edge = new THREE.Line(new THREE.BufferGeometry().setFromPoints(rim), new THREE.LineBasicMaterial({ color: INK })); face.add(edge);
      });
    }
    return place(group, opts);
  }
  function ballProfile(r, from, to) { var out = []; for (var i = 0; i <= 24; i++) { var a = from + (to - from) * i / 24; out.push([Math.cos(a) * r, Math.sin(a) * r]); } return out; }

  /** Balls run together into one smooth lump: distance to the blend, on a grid, skinned where it changes sign. */
  function lump(balls, blend) {
    var box = new THREE.Box3(), mean = 0, solidBalls = balls.filter(function (b) { return b[3] > 0; });
    solidBalls.forEach(function (b) { mean += b[3] / solidBalls.length; box.expandByPoint(new THREE.Vector3(b[0] - b[3], b[1] - b[3], b[2] - b[3])); box.expandByPoint(new THREE.Vector3(b[0] + b[3], b[1] + b[3], b[2] + b[3])); });
    var k = Math.max(0.02, mean * blend), size = box.getSize(new THREE.Vector3()), step = Math.max(size.x, size.y, size.z) / 40; box.expandByScalar(step * 2 + k * 0.7); size = box.getSize(size);
    var nx = Math.ceil(size.x / step) + 1, ny = Math.ceil(size.y / step) + 1, nz = Math.ceil(size.z / step) + 1, f = new Float32Array(nx * ny * nz), at = function (x, y, z) { return x + nx * (y + ny * z); }, x, y, z, i;
    for (z = 0; z < nz; z++) for (y = 0; y < ny; y++) for (x = 0; x < nx; x++) {
      var px = box.min.x + x * step, py = box.min.y + y * step, pz = box.min.z + z * step, sum = 0, dig = -Infinity;
      for (i = 0; i < balls.length; i++) { var b = balls[i], d = Math.sqrt((px - b[0]) * (px - b[0]) + (py - b[1]) * (py - b[1]) + (pz - b[2]) * (pz - b[2])) - Math.abs(b[3]); if (b[3] > 0) sum += Math.exp(-d / k); else dig = Math.max(dig, -d); }
      f[at(x, y, z)] = Math.max(-k * Math.log(sum + 1e-300), dig);
    }
    var pos = [], idx = [], cell = new Int32Array(nx * ny * nz).fill(-1);
    for (z = 0; z < nz - 1; z++) for (y = 0; y < ny - 1; y++) for (x = 0; x < nx - 1; x++) {
      var sx = 0, sy = 0, sz = 0, hits = 0;
      for (i = 0; i < 12; i++) {
        var e = EDGES[i], a = f[at(x + e[0], y + e[1], z + e[2])], c = f[at(x + e[3], y + e[4], z + e[5])];
        if (a < 0 === c < 0) continue;
        var t = a / (a - c); sx += e[0] + (e[3] - e[0]) * t; sy += e[1] + (e[4] - e[1]) * t; sz += e[2] + (e[5] - e[2]) * t; hits++;
      }
      if (hits) { cell[at(x, y, z)] = pos.length / 3; pos.push(box.min.x + (x + sx / hits) * step, box.min.y + (y + sy / hits) * step, box.min.z + (z + sz / hits) * step); }
    }
    var quad = function (a, b, c, d, flip) { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    for (z = 1; z < nz - 1; z++) for (y = 1; y < ny - 1; y++) for (x = 1; x < nx - 1; x++) {
      var here = f[at(x, y, z)] < 0;
      if (here !== f[at(x + 1, y, z)] < 0) quad(cell[at(x, y - 1, z - 1)], cell[at(x, y, z - 1)], cell[at(x, y, z)], cell[at(x, y - 1, z)], !here);
      if (here !== f[at(x, y + 1, z)] < 0) quad(cell[at(x - 1, y, z - 1)], cell[at(x - 1, y, z)], cell[at(x, y, z)], cell[at(x, y, z - 1)], !here);
      if (here !== f[at(x, y, z + 1)] < 0) quad(cell[at(x - 1, y - 1, z)], cell[at(x, y - 1, z)], cell[at(x, y, z)], cell[at(x - 1, y, z)], !here);
    }
    return mesh3(pos, idx);
  }
  var EDGES = [[0, 0, 0, 1, 0, 0], [0, 1, 0, 1, 1, 0], [0, 0, 1, 1, 0, 1], [0, 1, 1, 1, 1, 1], [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [0, 0, 1, 0, 1, 1], [1, 0, 1, 1, 1, 1], [0, 0, 0, 0, 0, 1], [1, 0, 0, 1, 0, 1], [0, 1, 0, 0, 1, 1], [1, 1, 0, 1, 1, 1]];

  /**
   * The kit as a writer sees it. A call that throws gives back an empty part
   * and a note; so does a name the kit does not have. What is right around it
   * is still built and still shown.
   */
  function guarded(kit) {
    var safe = {};
    Object.keys(kit).forEach(function (name) {
      safe[name] = function () { try { return kit[name].apply(kit, arguments); } catch (err) { note('api.' + name + ' was left out: ' + (err && err.message)); return place(new THREE.Group(), {}); } };
    });
    if (typeof Proxy === 'undefined') return safe;
    return new Proxy(safe, { get: function (o, name) { if (name in o || typeof name !== 'string') return o[name]; note('the kit has no api.' + name); return function () { return place(new THREE.Group(), {}); }; } });
  }

  /** How atoms are always drawn: colour and relative size. */
  var ATOMS = { H: ['#dde2ea', 0.32], C: ['#4d5360', 0.46], N: ['#5d86dd', 0.45], O: ['#e0574a', 0.44], F: ['#86cf7f', 0.42], Cl: ['#5fb95c', 0.56], Br: ['#a5533a', 0.6], I: ['#7d4fae', 0.66], S: ['#e9c53f', 0.55], P: ['#ee9440', 0.55], Na: ['#9d7be0', 0.6], K: ['#8a5fd0', 0.68], Mg: ['#7fc58a', 0.58], Ca: ['#8f9aa8', 0.64], Fe: ['#cf7a45', 0.6], Cu: ['#cf8757', 0.58], Zn: ['#8b95b0', 0.58], Si: ['#c9a777', 0.56], Al: ['#b3b9c4', 0.56], Au: ['#e6bb45', 0.62], Ag: ['#bfc6d0', 0.6], He: ['#a8dbe8', 0.36], Ne: ['#f0a58b', 0.42], Li: ['#b98ae0', 0.52], B: ['#e8b0a0', 0.44] };
  var STANCE = {
    stand: [0, [10, 6], [-10, -6], [3, 2], [-3, -2], 1], walk: [3, [-26, -8], [24, 44], [24, 8], [-16, -34]], run: [14, [-52, 32], [40, 124], [64, -14], [-24, -84]], sit: [0, [22, 72], [16, 62], [86, 2], [82, -2]], point: [0, [88, 90], [-8, -6], [3, 2], [-3, -2]], wave: [0, [130, 172], [-10, -6], [3, 2], [-3, -2], 1], cheer: [0, [146, 166], [-146, -166], [8, 6], [-8, -6], 1],
    push: [20, [70, 86], [62, 80], [30, 2], [-34, -40]], pull: [-16, [74, 80], [66, 74], [36, 28], [6, -20]], carry: [-4, [26, 92], [22, 88], [6, 3], [-6, -8]], kneel: [0, [30, 60], [20, 50], [86, 0], [0, -88]], bend: [60, [18, 24], [6, 14], [6, -2], [-6, -10]], throw: [-8, [-124, 160], [70, 80], [28, 10], [-24, -34]], lie: [0, [6, 4], [-6, -4], [3, 2], [-3, -2], 1],
  };

  var kit = {
    // ---- solids -----------------------------------------------------------
    // Round bodies take opts.cut (degrees, or true for a quarter) to be opened toward the viewer.
    /** opts.round softens the edges by that radius. */
    box: function (w, h, d, c, opts) {
      opts = opts || {}; w = Math.abs(finite(w, 1)) || 0.01; h = Math.abs(finite(h, w)) || 0.01; d = Math.abs(finite(d, w)) || 0.01;
      var r = Math.min(finite(opts.round, 0), w * 0.49, h * 0.49, d * 0.49);
      if (!(r > 0)) return solid(new THREE.BoxGeometry(w, h, d), c, opts);
      var s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
      s.absarc(x, y, 0.001, 0, Math.PI / 2, false); s.absarc(-x, y, 0.001, Math.PI / 2, Math.PI, false); s.absarc(-x, -y, 0.001, Math.PI, Math.PI * 1.5, false); s.absarc(x, -y, 0.001, Math.PI * 1.5, Math.PI * 2, false);
      var g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 5 }); g.translate(0, 0, -d / 2 + r);
      return solid(g, c, opts);
    },
    sphere: function (r, c, opts) { r = Math.abs(finite(r, 1)) || 0.01; return opts && opts.cut ? turnedBody(ballProfile(r, -Math.PI / 2, Math.PI / 2), c, opts) : solid(new THREE.SphereGeometry(r, 36, 24), c, opts); },
    cylinder: function (rTop, rBottom, h, c, opts) {
      // cylinder(r, h, colour) is what a hurried writer means by three arguments.
      if (typeof h === 'string') { opts = c; c = h; h = rBottom; rBottom = rTop; }
      rTop = Math.abs(finite(rTop, 1)); rBottom = Math.abs(finite(rBottom, rTop)); h = Math.abs(finite(h, 1)) || 0.01;
      return opts && opts.cut ? turnedBody([[0, -h / 2], [rBottom, -h / 2], [rTop, h / 2], [0, h / 2]], c, opts) : solid(new THREE.CylinderGeometry(rTop, rBottom, h, 40), c, opts);
    },
    cone: function (r, h, c, opts) { return opts && opts.cut ? turnedBody([[0, -h / 2], [r, -h / 2], [0, h / 2]], c, opts) : solid(new THREE.ConeGeometry(r, h, 40), c, opts); },
    torus: function (R, r, c, opts) { return solid(new THREE.TorusGeometry(R, r, 18, 56), c, opts); },
    /** A body of revolution about Y: profile is [[radius, y], ...] from bottom to top. */
    lathe: function (profile, c, opts) { return turnedBody(profile, c, opts || {}); },
    /** Half a ball, flat side down. */
    dome: function (r, c, opts) { return turnedBody([[0, 0]].concat(ballProfile(r, 0, Math.PI / 2)), c, opts || {}); },
    /** A hollow cylinder along Y: a pipe, a ring, a washer, a wall. */
    pipe: function (rOuter, rInner, h, c, opts) { rInner = Math.min(finite(rInner, rOuter * 0.8), rOuter * 0.995); return turnedBody([[rInner, -h / 2], [rOuter, -h / 2], [rOuter, h / 2], [rInner, h / 2], [rInner, -h / 2]], c, opts || {}); },
    /** A cylinder with round ends, h from end to end. */
    capsule: function (r, h, c, opts) { var s = Math.max(0, h / 2 - r); return turnedBody(ballProfile(r, -Math.PI / 2, 0).map(function (p) { return [p[0], p[1] - s]; }).concat(ballProfile(r, 0, Math.PI / 2).map(function (p) { return [p[0], p[1] + s]; })), c, opts || {}); },
    /** An upright bar with n equal sides: a nut, a crystal, a pencil, a honeycomb cell. */
    prism: function (n, r, h, c, opts) { var g = new THREE.CylinderGeometry(finite((opts || {}).top, r), r, h, Math.max(3, Math.min(24, Math.round(n)))).toNonIndexed(); g.computeVertexNormals(); return solid(g, c, opts); },
    /** A ramp: full height at its right end, nothing at its left. */
    wedge: function (w, h, d, c, opts) { return kit.extrude([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2]], d, c, Object.assign({ bevel: 0 }, opts)); },
    /** A regular solid: 4, 6, 8, 12 or 20 faces. */
    crystal: function (faces, r, c, opts) { var G = { 4: 'TetrahedronGeometry', 8: 'OctahedronGeometry', 12: 'DodecahedronGeometry', 20: 'IcosahedronGeometry' }[faces]; return G ? solid(new THREE[G](r, 0), c, opts) : kit.box(r * 1.155, r * 1.155, r * 1.155, c, opts); },
    /** A flat outline [[x, y], ...] given thickness along Z (centred). opts.holes: [[[x,y],...], ...]. */
    extrude: function (outline, depth, c, opts) {
      opts = opts || {};
      depth = Math.max(0.01, +depth || 0.2);
      var shape = new THREE.Shape(outline.map(function (p) { return new THREE.Vector2(p[0], p[1]); }));
      (opts.holes || []).forEach(function (hole) { shape.holes.push(new THREE.Path(hole.map(function (p) { return new THREE.Vector2(p[0], p[1]); }))); });
      var bevel = opts.bevel === undefined ? Math.min(0.06, depth * 0.2) : opts.bevel;
      var geometry = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 16 });
      geometry.translate(0, 0, -depth / 2);
      return solid(geometry, c, opts);
    },
    /** A pipe, cable or vessel swept smoothly through [[x,y,z], ...]. */
    tube: function (path, radius, c, opts) {
      return solid(new THREE.TubeGeometry(curveOf(path), Math.max(8, path.length * 12), Math.max(0.005, +radius || 0.1), 12, false), c, opts);
    },
    group: function (opts) { return place(new THREE.Group(), opts); },

    // ---- shapes that are not simple solids ----------------------------------
    /** A body whose thickness changes along its path, [[x, y, z, radius], ...]: an arm, a root, a horn, an artery, a tail. opts.squash flattens it. */
    limb: function (path, c, opts) {
      opts = opts || {};
      var pts = path.filter(function (p) { return p && (p.length >= 3 || p.isVector3 || p.isObject3D); }), radii = path.map(function (p, i) { return Math.max(0.004, finite(p[3], finite(opts.radius, 0.3))); });
      var curve = curveOf(pts), count = Math.max(10, Math.min(90, pts.length * 9)), around = 18, frame = curve.computeFrenetFrames(count, false), rings = [], squash = finite(opts.squash, 1), lengths = curve.getLengths(200), whole = lengths[200] || 1;
      var stops = pts.map(function (_, i) { return lengths[Math.round(i / Math.max(1, pts.length - 1) * 200)] / whole; });
      var wide = function (u) { var i = 1; while (i < stops.length - 1 && stops[i] < u) i++; return radii[i - 1] + (radii[i] - radii[i - 1]) * eased((u - stops[i - 1]) / (stops[i] - stops[i - 1] || 1)); };
      var ring = function (i, r, push) { var p = curve.getPointAt(i / count).addScaledVector(frame.tangents[i], push), out = []; for (var j = 0; j < around; j++) { var a = j / around * 2 * Math.PI; out.push(p.clone().addScaledVector(frame.normals[i], Math.cos(a) * r).addScaledVector(frame.binormals[i], Math.sin(a) * r * squash)); } return out; };
      var k, r0 = wide(0), r1 = wide(1), soft = opts.flat ? [] : [0.98, 0.82, 0.55, 0.25];
      soft.forEach(function (s) { rings.push(ring(0, r0 * Math.sqrt(1 - s * s), -r0 * s)); });
      for (k = 0; k <= count; k++) rings.push(ring(k, wide(k / count), 0));
      soft.slice().reverse().forEach(function (s) { rings.push(ring(count, r1 * Math.sqrt(1 - s * s), r1 * s)); });
      return solid(skin(rings), c, opts);
    },
    /** One smooth lump grown out of balls, [[x, y, z, r], ...]: an organ, a muscle, an animal's body, a rock, a cloud. A negative r hollows. opts.blend 0.1 (crisp) to 0.8 (melted). */
    blob: function (balls, c, opts) { opts = opts || {}; var list = balls.map(function (b) { return [finite(b[0], 0), finite(b[1], 0), finite(b[2], 0), finite(b[3], 1)]; }); if (!list.some(function (b) { return b[3] > 0; })) return place(new THREE.Group(), opts); return solid(lump(list, Math.max(0.04, Math.min(1, finite(opts.blend, 0.35)))), c, opts); },
    /** A skin over cross-sections stacked up Y, [[y, width, depth, x, z], ...]: a car's body, a hull, a shoe, a torso. opts.round 1 oval, 0.2 nearly square. Lay it down with rot. */
    loft: function (sections, c, opts) {
      opts = opts || {};
      var power = 2 / Math.max(0.12, Math.min(1, finite(opts.round, 1))), around = 36, rows = [], list = sections.slice().sort(function (p, q) { return p[0] - q[0]; }), k, j;
      var get = function (row, i) { return finite(row[i], i === 1 ? 1 : i === 2 ? finite(row[1], 1) : 0); }, curve = [0, 1, 2, 3, 4].map(function (i) { return list.map(function (row) { return get(row, i); }); });
      var at = function (vals, i, t) { if (opts.straight) return vals[i] + (vals[i + 1] - vals[i]) * t; var a = vals[Math.max(0, i - 1)], b = vals[i], d = vals[i + 1], e = vals[Math.min(vals.length - 1, i + 2)], m1 = i ? (d - a) / 2 : d - b, m2 = i + 2 < vals.length ? (e - b) / 2 : d - b, t2 = t * t, t3 = t2 * t; if ((d - b) * m1 <= 0) m1 = 0; if ((d - b) * m2 <= 0) m2 = 0; return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * d + (t3 - t2) * m2; };
      for (k = 0; k < list.length - 1; k++) for (j = k ? 1 : 0; j <= 6; j++) rows.push([curve[0][k] + (curve[0][k + 1] - curve[0][k]) * j / 6].concat([1, 2, 3, 4].map(function (i) { return at(curve[i], k, j / 6); })));
      return solid(skin(rows.map(function (r) { var ring = []; for (var i = 0; i < around; i++) { var a = i / around * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a), s = Math.pow(Math.pow(Math.abs(x), power) + Math.pow(Math.abs(z), power), -1 / power); ring.push(new THREE.Vector3(r[3] + x * s * Math.max(0.002, r[1]) / 2, r[0], r[4] + z * s * Math.max(0.002, r[2]) / 2)); } return ring; })), c, opts);
    },
    /**
     * A surface from a formula. fn(u, v) returns [x, y, z], or a height y above
     * the point (u, v) of the floor: a saddle, a wave, a dune, a Mobius band, a
     * dip in spacetime. opts.u and opts.v are its ranges; opts.colors [low,
     * high] tints it by height; opts.wire draws its grid lines.
     */
    surface: function (fn, c, opts) {
      opts = opts || {};
      var U = opts.u || [-4, 4], V = opts.v || [-4, 4], n = Math.max(4, Math.min(110, Math.round(finite(opts.detail, 56)))), pos = [], idx = [], i, j, lo = Infinity, hi = -Infinity;
      for (i = 0; i <= n; i++) for (j = 0; j <= n; j++) { var u = U[0] + (U[1] - U[0]) * i / n, w = V[0] + (V[1] - V[0]) * j / n, p = fn(u, w); if (typeof p === 'number') p = [u, p, w]; p = [finite(p[0], 0), finite(p[1], 0), finite(p[2], 0)]; pos.push(p[0], p[1], p[2]); lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
      for (i = 0; i < n; i++) for (j = 0; j < n; j++) { var a = i * (n + 1) + j; idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
      var g = mesh3(pos, idx);
      if (opts.colors) { var A = col(opts.colors[0]), B = col(opts.colors[opts.colors.length - 1]), M = opts.colors.length > 2 ? col(opts.colors[1]) : null, tint = []; for (i = 0; i < pos.length; i += 3) { var t = (pos[i + 1] - lo) / (hi - lo || 1), k = M ? (t < 0.5 ? A.clone().lerp(M, t * 2) : M.clone().lerp(B, t * 2 - 1)) : A.clone().lerp(B, t); tint.push(k.r, k.g, k.b); } g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3)); }
      var group = new THREE.Group(); solid(g, c, { parent: group, doubleSided: true, outline: false, opacity: opts.opacity });
      if (opts.wire !== false) {
        var every = Math.max(1, Math.round(n / 14)), lines = [], q = function (r, s) { var o = (r * (n + 1) + s) * 3; lines.push(pos[o], pos[o + 1], pos[o + 2]); };
        for (i = 0; i <= n; i += every) for (j = 0; j < n; j++) { q(i, j); q(i, j + 1); q(j, i); q(j + 1, i); }
        var net = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.42 })); group.add(net);
      }
      return place(group, opts);
    },
    /** A toothed wheel lying in the XY plane, its axle along Z. */
    gear: function (r, teeth, depth, c, opts) {
      opts = opts || {}; teeth = Math.max(6, Math.min(80, Math.round(teeth))); var out = [], tall = Math.min(r * 0.24, 2.4 * r / teeth * 1.6), root = r - tall, i;
      for (i = 0; i < teeth; i++) [[-0.27, root], [-0.15, r], [0.15, r], [0.27, root]].forEach(function (q) { var a = (i + q[0]) / teeth * 2 * Math.PI; out.push([Math.cos(a) * q[1], Math.sin(a) * q[1]]); });
      var hole = finite(opts.hole, r * 0.2), bore = []; for (i = 0; hole > 0 && i < 28; i++) bore.push([Math.cos(i / 28 * 2 * Math.PI) * hole, Math.sin(i / 28 * 2 * Math.PI) * hole]);
      return kit.extrude(out, depth, c, Object.assign({}, opts, { holes: (opts.holes || []).concat(hole > 0 ? [bore] : []), bevel: Math.min(0.03, depth * 0.1) }));
    },
    /** A wire wound up Y: a spring, a solenoid, a screw's thread, one strand of a helix. opts.start turns where it begins (degrees). */
    coil: function (r, h, turns, wire, c, opts) {
      var pts = [], n = Math.max(12, Math.min(420, Math.round(turns * 16))), from = finite((opts || {}).start, 0) * Math.PI / 180;
      for (var i = 0; i <= n; i++) { var a = from + i / n * turns * 2 * Math.PI; pts.push(new THREE.Vector3(Math.cos(a) * r, -h / 2 + h * i / n, Math.sin(a) * r)); }
      return solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, Math.max(0.005, wire), 8, false), c, opts);
    },
    /** Atoms at places and the bonds between them: molecule({ O: [0,0,0], H1: [1,.7,0] }, ['O-H1', 'C=O', 'N#N']). The letters of a name choose colour and size; made.atoms.O is that ball. */
    molecule: function (atoms, bonds, opts) {
      opts = opts || {}; var group = new THREE.Group(), size = finite(opts.size, 1), balls = {}, name;
      for (name in atoms) { var el = (/^[A-Z][a-z]?/.exec(name) || ['C'])[0]; if (!ATOMS[el]) el = el[0]; var look = ATOMS[el] || ['#b9a3d8', 0.52]; balls[name] = solid(new THREE.SphereGeometry(look[1] * size, 30, 20), look[0], { parent: group, at: atoms[name] }); }
      (bonds || []).forEach(function (b) {
        var m = /^\s*([\w+]+)\s*([-=#~.])\s*([\w+]+)\s*$/.exec(b); if (!m || !balls[m[1]] || !balls[m[3]]) { note('a bond names an atom that is not there: ' + b); return; }
        var p = balls[m[1]].position, q = balls[m[3]].position, d = q.clone().sub(p), side = new THREE.Vector3(-d.y, d.x, 0); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
        if (/[~.]/.test(m[2])) { kit.line([p, q], '#8a92a3', { parent: group, dashed: true }); return; }
        (m[2] === '=' ? [-0.14, 0.14] : m[2] === '#' ? [-0.2, 0, 0.2] : [0]).forEach(function (o) { var s = side.clone().multiplyScalar(o * size); solid(new THREE.TubeGeometry(new THREE.LineCurve3(p.clone().add(s), q.clone().add(s)), 1, (m[2] === '-' ? 0.11 : 0.075) * size, 12, false), '#aab1bd', { parent: group }); });
      });
      group.atoms = balls; return place(group, opts);
    },
    /** A plain figure standing on y = 0, facing +X: for scale, or because somebody does the thing. pose as in the paper kit; made.head, made.hand1, made.hand2 are its parts. */
    person: function (h, c, opts) {
      opts = opts || {}; h = finite(h, 3); var s = STANCE[opts.pose] || STANCE.stand, group = new THREE.Group(), R = Math.PI / 180, lean = s[0] * R, inner = new THREE.Group(), wide = h * 0.075, lo = 0, skinTone = opts.skin || 'skin';
      group.add(inner);
      var dir = function (deg, len) { return new THREE.Vector3(Math.sin(deg * R) * len, -Math.cos(deg * R) * len, 0); }, hip = new THREE.Vector3(), neck = new THREE.Vector3(Math.sin(lean), Math.cos(lean), 0).multiplyScalar(h * 0.29);
      var chain = function (o, a, len, z, spread) { var fan = spread ? new THREE.Vector3(0, 0, Math.sin(Math.abs(a[0]) * R) * z * 6) : new THREE.Vector3(), k = o.clone().add(spread ? new THREE.Vector3(0, -Math.cos(a[0] * R) * len, Math.sin(Math.abs(a[0]) * R) * len * Math.sign(z)) : dir(a[0], len)), e = k.clone().add(spread ? new THREE.Vector3(0, -Math.cos(a[1] * R) * len, Math.sin(Math.abs(a[1]) * R) * len * Math.sign(z)) : dir(a[1], len)); void fan; return [o, k, e]; };
      var bone = function (p, r, colour) { return kit.limb(p.map(function (q, i) { return [q.x, q.y, q.z, r[i]]; }), colour, { parent: inner }); };
      var legs = [1, -1].map(function (z, i) { var q = chain(new THREE.Vector3(0, 0, z * wide * 0.62), s[3 + i], h * 0.235, z * 0.1, false); lo = Math.min(lo, q[2].y); bone(q, [h * 0.045, h * 0.036, h * 0.028], opts.legs || 'dark'); kit.box(h * 0.12, h * 0.04, h * 0.055, 'dark', { parent: inner, at: [q[2].x + h * 0.025, q[2].y - h * 0.012, q[2].z], round: h * 0.015 }); return q; });
      bone([hip, neck.clone().multiplyScalar(0.55), neck.clone().multiplyScalar(0.92)], [h * 0.066, h * 0.07, h * 0.062], c || 'blue').scale.z = 1.25;
      var arms = [1, -1].map(function (z, i) { var q = chain(neck.clone().multiplyScalar(0.93).add(new THREE.Vector3(0, 0, z * wide * 1.15)), s[1 + i], h * 0.16, z, s[5] === 1); bone(q, [h * 0.03, h * 0.025, h * 0.019], c || 'blue'); return solid(new THREE.SphereGeometry(h * 0.027, 16, 12), skinTone, { parent: inner, at: q[2] }); });
      var top = neck.clone().add(new THREE.Vector3(Math.sin(lean * 0.6), Math.cos(lean * 0.6), 0).multiplyScalar(h * 0.115)), head = solid(new THREE.SphereGeometry(h * 0.085, 28, 20), skinTone, { parent: inner, at: top });
      solid(new THREE.SphereGeometry(h * 0.09, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.46), opts.hair || 'dark', { parent: inner, at: top, rot: [0, 0, 0.35], doubleSided: true });
      inner.position.y = -lo + h * 0.032; if (opts.pose === 'lie') { inner.rotation.z = Math.PI / 2; inner.position.set(h * 0.25, h * 0.075, 0); }
      void legs; group.head = head; group.hand1 = arms[0]; group.hand2 = arms[1];
      return place(group, opts);
    },

    // ---- one part, many times -------------------------------------------------
    /**
     * n copies of whatever make(i, n) builds at the origin, as one group:
     * { ring: R, axis: 'y' } round a circle, each turned so its +X points out;
     * { row: [dx, dy, dz] } in a line about the middle; { grid: [nx, ny, nz],
     * gap: 1.2 } a block; { along: path } spaced on a path; { inside: part }
     * scattered within one. opts as for any part.
     */
    repeat: function (n, make, where, opts) {
      where = where || {}; opts = Object.assign({}, where.parent ? { parent: where.parent } : {}, opts); n = Math.max(1, Math.min(260, Math.round(finite(n, 1))));
      var group = new THREE.Group(), spots = [], i, grid = where.grid;
      place(group, opts);
      if (grid) { var gap = Array.isArray(where.gap) ? where.gap : [finite(where.gap, 1), finite(where.gap, 1), finite(where.gap, 1)], g = [grid[0] || 1, grid[1] || 1, grid[2] || 1]; n = Math.min(260, g[0] * g[1] * g[2]); for (i = 0; i < n; i++) spots.push([[(i % g[0] - (g[0] - 1) / 2) * gap[0], (Math.floor(i / g[0]) % g[1] - (g[1] - 1) / 2) * gap[1], (Math.floor(i / g[0] / g[1]) - (g[2] - 1) / 2) * gap[2]]]); }
      else if (where.along) { var curve = curveOf(where.along); for (i = 0; i < n; i++) { var u = n === 1 ? 0.5 : i / (n - 1), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), curve.getTangentAt(u)); spots.push([curve.getPointAt(u), q]); } }
      else if (where.inside) { var box = boxOf(where.inside), m = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5 * finite(where.fill, 0.78)); for (i = 0; i < n; i++) { var y = 1 - (i + 0.5) / n * 2, rr = Math.sqrt(1 - y * y), a = i * 2.39996, deep = Math.cbrt((i * 0.618034) % 1 * 0.9 + 0.1); spots.push([group.worldToLocal(m.clone().add(new THREE.Vector3(Math.cos(a) * rr * half.x * deep, y * half.y * deep, Math.sin(a) * rr * half.z * deep)))]); } }
      else if (where.row) for (i = 0; i < n; i++) spots.push([v(where.row).multiplyScalar(i - (n - 1) / 2)]);
      else { var R = finite(where.ring, 1), ax = axisOf(where.axis || 'y'), x0 = Math.abs(ax.x) > 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), sweep = finite(where.sweep, 360) * Math.PI / 180, full = Math.abs(sweep) > 6.28, base = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), x0); for (i = 0; i < n; i++) { var turn = new THREE.Quaternion().setFromAxisAngle(ax, finite(where.start, 0) * Math.PI / 180 + sweep * i / (full ? n : Math.max(1, n - 1))); spots.push([x0.clone().applyQuaternion(turn).multiplyScalar(R), turn.multiply(base)]); } }
      for (i = 0; i < n; i++) { var hold = new THREE.Group(); hold.position.copy(v(spots[i][0])); if (spots[i][1] && where.turn !== false) hold.quaternion.copy(spots[i][1]); group.add(hold); var made = make(i, n); if (Array.isArray(made)) made.forEach(function (o) { if (o && o.isObject3D) hold.add(o); }); else if (made && made.isObject3D) hold.add(made); }
      return group;
    },
    /** A second one of a part, or of a whole group. */
    copy: function (part, opts) { var made = twin(part); opts = Object.assign({ parent: part.parent }, opts); if (!opts.hidden) made.visible = true; return place(made, opts); },
    /** Its mirror image on the other side of x = 0 (or 'y', 'z'): the other wing, arm, wheel. */
    mirror: function (part, axis, opts) { var flip = new THREE.Group(), k = /^[yz]$/.test(axis) ? axis : 'x'; flip.scale[k] = -1; flip.add(twin(part)); return place(flip, Object.assign({ parent: part.parent }, typeof axis === 'object' ? axis : opts)); },

    // ---- how parts relate -------------------------------------------------------
    /** A point on a part: spot(part, 'top'), with an optional [dx, dy, dz] from there. */
    spot: function (part, side, shift) { var p = sideOf(part, side || 'middle'); if (shift) p.add(v(shift)); return [p.x, p.y, p.z]; },
    /**
     * Move a part until it touches another: put(cup, 'on', table), or 'under',
     * 'left', 'right', 'front', 'back', 'inside'. Middles are lined up; opts.gap
     * keeps them apart, opts.shift [x, y, z] slides it along. A number for the
     * other part is a floor at that height.
     */
    put: function (part, side, other, opts) {
      opts = opts || {}; var box = boxOf(part), d = SIDES[side];
      if (box.isEmpty()) return part;
      var from = d ? sideOf(part, { on: 'bottom', top: 'bottom', above: 'bottom', under: 'top', bottom: 'top', below: 'top', left: 'right', right: 'left', front: 'back', back: 'front' }[side]) : middleOf(part), to = typeof other === 'number' ? new THREE.Vector3(from.x, other, from.z) : d ? sideOf(other, side) : middleOf(other);
      if (d) to.addScaledVector(new THREE.Vector3(d[0], d[1], d[2]), finite(opts.gap, 0));
      if (opts.shift) to.add(v(opts.shift));
      var a = intoParent(part, from), b = intoParent(part, to); part.position.add(b.sub(a)); part.updateWorldMatrix(true, true);
      return part;
    },
    /** A rod, bond, pipe or cable that really meets both ends, given as parts or points. opts.via adds points on the way. */
    join: function (a, b, r, c, opts) {
      opts = opts || {}; var via = (opts.via || []).map(v), A = v(a), B = v(b), p = opts.touch ? edgeToward(a, via[0] || B) : A, q = opts.touch ? edgeToward(b, via[via.length - 1] || A) : B, pts = [p].concat(via, [q]);
      if (opts.parent && opts.parent.isObject3D) { opts.parent.updateWorldMatrix(true, false); pts = pts.map(function (o) { return opts.parent.worldToLocal(o.clone()); }); }
      if (p.distanceTo(q) < 1e-4) return place(new THREE.Group(), opts);
      return solid(new THREE.TubeGeometry(curveOf(pts), via.length ? 40 : 1, Math.max(0.005, finite(r, 0.1)), 16, false), c || 'grey', opts);
    },
    /** The three directions, marked and named: axes(5) or axes(5, ['x', 'height', 'z']). */
    axes: function (size, names, opts) { var g = place(new THREE.Group(), opts), L = finite(size, 5); names = names || ['x', 'y', 'z']; [['red', [L, 0, 0]], ['green', [0, L, 0]], ['blue', [0, 0, L]]].forEach(function (q, i) { kit.arrow([0, 0, 0], q[1], q[0], { parent: g, width: 0.6 }); if (names[i]) kit.label(names[i], q[1].map(function (x) { return x * 1.09; }), { parent: g, size: 0.8 }); }); return g; },

    // ---- lines, arrows, angles -------------------------------------------
    /**
     * A thin line through points: an axis, a ray, a field line, a guide.
     * opts.dashed for a construction line; opts.arrows: n puts n arrowheads
     * along it, pointing the way the points run, so its direction can be seen
     * in a still picture.
     */
    line: function (path, c, opts) {
      opts = opts || {};
      var curve = curveOf(path), width = opts.width || 0.045, group = new THREE.Group();
      var material = new THREE.MeshBasicMaterial({ color: col(c || '#23252d') });
      group.userData.note = true;
      if (!opts.dashed) {
        group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, path.length * 12), width, 8, false), material));
      } else {
        var count = Math.max(2, Math.round(curve.getLength() / 0.5)), points = curve.getSpacedPoints(count * 2);
        for (var i = 0; i < count; i++) {
          var a = points[i * 2], b = points[i * 2 + 1];
          group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, width, 6, false), material));
        }
      }
      var heads = opts.arrows === true ? 1 : Math.max(0, Math.min(12, Math.round(+opts.arrows || 0)));
      for (var k = 0; k < heads; k++) {
        var u = heads === 1 ? 0.55 : (k + 0.6) / heads;
        group.add(head(curve.getPointAt(Math.min(1, u)), curve.getTangentAt(Math.min(1, u)), width * 3.4, material));
      }
      if (opts.arrowEnd) group.add(head(curve.getPointAt(1), curve.getTangentAt(1), width * 3.4, material));
      return place(group, opts);
    },
    /** A solid arrow from one point (or part) to another: a force, a velocity, a direction. opts.label names it. */
    arrow: function (from, to, c, opts) {
      opts = opts || {};
      var a = v(from), b = v(to), dir = b.clone().sub(a);
      if (dir.lengthSq() < 1e-8) dir.set(0, 0.001, 0);
      var length = Math.max(0.001, dir.length());
      var head = Math.min(0.75, length * 0.34), shaft = Math.max(0.03, Math.min(0.11, length * 0.045)) * (opts.width || 1);
      var group = new THREE.Group();
      var body = solid(new THREE.CylinderGeometry(shaft, shaft, Math.max(0.001, length - head), 14), c || '#23252d', { parent: group, at: [0, (length - head) / 2, 0] });
      var tip = solid(new THREE.ConeGeometry(shaft * 2.7, head, 18), c || '#23252d', { parent: group, at: [0, length - head / 2, 0] });
      group.userData.sign = true;
      group.position.copy(a);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      place(group, { parent: opts.parent, hidden: opts.hidden });
      if (opts.label) kit.callout(opts.label, tip, { parent: opts.parent });
      void body;
      return group;
    },
    /**
     * An arc about a point, from the direction of one point (or part) to the
     * direction of another. With opts.label it marks an angle ("104.5°");
     * with opts.arrow it is a curved arrow that shows which way something turns.
     */
    arc: function (at, towardsA, towardsB, radius, c, opts) {
      opts = opts || {};
      var o = v(at), a = v(towardsA).sub(o).normalize(), b = v(towardsB).sub(o).normalize(), r = radius || 1, points = [];
      if (a.lengthSq() < 1e-9) a.set(1, 0, 0);
      if (b.lengthSq() < 1e-9) b.set(0, 1, 0);
      var qa = new THREE.Quaternion(), qb = new THREE.Quaternion().setFromUnitVectors(a, b);
      for (var i = 0; i <= 16; i++) points.push(o.clone().add(a.clone().applyQuaternion(qa.clone().slerp(qb, i / 16)).multiplyScalar(r)));
      var group = kit.line(points, c || '#23252d', { parent: opts.parent, hidden: opts.hidden, width: opts.width || (opts.arrow ? 0.07 : 0.045), arrowEnd: Boolean(opts.arrow) });
      if (opts.label) kit.label(opts.label, points[8].clone().add(points[8].clone().sub(o).normalize().multiplyScalar(0.55 * unit)), { parent: group });
      return group;
    },

    // ---- annotation -------------------------------------------------------
    label: function (text, at, opts) {
      opts = opts || {};
      var made = env.labelSprite(String(text), opts.color || '#23252d');
      var sprite = made.sprite;
      sprite.userData.aspect = made.aspect;
      sprite.userData.size = opts.size || 1;
      sprite.userData.note = true;
      sprite.renderOrder = 20;
      labels.push(sprite);
      sizeLabel(sprite);
      return place(sprite, { at: at || [0, 0, 0], parent: opts.parent, hidden: opts.hidden });
    },
    /**
     * A label with a leader line to the part it names.
     *
     * callout(text, part) is all a scene writes. Where the line lands and
     * where the label sits are worked out here, every frame, from where the
     * camera is (`layout`): the line ends on the surface of the part facing
     * the viewer, the label stands outside the model, labels never cover one
     * another or leave the picture, and a callout whose part is hidden is
     * hidden with it. Measured: given coordinates to choose, the scene writer
     * put about one leader in three on the wrong part or in empty space, and
     * labels on top of one another in most models; that alone sent most
     * models back for a rewrite.
     *
     * A point [x,y,z] is accepted in place of a part, for a spot that is not
     * a part of its own. An offset, if given, is only a hint of the side the
     * label should stand on.
     */
    callout: function (text, anchor, offset, opts) {
      if (plain(offset)) { opts = offset; offset = null; }
      opts = opts || {};
      var group = new THREE.Group();
      group.userData.note = true;
      group.userData.callout = true;
      var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineBasicMaterial({ color: INK, depthTest: false, transparent: true }));
      line.renderOrder = 18; line.frustumCulled = false;
      var dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: INK, depthTest: false, transparent: true }));
      dot.renderOrder = 19; dot.userData.dot = true;
      group.add(line); group.add(dot);
      var sprite = kit.label(text, [0, 0, 0], { color: opts.color, size: opts.size, parent: group });
      place(group, { parent: opts.parent, hidden: opts.hidden });
      callouts.push({
        group: group, line: line, dot: dot, sprite: sprite, text: String(text),
        at: anchor && anchor.isObject3D && opts.at !== undefined ? (typeof opts.at === 'string' ? opts.at : v(opts.at)) : null,
        part: anchor && anchor.isObject3D ? anchor : null,
        point: anchor && anchor.isObject3D ? null : v(anchor),
        hint: isPoint(offset) ? v(offset) : null,
      });
      return group;
    },
    /**
     * Things that travel along a path, in the order of its points: blood,
     * air, current, light, heat. They are small arrowheads, so the direction
     * of travel can be read from a still picture too. opts.dots: true for
     * round particles where which way they face means nothing.
     */
    flow: function (path, c, opts) {
      opts = opts || {};
      var curve = curveOf(path), count = Math.max(1, Math.min(60, opts.count || 10)), speed = opts.speed === undefined ? 1.5 : opts.speed, length = Math.max(0.001, curve.getLength());
      var group = new THREE.Group(), dots = [], size = opts.size || 0.14;
      group.userData.note = true;
      var material = new THREE.MeshBasicMaterial({ color: col(c || '#e2574c') });
      for (var i = 0; i < count; i++) {
        var dot = opts.dots ? new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), material) : head(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), size, material);
        group.add(dot); dots.push(dot);
      }
      var up = new THREE.Vector3(0, 1, 0);
      var move = function (t) {
        if (!group.visible) return;
        for (var k = 0; k < dots.length; k++) {
          var u = ((t * speed / length) + k / dots.length) % 1;
          if (u < 0) u += 1;
          dots[k].position.copy(curve.getPointAt(u));
          if (!opts.dots) dots[k].quaternion.setFromUnitVectors(up, curve.getTangentAt(u).multiplyScalar(speed < 0 ? -1 : 1));
        }
      };
      move(0);
      frames.push(move);
      return place(group, opts);
    },

    // ---- showing, hiding, emphasis ---------------------------------------
    show: function () { each(arguments, function (o) { o.visible = true; }); },
    hide: function () { each(arguments, function (o) { o.visible = false; }); },
    /**
     * Pick a part out (on) or let it be (off). Works on a mesh or a whole
     * group. Its outline turns amber and thickens; the part keeps its own
     * colour, because a glow that turned an orange atom yellow made the
     * teacher's "the red one" false.
     */
    highlight: function (object, on) {
      each([object], function (o) {
        o.traverse(function (child) {
          if (child.userData.outline) {
            child.material.color.setHex(on === false ? INK : GLOW);
            child.userData.ink.value = on === false ? THIN : THIN * 2.3;
            if (on !== false) lit.push(o);
          } else if (child.material && child.material.emissive) child.material.emissive.setHex(on === false ? 0x000000 : 0x2a1a00);
        });
      });
    },
    /** See-through (opacity < 1) to reveal what is inside, or solid again (1). */
    fade: function (object, opacity) {
      opacity = opacity === undefined ? 0.2 : Math.max(0, Math.min(1, +opacity));
      each([object], function (o) {
        o.traverse(function (child) {
          if (child.userData.outline || drawnOn(child)) { child.visible = opacity >= (child.isLine ? 0.5 : 1); return; }
          if (child.material && child.isMesh && !child.userData.dot && !child.userData.note && !(child.parent && child.parent.userData.note)) {
            child.material.transparent = opacity < 1; child.material.opacity = opacity; child.material.depthWrite = opacity >= 1;
          }
        });
      });
    },
    /** These parts stay solid and glow; every other solid turns to a ghost. The one thing a step is about. */
    spotlight: function () {
      var keep = [];
      about.forEach(function (o) { o.traverse(function (child) { keep.push(child); }); });
      each(arguments, function (o) { o.traverse(function (child) { keep.push(child); }); });
      scene.traverse(function (o) { if (o.userData.sign && shown(o)) o.traverse(function (child) { keep.push(child); }); });
      scene.traverse(function (child) {
        if (drawnOn(child) && keep.indexOf(child) < 0) { child.visible = false; return; }
        if (!child.isMesh || child.userData.outline || child.userData.dot || child.userData.note || child.userData.shadow || (child.parent && child.parent.userData.note)) return;
        if (keep.indexOf(child) >= 0 || !shown(child)) return;
        child.material.transparent = true; child.material.opacity = Math.min(child.material.opacity, 0.16); child.material.depthWrite = false;
        child.children.forEach(function (c) { if (c.userData.outline) c.visible = false; });
      });
      each(arguments, function (o) { kit.highlight(o, true); });
    },

    // ---- time ---------------------------------------------------------------
    /** Motion that runs for the whole scene. fn(t, dt). */
    onFrame: function (fn) { if (typeof fn === 'function') frames.push(fn); },
    /** Motion that belongs to the step that calls it: fn(t, dt), t counted from when the step began. Stops when the step is left. */
    animate: function (fn) { if (typeof fn === 'function') stepFrames.push(fn); },
    // ---- things that move, turned about the right point -----------------------
    // Asked for in build() they never stop; asked for in a step's enter() they last as long as the step.
    /** Round and round about its own middle, or opts.about. speed in turns a second. */
    spin: function (part, opts) { opts = opts || {}; var turn = turner(part, opts.about, opts.axis || 'y'), s = finite(opts.speed, 0.2); return moving(function (t) { turn(t * s * 2 * Math.PI); }); },
    /** Round another part or a point, keeping its own way up. */
    orbit: function (part, around, opts) { opts = opts || {}; var c = intoParent(part, v(around || [0, 0, 0])), p0 = part.position.clone().sub(c), d = axisOf(opts.axis || 'y'), s = finite(opts.speed, 0.12); return moving(function (t) { part.position.copy(p0).applyAxisAngle(d, t * s * 2 * Math.PI).add(c); }); },
    /** To and fro through deg either side: a pendulum, a lever, a wing. */
    swing: function (part, opts) { opts = opts || {}; var turn = turner(part, opts.about || kit.spot(part, 'top'), opts.axis || 'z'), a = finite(opts.deg, 20) * Math.PI / 180, w = 2 * Math.PI / Math.max(0.1, finite(opts.secs, 2.4)); return moving(function (t) { turn(a * Math.sin(t * w)); }); },
    /** To and fro by [dx, dy, dz]: a piston, a pump, a shuttle. */
    slide: function (part, by, opts) { var p0 = part.position.clone(), d = v(by), w = 2 * Math.PI / Math.max(0.1, finite((opts || {}).secs, 2.4)); return moving(function (t) { part.position.copy(p0).addScaledVector(d, (1 - Math.cos(t * w)) / 2); }); },
    /** Along a path of points, again and again, nose first unless opts.turn is false. */
    travel: function (part, path, opts) { opts = opts || {}; var curve = curveOf(path.map(function (p) { return intoParent(part, v(p)); })), L = curve.getLength() || 1, s = finite(opts.speed, 1.6), x = new THREE.Vector3(1, 0, 0), q0 = part.quaternion.clone(); return moving(function (t) { var u = (t * s / L) % 1; part.position.copy(curve.getPointAt(u)); if (opts.turn !== false) part.quaternion.setFromUnitVectors(x, curve.getTangentAt(u)).multiply(q0); }); },
    /** Swells and shrinks: a heart, a lung, a glow. */
    pulse: function (part, opts) { opts = opts || {}; var s0 = part.scale.clone(), p0 = part.position.clone(), c = intoParent(part, middleOf(part)), a = finite(opts.by, 0.07), w = 2 * Math.PI / Math.max(0.1, finite(opts.secs, 1.1)); return moving(function (t) { var k = 1 + a * Math.sin(t * w); part.scale.copy(s0).multiplyScalar(k); part.position.copy(p0).sub(c).multiplyScalar(k).add(c); }); },
    /** Once, and there it stays: glide(part, { by: [x,y,z] | to: [x,y,z], turn: [axis, degrees], scale: n, secs: 1 }). For what a step changes. */
    glide: function (part, change, opts) {
      change = Object.assign({}, change, opts); var p0 = part.position.clone(), s0 = part.scale.clone(), move = change.to ? intoParent(part, v(change.to)).sub(intoParent(part, middleOf(part))) : v(change.by || [0, 0, 0]), turn = change.turn ? turner(part, change.about, change.turn[0]) : null, a = change.turn ? finite(change.turn[1], 0) * Math.PI / 180 : 0, k = finite(change.scale, 1), secs = Math.max(0.05, Math.min(1.3, finite(change.secs, 1)));
      return moving(function (t) { var f = eased(t / secs); if (turn) turn(a * f); else part.position.copy(p0); part.position.addScaledVector(move, f); part.scale.copy(s0).multiplyScalar(1 + (k - 1) * f); });
    },
    /** The parts of a group (or a list) drawn apart along an axis, in the order they lie; or outward from the middle when no axis is given. */
    explode: function (parts, by, axis) {
      var list = Array.isArray(parts) ? parts : parts.children.slice(), whole = new THREE.Box3(); list = list.filter(function (o) { return o && o.isObject3D && !o.userData.outline && !boxOf(o).isEmpty(); }); by = finite(by, 1);
      list.forEach(function (o) { whole.union(boxOf(o)); }); var c = whole.getCenter(new THREE.Vector3()), d = axis ? axisOf(axis) : null, order = list.map(function (o) { return { o: o, m: middleOf(o) }; });
      if (d) order.sort(function (p, q) { return p.m.dot(d) - q.m.dot(d); });
      order.forEach(function (e, i) { var way = d ? d.clone().multiplyScalar((i - (order.length - 1) / 2) * by) : e.m.clone().sub(c).lengthSq() < 1e-6 ? new THREE.Vector3() : e.m.clone().sub(c).normalize().multiplyScalar(by); kit.glide(e.o, { by: way }); });
    },
    steps: function (list) {
      steps = (Array.isArray(list) ? list : []).filter(Boolean).map(function (s, i) {
        return Object.assign({}, s, { enter: function () {
          stepNow = i;
          about = [].concat(s.shows || []).reduce(function (all, o) { return all.concat(o); }, []).map(function (o) { return o && o.group && o.group.isObject3D ? o.group : o; }).filter(function (o) { return o && o.isObject3D && attached(o); });
          try { if (typeof s.enter === 'function') s.enter(); } catch (err) { note('step ' + (i + 1) + ' stopped early: ' + (err && err.message)); }
          // What the sentence is about is there, whole, with its name.
          about.forEach(function (o) { for (var up = o; up && up !== scene; up = up.parent) up.visible = true; });
          var names = callouts.filter(function (c) { return shown(c.group); }).length;
          callouts.forEach(function (c) { if (c.part && !shown(c.group) && names < 5 && about.indexOf(c.part) >= 0) { c.group.visible = true; names++; } });
        } });
      });
    },
  };

  function sizeLabel(sprite) {
    var height = 0.78 * unit * sprite.userData.size;
    sprite.scale.set(height * sprite.userData.aspect, height, 1);
  }

  // ---- the model as it was built, to go back to before every step ----------
  function snapshot() {
    saved = [];
    scene.traverse(function (o) {
      var entry = { o: o, visible: o.visible, position: o.position.clone(), quaternion: o.quaternion.clone(), scale: o.scale.clone() };
      var m = o.material;
      if (o.userData.ink) entry.ink = o.userData.ink.value;
      if (m && !Array.isArray(m)) entry.m = { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite, emissive: m.emissive ? m.emissive.getHex() : null, color: m.color ? m.color.getHex() : null };
      saved.push(entry);
    });
  }
  function restore() {
    if (!saved) return;
    var known = [];
    for (var i = 0; i < saved.length; i++) {
      var e = saved[i], o = e.o;
      known.push(o);
      o.visible = e.visible; o.position.copy(e.position); o.quaternion.copy(e.quaternion); o.scale.copy(e.scale);
      if (e.ink !== undefined) o.userData.ink.value = e.ink;
      if (e.m) {
        var m = o.material;
        m.opacity = e.m.opacity; m.transparent = e.m.transparent; m.depthWrite = e.m.depthWrite;
        if (e.m.emissive !== null && m.emissive) m.emissive.setHex(e.m.emissive);
        if (e.m.color !== null && m.color) m.color.setHex(e.m.color);
      }
    }
    // Anything a step made for itself goes when the step is left.
    var extra = [];
    scene.traverse(function (o) { if (o !== scene && known.indexOf(o) < 0 && known.indexOf(o.parent) >= 0) extra.push(o); });
    extra.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    callouts = callouts.filter(function (c) { return attached(c.group); });
    // What a leader may land on changes with what the step fades and hides.
    callouts.forEach(function (c) { c.local = null; });
    calls = 0;
    labels = labels.filter(attached);
    stepFrames = []; lit = []; about = []; inStep = true;
  }
  function attached(o) { for (var p = o; p; p = p.parent) if (p === scene) return true; return false; }

  // ---- where the labels go, for the camera as it is now ---------------------
  //
  // As a textbook figure is labelled: every label stands in the margin beside
  // the model, on the side its part is on, one above another in the order of
  // the parts they name, so no label covers the model or another label and
  // no two leader lines cross. Each line ends on a spot of its part that the
  // viewer can actually see.
  var tmp = new THREE.Vector3();
  function solidOf(child) { return child.isMesh && !child.userData.shadow && !child.userData.outline && !child.userData.dot && !child.userData.note && !(child.parent && child.parent.userData.note); }
  function within(part, object) { for (var o = object; o; o = o.parent) if (o === part) return true; return false; }
  /**
   * What the viewer sees of a part. The model is drawn once more, very small
   * and only for the kit: for every point of that little picture, which solid
   * is in front and how far off it is. From it a part's visible area is known
   * exactly, and a name's line ends deepest inside that area - never on an
   * edge, a neighbour, or whatever stands in front.
   */
  var MAP_W = 216, MAP_H = 144;
  function newLayer() { return { near: new Float32Array(MAP_W * MAP_H), id: new Int16Array(MAP_W * MAP_H).fill(-1) }; }
  var clip = new THREE.Matrix4();
  /** One mesh into a layer: the nearest surface wins. `near` holds 1 / distance, which is what runs straight across a picture. */
  function drawInto(layer, mesh, number, lens) {
    var geometry = mesh.geometry, at = geometry && geometry.attributes.position; if (!at) return;
    var index = geometry.index, n = at.count, P = at.array, m = clip.multiplyMatrices(lens.projectionMatrix, clip.multiplyMatrices(lens.matrixWorldInverse, mesh.matrixWorld)).elements;
    if (at.isInterleavedBufferAttribute) return;
    var X = new Float32Array(n), Y = new Float32Array(n), I = new Float32Array(n), side = mesh.material.side, flip = mesh.matrixWorld.determinant() < 0 ? -1 : 1;
    for (var k = 0, q = 0; k < n; k++, q += at.itemSize) {
      var x = P[q], y = P[q + 1], z = P[q + 2], w = m[3] * x + m[7] * y + m[11] * z + m[15];
      I[k] = w > 1e-3 ? 1 / w : 0;
      X[k] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) * I[k] + 1) / 2 * MAP_W; Y[k] = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * I[k]) / 2 * MAP_H;
    }
    var near = layer.near, id = layer.id, count = index ? index.count : n, T = index ? index.array : null;
    for (var t = 0; t + 2 < count; t += 3) {
      var a = T ? T[t] : t, b = T ? T[t + 1] : t + 1, c = T ? T[t + 2] : t + 2;
      if (!I[a] || !I[b] || !I[c]) continue;
      var ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cy = Y[c], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      // The picture's y runs down, so a face turned to the viewer has negative area.
      if (side !== THREE.DoubleSide && (side === THREE.BackSide ? -1 : 1) * area * flip > 0) continue;
      var x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(MAP_W - 1, Math.floor(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(MAP_H - 1, Math.floor(Math.max(ay, by, cy)));
      if (x1 < x0 || y1 < y0) continue;
      var small = Math.abs(area) < 1.2;
      for (var py = y0; py <= y1; py++) for (var px = x0; px <= x1; px++) {
        var i;
        if (small) i = (I[a] + I[b] + I[c]) / 3;
        else {
          var u = ((bx - px - 0.5) * (cy - py - 0.5) - (by - py - 0.5) * (cx - px - 0.5)) / area, v = ((cx - px - 0.5) * (ay - py - 0.5) - (cy - py - 0.5) * (ax - px - 0.5)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          i = u * I[a] + v * I[b] + (1 - u - v) * I[c];
        }
        var o = py * MAP_W + px; if (i > near[o]) { near[o] = i; id[o] = number; }
      }
    }
  }
  /** Everything in view, in two layers: the solid, and the faded that one looks through. */
  function mapOf(lens) {
    var map = { solids: [], faint: [], solid: newLayer(), veil: newLayer() };
    lens.matrixWorldInverse.copy(lens.matrixWorld).invert();
    scene.traverse(function (o) {
      if (!solidOf(o) || !shown(o) || !o.material || Array.isArray(o.material) || o.material.opacity <= 0.05) return;
      if (o.material.opacity > 0.35) { drawInto(map.solid, o, map.solids.length, lens); map.solids.push(o); } else { drawInto(map.veil, o, map.faint.length, lens); map.faint.push(o); }
    });
    return map;
  }
  /**
   * { point, share: how much of it can be seen, covers: what is in the way,
   * outside: it is not in the picture }. No point means it cannot be seen: its
   * name is then left off, because a name on the wrong thing teaches the wrong
   * thing.
   */
  function visibleSpot(part, lens, map) {
    var own = meshesOf(part).filter(shown), eye = lens.position;
    if (!own.length) {
      // A flow, a ray, an axis: the piece of it nearest its middle, not the empty middle of a bend.
      var middle = middleOf(part), best = null, nearest = Infinity;
      part.traverse(function (o) {
        if (!(o.isMesh || o.isLine) || o.userData.outline || !shown(o) || !o.geometry) return;
        var at = o.getWorldPosition(new THREE.Vector3()), points = o.geometry.attributes.position;
        if (o.isLine && points && points.count) at.fromBufferAttribute(points, Math.floor((points.count - 1) / 2)).applyMatrix4(o.matrixWorld);
        var d = at.distanceTo(middle); if (d < nearest) { nearest = d; best = at; }
      });
      return { point: best || surfacePoint(part, eye), share: 1, covers: [] };
    }
    var mine = newLayer(), size = MAP_W * MAP_H, worth = new Uint8Array(size), deep = new Uint16Array(size), covers = new Map(), met = 0, seen = 0, sx = 0, sy = 0, i, x, y;
    own.forEach(function (m, k) { drawInto(mine, m, k, lens); });
    for (i = 0; i < size; i++) {
      if (mine.id[i] < 0) continue;
      met++; sx += i % MAP_W; sy += Math.floor(i / MAP_W);
      var front = map.solid.id[i] < 0 ? null : map.solids[map.solid.id[i]], foreign = front && !within(part, front), faint = own[mine.id[i]].material.opacity <= 0.35;
      if (foreign && map.solid.near[i] > mine.near[i] * 1.0002) { covers.set(front, (covers.get(front) || 0) + 1); continue; }
      var veil = map.veil.id[i] < 0 ? null : map.faint[map.veil.id[i]];
      worth[i] = (foreign && faint) || (veil && !within(part, veil) && map.veil.near[i] > mine.near[i] * 1.0002) ? 1 : 2; seen++;
    }
    if (!met) return { point: null, share: 0, covers: covers, outside: true };
    // How far each seen point lies from the edge of what is seen of the part.
    var from = function (at, dx, dy) { var u = at % MAP_W + dx, w = Math.floor(at / MAP_W) + dy; return u < 0 || w < 0 || u >= MAP_W || w >= MAP_H || worth[w * MAP_W + u] < worth[at] ? 0 : deep[w * MAP_W + u]; };
    for (i = 0; i < size; i++) if (worth[i]) { deep[i] = 1000; deep[i] = Math.min(1000, 1 + Math.min(from(i, -1, 0), from(i, 0, -1), from(i, -1, -1), from(i, 1, -1))); }
    for (i = size - 1; i >= 0; i--) if (worth[i]) deep[i] = Math.min(deep[i], 1 + Math.min(from(i, 1, 0), from(i, 0, 1), from(i, 1, 1), from(i, -1, 1)));
    var found = -1, top = -Infinity; sx /= met; sy /= met;
    for (i = 0; i < size; i++) if (worth[i]) { var score = worth[i] * 100 + Math.min(deep[i], 9) * 4 - 0.15 * Math.hypot(i % MAP_W - sx, Math.floor(i / MAP_W) - sy); if (score > top) { top = score; found = i; } }
    if (found < 0) return { point: null, share: 0, covers: covers };
    // Where only slivers show, the largest of them: a tip of one point is not where a part is recognised.
    if (deep[found] <= 2) {
      top = -Infinity;
      for (i = 0; i < size; i++) if (worth[i]) {
        var about0 = 0; for (var ry = -3; ry <= 3; ry++) for (var rx = -3; rx <= 3; rx++) { var nx = i % MAP_W + rx, ny = Math.floor(i / MAP_W) + ry; if (nx >= 0 && ny >= 0 && nx < MAP_W && ny < MAP_H && worth[ny * MAP_W + nx]) about0++; }
        var s2 = worth[i] * 100 + about0 * 3 + deep[i]; if (s2 > top) { top = s2; found = i; }
      }
    }
    x = found % MAP_W; y = Math.floor(found / MAP_W);
    var way = new THREE.Vector3((x + 0.5) / MAP_W * 2 - 1, 1 - (y + 0.5) / MAP_H * 2, 0.5).unproject(lens).sub(eye).normalize();
    return { point: eye.clone().addScaledVector(way, 1 / mine.near[found] / Math.max(0.001, way.dot(lens.getWorldDirection(new THREE.Vector3())))), share: seen / met, covers: covers };
  }
  /** A place on a part - its left end, its tip, an opening - rather than the whole of it: the point of the part nearest to where it was said to be. */
  function placeOn(c, lens, map) {
    var p = new THREE.Vector3(), all = [], best = null, near = Infinity, want = null;
    meshesOf(c.part).filter(shown).forEach(function (m) { var at = m.geometry.attributes.position; for (var k = 0; k < at.count; k++) all.push(p.fromBufferAttribute(at, k).applyMatrix4(m.matrixWorld).clone()); });
    if (c.found) want = c.part.localToWorld(c.found.clone());
    else if (typeof c.at !== 'string') want = c.at.clone();
    else if (SIDES[c.at] && all.length) {
      // The left end of a slanting pipe is where the pipe ends on the left, not the middle of the box it fits in.
      var way = new THREE.Vector3().fromArray(SIDES[c.at]), far = all.map(function (q) { return q.dot(way); }), most = -Infinity, least = Infinity;
      far.forEach(function (d) { most = Math.max(most, d); least = Math.min(least, d); });
      var end = all.filter(function (q, k) { return far[k] >= most - (most - least) * 0.03; });
      want = end.reduce(function (sum, q) { return sum.add(q); }, new THREE.Vector3()).multiplyScalar(1 / end.length);
    } else want = middleOf(c.part);
    all.forEach(function (q) { var d = q.distanceToSquared(want); if (d < near) { near = d; best = q; } });
    if (!best) best = want;
    c.found = c.part.worldToLocal(best.clone());
    var q = best.clone().project(lens); if (Math.abs(q.x) > 0.99 || Math.abs(q.y) > 0.99) return { point: null };
    var i = Math.floor((1 - q.y) / 2 * MAP_H) * MAP_W + Math.floor((q.x + 1) / 2 * MAP_W), front = map.solid.id[i] < 0 ? null : map.solids[map.solid.id[i]];
    var away = best.clone().sub(lens.position).dot(lens.getWorldDirection(new THREE.Vector3()));
    return { point: front && !within(c.part, front) && map.solid.near[i] > 1.03 / away ? null : best };
  }
  /** Whether a leader may stay where it is: its part is still the first thing seen there. */
  function stillSeen(c, lens) {
    var at = c.part.localToWorld(c.local.clone()), p = at.clone().project(lens); if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return false;
    ray.setFromCamera({ x: p.x, y: p.y }, lens); ray.near = 0; ray.far = at.distanceTo(lens.position) * 0.985;
    var list = []; scene.traverse(function (o) { if (solidOf(o) && shown(o) && o.material.opacity > 0.35) list.push(o); });
    return !ray.intersectObjects(list, false).length;
  }
  function nameOf(part) { for (var i = 0; i < callouts.length; i++) if (callouts[i].part === part) return callouts[i].text; return ''; }
  /**
   * What a step names or is about can be seen in it. What hides such a part is
   * made see-through; and if it still cannot be seen, that is written down for
   * whoever checks the model.
   */
  function reveal(lens) {
    lens.updateMatrixWorld(true); scene.updateMatrixWorld(true);
    var wanted = about.filter(shown), step = 'step ' + (stepNow + 1) + ': ';
    callouts.forEach(function (c) { if (c.part && shown(c.group) && shown(c.part) && wanted.indexOf(c.part) < 0) wanted.push(c.part); });
    var map = mapOf(lens);
    wanted.slice(0, 12).forEach(function (part) {
      var name = nameOf(part) || 'a part this step is about', least = about.indexOf(part) >= 0 ? 0.12 : 0.02;
      for (var turn = 0; turn < 4; turn++) {
        var seen = visibleSpot(part, lens, map);
        if (seen.point && seen.share >= least) return;
        if (seen.outside) { if (about.indexOf(part) >= 0) note(step + '"' + name + '" is outside the picture'); return; }
        var count = new Map();
        seen.covers.forEach(function (n, m) { var o = m; while (o.parent && o.parent !== scene && !within(o.parent, part)) o = o.parent; count.set(o, (count.get(o) || 0) + n); });
        var worst = null; count.forEach(function (n, o) { if (!worst || n > count.get(worst)) worst = o; });
        // What the step is about too is not turned to a ghost for a little more of its neighbour.
        if (seen.point && worst && about.some(function (o) { return within(o, worst) || within(worst, o); })) return;
        if (!worst || turn === 3) { if (!seen.point) note(step + '"' + name + '" cannot be seen from here'); return; }
        kit.fade(worst, 0.22); map = mapOf(lens);
        note(step + '"' + name + '" was hidden behind ' + (nameOf(worst) ? '"' + nameOf(worst) + '"' : 'another part') + ', which was made see-through');
      }
    });
  }
  function shade() {
    var under = new THREE.Box3(), b = new THREE.Box3();
    scene.traverse(function (o) { if (!solidOf(o) || !shown(o) || o.material.opacity < 0.2) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); under.union(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); });
    if (!ground) {
      var S = 48, data = new Uint8Array(S * S * 4);
      for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) { var r = Math.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2), o = (y * S + x) * 4; data[o] = 40; data[o + 1] = 45; data[o + 2] = 70; data[o + 3] = Math.round(62 * Math.pow(Math.max(0, 1 - r), 1.5)); }
      var soft = new THREE.DataTexture(data, S, S, THREE.RGBAFormat); soft.magFilter = soft.minFilter = THREE.LinearFilter; soft.needsUpdate = true;
      ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false }));
      ground.rotation.x = -Math.PI / 2; ground.userData.shadow = true; ground.renderOrder = -1; scene.add(ground);
    }
    ground.visible = !under.isEmpty();
    if (!ground.visible) return;
    var wide = under.getSize(new THREE.Vector3()), mid = under.getCenter(new THREE.Vector3()), more = 0.12 * wide.length();
    ground.scale.set(wide.x * 1.35 + more, wide.z * 1.35 + more, 1); ground.position.set(mid.x, under.min.y - more * 0.05, mid.z); ground.updateMatrixWorld(true);
  }
  function layout(camera, width, height, bottom, above) {
    calls++;
    if (width && height) shade();
    if (!(callouts.length || labels.length) || !width || !height) return { shown: 0 };
    camera.updateMatrixWorld(true);
    scene.updateMatrixWorld(true);
    var eye = camera.position.clone();
    var forward = camera.getWorldDirection(new THREE.Vector3());
    var px = function (world) { var p = world.clone().project(camera); return { x: (p.x + 1) / 2 * width, y: (1 - p.y) / 2 * height }; };
    var perUnit = function (depth) { return height / (2 * Math.tan(camera.fov * Math.PI / 360) * Math.max(0.001, depth)); };
    var pad = 8, floor = height - (bottom || 0) - pad;

    // What is solid and in view: it hides what is behind it, and the labels stand clear of it.
    var solids = [], rect = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    scene.traverse(function (child) {
      if (!child.isMesh || child.userData.outline || child.userData.shadow || (child.parent && child.parent.userData.callout) || !shown(child)) return;
      if (solidOf(child) && child.material.opacity > 0.35) solids.push(child);
      // Flows, lines and arrows are part of the picture too: labels stand clear of them.
      child.geometry.computeBoundingBox();
      var b = child.geometry.boundingBox;
      for (var i = 0; i < 8; i++) {
        tmp.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(child.matrixWorld);
        if (tmp.clone().sub(eye).dot(forward) <= 0) continue;
        var q = px(tmp);
        rect.x0 = Math.min(rect.x0, q.x); rect.x1 = Math.max(rect.x1, q.x); rect.y0 = Math.min(rect.y0, q.y); rect.y1 = Math.max(rect.y1, q.y);
      }
    });
    if (rect.x0 === Infinity) rect = { x0: width / 2, x1: width / 2, y0: height / 2, y1: height / 2 };
    var notesUp = labels.filter(shown).map(function (s) {
      var world = s.getWorldPosition(new THREE.Vector3()), depth = world.clone().sub(eye).dot(forward); if (depth <= 0) return null;
      var tall = Math.max(15, Math.min(40, Math.min(height * 0.046, width * 0.042))) * Math.max(0.7, Math.min(1.5, s.userData.size || 1)), up = s.parent ? s.parent.getWorldScale(new THREE.Vector3()).x || 1 : 1, k = perUnit(depth) * up, p = px(world);
      s.scale.set(tall * s.userData.aspect / k, tall / k, 1);
      return { s: s, x: p.x, y: p.y, w: tall * s.userData.aspect, h: tall };
    }).filter(Boolean).sort(function (p, q) { return q.y - p.y; });
    notesUp.forEach(function (n, i) {
      var y = n.y;
      for (var turn = 0; turn < 3; turn++) for (var j = 0; j < i; j++) { var m = notesUp[j]; if (Math.abs(m.x - n.x) < (m.w + n.w) / 2 + 4 && Math.abs(m.at - y) < (m.h + n.h) / 2 + 3) y = m.at - (m.h + n.h) / 2 - 5; }
      n.at = Math.max(pad + n.h / 2, Math.min(floor - n.h / 2, y)); var x = Math.max(pad + n.w / 2, Math.min(width - pad - n.w / 2, n.x));
      n.s.center.set(0.5 - (x - n.x) / n.w, 0.5 - (n.y - n.at) / n.h);
      rect.x0 = Math.min(rect.x0, x - n.w / 2); rect.x1 = Math.max(rect.x1, x + n.w / 2);
    });
    var middle = (Math.max(0, rect.x0) + Math.min(width, rect.x1)) / 2;

    var items = [], wanted = callouts.filter(function (c) { return shown(c.group) && (!c.part || shown(c.part)); }), chosen = wanted;
    // Six names are as many as an eye takes in. The parts a step picks out keep theirs.
    if (wanted.length > 6) {
      var picked = function (c) { return c.part && lit.some(function (o) { return within(o, c.part) || within(c.part, o); }) ? 0 : 1; };
      chosen = wanted.map(function (c, k) { return { c: c, k: k }; }).sort(function (p, q) { return picked(p.c) - picked(q.c) || p.k - q.k; }).slice(0, 6).map(function (p) { return p.c; });
    }
    var everything = null;
    for (var i = 0; i < callouts.length; i++) {
      var c = callouts[i];
      var on = chosen.indexOf(c) >= 0;

      c.line.visible = c.dot.visible = c.sprite.visible = on;
      if (!on) continue;
      var hit;
      if (!c.part) hit = c.point.clone();
      else {
        // Found afresh every few frames; in between it rides on its part.
        if (!c.local || calls < 3 || (calls % 8 === i % 8 && (c.lost ? calls % 24 === i % 8 : !stillSeen(c, camera)))) {
          everything = everything || mapOf(camera);
          var spot = c.at ? placeOn(c, camera, everything) : visibleSpot(c.part, camera, everything);
          c.lost = !spot.point; c.local = c.part.worldToLocal((spot.point || middleOf(c.part)).clone());
        }
        if (c.lost) { c.line.visible = c.dot.visible = c.sprite.visible = false; continue; }
        hit = c.part.localToWorld(c.local.clone());
      }
      var depth = Math.max(0.001, hit.clone().sub(eye).dot(forward));
      var a = px(hit), k = perUnit(depth);
      // The same size on the screen however near the camera is: a label is read, not measured.
      var tall = Math.max(15, Math.min(40, Math.min(height * 0.046, width * 0.042))) * (c.sprite.userData.size || 1);
      c.sprite.scale.set(tall * c.sprite.userData.aspect / k, tall / k, 1);
      var side = Math.abs(a.x - middle) < 14 ? 0 : a.x < middle ? -1 : 1;
      if (c.hint) { var hp = px(hit.clone().add(c.hint)); if (Math.abs(hp.x - a.x) > 2) side = hp.x < a.x ? -1 : 1; }
      items.push({ c: c, hit: hit, depth: depth, a: a, w: tall * c.sprite.userData.aspect, h: tall, side: side, x: 0, y: a.y });
    }
    // What sits on the middle line goes to whichever margin has more room.
    var count = function (side) { return items.filter(function (it) { return it.side === side; }).length; };
    items.forEach(function (it) { if (it.side === 0) it.side = count(-1) < count(1) ? -1 : 1; });
    var gap = Math.max(18, width * 0.025);
    // A label goes where there is room for it: the other margin, if its own is too narrow.
    var room = function (side) { return side < 0 ? rect.x0 : width - rect.x1; };
    items.forEach(function (it) { if (!it.c.hint && room(it.side) < it.w + gap && room(-it.side) >= it.w + gap && (Math.abs(it.a.x - middle) < (rect.x1 - rect.x0) * 0.22 || room(it.side) < it.w * 0.5)) it.side = -it.side; });
    [-1, 1].forEach(function (side) {
      var column = items.filter(function (it) { return it.side === side; }).sort(function (p, q) { return p.a.y - q.a.y; });
      if (!column.length) return;
      column.forEach(function (it) {
        var x = side < 0 ? rect.x0 - gap - it.w / 2 : rect.x1 + gap + it.w / 2;
        it.x = Math.max(pad + it.w / 2, Math.min(width - pad - it.w / 2, x));
        it.y = Math.max(pad + it.h / 2, Math.min(floor - it.h / 2, it.y));
      });
      var n;
      for (n = 1; n < column.length; n++) column[n].y = Math.max(column[n].y, column[n - 1].y + (column[n].h + column[n - 1].h) / 2 + pad);
      var last = column[column.length - 1];
      if (last.y > floor - last.h / 2) {
        last.y = floor - last.h / 2;
        for (n = column.length - 2; n >= 0; n--) column[n].y = Math.min(column[n].y, column[n + 1].y - (column[n].h + column[n + 1].h) / 2 - pad);
      }
    });
    // A screen held upright has no margins at the sides, but room above and
    // below: there the labels stand in rows over and under the model instead,
    // each above or below its own part. Measured on a phone, labels in side
    // columns covered the whole model.
    if (width < height * 0.85) {
      var roof = pad + (above || 0), waist = (Math.max(roof, rect.y0) + Math.min(floor, rect.y1)) / 2;
      [-1, 1].forEach(function (side) {
        var row = items.filter(function (it) { return (it.a.y < waist ? -1 : 1) === side; }).sort(function (p, q) { return p.a.x - q.a.x; });
        var x = pad, level = 0;
        row.forEach(function (it) {
          var want = Math.max(pad, Math.min(width - pad - it.w, it.a.x - it.w / 2));
          if (want < x) want = x;
          if (want + it.w > width - pad) { level++; want = Math.max(pad, Math.min(width - pad - it.w, it.a.x - it.w / 2)); }
          x = want + it.w + pad;
          it.x = want + it.w / 2;
          var off = gap * 0.6 + it.h / 2 + level * (it.h + pad);
          it.y = side < 0 ? Math.max(roof + it.h / 2, Math.min(rect.y0, floor) - off) : Math.min(floor - it.h / 2, Math.max(rect.y1, roof) + off);
          it.vert = side;
        });
      });
    }
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      // Back into the world, at the depth of the spot it names.
      tmp.set(it.x / width * 2 - 1, 1 - it.y / height * 2, 0.5).unproject(camera).sub(eye).normalize();
      var at = eye.clone().add(tmp.clone().multiplyScalar(it.depth / Math.max(0.001, tmp.dot(forward))));
      // The line meets the label at the edge nearest the model, not at its middle.
      tmp.set((it.vert ? it.x : it.x - it.side * it.w / 2) / width * 2 - 1, 1 - (it.vert ? it.y - it.vert * it.h / 2 : it.y) / height * 2, 0.5).unproject(camera).sub(eye).normalize();
      var edge = eye.clone().add(tmp.clone().multiplyScalar(it.depth / Math.max(0.001, tmp.dot(forward))));
      var g = it.c.group;
      g.updateWorldMatrix(true, false);
      var localHit = g.worldToLocal(it.hit.clone());
      it.c.dot.position.copy(localHit);
      it.c.dot.scale.setScalar(4.5 / perUnit(it.depth) / 0.07);
      it.c.sprite.position.copy(g.worldToLocal(at));
      it.c.line.geometry.setFromPoints([localHit, g.worldToLocal(edge)]);
    }
    return { shown: items.length };
  }

  return {
    api: guarded(kit),
    /** Run everything that moves. `t` is the scene's clock, `stepT` the step's own. */
    tick: function (t, stepT, dt) {
      var run = function (list, at) { for (var i = list.length - 1; i >= 0; i--) try { list[i](at, dt); } catch (err) { note('a motion stopped: ' + (err && err.message)); list.splice(i, 1); } };
      run(frames, t); run(stepFrames, stepT);
    },
    steps: function () { return steps; },
    snapshot: snapshot,
    restore: restore,
    layout: layout,
    boxOf: boxOf,
    reveal: reveal,
    /** What the step on show is about. */
    about: function () { return about.slice(); },
    /** What had to be put right or left out, for whoever wants a second look. */
    notes: function () { return notes.slice(); },
    /** Labels are sized to the scene once its extent is known, so they read at any scale. */
    fit: function (radius, middle) {
      unit = Math.max(0.25, radius / 9);
      if (middle) centre.copy(middle);
      // A soft shadow under what is there, so the model stands somewhere; layout() keeps it there.
      labels.forEach(sizeLabel);
    },
    /** Points of what can be seen now, so that the picture is framed to the thing itself and not to a box round it. */
    samples: function (part) {
      var out = [];
      scene.updateMatrixWorld(true);
      (part || scene).traverse(function (o) {
        if (!o.isMesh || o.userData.outline || o.userData.shadow || o.userData.dot || (o.parent && o.parent.userData.callout) || !shown(o) || (o.material && o.material.opacity < 0.05)) return;
        var at = o.geometry && o.geometry.attributes.position; if (!at) return;
        for (var i = 0, step = Math.max(1, Math.floor(at.count / 40)); i < at.count; i += step) out.push(new THREE.Vector3(at.getX(i), at.getY(i), at.getZ(i)).applyMatrix4(o.matrixWorld));
      });
      if (out.length > 2400) { var every = Math.ceil(out.length / 2400); out = out.filter(function (_, i) { return i % every === 0; }); }
      return out;
    },
    /** The extent of what was built, ignoring labels and moving dots. */
    bounds: function () {
      var box = new THREE.Box3(), meshes = 0;
      scene.updateMatrixWorld(true);
      scene.traverse(function (child) {
        // Framed to everything drawn - flows, lines and arrows too - but only solids are counted as parts.
        if (!child.isMesh || child.userData.outline || child.userData.shadow || (child.parent && child.parent.userData.callout) || !child.geometry) return;
        child.geometry.computeBoundingBox();
        box.union(child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld));
        if (solidOf(child)) meshes++;
      });
      if (box.isEmpty()) return { center: new THREE.Vector3(), radius: 6, meshes: 0, box: box };
      var sphere = box.getBoundingSphere(new THREE.Sphere());
      return { center: sphere.center, radius: Math.max(0.5, sphere.radius), meshes: meshes, box: box };
    },
  };
}
if (typeof module !== 'undefined') module.exports = { makeKit: makeKit };
