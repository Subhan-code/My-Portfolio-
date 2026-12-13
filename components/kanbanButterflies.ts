/*
 * Realistic butterflies for the Kanban "butterflies" theme.
 *
 * Wings are painted procedurally onto canvases (venation, scale texture,
 * fringe, hair, species patterns), cached as images, then animated in the DOM
 * with 3D rotateY flaps around the wing hinge. Forewings and hindwings are
 * separate layers so the hindwing can lag the forewing like a real stroke.
 *
 * Flight: a swarm crawls out from under the completed card (clipped by the
 * card's shape), flutters with slow beats and lazy glides, then a flower opens
 * on the far side of the screen and draws them in. One or two settle on it and
 * bask; the rest are carried past it and out of view.
 */

import { edgeGardenSVG, rng as crayonRng, sparkleShape } from "./crayonGarden";

type P = [number, number];
type Seg = [P, P, P, P];

/* ---------- Geometry (units; hinge at 0,0; left wing extends to -x) ---------- */

const UX0 = -175; // canvas left edge in units
const UY0 = -145; // canvas top edge in units
const UW = 180; // half-wing canvas width in units
const UH = 330; // canvas height in units
const BODY_W = 80; // body canvas width in units (centered on x = 0)
const HINGE_Y_PCT = (-UY0 / UH) * 100;
const PX_PER_UNIT = 0.6; // texture resolution (butterflies render small)

const FW: Seg[] = [
  [[0, -4], [-20, -40], [-70, -110], [-132, -128]],
  [[-132, -128], [-150, -132], [-166, -124], [-162, -108]],
  [[-162, -108], [-158, -80], [-140, -40], [-112, -6]],
  [[-112, -6], [-80, 6], [-40, 12], [0, 10]],
];
const FW_MARGIN = new Set([1, 2]);

const HW: Seg[] = [
  [[0, -2], [-40, -14], [-96, -14], [-124, 14]],
  [[-124, 14], [-142, 36], [-138, 88], [-112, 116]],
  [[-112, 116], [-90, 140], [-56, 150], [-34, 136]],
  [[-34, 136], [-16, 122], [-6, 80], [0, 24]],
];
const HW_MARGIN = new Set([1, 2]);

const HW_TAIL: Seg[] = [
  HW[0],
  HW[1],
  [[-112, 116], [-100, 130], [-88, 138], [-80, 142]],
  [[-80, 142], [-80, 160], [-76, 180], [-68, 186]],
  [[-68, 186], [-59, 188], [-59, 162], [-59, 147]],
  [[-59, 147], [-50, 147], [-42, 142], [-34, 136]],
  HW[3],
];
const HW_TAIL_MARGIN = new Set([1, 2, 3, 4, 5]);

