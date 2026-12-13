/*
 * Crayon garden: hand-drawn, high-contrast flowers, leaves and vines as SVG.
 *
 * Shapes are filled flat, scribbled over with clipped hatch strokes, then
 * outlined twice with a slightly wobbly, darker contrasting crayon (yellow with
 * purple, red with deep red, pink with plum). Sparkles, asterisks and confetti
 * dots are scattered around blooms. Motion is CSS: heads sway, leaves flutter,
 * sparkles twinkle (see the .cg rules in KanbanBoard.css).
 *
 * Class names used for the grow-in animation: .vine (stroke draw), .leaf and
 * .rose (pop on their first child .grow).
 */

export type Rand = () => number;
type Pt = [number, number];

export function rng(seed: number): Rand {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

let uid = 0;
const f = (n: number) => n.toFixed(1);
const polar = (r: number, a: number): Pt => [Math.cos(a) * r, Math.sin(a) * r];

/* Vivid crayon box: fills and their contrasting outlines. */
const C = {
  stem: "#2fa84f",
  stemDark: "#0d4420",
  stemHi: "#a6ef6a",
  leaf: "#2fb455",
  leafHi: "#9cec68",
  leafDark: "#0d4420",
  teal: "#1fd0c8",
  purple: "#6a2fc4",
  plum: "#5c1450",
};
const SPARKS = ["#ffd21f", "#ff5fa8", "#28d6c6", "#a274ff", "#9cec68", "#ff8a3d"];

/* ---------- geometry helpers ---------- */

function smoothD(pts: Pt[], closed = false): string {
  const n = pts.length;
  if (n < 2) return "";
  const get = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
  }
  return closed ? d + "Z" : d;
}

const jitter = (pts: Pt[], a: number, r: Rand): Pt[] => pts.map(([x, y]) => [x + (r() - 0.5) * 2 * a, y + (r() - 0.5) * 2 * a]);

function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

function circlePts(r: number, n: number, rand: Rand, wob = 0.12): Pt[] {
  return Array.from({ length: n }, (_, i) => polar(r * (1 - wob / 2 + rand() * wob), (i / n) * Math.PI * 2));
}

/* ---------- crayon primitives ---------- */

/* A crayon line: a solid pass plus two thinner wandering passes. */
function stroke(pts: Pt[], color: string, w: number, r: Rand, cls = "", alpha = 1): string {
  const c = cls ? ` class="${cls}"` : "";
  const base = `fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round"`;
  return (
    `<path${c} d="${smoothD(jitter(pts, w * 0.12, r))}" ${base} stroke-width="${f(w)}" opacity="${alpha}"/>` +
    `<path${c} d="${smoothD(jitter(pts, w * 0.45, r))}" ${base} stroke-width="${f(w * 0.45)}" opacity="${(alpha * 0.55).toFixed(2)}"/>` +
    `<path${c} d="${smoothD(jitter(pts, w * 0.6, r))}" ${base} stroke-width="${f(w * 0.28)}" opacity="${(alpha * 0.4).toFixed(2)}"/>`
  );
}

/* A crayon shape: flat fill, clipped scribble hatch, double wobbly outline. */
function shape(
  pts: Pt[],
  fill: string,
  hatch: [string, string],
  outline: string | null,
  w: number,
  r: Rand,
  angle = 0.6
): string {
  const id = "cgc" + uid++;
  const d = smoothD(pts, true);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  pts.forEach(([x, y]) => {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  });
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const L = Math.hypot(x1 - x0, y1 - y0) / 2 + 2;
  const u: Pt = [Math.cos(angle), Math.sin(angle)], n: Pt = [-u[1], u[0]];
  const sp = Math.max(1.5, w * 1.7);
  let lines = "";
  let k = 0;
  for (let t = -L; t <= L; t += sp, k++) {
    const mx = cx + n[0] * t, my = cy + n[1] * t;
    const a: Pt = [mx - u[0] * L + (r() - 0.5) * sp, my - u[1] * L + (r() - 0.5) * sp];
    const b: Pt = [mx + u[0] * L + (r() - 0.5) * sp, my + u[1] * L + (r() - 0.5) * sp];
    lines += `<path d="M${f(a[0])},${f(a[1])} L${f(b[0])},${f(b[1])}" stroke="${hatch[k % 2]}" stroke-width="${f(sp * 0.42)}" opacity="${(0.4 + r() * 0.3).toFixed(2)}"/>`;
  }
  let out =
    `<clipPath id="${id}"><path d="${d}"/></clipPath>` +
    `<path d="${d}" fill="${fill}"/>` +
    `<g clip-path="url(#${id})" stroke-linecap="round">${lines}</g>`;
  if (outline) {
    const base = `fill="none" stroke="${outline}" stroke-linejoin="round" stroke-linecap="round"`;
    out +=
      `<path d="${smoothD(jitter(pts, w * 0.25, r), true)}" ${base} stroke-width="${f(w)}"/>` +
      `<path d="${smoothD(jitter(pts, w * 0.6, r), true)}" ${base} stroke-width="${f(w * 0.45)}" opacity=".55"/>`;
  }
  return out;
}

/* ---------- flowers (centred on 0,0, radius r) ---------- */

export type FlowerType = "sun" | "lily" | "peony" | "blossom";

function sunflower(r: number, rand: Rand): string {
  const w = Math.max(0.9, r * 0.065);
  const n = 11;
  let back = "", front = "";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.08;
    const hw = (Math.PI / n) * 0.95;
    const curl = (rand() - 0.5) * 0.25;
    const pet = (s: number, off: number): Pt[] => [
      polar(r * 0.36, a + off - hw * 0.85),
      polar(r * 0.7 * s, a + off - hw * 0.7 + curl * 0.5),
      polar(r * 1.0 * s, a + off + curl),
      polar(r * 0.7 * s, a + off + hw * 0.55 + curl * 0.5),
      polar(r * 0.36, a + off + hw * 0.85),
    ];
    back += shape(pet(0.86, Math.PI / n), "#f59a12", ["#ffcf3a", "#d96d00"], C.purple, w * 0.9, rand);
    front += shape(pet(1, 0), "#ffc81a", ["#fff09a", "#ff9d0a"], C.purple, w, rand);
  }
  const disc = shape(circlePts(r * 0.4, 9, rand), "#ff8f1f", ["#ffd23a", "#c95400"], C.purple, w * 1.1, rand, 2.2);
  let seeds = "";
  for (let i = 0; i < 7; i++) {
    const p = polar(r * 0.22 * Math.sqrt(rand()), rand() * Math.PI * 2);
    seeds += `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(r * 0.04 + 0.4)}" fill="${C.purple}" opacity=".7"/>`;
  }
  const shine = stroke([polar(r * 0.26, 3.6), polar(r * 0.3, 4.1), polar(r * 0.26, 4.6)], "#fff6c2", w * 0.9, rand, "", 0.8);
  return back + front + disc + seeds + shine;
}

function lily(r: number, rand: Rand): string {
  const w = Math.max(0.9, r * 0.06);
  let out = "";
  const petals = (rot: number, s: number, dark: boolean) => {
    for (let i = 0; i < 3; i++) {
      const a = rot + (i / 3) * Math.PI * 2 + (rand() - 0.5) * 0.15;
      const tipCurl = (rand() - 0.5) * 0.3;
      const pet = (k: number): Pt[] => [
        polar(r * 0.08, a - 0.5),
        polar(r * 0.5 * s * k, a - 0.42),
        polar(r * 0.86 * s * k, a - 0.16 + tipCurl),
        polar(r * 1.02 * s * k, a + tipCurl * 1.6),
        polar(r * 0.8 * s * k, a + 0.2 + tipCurl),
        polar(r * 0.5 * s * k, a + 0.42),
        polar(r * 0.08, a + 0.5),
      ];
      out += shape(pet(1), dark ? "#c8162f" : "#ee2a44", ["#ff7a5a", "#a50e26"], "#6e0a18", w, rand, a);
      out += shape(pet(0.58), "#ffcc4d", ["#fff0a0", "#ff9f35"], null, w, rand, a + 0.4);
      // fine streaks down the petal
      out += stroke([polar(r * 0.12, a), polar(r * 0.45 * s, a + 0.04)], "#b5122c", w * 0.5, rand, "", 0.6);
    }
  };
  petals(Math.PI / 3, 0.9, true);
  petals(0, 1, false);
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.32 + (rand() - 0.5) * 0.1;
    const tip = polar(r * (0.5 + rand() * 0.12), a);
    out += stroke([[0, 0], polar(r * 0.3, a + 0.05), tip], "#ffb7c4", w * 0.55, rand, "", 0.95);
    out += `<ellipse cx="${f(tip[0])}" cy="${f(tip[1])}" rx="${f(r * 0.05 + 0.5)}" ry="${f(r * 0.09 + 0.6)}" transform="rotate(${f((a * 180) / Math.PI + 90)} ${f(tip[0])} ${f(tip[1])})" fill="#6e0a18"/>`;
  }
  for (let i = 0; i < 6; i++) {
    const p = polar(r * 0.18 * rand(), rand() * Math.PI * 2);
    out += `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(r * 0.05 + 0.4)}" fill="${C.purple}" opacity=".8"/>`;
  }
  return out;
}