function bz(s: Seg, t: number): P {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [
    a * s[0][0] + b * s[1][0] + c * s[2][0] + d * s[3][0],
    a * s[0][1] + b * s[1][1] + c * s[2][1] + d * s[3][1],
  ];
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

type Wing = {
  pts: P[];
  margin: boolean[];
  normals: P[]; // inward unit normals
  path: Path2D;
  marginPts: { p: P; n: P }[]; // evenly spaced along the outer margin
  centroid: P;
};

function buildWing(segs: Seg[], marginIdx: Set<number>, scallop: number, seed: number): Wing {
  const N = 48;
  let pts: P[] = [];
  const margin: boolean[] = [];
  segs.forEach((s, i) => {
    for (let j = 0; j < N; j++) {
      pts.push(bz(s, j / N));
      margin.push(marginIdx.has(i));
    }
  });
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sign = area > 0 ? 1 : -1;
  const normals: P[] = pts.map((_, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length];
    const b = pts[(i + 1) % pts.length];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    return [-ty * sign, tx * sign];
  });
  // Scallop the outer margin: small inward notches where veins meet the edge.
  if (scallop > 0) {
    const r = rng(seed);
    let s = 0;
    const len = 15 + r() * 3;
    pts = pts.map((p, i) => {
      if (i > 0) s += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      if (!margin[i]) return p;
      const off = scallop * Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * s) / len), 3);
      return [p[0] + normals[i][0] * off, p[1] + normals[i][1] * off];
    });
  }
  const path = new Path2D();
  pts.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])));
  path.closePath();

  // Even arc-length samples along the margin.
  const mIdx = pts.map((_, i) => i).filter((i) => margin[i]);
  const cum: number[] = [0];
  for (let k = 1; k < mIdx.length; k++) {
    const a = pts[mIdx[k - 1]], b = pts[mIdx[k]];
    cum.push(cum[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const marginPts: { p: P; n: P }[] = [];
  const step = 2;
  for (let d = 0, k = 0; d <= total; d += step) {
    while (k < cum.length - 1 && cum[k + 1] < d) k++;
    const i = mIdx[k];
    marginPts.push({ p: pts[i], n: normals[i] });
  }
  let cx = 0, cy = 0;
  pts.forEach((p) => {
    cx += p[0];
    cy += p[1];
  });
  return { pts, margin, normals, path, marginPts, centroid: [cx / pts.length, cy / pts.length] };
}

/* Pick n points evenly along the margin, from t0 to t1 (0..1). */
function along(w: Wing, n: number, t0 = 0, t1 = 1) {
  const out: { p: P; n: P }[] = [];
  const m = w.marginPts;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? (t0 + t1) / 2 : t0 + ((t1 - t0) * i) / (n - 1);
    out.push(m[Math.min(m.length - 1, Math.round(t * (m.length - 1)))]);
  }
  return out;
}
const inset = (m: { p: P; n: P }, d: number): P => [m.p[0] + m.n[0] * d, m.p[1] + m.n[1] * d];
const lerpP = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/* ---------- Species ---------- */

type Kind = "fore" | "hind";
type Species = {
  name: string;
  tail?: boolean;
  scallop: number;
  base: [string, string, string];
  vein: string;
  veinW: number;
  veinA: number;
  border: string;
  borderW: [number, number];
  fringe: [string, string];
  hair: string;
  body: { dark: string; mid: string; hair: string; spot?: string };
  pattern?: (c: CanvasRenderingContext2D, w: Wing, k: Kind, r: () => number) => void;
  spots?: (c: CanvasRenderingContext2D, w: Wing, k: Kind, r: () => number) => void;
};

function dot(c: CanvasRenderingContext2D, p: P, rx: number, color: string | CanvasGradient, ry = rx, rot = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(p[0], p[1], rx, ry, rot, 0, Math.PI * 2);
  c.fill();
}

/* A soft band: many passes of decreasing width for a feathered edge. */
function softLine(c: CanvasRenderingContext2D, pts: P[], color: string, width: number, alpha = 1) {
  c.save();
  c.strokeStyle = color;
  c.lineCap = "round";
  c.lineJoin = "round";
  const passes = 6;
  for (let i = 0; i < passes; i++) {
    c.globalAlpha = (alpha / passes) * 1.6;
    c.lineWidth = width * (1.18 - (i / passes) * 0.36);
    c.beginPath();
    pts.forEach((p, j) => (j ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.stroke();
  }
  c.restore();
}

function borderSpots(color: string, rows: [number, number][], every: number, foreFrom = 0.12) {
  return (c: CanvasRenderingContext2D, w: Wing, k: Kind) => {
    rows.forEach(([d, r], ri) => {
      const t0 = k === "fore" ? foreFrom : 0.04;
      const count = Math.max(3, Math.round((w.marginPts.length * 2) / every));
      along(w, count, t0, 0.97).forEach((m, i) => {
        if ((i + ri) % 2 && ri > 0) return;
        dot(c, inset(m, d), r * (0.75 + 0.25 * Math.sin(i * 1.7)), color);
      });
    });
  };
}

const SPECIES: Species[] = [
  {
    name: "monarch",
    scallop: 1.2,
    base: ["#9c3a0b", "#e2691a", "#f49a2e"],
    vein: "#120a06",
    veinW: 2.6,
    veinA: 1,
    border: "#140b07",
    borderW: [26, 24],
    fringe: ["#f3eee4", "#140b07"],
    hair: "#2a1a12",
    body: { dark: "#0e0907", mid: "#2a1d17", hair: "#3b2a21", spot: "#f4efe6" },
    pattern(c, w, k) {
      if (k !== "fore") return;
      // Black apex with orange and white subapical spots.
      dot(c, [-146, -112], 30, "#140b07", 22, -0.5);
      dot(c, [-118, -116], 14, "#140b07", 10, -0.3);
      [[-128, -106, 4.2], [-136, -96, 3.8], [-120, -96, 3.2], [-142, -86, 3]].forEach(([x, y, r]) =>
        dot(c, [x, y], r, "#f2a13a", r * 0.75, -0.6)
      );
      [[-150, -110, 2.6], [-144, -120, 2.4], [-155, -98, 2.2]].forEach(([x, y, r]) => dot(c, [x, y], r, "#fbf6ec"));
    },
    spots: borderSpots("#fbf6ec", [[5.5, 2.3], [11, 1.9]], 9),
  },
  {
    name: "morpho",
    scallop: 0.8,
    base: ["#0a1c4a", "#1468ec", "#4cb8ff"],
    vein: "#0a1a3d",
    veinW: 1.1,
    veinA: 0.45,
    border: "#06080f",
    borderW: [40, 30],
    fringe: ["#d9e3f3", "#06080f"],
    hair: "#1b2236",
    body: { dark: "#0a0b10", mid: "#2a2c33", hair: "#4a4c55" },
    pattern(c, w, k) {
      c.save();
      c.globalCompositeOperation = "lighter";
      const g = c.createRadialGradient(k === "fore" ? -70 : -60, k === "fore" ? -46 : 50, 4, -70, -20, 90);
      g.addColorStop(0, "rgba(140,230,255,0.55)");
      g.addColorStop(0.5, "rgba(60,150,255,0.2)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fill(w.path);
      c.restore();
      if (k === "fore") dot(c, [-150, -112], 26, "#06080f", 20, -0.5);
    },
    spots: borderSpots("#eef4ff", [[9, 1.9], [17, 1.5]], 11, 0.08),
  },
  {
    name: "swallowtail",
    tail: true,
    scallop: 3.2,
    base: ["#d9a51c", "#f5d240", "#fae47e"],
    vein: "#1a1408",
    veinW: 1.7,
    veinA: 0.9,
    border: "#15110a",
    borderW: [28, 32],
    fringe: ["#f8e7a0", "#15110a"],
    hair: "#3a3020",
    body: { dark: "#0f0d09", mid: "#3a3324", hair: "#e9d27a", spot: "#f4d34a" },
    pattern(c, w, k) {
      const ink = "#15110a";
      if (k === "fore") {
        // Tiger stripes dropping from the costa.
        const stripes: [number, number, number][] = [
          [0.2, 9, 46],
          [0.38, 13, 70],
          [0.58, 9, 52],
          [0.76, 14, 64],
          [0.9, 8, 34],
        ];
        stripes.forEach(([t, wd, len]) => {
          const a = bz(FW[0], t);
          const b: P = [a[0] + len * 0.32, a[1] + len];
          softLine(c, [a, lerpP(a, b, 0.5), b], ink, wd, 1);
        });
      } else {
        softLine(c, [[-6, -6], [-14, 50], [-30, 112]], ink, 20, 1);
        dot(c, [-38, 124], 7, "#e8662a", 6);
        dot(c, [-38, 124], 3.2, ink);
      }
    },
    spots(c, w, k) {
      const n = k === "fore" ? 10 : 7;
      along(w, n, 0.06, 0.95).forEach((m, i) => {
        const p = inset(m, 7);
        const ang = Math.atan2(m.n[1], m.n[0]) + Math.PI / 2;
        dot(c, p, 4.4, "#f6d65a", 2.2, ang);
        if (k === "hind" && i > 0 && i < n - 1) dot(c, inset(m, 19), 4.2, "#4f86de", 3.2, ang);
      });
    },
  },
  {
    name: "crimson",
    scallop: 2.2,
    base: ["#3d0a18", "#a3123f", "#d42b64"],
    vein: "#33080f",
    veinW: 1.2,
    veinA: 0.55,
    border: "#22090d",
    borderW: [34, 30],
    fringe: ["#d9c3b0", "#22090d"],
    hair: "#3a1a1c",
    body: { dark: "#160709", mid: "#3b1a1a", hair: "#6b4036" },
    pattern(c, w, k) {
      if (k === "fore") {
        dot(c, [-150, -110], 34, "#22090d", 26, -0.5);
        softLine(c, [[-90, -110], [-118, -70], [-138, -40]], "#22090d", 20, 0.85);
      } else {
        dot(c, [-34, 40], 14, "#e8d6a4", 9, -0.6);
        dot(c, [-24, 60], 6, "#e8d6a4", 4, -0.6);
      }
    },
    spots(c, w, k) {
      if (k !== "hind") return;
      along(w, 6, 0.15, 0.85).forEach((m) => dot(c, inset(m, 10), 1.8, "#e9cfa9"));
    },
  },
  {
    name: "emerald",
    tail: true,
    scallop: 2.6,
    base: ["#06120d", "#0d3324", "#0b281c"],
    vein: "#020604",
    veinW: 1.4,
    veinA: 0.8,
    border: "#030806",
    borderW: [22, 26],
    fringe: ["#9fe3c4", "#030806"],
    hair: "#0d2a20",
    body: { dark: "#05100b", mid: "#11281e", hair: "#2f6b52" },
    pattern(c, w, k) {
      c.save();
      c.globalCompositeOperation = "lighter";
      if (k === "fore") {
        softLine(c, [[-26, -58], [-60, -46], [-98, -14]], "#159e6c", 30, 0.75);
        softLine(c, [[-30, -56], [-60, -45], [-94, -16]], "#3fd9a0", 12, 0.35);
      } else {
        softLine(c, [[-22, 14], [-52, 50], [-74, 100]], "#159e6c", 36, 0.75);
        softLine(c, [[-24, 18], [-52, 52], [-72, 98]], "#3fd9a0", 14, 0.35);
      }
      // Green dusting across the dark ground.
      const r = rng(k === "fore" ? 17 : 29);
      c.fillStyle = "rgba(60,220,150,0.18)";
      for (let i = 0; i < 260; i++) {
        c.beginPath();
        c.arc(-r() * 150, -130 + r() * 300, 0.6 + r(), 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    },
    spots(c, w, k) {
      if (k !== "hind") return;
      along(w, 5, 0.1, 0.6).forEach((m) => dot(c, inset(m, 10), 3.2, "#3fd6a0", 2.2));
    },
  },
];

/* ---------- Painting ---------- */

function veinPaths(w: Wing, k: Kind): P[][] {
  const lines: P[][] = [];
  if (k === "fore") {
    const base: P = [-6, 0], top: P = [-80, -54], bot: P = [-68, -14];
    const ends = along(w, 10, 0.02, 0.98);
    ends.forEach((m, i) => {
      let o: P;
      if (i < 3) o = lerpP(base, top, 0.55 + i * 0.2);
      else if (i < 7) o = lerpP(top, bot, (i - 3) / 3);
      else o = lerpP(bot, base, 0.15 + (i - 7) * 0.18);
      const e = m.p;
      const mid = lerpP(o, e, 0.5);
      lines.push([o, [mid[0] + (e[1] - o[1]) * 0.04, mid[1] - (e[0] - o[0]) * 0.04], e]);
    });
    lines.push([base, [-40, -30], top]);
    lines.push([base, [-38, -4], bot]);
    lines.push([top, lerpP(top, bot, 0.5), bot]);
    lines.push([[-2, 8], [-50, 8], [-104, -2]]); // anal vein
  } else {
    const base: P = [-4, 4], top: P = [-60, 10], bot: P = [-52, 44];
    const ends = along(w, 9, 0.02, 0.98);
    ends.forEach((m, i) => {
      const o = i < 2 ? lerpP(base, top, 0.6 + i * 0.4) : i < 7 ? lerpP(top, bot, (i - 2) / 4) : lerpP(bot, base, 0.2 + (i - 7) * 0.25);
      const e = m.p;
      lines.push([o, lerpP(o, e, 0.5), e]);
    });
    lines.push([base, [-30, 2], top]);
    lines.push([base, [-26, 26], bot]);
    lines.push([top, lerpP(top, bot, 0.5), bot]);
    lines.push([[-2, 10], [-14, 60], [-26, 124]]);
    lines.push([[-1, 14], [-6, 60], [-12, 104]]);
  }
  return lines;
}

function paintWing(sp: Species, k: Kind, seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const segs = k === "fore" ? FW : sp.tail ? HW_TAIL : HW;
  const marg = k === "fore" ? FW_MARGIN : sp.tail ? HW_TAIL_MARGIN : HW_MARGIN;
  const w = buildWing(segs, marg, sp.scallop, seed);
  const cv = document.createElement("canvas");
  cv.width = Math.round(UW * PX_PER_UNIT);
  cv.height = Math.round(UH * PX_PER_UNIT);
  const c = cv.getContext("2d")!;
  c.setTransform(PX_PER_UNIT, 0, 0, PX_PER_UNIT, -UX0 * PX_PER_UNIT, -UY0 * PX_PER_UNIT);

  c.save();
  c.clip(w.path);

  // Ground colour: radial from the hinge outward.
  const g = c.createRadialGradient(0, 4, 4, 0, 4, k === "fore" ? 170 : 150);
  g.addColorStop(0, sp.base[0]);
  g.addColorStop(0.35, sp.base[1]);
  g.addColorStop(1, sp.base[2]);
  c.fillStyle = g;
  c.fill(w.path);

  sp.pattern?.(c, w, k, r);

  // Veins (drawn twice: a soft dark halo then the crisp vein).
  const veins = veinPaths(w, k);
  c.lineCap = "round";
  for (const pass of [0, 1]) {
    c.strokeStyle = sp.vein;
    c.globalAlpha = pass ? sp.veinA : sp.veinA * 0.25;
    c.lineWidth = pass ? sp.veinW : sp.veinW * 2.6;
    veins.forEach((v) => {
      c.beginPath();
      c.moveTo(v[0][0], v[0][1]);
      c.quadraticCurveTo(v[1][0], v[1][1], v[2][0], v[2][1]);
      c.stroke();
    });
  }
  c.globalAlpha = 1;

  // Dark border band along the whole outline (clipped to the inside).
  const bw = sp.borderW[k === "fore" ? 0 : 1];
  c.strokeStyle = sp.border;
  c.lineJoin = "round";
  for (let i = 0; i < 6; i++) {
    c.globalAlpha = i === 0 ? 1 : 0.16;
    c.lineWidth = bw * (1 + i * 0.09);
    c.stroke(w.path);
  }
  c.globalAlpha = 1;

  sp.spots?.(c, w, k, r);

  // Scale texture: tiny radial strokes, light and dark.
  const light = new Path2D(), dark = new Path2D();
  for (let i = 0; i < 4200; i++) {
    const x = -r() * 170, y = -140 + r() * 330;
    const a = Math.atan2(y, x) + (r() - 0.5) * 0.3;
    const l = 1.2 + r() * 1.6;
    const p = r() < 0.5 ? light : dark;
    p.moveTo(x, y);
    p.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  c.lineWidth = 0.8;
  c.strokeStyle = "rgba(255,255,255,0.07)";
  c.stroke(light);
  c.strokeStyle = "rgba(0,0,0,0.09)";
  c.stroke(dark);

  // Hairy wing base.
  for (let pass = 0; pass < 3; pass++) {
    const hp = new Path2D();
    for (let i = 0; i < 220; i++) {
      const rad = Math.pow(r(), 1.8) * (k === "fore" ? 34 : 44);
      const a = Math.PI + (r() - 0.5) * (k === "fore" ? 0.9 : 1.6) + (k === "hind" ? -0.5 : 0.15);
      const x = Math.cos(a) * rad, y = (k === "fore" ? 2 : 14) + Math.sin(a) * rad;
      const l = 4 + r() * 7;
      const aa = a + (r() - 0.5) * 0.6;
      hp.moveTo(x, y);
      hp.lineTo(x + Math.cos(aa) * l, y + Math.sin(aa) * l);
    }
    c.strokeStyle = sp.hair;
    c.globalAlpha = 0.22 + pass * 0.12;
    c.lineWidth = 0.9 - pass * 0.2;
    c.stroke(hp);
  }
  c.globalAlpha = 1;

  // Shading: darker near the body, a soft sheen across the middle.
  const sh = c.createRadialGradient(0, 4, 0, 0, 4, 60);
  sh.addColorStop(0, "rgba(0,0,0,0.38)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = sh;
  c.fill(w.path);
  const hl = c.createLinearGradient(-150, -130, -20, 120);
  hl.addColorStop(0, "rgba(255,255,255,0.10)");
  hl.addColorStop(0.45, "rgba(255,255,255,0.03)");
  hl.addColorStop(1, "rgba(0,0,0,0.12)");
  c.fillStyle = hl;
  c.fill(w.path);
  c.restore();

  // Fringe of fine scales just outside the margin.
  const fl = new Path2D(), fd = new Path2D();
  w.marginPts.forEach((m, i) => {
    const p = (Math.floor(i / 3) % 2 ? fd : fl);
    p.moveTo(m.p[0], m.p[1]);
    p.lineTo(m.p[0] - m.n[0] * 1.4, m.p[1] - m.n[1] * 1.4);
  });
  c.lineWidth = 1.4;
  c.strokeStyle = sp.fringe[0];
  c.globalAlpha = 0.42;
  c.stroke(fl);
  c.strokeStyle = sp.fringe[1];
  c.stroke(fd);
  c.globalAlpha = 0.5;
  c.lineWidth = 0.7;
  c.strokeStyle = "#000";
  c.stroke(w.path);
  c.globalAlpha = 1;
  return cv;
}

function paintBody(sp: Species, seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const cv = document.createElement("canvas");
  cv.width = Math.round(BODY_W * PX_PER_UNIT);
  cv.height = Math.round(UH * PX_PER_UNIT);
  const c = cv.getContext("2d")!;
  c.setTransform(PX_PER_UNIT, 0, 0, PX_PER_UNIT, (BODY_W / 2) * PX_PER_UNIT, -UY0 * PX_PER_UNIT);
  const { dark, mid, hair, spot } = sp.body;

  // Antennae with clubs.
  c.strokeStyle = dark;
  c.lineCap = "round";
  c.lineWidth = 1.3;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(s * 2.5, -20);
    c.bezierCurveTo(s * 6, -46, s * 16, -74, s * 27, -92);
    c.stroke();
    dot(c, [s * 27.6, -93.4], 2.4, dark, 4.4, s * 0.55);
    dot(c, [s * 27.2, -93.8], 0.9, "rgba(255,255,255,0.35)", 1.8, s * 0.55);
  }

  // Abdomen.
  const ab = new Path2D();
  ab.moveTo(0, 12);
  ab.bezierCurveTo(8, 14, 7.5, 60, 4.5, 84);
  ab.bezierCurveTo(3, 96, -3, 96, -4.5, 84);
  ab.bezierCurveTo(-7.5, 60, -8, 14, 0, 12);
  const ag = c.createLinearGradient(-7, 0, 7, 0);
  ag.addColorStop(0, dark);
  ag.addColorStop(0.45, mid);
  ag.addColorStop(1, dark);
  c.fillStyle = ag;
  c.fill(ab);
  c.save();
  c.clip(ab);
  c.strokeStyle = "rgba(0,0,0,0.5)";
  c.lineWidth = 0.9;
  for (let y = 24; y < 92; y += 8) {
    c.beginPath();
    c.moveTo(-8, y - 2);
    c.quadraticCurveTo(0, y + 2, 8, y - 2);
    c.stroke();
  }
  if (spot) for (let y = 26; y < 86; y += 10) dot(c, [0, y], 1.1, spot);
  c.restore();

  // Thorax with dense hair.
  const tg = c.createRadialGradient(-2, -2, 1, 0, 2, 16);
  tg.addColorStop(0, mid);
  tg.addColorStop(1, dark);
  dot(c, [0, 2], 8.6, tg, 15);
  for (let pass = 0; pass < 2; pass++) {
    const hp = new Path2D();
    for (let i = 0; i < 260; i++) {
      const a = r() * Math.PI * 2;
      const rr = Math.sqrt(r());
      const x = Math.cos(a) * 8 * rr, y = 2 + Math.sin(a) * 14 * rr;
      const aa = a + (r() - 0.5);
      const l = 2 + r() * 3.5;
      hp.moveTo(x, y);
      hp.lineTo(x + Math.cos(aa) * l, y + Math.sin(aa) * l);
    }
    c.strokeStyle = pass ? hair : dark;
    c.globalAlpha = pass ? 0.55 : 0.6;
    c.lineWidth = 0.7;
    c.stroke(hp);
  }
  c.globalAlpha = 1;
  if (spot) [[-3, -6], [3, -6], [-4, 4], [4, 4]].forEach((p) => dot(c, p as P, 0.9, spot));

  // Head, eyes, palps.
  dot(c, [0, -16], 6.4, dark);
  for (const s of [-1, 1]) {
    dot(c, [s * 4.4, -17.5], 3.3, "#17120e");
    dot(c, [s * 3.6, -18.8], 1, "rgba(255,255,255,0.55)");
  }
  c.strokeStyle = mid;
  c.lineWidth = 1.2;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(s * 1.2, -21);
    c.lineTo(s * 1.6, -25.5);
    c.stroke();
  }
  return cv;
}

type Tex = { foreL: string; hindL: string; foreR: string; hindR: string; body: string };
const texCache = new Map<number, Tex>();

function mirror(cv: HTMLCanvasElement) {
  const m = document.createElement("canvas");
  m.width = cv.width;
  m.height = cv.height;
  const c = m.getContext("2d")!;
  c.translate(m.width, 0);
  c.scale(-1, 1);
  c.drawImage(cv, 0, 0);
  return m.toDataURL("image/png");
}

function textures(i: number): Tex {
  let t = texCache.get(i);
  if (t) return t;
  const sp = SPECIES[i];
  const fore = paintWing(sp, "fore", 101 + i * 13);
  const hind = paintWing(sp, "hind", 211 + i * 17);
  t = {
    foreL: fore.toDataURL("image/png"),
    hindL: hind.toDataURL("image/png"),
    foreR: mirror(fore),
    hindR: mirror(hind),
    body: paintBody(sp, 307 + i * 7).toDataURL("image/png"),
  };
  texCache.set(i, t);
  return t;
}

/* ---------- Flight ---------- */

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
function angLerp(a: number, b: number, t: number) {
  const d = ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return a + d * clamp(t, 0, 1);
}

type Perch = { get: () => P | null };
type Mode = "emerge" | "wander" | "attract" | "keep" | "exit";

type Emerge = { wrap: HTMLDivElement; card: Element; count: number; radius: number };

type Flower = {
  el: HTMLDivElement;
  x: number; // head centre
  y: number;
  side: -1 | 1;
  born: number;
  maxKeep: number;
  slots: (Fly | null)[];
  slotPts: P[];
  reach: number;
  dying: boolean;
};

type Fly = {
  root: HTMLDivElement;
  tilt: HTMLDivElement;
  shadow: HTMLDivElement;
  fl: HTMLImageElement;
  hl: HTMLImageElement;
  fr: HTMLImageElement;
  hr: HTMLImageElement;
  w: number;
  h: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  speed: number;
  hz: number;
  phase: number;
  time: number;
  age: number;
  delay: number;
  state: "rest" | "fly";
  mode: Mode;
  restLeft: number;
  restOpen: number;
  restGoal: number;
  restSwap: number;
  restMix: number;
  glideLeft: number;
  glideMix: number;
  perch: Perch | null;
  tx: number;
  ty: number;
  em: Emerge | null;
  flower: Flower | null;
  attractIn: number;
  slot: number;
  hops: number;
  orbit: number;
  done: boolean;
  wob: number;
  lift: number;
  alt: number;
  sparkT: number;
};

export type ButterflySwarm = {
  release: (from: Element, count?: number) => void;
  clear: () => void;
  warm: () => void;
};

/* ---------- Edge garden + sparkles (crayon style, see crayonGarden.ts) ---------- */

const SPARK_COLORS = ["#ffd21f", "#ff5fa8", "#28d6c6", "#a274ff", "#9cec68", "#ff8a3d"];

function animateFlower(el: HTMLElement) {
  const delayOf = (n: Element) => +(n.closest("[data-d]")?.getAttribute("data-d") || 0);
  const pop = (g: Element, from: string, over: string, dur: number) =>
    g.firstElementChild?.animate(
      [{ transform: from }, { transform: over, offset: 0.62 }, { transform: "none" }],
      { duration: dur, delay: delayOf(g), easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "backwards" }
    );
  el.querySelectorAll<SVGPathElement>(".vine").forEach((p) => {
    const len = p.getTotalLength();
    p.style.strokeDasharray = String(len);
    p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
      duration: 900,
      delay: delayOf(p),
      easing: "cubic-bezier(0.45, 0, 0.2, 1)",
      fill: "backwards",
    });
  });
  el.querySelectorAll(".leaf").forEach((g) => pop(g, "scale(0) rotate(-30deg)", "scale(1.12) rotate(4deg)", 480));
  el.querySelectorAll(".rose").forEach((g) => pop(g, "scale(0) rotate(-70deg)", "scale(1.15) rotate(8deg)", 640));
}

export function createButterflySwarm(opts: {
  container: HTMLElement;
  scheduleFrame: (fn: FrameRequestCallback) => number;
  isDestroyed: () => boolean;
}): ButterflySwarm {
  const flies: Fly[] = [];
  const emerges = new Set<Emerge>();
  let flower: Flower | null = null;
  let pendingFlower: { at: number; side: -1 | 1 } | null = null;
  let running = false;
  let last = 0;
  let clock = 0;
  const MAX = 40;
  const FLOWER_LIFE = 45;

  const vw = () => window.innerWidth;
  const vh = () => window.innerHeight;

  /* ----- crayon sparkles shed by the swarm ----- */
  let sparkCount = 0;
  const sparkRnd = crayonRng((Math.random() * 4294967295) >>> 0);
  function spark(x: number, y: number, big = false) {
    if (sparkCount > 60) return;
    sparkCount++;
    const kind = Math.random() < 0.35 ? 0 : Math.random() < 0.5 ? 1 : 2;
    const s = (big ? rand(4, 7) : rand(2.6, 5)) * (kind === 2 ? 0.7 : 1);
    const color = SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0];
    const el = document.createElement("div");
    el.className = "rbf-spk";
    el.style.cssText = `--x:${(x - 8).toFixed(1)}px;--y:${(y - 8).toFixed(1)}px;--dx:${rand(-14, 14).toFixed(1)}px;--dy:${rand(8, 26).toFixed(1)}px;--t:${rand(0.9, 1.5).toFixed(2)}s`;
    el.innerHTML = `<svg viewBox="-8 -8 16 16" aria-hidden="true">${sparkleShape(kind, s, color, sparkRnd)}</svg>`;
    let gone = false;
    const done = () => {
      if (gone) return;
      gone = true;
      el.remove();
      sparkCount--;
    };
    el.addEventListener("animationend", done, { once: true });
    window.setTimeout(done, 2000); // background tabs may never fire animationend
    opts.container.appendChild(el);
  }
  function burst(x: number, y: number, n: number, spread: number) {
    for (let i = 0; i < n; i++) spark(x + rand(-spread, spread), y + rand(-spread, spread), true);
  }

  /* ----- flower ----- */

  function createFlower(side: -1 | 1) {
    const W = vw(), H = vh();
    const left = 0, top = 0;
    const { html, blooms, buds } = edgeGardenSVG(W, H, side, crayonRng((Math.random() * 4294967295) >>> 0));
    const el = document.createElement("div");
    el.className = "rbf-flower";
    el.style.cssText = `left:0;top:0;width:${W}px;height:${H}px`;
    el.innerHTML = `<svg class="cg" viewBox="0 0 ${W} ${H}" aria-hidden="true">${html}</svg>`;
    opts.container.prepend(el);
    animateFlower(el);
    // Stayers settle on the blooms; with only two blooms, one takes a bud.
    const spots: P[] = blooms.map((r) => [r.x - r.r * 0.2, r.y - r.r * 0.15] as P);
    if (spots.length < 3 && buds.length) spots.push(buds[0]);
    const cx = left + blooms.reduce((s, r) => s + r.x, 0) / blooms.length;
    const cy = top + blooms.reduce((s, r) => s + r.y, 0) / blooms.length;
    const f: Flower = {
      el,
      x: cx,
      y: cy,
      side,
      born: clock,
      maxKeep: 3,
      slots: spots.map(() => null),
      slotPts: spots.map((p) => [left + p[0] - cx, top + p[1] - cy] as P),
      reach: 90,
      dying: false,
    };
    flower = f;
    // Everyone in the air feels the pull, each a beat apart.
    flies.forEach((fl) => {
      if (fl.mode === "exit") return;
      if (fl.mode === "keep") {
        releaseSlot(fl);
        fl.mode = "wander";
        if (fl.state === "rest") takeOff(fl);
      }
      fl.flower = f;
      fl.attractIn = rand(0.1, 1.3);
    });
  }

  function retireFlower(f: Flower, scatter = false) {
    if (f.dying) return;
    f.dying = true;
    f.el.classList.add("is-wilting");
    window.setTimeout(() => f.el.remove(), 1100);
    flies.forEach((fl) => {
      if (fl.flower !== f) return;
      fl.flower = null;
      if (fl.mode !== "keep" && fl.mode !== "attract") return;
      if (!scatter) return exitNearest(fl);
      // A new flower is coming: lift off and drift until it opens.
      releaseSlot(fl);
      fl.mode = "wander";
      if (fl.state === "rest") takeOff(fl);
      else wanderTarget(fl);
    });
    if (flower === f) flower = null;
  }

  function releaseSlot(fl: Fly) {
    if (fl.flower && fl.slot >= 0) fl.flower.slots[fl.slot] = null;
    fl.slot = -1;
  }

  function slotPerch(fl: Fly): Perch {
    const f = fl.flower!, i = fl.slot;
    return { get: () => (f.dying ? null : [f.x + f.slotPts[i][0], f.y + f.slotPts[i][1]]) };
  }

  /* ----- movement helpers ----- */

  function wanderTarget(f: Fly, reach = 170) {
    const W = vw(), H = vh(), pad = 50;
    f.tx = clamp(f.x + rand(-reach, reach), pad, W - pad);
    f.ty = clamp(f.y + rand(-reach, reach * 0.6), pad, H - pad);
  }

  function exitNearest(f: Fly) {
    releaseSlot(f);
    f.mode = "exit";
    f.perch = null;
    if (f.state === "rest") takeOff(f);
    const W = vw();
    f.tx = f.x < W / 2 ? -140 : W + 140;
    f.ty = f.y + rand(-260, 40);
  }

  function takeOff(f: Fly) {
    f.state = "fly";
    f.perch = null;
    f.vx = rand(-30, 30);
    f.vy = rand(-90, -60);
    f.lift = 0.6;
    if (f.mode === "keep" && f.flower) {
      // A short hop around the flower before settling again.
      f.hops = 1 + ((Math.random() * 2) | 0);
      f.tx = f.flower.x + rand(-f.flower.reach * 1.6, f.flower.reach * 1.6);
      f.ty = f.flower.y + rand(-f.flower.reach * 1.6, f.flower.reach * 0.4);
    } else if (f.mode !== "exit") wanderTarget(f);
  }

  /* ----- emergence: fly out from under the card ----- */

  function updateClip(e: Emerge) {
    if (!e.card.isConnected) {
      e.wrap.style.clipPath = "none";
      return null;
    }
    const r = e.card.getBoundingClientRect();
    const W = vw() + 200, H = vh() + 200;
    const rr = Math.min(e.radius, r.width / 2, r.height / 2);
    const { left: l, top: t, right: R, bottom: b } = r;
    e.wrap.style.clipPath =
      `path(evenodd, "M-200 -200H${W}V${H}H-200Z ` +
      `M${l + rr} ${t}H${R - rr}A${rr} ${rr} 0 0 1 ${R} ${t + rr}V${b - rr}A${rr} ${rr} 0 0 1 ${R - rr} ${b}` +
      `H${l + rr}A${rr} ${rr} 0 0 1 ${l} ${b - rr}V${t + rr}A${rr} ${rr} 0 0 1 ${l + rr} ${t}Z")`;
    return r;
  }

  function spawn(card: Element, i: number, em: Emerge) {
    const species = (Math.random() * SPECIES.length) | 0;
    const t = textures(species);
    const w = Math.round(rand(22, 34));
    const h = Math.round((w * UH) / (UW * 2));

    const shadow = document.createElement("div");
    shadow.className = "rbf-sh";
    shadow.style.width = w * 0.8 + "px";
    shadow.style.height = w * 0.5 + "px";

    const root = document.createElement("div");
    root.className = "rbf";
    root.style.width = w + "px";
    root.style.height = h + "px";
    const tilt = document.createElement("div");
    tilt.className = "rbf-tilt";
    const mk = (src: string, cls: string) => {
      const im = document.createElement("img");
      im.src = src;
      im.alt = "";
      im.draggable = false;
      im.className = cls;
      return im;
    };
    const hl = mk(t.hindL, "rbf-w rbf-l");
    const hr = mk(t.hindR, "rbf-w rbf-r");
    const fl = mk(t.foreL, "rbf-w rbf-l");
    const fr = mk(t.foreR, "rbf-w rbf-r");
    const body = mk(t.body, "rbf-b");
    tilt.append(hl, hr, fl, fr, body);
    root.appendChild(tilt);
    em.wrap.append(shadow, root);
    em.count++;

    // Start hidden under the card and crawl out across an edge.
    const r = card.getBoundingClientRect();
    const a = -Math.PI / 2 + rand(-1.3, 1.3);
    const hw = r.width / 2, hh = r.height / 2;
    const toEdge = Math.min(Math.abs(hw / (Math.cos(a) || 1e-6)), Math.abs(hh / (Math.sin(a) || 1e-6)));
    const d = toEdge * rand(0.45, 0.8);
    const x = r.left + hw + Math.cos(a) * d;
    const y = r.top + hh + Math.sin(a) * d;
    const reach = toEdge - d + rand(60, 140);
    const speed = rand(70, 105);

    const f: Fly = {
      root, tilt, shadow, fl, hl, fr, hr, w, h,
      x, y,
      vx: Math.cos(a) * speed * 0.8,
      vy: Math.sin(a) * speed * 0.8,
      heading: a,
      speed,
      hz: rand(3, 4),
      phase: Math.random(),
      time: Math.random() * 10,
      age: 0,
      delay: i * 0.14 + Math.random() * 0.3,
      state: "fly",
      mode: "emerge",
      restLeft: 0, restOpen: 0, restGoal: 0, restSwap: 1, restMix: 0,
      glideLeft: 0, glideMix: 0,
      perch: null,
      tx: x + Math.cos(a) * reach,
      ty: y + Math.sin(a) * reach,
      em,
      flower: flower && !flower.dying ? flower : null,
      attractIn: rand(1.4, 2.6),
      slot: -1,
      hops: 0,
      orbit: Math.random() * TAU,
      done: false,
      wob: Math.random() * TAU,
      lift: 0.8,
      alt: 1,
      sparkT: rand(0.2, 0.6),
    };
    flies.push(f);
    if (flies.length > MAX) {
      const oldest = flies.find((x) => x.mode !== "exit" && x.mode !== "keep");
      if (oldest) exitNearest(oldest);
    }
  }

  function leaveEmergence(f: Fly) {
    const e = f.em;
    if (!e) return;
    opts.container.append(f.shadow, f.root);
    burst(f.x, f.y, 2, 6);
    f.em = null;
    e.count--;
    if (e.count <= 0) {
      e.wrap.remove();
      emerges.delete(e);
    }
  }

  /* ----- per-frame ----- */

  function update(f: Fly, dt: number) {
    if (f.delay > 0) {
      f.delay -= dt;
      return;
    }
    f.time += dt;
    f.age += dt;
    const W = vw(), H = vh();

    if (f.em) {
      const r = f.em.card.isConnected ? f.em.card.getBoundingClientRect() : null;
      const R = f.w * 0.7;
      if (!r || f.x < r.left - R || f.x > r.right + R || f.y < r.top - R || f.y > r.bottom + R) leaveEmergence(f);
    }

    if (f.flower && f.mode !== "keep" && f.mode !== "exit") {
      f.attractIn -= dt;
      if (f.attractIn <= 0 && !f.em && !f.flower.dying) f.mode = "attract";
    }

    if (f.state === "rest") {
      f.restLeft -= dt;
      const pp = f.perch ? f.perch.get() : null;
      if (pp) {
        f.x = pp[0];
        f.y = pp[1];
      }
      f.restSwap -= dt;
      if (f.restSwap <= 0) {
        f.restGoal = f.restGoal > 0.5 ? 0 : rand(0.6, 1);
        f.restSwap = rand(1.2, 2.6);
      }
      f.restOpen += (f.restGoal - f.restOpen) * Math.min(1, dt * 1.4);
      f.restMix += (1 - f.restMix) * Math.min(1, dt * 5);
      f.alt += (0 - f.alt) * Math.min(1, dt * 6);
      if (!pp) exitNearest(f);
      else if (f.restLeft <= 0) takeOff(f);
      return;
    }

    f.restMix += (0 - f.restMix) * Math.min(1, dt * 7);
    f.lift = Math.max(0, f.lift - dt);

    let tx = f.tx, ty = f.ty;
    let landing = false;
    if (f.mode === "attract" && f.flower) {
      f.orbit += dt * 1.4;
      const dx0 = f.flower.x - f.x, dy0 = f.flower.y - f.y;
      const d0 = Math.hypot(dx0, dy0);
      const rad = clamp(d0 * 0.35, f.flower.reach * 0.6, 110);
      tx = f.flower.x + Math.cos(f.orbit) * rad;
      ty = f.flower.y + Math.sin(f.orbit) * rad * 0.6;
    } else if (f.perch) {
      const pp = f.perch.get();
      if (pp) {
        tx = pp[0];
        ty = pp[1];
        landing = true;
      } else exitNearest(f);
    }

    const dx = tx - f.x, dy = ty - f.y;
    const dist = Math.hypot(dx, dy) || 1;
    const sp =
      f.mode === "exit"
        ? f.speed * 1.5
        : f.mode === "attract"
        ? f.speed * 1.2
        : landing
        ? f.speed * Math.min(1, 0.22 + dist / 120)
        : f.speed * Math.max(0.55, Math.min(1, 0.35 + dist / 80));
    const k = Math.min(1, dt * 2);
    f.vx += ((dx / dist) * sp - f.vx) * k;
    f.vy += ((dy / dist) * sp - f.vy) * k;
    const calm = landing ? Math.min(1, dist / 70) : f.mode === "emerge" ? 0.5 : 1;
    const j = (30 * Math.sin(3.6 * f.time + f.wob) + 12 * Math.sin(7.7 * f.time + f.wob * 2)) * calm;
    const sv = Math.hypot(f.vx, f.vy) || 1;
    f.x += (f.vx + (-f.vy / sv) * j) * dt;
    f.y += (f.vy + (f.vx / sv) * j) * dt;
    f.heading = angLerp(f.heading, Math.atan2(f.vy, f.vx), dt * 4.5);

    // Slow beats broken by long, lazy glides.
    if (f.glideLeft > 0) f.glideLeft -= dt;
    else if (!landing && f.lift <= 0 && dist > 90 && Math.random() < dt * 0.8) f.glideLeft = rand(0.35, 0.85);
    f.glideMix += ((f.glideLeft > 0 ? 1 : 0) - f.glideMix) * Math.min(1, dt * 6);
    if (!f.em) {
      f.sparkT -= dt;
      if (f.sparkT <= 0) {
        spark(f.x - f.vx * 0.12, f.y - f.vy * 0.12 + f.w * 0.15);
        f.sparkT = rand(0.35, 0.8);
      }
    }
    const hz = f.hz * (f.lift > 0 ? 1.3 : landing && dist < 50 ? 0.85 : 1);
    f.phase = (f.phase + dt * hz * (1 - f.glideMix * 0.9)) % 1;
    f.alt += (1 - f.alt) * Math.min(1, dt * 3);

    switch (f.mode) {
      case "emerge":
        if (dist < 26) {
          f.mode = "wander";
          wanderTarget(f, 140);
        }
        break;
      case "wander":
        if (dist < 26) wanderTarget(f);
        if (!f.flower && f.age > 25) exitNearest(f);
        break;
      case "attract": {
        const fl = f.flower!;
        if (Math.hypot(fl.x - f.x, fl.y - f.y) < fl.reach * 1.3) {
          const kept = fl.slots.filter(Boolean).length;
          const free = fl.slots.findIndex((s) => !s);
          if (kept < fl.maxKeep && free >= 0) {
            f.mode = "keep";
            f.slot = free;
            fl.slots[free] = f;
            f.perch = slotPerch(f);
          } else {
            // Drawn past the flower and out of view.
            f.mode = "exit";
            f.tx = fl.side > 0 ? W + 140 : -140;
            f.ty = fl.y - rand(80, 380);
          }
        }
        break;
      }
      case "keep":
        if (landing && dist < 4) {
          burst(f.x, f.y, 4, f.w * 0.6);
          f.state = "rest";
          f.restLeft = rand(4, 9);
          f.restOpen = 0.4;
          f.restGoal = 0;
          f.restSwap = rand(0.8, 1.6);
          f.vx = f.vy = 0;
        } else if (!landing && dist < 18) {
          f.hops--;
          if (f.hops <= 0 && f.flower) f.perch = slotPerch(f);
          else if (f.flower) {
            f.tx = f.flower.x + rand(-f.flower.reach * 1.6, f.flower.reach * 1.6);
            f.ty = f.flower.y + rand(-f.flower.reach * 1.6, f.flower.reach * 0.4);
          }
        }
        break;
      case "exit":
        if (f.x < -130 || f.x > W + 130 || f.y < -130 || f.y > H + 130) f.done = true;
        break;
    }
  }

  function flapAngle(p: number) {
    const u = p < 0.42 ? (p / 0.42) * 0.5 : 0.5 + ((p - 0.42) / 0.58) * 0.5;
    return 0.5 - 0.5 * Math.cos(TAU * u); // 0 = flat open, 1 = raised
  }

  function render(f: Fly) {
    if (f.delay > 0) {
      f.root.style.opacity = "0";
      f.shadow.style.opacity = "0";
      return;
    }
    const glideA = 14 + Math.sin(f.time * 9) * 2;
    const fore = lerp(lerp(8, 78, flapAngle(f.phase)), glideA, f.glideMix);
    const hind = lerp(lerp(8, 74, flapAngle((f.phase + 0.94) % 1)), glideA + 2, f.glideMix);
    const restA = lerp(84, 18, f.restOpen);
    const aF = lerp(fore, restA, f.restMix);
    const aH = lerp(hind, restA - 2, f.restMix);
    const sweep = (aF - 40) * 0.07;
    const P0 = "perspective(260px) ";
    f.fl.style.transform = `${P0}rotateY(${aF.toFixed(1)}deg) rotateZ(${(-sweep).toFixed(2)}deg)`;
    f.fr.style.transform = `${P0}rotateY(${(-aF).toFixed(1)}deg) rotateZ(${sweep.toFixed(2)}deg)`;
    f.hl.style.transform = `${P0}rotateY(${aH.toFixed(1)}deg)`;
    f.hr.style.transform = `${P0}rotateY(${(-aH).toFixed(1)}deg)`;

    const bob = f.state === "fly" ? -Math.sin(TAU * f.phase) * f.w * 0.06 * (1 - f.glideMix) : 0;
    const appear = Math.min(1, f.age / 0.2);
    const deg = (f.heading * 180) / Math.PI + 90;
    const hx = f.x - f.w / 2, hy = f.y + bob - (f.h * HINGE_Y_PCT) / 100;
    f.root.style.transform = `translate3d(${hx.toFixed(1)}px, ${hy.toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg)`;
    f.root.style.opacity = appear.toFixed(3);

    const open = Math.cos((aF * Math.PI) / 180) * 0.85 + 0.15;
    const ox = 4 + f.alt * 12, oy = 5 + f.alt * 20;
    const sw = f.w * 0.8, sh = f.w * 0.5;
    f.shadow.style.transform = `translate3d(${(f.x + ox - sw / 2).toFixed(1)}px, ${(f.y + oy - sh / 2).toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg) scaleX(${open.toFixed(3)})`;
    f.shadow.style.opacity = (appear * lerp(0.26, 0.12, f.alt)).toFixed(3);
  }

  function loop(now: number) {
    if (opts.isDestroyed()) return;
    const dt = last ? clamp((now - last) / 1000, 0, 0.05) : 0.016;
    last = now;
    clock += dt;

    if (pendingFlower && clock >= pendingFlower.at) {
      const side = pendingFlower.side;
      pendingFlower = null;
      createFlower(side);
    }
    if (flower && clock - flower.born > FLOWER_LIFE) retireFlower(flower);

    emerges.forEach(updateClip);
    for (let i = flies.length - 1; i >= 0; i--) {
      const f = flies[i];
      update(f, dt);
      if (f.done) {
        if (f.em) leaveEmergence(f);
        f.root.remove();
        f.shadow.remove();
        flies.splice(i, 1);
        continue;
      }
      render(f);
    }
    if (flies.length || flower || pendingFlower) opts.scheduleFrame(loop);
    else {
      running = false;
      last = 0;
    }
  }

  function start() {
    if (running) return;
    running = true;
    last = 0;
    opts.scheduleFrame(loop);
  }

  return {
    release(from, count = 10) {
      const wrap = document.createElement("div");
      wrap.className = "rbf-em";
      opts.container.appendChild(wrap);
      const radius = parseFloat(getComputedStyle(from).borderTopLeftRadius) || 0;
      const em: Emerge = { wrap, card: from, count: 0, radius };
      emerges.add(em);
      updateClip(em);
      for (let i = 0; i < count; i++) spawn(from, i, em);
      flies.forEach(render);

      // A flower opens on the far side and draws the swarm to it.
      const r = from.getBoundingClientRect();
      const side: -1 | 1 = r.left + r.width / 2 < vw() / 2 ? 1 : -1;
      if (flower) retireFlower(flower, true);
      pendingFlower = { at: clock + 1.8, side };
      start();
    },
    clear() {
      pendingFlower = null;
      if (flower) retireFlower(flower);
      flies.forEach((f) => f.mode !== "exit" && exitNearest(f));
    },
    warm() {
      const idle =
        (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback ??
        ((cb: () => void) => window.setTimeout(cb, 200));
      SPECIES.forEach((_, i) =>
        idle(() => {
          if (!opts.isDestroyed()) textures(i);
        })
      );
    },
  };
}