function peony(r: number, rand: Rand): string {
  const w = Math.max(0.9, r * 0.065);
  let out = shape(circlePts(r, 11, rand, 0.22), "#ff3f8e", ["#ff9cc8", "#c8105e"], C.plum, w, rand, 0.4);
  out += shape(circlePts(r * 0.7, 9, rand, 0.25), "#ff6aa8", ["#ffc0dc", "#e0237a"], C.plum, w * 0.8, rand, 1.3);
  const sp: Pt[] = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    sp.push(polar(r * 0.55 * t, t * Math.PI * 2 * 2.1));
  }
  out += stroke(sp, "#ffe3f0", w * 1.1, rand, "", 0.95);
  out += stroke([polar(r * 0.78, 2.3), polar(r * 0.9, 2.7), polar(r * 0.8, 3.1)], C.plum, w * 0.8, rand, "", 0.7);
  out += stroke([polar(r * 0.78, 5.4), polar(r * 0.9, 5.8), polar(r * 0.8, 6.1)], C.plum, w * 0.8, rand, "", 0.7);
  return out;
}

function blossom(r: number, rand: Rand): string {
  const w = Math.max(0.8, r * 0.09);
  let out = "";
  const rot = rand() * Math.PI;
  for (let i = 0; i < 5; i++) {
    const a = rot + (i / 5) * Math.PI * 2;
    const c = polar(r * 0.52, a);
    out += shape(circlePts(r * 0.5, 7, rand, 0.2).map(([x, y]) => [x + c[0], y + c[1]] as Pt), "#a46bff", ["#d8bcff", "#7537e6"], "#3d158c", w, rand, a);
  }
  out += shape(circlePts(r * 0.3, 7, rand), "#ffd21f", ["#fff3a0", "#ff9d0a"], "#c25e00", w * 0.8, rand);
  return out;
}

export function flower(type: FlowerType, r: number, rand: Rand): string {
  if (type === "sun") return sunflower(r, rand);
  if (type === "lily") return lily(r, rand);
  if (type === "peony") return peony(r, rand);
  return blossom(r, rand);
}

/* ---------- leaves, sparkles ---------- */

function leaf(len: number, rand: Rand): string {
  const pts: Pt[] = [
    [0, 0], [len * 0.22, -len * 0.27], [len * 0.62, -len * 0.27], [len, -len * 0.02],
    [len * 0.64, len * 0.24], [len * 0.24, len * 0.25],
  ];
  const w = Math.max(0.8, len * 0.05);
  return (
    shape(pts, C.leaf, [C.leafHi, "#178a3a"], C.leafDark, w, rand, 1.0) +
    stroke([[len * 0.16, -len * 0.12], [len * 0.5, -len * 0.17], [len * 0.82, -len * 0.08]], C.teal, w * 1.1, rand, "", 0.75) +
    stroke([[len * 0.04, 0], [len * 0.5, len * 0.01], [len * 0.88, -len * 0.01]], C.leafDark, w * 0.7, rand, "", 0.9)
  );
}

function star4(s: number, color: string): string {
  const k = s * 0.14;
  return `<path d="M0,${f(-s)} C${f(k)},${f(-k)} ${f(k)},${f(-k)} ${f(s)},0 C${f(k)},${f(k)} ${f(k)},${f(k)} 0,${f(s)} C${f(-k)},${f(k)} ${f(-k)},${f(k)} ${f(-s)},0 C${f(-k)},${f(-k)} ${f(-k)},${f(-k)} 0,${f(-s)}Z" fill="${color}"/>`;
}

function asterisk(s: number, color: string, rand: Rand): string {
  let o = "";
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + rand() * 0.2;
    o += stroke([polar(s, a), polar(s, a + Math.PI)], color, Math.max(0.9, s * 0.28), rand);
  }
  return o;
}

export function sparkleShape(kind: number, s: number, color: string, rand: Rand): string {
  if (kind === 0) return star4(s, color);
  if (kind === 1) return asterisk(s, color, rand);
  return `<path d="${smoothD(circlePts(s * 0.45, 5, rand, 0.4), true)}" fill="${color}"/>`;
}

/* Sparkles, asterisks and confetti scattered in a ring around a point. */
function sparkleField(cx: number, cy: number, rad: number, count: number, K: number, rand: Rand, startDelay: number): string {
  let out = "";
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const d = rad * (0.9 + rand() * 0.9);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const kind = rand() < 0.3 ? 0 : rand() < 0.45 ? 1 : 2;
    const s = (kind === 2 ? 1.6 + rand() * 1.4 : 2.6 + rand() * 2.4) * K;
    const color = SPARKS[(rand() * SPARKS.length) | 0];
    const dur = (2.2 + rand() * 2.4).toFixed(2);
    const del = (startDelay / 1000 + rand() * 2).toFixed(2);
    out += `<g transform="translate(${f(x)} ${f(y)})"><g class="cg-spk${kind === 2 ? " cg-dot" : ""}" style="--d:${dur}s;--l:${del}s">${sparkleShape(kind, s, color, rand)}</g></g>`;
  }
  return out;
}

function flourish(x: number, y: number, s: number, dir: number, rand: Rand, delay: number): string {
  const pts: Pt[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const a = Math.PI * 0.5 + t * Math.PI * 2.4 * dir;
    const rr = s * (1 - t * 0.7);
    pts.push([x + t * s * 1.6 * dir + Math.cos(a) * rr * t, y - t * s * 0.6 + Math.sin(a) * rr * t]);
  }
  return `<g class="cg-curl" style="--l:${(delay / 1000).toFixed(2)}s">${stroke(pts, C.purple, Math.max(1.2, s * 0.16), rand, "", 0.9)}</g>`;
}

/* ---------- a vine growing in from an edge ---------- */

export type Piece = { html: string; at: Pt; r: number; bloom: boolean };

export function vinePiece(o: {
  P: Pt; // anchor on the edge
  N: Pt; // inward normal
  T: Pt; // direction along the edge
  K: number; // scale (1 = card garden)
  rand: Rand;
  delay: number;
  bloom: FlowerType | null; // null → a small bud
  sparkles: number;
}): Piece {
  const { P: Pt0, N, T, K, rand, delay } = o;
  const outD = (14 + rand() * 14) * K;
  const along = (36 + rand() * 40) * K;
  const p0: Pt = [Pt0[0] - N[0] * 8 * K, Pt0[1] - N[1] * 8 * K];
  const p1: Pt = [Pt0[0] + N[0] * outD * 0.9 + T[0] * along * 0.15, Pt0[1] + N[1] * outD * 0.9 + T[1] * along * 0.15];
  const p2: Pt = [Pt0[0] + N[0] * outD * 1.2 + T[0] * along * 0.6, Pt0[1] + N[1] * outD * 1.2 + T[1] * along * 0.6];
  const p3: Pt = [Pt0[0] + N[0] * outD * 0.7 + T[0] * along, Pt0[1] + N[1] * outD * 0.7 + T[1] * along];
  const pts: Pt[] = [];
  for (let i = 0; i <= 16; i++) pts.push(bez(p0, p1, p2, p3, i / 16));
  const curlR = (5 + rand() * 3) * K;
  const dir = rand() < 0.5 ? 1 : -1;
  const cx = p3[0] + T[0] * curlR, cy = p3[1] + T[1] * curlR;
  const a0 = Math.atan2(-T[1], -T[0]);
  for (let i = 1; i <= 12; i++) {
    const t = i / 12, a = a0 + t * Math.PI * 2.2 * dir, rr = curlR * (1 - t * 0.75);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  const sw = 2.1 * K;
  const half = pts.slice(0, 9);
  let html =
    `<g data-d="${delay}">` +
    stroke(pts, C.stemDark, sw * 1.7, rand, "vine") +
    stroke(pts, C.stem, sw, rand, "vine") +
    stroke(half, C.purple, sw * 0.5, rand, "vine", 0.55) +
    stroke(pts.slice(2, 12), C.stemHi, sw * 0.35, rand, "vine", 0.8) +
    `</g>`;

  [0.38, 0.68].forEach((t, li) => {
    const p = bez(p0, p1, p2, p3, t), q = bez(p0, p1, p2, p3, t + 0.02);
    const ang = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI + (li % 2 ? 48 : -48) * (rand() < 0.5 ? 1 : -1);
    const len = (15 + rand() * 6) * K;
    const fd = (2.4 + rand() * 1.6).toFixed(2), fl = (-rand() * 3).toFixed(2);
    html += `<g class="leaf" data-d="${delay + 260 + li * 140}" transform="translate(${f(p[0])} ${f(p[1])}) rotate(${f(ang)})"><g class="grow"><g class="cg-flutter" style="--d:${fd}s;--l:${fl}s">${leaf(len, rand)}</g></g></g>`;
  });

  const rp = bez(p0, p1, p2, p3, 0.86 + rand() * 0.1);
  const at: Pt = [rp[0] + N[0] * 3 * K, rp[1] + N[1] * 3 * K];
  const type = o.bloom ?? "blossom";
  const r = o.bloom ? (11 + rand() * 4) * K : 4.2 * K;
  const sd = (3 + rand() * 2).toFixed(2), sl = (-rand() * 4).toFixed(2);
  html += `<g class="rose" data-d="${delay + 520}" transform="translate(${f(at[0])} ${f(at[1])})"><g class="grow"><g class="cg-sway" style="--d:${sd}s;--l:${sl}s"><g transform="rotate(${f(rand() * 360)})">${flower(type, r, rand)}</g></g></g></g>`;
  if (o.sparkles > 0) html += sparkleField(at[0], at[1], r * 1.35 + 4 * K, o.sparkles, K, rand, delay + 900);
  if (o.bloom && rand() < 0.35) html += flourish(at[0] - N[0] * r, at[1] - N[1] * r - r, r * 0.7, rand() < 0.5 ? 1 : -1, rand, delay + 800);
  return { html, at, r, bloom: !!o.bloom };
}

const BLOOMS: FlowerType[] = ["sun", "lily", "peony"];
export const pickBloom = (rand: Rand): FlowerType => BLOOMS[(rand() * BLOOMS.length) | 0];

/* ---------- the garden theme's card garden ---------- */

export function cardGardenSVG(w: number, h: number, rand: Rand): string {
  const anchors: (() => [Pt, Pt, Pt])[] = [
    () => [[w, h * (0.25 + rand() * 0.5)], [1, 0], [0, rand() < 0.5 ? 1 : -1]],
    () => [[0, h * (0.25 + rand() * 0.5)], [-1, 0], [0, rand() < 0.5 ? 1 : -1]],
    () => [[w * (0.62 + rand() * 0.3), 0], [0, -1], [rand() < 0.6 ? -1 : 1, 0]],
    () => [[w * (0.08 + rand() * 0.3), h], [0, 1], [rand() < 0.6 ? 1 : -1, 0]],
    () => [[w * (0.1 + rand() * 0.25), 0], [0, -1], [1, 0]],
  ];
  const order = anchors.map((_, i) => i).sort(() => rand() - 0.5).slice(0, 3);
  let html = "";
  order.forEach((ai, v) => {
    const [P, N, T] = anchors[ai]();
    const bloom = rand() < 0.75 || v === 0 ? pickBloom(rand) : null;
    html += vinePiece({ P, N, T, K: 1, rand, delay: v * 220, bloom, sparkles: bloom ? 3 : 1 }).html;
  });
  return html;
}

/* ---------- the butterflies' garden on a viewport edge ---------- */

export function edgeGardenSVG(
  W: number,
  H: number,
  side: -1 | 1,
  rand: Rand
): { html: string; blooms: { x: number; y: number; r: number }[]; buds: Pt[] } {
  const edgeX = side > 0 ? W : 0;
  const inward = -side;
  const anchors: { P: Pt; N: Pt; T: Pt }[] = [];
  const gap = Math.max(H * 0.24, 150);
  [0, 1, 2].forEach((i) => {
    const y = H - 70 - gap * i - rand() * 20;
    if (y > 90) anchors.push({ P: [edgeX, y], N: [inward, 0], T: [0, -1] });
  });
  anchors.push({ P: [edgeX + inward * (60 + rand() * 90), H], N: [0, -1], T: [inward, 0] });

  const nBloom = rand() < 0.5 ? 2 : 3;
  const bloomOn = new Set(anchors.map((_, i) => i).sort(() => rand() - 0.5).slice(0, nBloom));
  const types = [...BLOOMS].sort(() => rand() - 0.5);
  let html = "";
  const blooms: { x: number; y: number; r: number }[] = [];
  const buds: Pt[] = [];
  let bi = 0;
  anchors.forEach((a, v) => {
    const bloom = bloomOn.has(v) ? types[bi++ % types.length] : null;
    const p = vinePiece({ ...a, K: 1.7, rand, delay: v * 220, bloom, sparkles: bloom ? 7 : 2 });
    html += p.html;
    if (p.bloom) blooms.push({ x: p.at[0], y: p.at[1], r: p.r });
    else buds.push(p.at);
  });
  return { html, blooms, buds };
}
