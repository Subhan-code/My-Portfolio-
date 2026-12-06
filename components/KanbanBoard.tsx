"use client";

import React, { useEffect, useLayoutEffect, useRef } from "react";
import "./KanbanBoard.css";

type ColId = "todo" | "progress" | "review" | "done";
type Priority = "low" | "medium" | "high";
type Due = "none" | "today" | "tomorrow" | "next week";
type ThemeName = "fire" | "butterflies" | "garden";

interface Task {
  id: string;
  title: string;
  desc: string;
  priority: Priority;
  tags: string[];
  due: Due;
  comments: number;
  files: number;
  people: number;
  garden?: number;
}

interface BoardState {
  tasks: Record<string, Task>;
  order: Record<ColId, string[]>;
  completed: number;
}

interface ZoneEntry {
  el: HTMLDivElement;
  idx: number;
}

interface PendingPress {
  card: HTMLElement;
  sx: number;
  sy: number;
  type: string;
  timer: number;
}

interface DragState {
  id: string;
  src: ColId;
  srcIdx: number;
  card: HTMLElement;
  ghost: HTMLElement;
  zone: HTMLDivElement;
  w: number;
  h: number;
  offX: number;
  offY: number;
  swaySign: number;
  px: number;
  py: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  fx: number;
  fy: number;
  rot: number;
  rotV: number;
  scale: number;
  scaleV: number;
  blur: number;
  target: { col: ColId; idx: number };
  zones: Partial<Record<ColId, ZoneEntry>>;
  dropping: boolean;
  last: number;
}

interface EditingState {
  id: string | null;
  status: ColId;
  priority: Priority;
  due: Due;
  tags: string[];
}

export function KanbanBoard({ onNavigate }: { onNavigate?: (view: string) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.title;
    document.title = "Kanban | Syed Subhan";
    return () => {
      document.title = previous;
    };
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const ac = new AbortController();
    const { signal } = ac;
    const timers = new Set<number>();
    const rafs = new Set<number>();
    let destroyed = false;

    const scheduleTimeout = (fn: () => void, ms: number): number => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!destroyed) fn();
      }, ms);
      timers.add(id);
      return id;
    };

    const clearScheduledTimeout = (id: number) => {
      if (!id) return;
      window.clearTimeout(id);
      timers.delete(id);
    };

    const scheduleFrame = (fn: FrameRequestCallback): number => {
      const id = window.requestAnimationFrame((t) => {
        rafs.delete(id);
        if (!destroyed) fn(t);
      });
      rafs.add(id);
      return id;
    };

    const q = <T extends Element = HTMLElement>(sel: string): T => {
      const el = root.querySelector<T>(sel);
      if (!el) throw new Error(`Kanban element not found: ${sel}`);
      return el;
    };

    const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const COLS: { id: ColId; title: string }[] = [
      { id: "todo", title: "To Do" },
      { id: "progress", title: "In Progress" },
      { id: "review", title: "Review" },
      { id: "done", title: "Done" },
    ];
    const DUE: Due[] = ["none", "today", "tomorrow", "next week"];
    const PRIO: Record<Priority, string> = {
      low: "#525252",
      medium: "#a3a3a3",
      high: "#ff9600",
    };
    const AVATARS = ["#3a3a3a", "#5a5a5a", "#7a7a7a"];
    const EMPTY_H = 88;
    const STORE_KEY = "kanban.board.v2";

    const THEMES: ThemeName[] = ["fire", "butterflies", "garden"];
    const THEME_KEY = "kanban.theme";
    let theme: ThemeName = (() => {
      try {
        const v = localStorage.getItem(THEME_KEY) as ThemeName | null;
        return v && THEMES.includes(v) ? v : "fire";
      } catch {
        return "fire";
      }
    })();
    root.dataset.theme = theme;

    const SEED: BoardState = {
      tasks: {
        t1: {
          id: "t1",
          title: "Design new landing page",
          desc: "Create high-fidelity mockups for the new landing page including hero section and features.",
          priority: "high",
          tags: ["Design", "Marketing"],
          due: "tomorrow",
          comments: 3,
          files: 2,
          people: 2,
        },
        t2: {
          id: "t2",
          title: "Competitor analysis",
          desc: "Analyze top 5 competitors and identify gaps in the market.",
          priority: "medium",
          tags: ["Research"],
          due: "next week",
          comments: 1,
          files: 0,
          people: 1,
        },
        t3: {
          id: "t3",
          title: "Set up product analytics",
          desc: "Wire up event tracking for signup, onboarding and the first board created.",
          priority: "low",
          tags: ["Engineering"],
          due: "none",
          comments: 0,
          files: 1,
          people: 1,
        },
        t4: {
          id: "t4",
          title: "Write onboarding copy",
          desc: "Short, friendly copy for the three onboarding screens.",
          priority: "medium",
          tags: ["Content"],
          due: "today",
          comments: 2,
          files: 0,
          people: 2,
        },
      },
      order: { todo: ["t1", "t2"], progress: ["t3"], review: ["t4"], done: [] },
      completed: 0,
    };

    function load(): BoardState {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          const s = JSON.parse(raw) as Partial<BoardState>;
          if (
            s &&
            s.tasks &&
            s.order &&
            COLS.every((c) => Array.isArray(s.order![c.id]))
          ) {
            return {
              tasks: s.tasks,
              order: s.order as Record<ColId, string[]>,
              completed: s.completed || 0,
            };
          }
        }
      } catch {
        // ignore invalid stored state
      }
      return JSON.parse(JSON.stringify(SEED)) as BoardState;
    }

    const state: BoardState = load();
    state.completed = state.completed || 0;
    let query = "";

    function save() {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
      } catch {
        // ignore storage quota errors
      }
    }

    const statusOf = (id: string): ColId | undefined =>
      COLS.find((c) => state.order[c.id].includes(id))?.id;

    const esc = (s: string): string =>
      String(s).replace(
        /[&<>"']/g,
        (ch) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          }[ch] || ch)
      );

    const clamp = (v: number, a: number, b: number): number =>
      Math.max(a, Math.min(b, v));

    const I = {
      plus: '<svg class="i" viewBox="0 0 24 24"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
      clock: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
      msg: '<svg class="i" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
      clip: '<svg class="i" viewBox="0 0 24 24"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
      check: '<svg class="i" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>',
      x: '<svg class="i" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    };

    /* ---------------- Status pills ---------------- */
    const STATUS: Record<ColId, [string, string, string]> = {
      todo: [
        "pending",
        "Pending",
        '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><g class="bang"><path d="M12 9v4"/><path d="M12 17h.01"/></g>',
      ],
      progress: [
        "progress",
        "In progress",
        '<circle class="ring" cx="12" cy="12" r="9" stroke-dasharray="3.4 3.1"/>',
      ],
      review: [
        "review",
        "In review",
        '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><circle cx="13.5" cy="14.5" r="3.2"/><path d="m15.9 16.9 3 3"/>',
      ],
      done: [
        "success",
        "Success",
        '<circle cx="12" cy="12" r="9"/><path class="chk" d="m8.5 12.5 2.5 2.5 4.5-5"/>',
      ],
    };

    const statusPill = (col: ColId) => {
      const [k, label, icon] = STATUS[col];
      return `<span class="sp sp-${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}</span>`;
    };

    const FIRE_ICON =
      '<svg viewBox="50 -10 412 530" aria-hidden="true"><g class="fl-o"><path d="M121,186 C138,206 155,218 178,228 L200,420 L110,470 C70,430 58,385 60,340 C62,280 88,228 121,186 Z"/><path d="M440,229 C425,248 410,265 394,266 C388,266 385,262 382,258 L340,420 L400,470 C440,420 452,370 450,320 C449,285 446,255 440,229 Z"/><path d="M250,510 C150,510 78,440 80,352 C82,290 130,245 175,212 C185,150 236,100 238,52 C239,30 234,14 225,1 C300,28 362,110 382,205 C392,255 420,300 420,360 C420,445 345,510 250,510 Z"/></g><path class="fl-i" d="M283,241 C276,262 282,285 298,308 C308,322 312,340 312,360 C325,352 333,346 339,340 C362,370 375,395 372,425 C368,475 330,505 290,509 L250,509 C205,503 170,470 167,430 C165,405 168,385 172,368 C180,378 188,383 198,380 C200,335 220,290 243,262 C255,250 268,244 283,241 Z"/></svg>';
    const firePill = (label = "High priority") =>
      `<span class="sp sp-fire">${FIRE_ICON}${label}</span>`;

    /* ---------------- Rendering ---------------- */
    const boardEl = q<HTMLDivElement>("#board");
    const summaryEl = q<HTMLParagraphElement>("#summary");

    const matches = (t: Task) =>
      !query ||
      (t.title + " " + t.desc + " " + t.tags.join(" "))
        .toLowerCase()
        .includes(query);

    function cardHTML(t: Task, colId: ColId) {
      const dueLabel =
        t.due && t.due !== "none"
          ? t.due.replace(/\b\w/g, (m) => m.toUpperCase())
          : "";
      const soon = t.due === "today" || t.due === "tomorrow";
      return `<div class="card${matches(t) ? "" : " hidden"}" data-id="${t.id}" tabindex="0" role="button" aria-roledescription="draggable task" aria-label="${esc(t.title)}">
        <div class="tags">
          ${statusPill(colId)}
          ${t.priority === "high" ? firePill() : `<span class="tag prio ${t.priority}">${t.priority}</span>`}
          ${t.tags.map((g) => `<span class="tag">${esc(g)}</span>`).join("")}
        </div>
        <p class="card-title">${esc(t.title)}</p>
        ${t.desc ? `<p class="card-desc">${esc(t.desc)}</p>` : ""}
        <div class="card-foot">
          <div class="meta">
            ${dueLabel ? `<span class="${soon && colId !== "done" ? "due-soon" : ""}">${I.clock}${dueLabel}</span>` : ""}
            ${t.comments ? `<span>${I.msg}${t.comments}</span>` : ""}
            ${t.files ? `<span>${I.clip}${t.files}</span>` : ""}
          </div>
          <div class="avatars">${Array.from({ length: t.people || 0 }, (_, i) => `<i style="background:${AVATARS[i % AVATARS.length]}"></i>`).join("")}</div>
        </div>
      </div>`;
    }

    function render() {
      boardEl.innerHTML = COLS.map((c) => {
        const ids = state.order[c.id];
        const tasks = ids.map((id) => state.tasks[id]).filter(Boolean);
        const visible = tasks.filter(matches).length;
        return `<section class="col${c.id === "done" ? " done-col" : ""}" data-col="${c.id}">
          <header class="col-head">
            <div><h3>${c.title}</h3><span class="count">${ids.length}</span></div>
            ${c.id !== "done" ? `<button type="button" class="icon-btn" data-add="${c.id}" aria-label="Add task to ${c.title}">${I.plus}</button>` : ""}
          </header>
          <div class="list" data-list="${c.id}">
            ${tasks.map((t) => cardHTML(t, c.id)).join("")}
            ${visible === 0 ? `<div class="zone" style="height:${EMPTY_H}px"><span class="zone-label">${query && ids.length ? "No matching tasks" : "Drop a task here"}</span></div>` : ""}
          </div>
        </section>`;
      }).join("");
      const n = Object.keys(state.tasks).length;
      summaryEl.textContent = `${n} task${n === 1 ? "" : "s"} across ${COLS.length} columns. Drag to reorder.`;
      if (boardEl.isConnected) drawGardens(false);
    }

    const listEl = (col: ColId) => q<HTMLDivElement>(`[data-list="${col}"]`);
    const colEl = (col: ColId) => q<HTMLElement>(`[data-col="${col}"]`);
    const visibleCards = (col: ColId) =>
      [...listEl(col).children].filter(
        (el): el is HTMLElement =>
          el.classList.contains("card") && !el.classList.contains("hidden")
      );

    /* ---------------- Drop zones ---------------- */
    function makeZone(h: number): HTMLDivElement {
      const z = document.createElement("div");
      z.className = "zone";
      z.innerHTML = '<span class="zone-label">Drop a task here</span>';
      z.style.height = h + "px";
      if (h === 0) {
        z.style.marginBottom = "0px";
        z.style.opacity = "0";
      }
      return z;
    }

    function growZone(z: HTMLDivElement, h: number) {
      void z.offsetHeight;
      z.style.height = h + "px";
      z.style.marginBottom = "";
      z.style.opacity = "";
    }

    function retireZone(z: HTMLDivElement) {
      z.classList.add("retiring");
      z.style.height = "0px";
      z.style.marginBottom = "0px";
      z.style.opacity = "0";
      scheduleTimeout(() => z.remove(), 380);
    }

    /* ---------------- Drag physics ---------------- */
    let P: PendingPress | null = null;
    let D: DragState | null = null;

    function startDrag(x: number, y: number) {
      if (!P) return;
      const card = P.card;
      const id = card.dataset.id!;
      const src = statusOf(id)!;
      const rect = card.getBoundingClientRect();
      const srcIdx = visibleCards(src).indexOf(card);

      const ghost = card.cloneNode(true) as HTMLElement;
      ghost.classList.add("ghost");
      ghost.classList.remove("landed", "completed-flash");
      ghost.querySelector(".garden")?.remove();
      ghost.style.width = rect.width + "px";
      ghost.style.height = rect.height + "px";
      const offX = x - rect.left;
      const offY = y - rect.top;
      ghost.style.transformOrigin = `${offX}px ${offY}px`;
      root.appendChild(ghost);

      const zone = makeZone(rect.height);
      zone.classList.add("active");
      card.replaceWith(zone);

      const lever = (rect.height / 2 - offY) / (rect.height / 2);
      const swaySign =
        Math.sign(lever || 1) *
        Math.max(0.55, Math.min(1, Math.abs(lever) + 0.35));

      D = {
        id,
        src,
        srcIdx,
        card,
        ghost,
        zone,
        w: rect.width,
        h: rect.height,
        offX,
        offY,
        swaySign,
        px: x,
        py: y,
        x: rect.left,
        y: rect.top,
        prevX: rect.left,
        prevY: rect.top,
        vx: 0,
        vy: 0,
        fx: 0,
        fy: 0,
        rot: 0,
        rotV: REDUCED ? 0 : 0.9 * swaySign,
        scale: 1,
        scaleV: 0,
        blur: 0,
        target: { col: src, idx: srcIdx },
        zones: {},
        dropping: false,
        last: performance.now(),
      };
      D.zones[src] = { el: zone, idx: srcIdx };
      COLS.forEach((c) => {
        if (c.id === src) return;
        const z = listEl(c.id).querySelector<HTMLDivElement>(".zone");
        if (z && D) D.zones[c.id] = { el: z, idx: 0 };
      });
      updateZones();
      document.body.classList.add("kb-dragging");
      colEl(src).classList.add("hot");
      scheduleFrame(tick);
    }

    function computeTarget(): { col: ColId; idx: number } {
      if (!D) return { col: "todo", idx: 0 };
      const cx = D.px;
      const cy = D.y + D.h / 2;
      let best: ColId = "todo";
      let bestDist = Infinity;
      for (const c of COLS) {
        const r = colEl(c.id).getBoundingClientRect();
        const d = cx < r.left ? r.left - cx : cx > r.right ? cx - r.right : 0;
        if (d < bestDist) {
          bestDist = d;
          best = c.id;
        }
      }
      let acc = 0;
      let idx = 0;
      let i = 0;
      for (const el of [...listEl(best).children] as HTMLElement[]) {
        if (el.classList.contains("zone")) {
          acc +=
            el.offsetHeight +
            (parseFloat(getComputedStyle(el).marginBottom) || 0);
        } else if (
          el.classList.contains("card") &&
          !el.classList.contains("hidden")
        ) {
          const r = el.getBoundingClientRect();
          if (cy > r.top - acc + r.height / 2) idx = i + 1;
          i++;
        }
      }
      return { col: best, idx };
    }

    function updateZones() {
      if (!D) return;
      for (const c of COLS) {
        const list = listEl(c.id);
        const cards = visibleCards(c.id);
        const isTarget = D.target.col === c.id;
        const want = isTarget
          ? { idx: D.target.idx, h: D.h }
          : cards.length === 0
          ? { idx: 0, h: EMPTY_H }
          : null;
        const cur = D.zones[c.id];

        if (cur && want && (cur.idx === want.idx || cards.length === 0)) {
          cur.el.style.height = want.h + "px";
          cur.el.style.marginBottom = "";
          cur.el.style.opacity = "";
          cur.idx = want.idx;
        } else {
          if (cur) {
            retireZone(cur.el);
            delete D.zones[c.id];
          }
          if (want) {
            const z = makeZone(0);
            const before = cards[want.idx];
            if (before) list.insertBefore(z, before);
            else list.appendChild(z);
            growZone(z, want.h);
            D.zones[c.id] = { el: z, idx: want.idx };
          }
        }
        const z = D.zones[c.id];
        if (z) z.el.classList.toggle("active", isTarget);
        colEl(c.id).classList.toggle("hot", isTarget);
      }
    }

    function autoScroll() {
      if (!D) return;
      const edge = 56;
      const speed = 12;
      const r = boardEl.getBoundingClientRect();
      if (boardEl.scrollWidth > boardEl.clientWidth) {
        if (D.px < r.left + edge)
          boardEl.scrollLeft -= speed * (1 - (D.px - r.left) / edge);
        else if (D.px > r.right - edge)
          boardEl.scrollLeft += speed * (1 - (r.right - D.px) / edge);
      }
      if (D.py < edge) window.scrollBy(0, -speed);
      else if (D.py > window.innerHeight - edge) window.scrollBy(0, speed);
    }

    function tick(now: number) {
      if (!D || destroyed) return;
      const dt = clamp((now - D.last) / 16.667, 0.25, 2.5);
      D.last = now;

      let targetScale: number;
      if (!D.dropping) {
        D.x = D.px - D.offX;
        D.y = D.py - D.offY;
        autoScroll();
        const t = computeTarget();
        if (t.col !== D.target.col || t.idx !== D.target.idx) {
          D.target = t;
          updateZones();
        }
        targetScale = 1.035;
      } else {
        const zr = D.zones[D.target.col]!.el.getBoundingClientRect();
        const k = 0.2;
        const damp = 0.55;
        D.fx = (D.fx + (zr.left - D.x) * k * dt) * Math.pow(damp, dt);
        D.fy = (D.fy + (zr.top - D.y) * k * dt) * Math.pow(damp, dt);
        D.x += D.fx * dt;
        D.y += D.fy * dt;
        targetScale = 1;
        if (
          Math.abs(zr.left - D.x) < 0.5 &&
          Math.abs(zr.top - D.y) < 0.5 &&
          Math.abs(D.fx) + Math.abs(D.fy) < 0.3 &&
          Math.abs(D.rot) < 0.25 &&
          Math.abs(D.scale - 1) < 0.004
        ) {
          finishDrop();
          return;
        }
      }

      const rawVx = (D.x - D.prevX) / dt;
      D.vx += (rawVx - D.vx) * Math.min(1, 0.3 * dt);
      D.prevX = D.x;
      const rawVy = (D.y - D.prevY) / dt;
      D.vy += (rawVy - D.vy) * Math.min(1, 0.3 * dt);
      D.prevY = D.y;

      const targetRot =
        REDUCED || D.dropping ? 0 : clamp(D.vx * 0.32 * D.swaySign, -5, 5);
      D.rotV =
        (D.rotV + (targetRot - D.rot) * 0.26 * dt) *
        Math.pow(D.dropping ? 0.5 : 0.66, dt);
      D.rot += D.rotV * dt;

      const speed = Math.hypot(D.vx, D.vy);
      const targetBlur =
        REDUCED || D.dropping ? 0 : Math.min(1.1, Math.max(0, speed - 3) * 0.06);
      D.blur += (targetBlur - D.blur) * Math.min(1, 0.25 * dt);
      D.ghost.style.filter =
        D.blur > 0.05 ? `blur(${D.blur.toFixed(2)}px)` : "none";
      D.scaleV =
        (D.scaleV + (targetScale - D.scale) * 0.2 * dt) *
        Math.pow(D.dropping ? 0.55 : 0.7, dt);
      D.scale += D.scaleV * dt;

      D.ghost.style.transform = `translate3d(${D.x}px, ${D.y}px, 0) rotate(${D.rot.toFixed(3)}deg) scale(${D.scale.toFixed(4)})`;
      scheduleFrame(tick);
    }

    function drop(cancel: boolean) {
      if (!D || D.dropping) return;
      if (cancel) {
        D.target = { col: D.src, idx: D.srcIdx };
        updateZones();
      }
      D.dropping = true;
      D.fx = D.vx;
      D.fy = 0;
      D.ghost.classList.add("settling");
    }

    function finishDrop() {
      if (!D) return;
      const { id, src, target, ghost } = D;
      const ids = state.order[src];
      ids.splice(ids.indexOf(id), 1);
      const dest = state.order[target.col];
      const vis = visibleCards(target.col).map((el) => el.dataset.id!);
      if (target.idx < vis.length)
        dest.splice(dest.indexOf(vis[target.idx]), 0, id);
      else if (vis.length)
        dest.splice(dest.indexOf(vis[vis.length - 1]) + 1, 0, id);
      else dest.push(id);

      const completed = target.col === "done" && src !== "done";
      D = null;
      save();
      render();
      ghost.remove();
      document.body.classList.remove("kb-dragging");

      const el = boardEl.querySelector<HTMLElement>(`.card[data-id="${id}"]`);
      if (el) {
        el.classList.add(completed ? "completed-flash" : "landed");
        el.addEventListener(
          "animationend",
          () => el.classList.remove("landed", "completed-flash"),
          { once: true, signal }
        );
        if (completed) celebrateDone(el);
      }
      if (src !== target.col)
        announce(
          `Moved “${state.tasks[id].title}” to ${COLS.find((c) => c.id === target.col)!.title}.`
        );
    }

    boardEl.addEventListener(
      "pointerdown",
      (e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>(".card");
        if (!card || e.button !== 0 || D) return;
        P = {
          card,
          sx: e.clientX,
          sy: e.clientY,
          type: e.pointerType,
          timer: 0,
        };
        if (e.pointerType === "touch") {
          P.timer = scheduleTimeout(() => {
            if (!P) return;
            startDrag(P.sx, P.sy);
            navigator.vibrate?.(8);
          }, 220);
        }
      },
      { signal }
    );

    window.addEventListener(
      "pointermove",
      (e) => {
        if (D && !D.dropping) {
          D.px = e.clientX;
          D.py = e.clientY;
          return;
        }
        if (!P) return;
        const dist = Math.hypot(e.clientX - P.sx, e.clientY - P.sy);
        if (P.type === "touch") {
          if (dist > 8) {
            clearScheduledTimeout(P.timer);
            P = null;
          }
          return;
        }
        if (dist > 4) {
          startDrag(P.sx, P.sy);
          if (D) {
            D.px = e.clientX;
            D.py = e.clientY;
          }
        }
      },
      { signal }
    );

    window.addEventListener(
      "pointerup",
      () => {
        if (P) clearScheduledTimeout(P.timer);
        if (D) drop(false);
        else if (P) openModal(P.card.dataset.id || null);
        P = null;
      },
      { signal }
    );

    window.addEventListener(
      "pointercancel",
      () => {
        if (P) clearScheduledTimeout(P.timer);
        P = null;
        if (D) drop(true);
      },
      { signal }
    );

    document.addEventListener(
      "touchmove",
      (e) => {
        if (D && !D.dropping) e.preventDefault();
      },
      { passive: false, signal }
    );

    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && D) drop(true);
      },
      { signal }
    );

    boardEl.addEventListener(
      "keydown",
      (e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>(".card");
        if (card && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          openModal(card.dataset.id || null);
        }
      },
      { signal }
    );

    boardEl.addEventListener(
      "click",
      (e) => {
        const add = (e.target as HTMLElement).closest<HTMLElement>("[data-add]");
        if (add) openModal(null, add.dataset.add as ColId);
      },
      { signal }
    );

    /* ---------------- Fire card + counter ---------------- */
    const QUOTES = [
      "Small steps still move you forward.",
      "One down. Keep the fire going.",
      "Progress, not perfection.",
      "You showed up. That counts.",
      "Steady beats fast.",
      "Future you says thanks.",
      "That is how big things get built.",
      "Momentum looks good on you.",
      "Done is better than perfect.",
      "Keep going. You are on a roll.",
    ];

    const toast = q<HTMLDivElement>("#toast");
    toast.hidden = true;
    const flameEl = q<SVGSVGElement>("#kb-flame");
    const mascotEl = q<SVGSVGElement>("#kb-mascot");
    const iconEl = (): SVGSVGElement => (theme === "fire" ? flameEl : mascotEl);
    const toastTier = q<HTMLSpanElement>("#toastTier");
    const segsEl = q<HTMLDivElement>("#segs");
    const heatNote = q<HTMLSpanElement>("#heatNote");
    const quoteEl = q<HTMLDivElement>("#quote");
    const toastOdo = q<HTMLSpanElement>("#toastOdo");
    const statOdo = q<HTMLSpanElement>("#statOdo");
    const statEl = q<HTMLDivElement>("#kb-stat");
    const pops = [...toast.querySelectorAll<HTMLElement>(".pop")];

    const TIERS = [
      { at: 1, name: "spark", light: ["#ffe3f4", "#fff1c4", "#f2b39b", "#3a1710", "#e8402a"], tongues: [0, 0], body: ["#ff4fd8", "#ff5a36", "#ffe14d"], band: ["#ff3b2f", "#ff9a3c"], core: ["#ffd25e", "#fffbe3"] },
      { at: 3, name: "warm", light: ["#ffe0f1", "#ffefbf", "#f0ad94", "#3a1710", "#e63b26"], tongues: [0, 0.62], body: ["#ff4fd8", "#ff5233", "#ffd94a"], band: ["#ff362c", "#ff9236"], core: ["#ffcf55", "#fffbe3"] },
      { at: 5, name: "burning", light: ["#ffdcee", "#ffecb8", "#eea68c", "#3a1710", "#e2331f"], tongues: [0.8, 0.9], body: ["#ff45d0", "#ff4a2e", "#ffd84a"], band: ["#ff302a", "#ff8a30"], core: ["#ffca4d", "#fff8d6"] },
      { at: 8, name: "blazing", light: ["#ffd6f2", "#ffe7b3", "#ee9cc2", "#3d0f26", "#e0207a"], tongues: [1, 1], body: ["#ff2bd6", "#ff3a4a", "#ffd23f"], band: ["#ff2d55", "#ff8a3c"], core: ["#ffc94d", "#fff6d8"] },
      { at: 11, name: "blue hot", light: ["#eee4ff", "#ddf3ff", "#b6b0f0", "#1d1a4d", "#5a52e8"], tongues: [1, 1], body: ["#e08bff", "#6f6bff", "#a8ecff"], band: ["#5a4cf0", "#8aa6ff"], core: ["#b8d4ff", "#f2fbff"] },
      { at: 15, name: "hottest", light: ["#d6fff4", "#eafff9", "#93ddcb", "#073c35", "#0f9a8a"], tongues: [1, 1], body: ["#5ff7dc", "#18c1ad", "#b0ffe9"], band: ["#0ea595", "#4fdcc4"], core: ["#9ff3e2", "#f0fffb"] },
    ];
    const MAX_HEAT = 15;
    const tierFor = (n: number) => TIERS.reduce((k, t, i) => (n >= t.at ? i : k), 0);
    let tier = -1;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const rgb = (c: number[]) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;

    const mainD = (tx: number, ty: number) =>
      `M250,510 C150,510 78,440 80,352 C82,290 130,245 175,212 C185,150 236,100 238,52 C239,30 ${234 + tx * 0.5},14 ${225 + tx},${1 + ty} C${300 + tx * 0.4},28 362,110 382,205 C392,255 420,300 420,360 C420,445 345,510 250,510 Z`;
    const L_D =
      "M121,186 C138,206 155,218 178,228 L200,420 L110,470 C70,430 58,385 60,340 C62,280 88,228 121,186 Z";
    const R_D =
      "M440,229 C425,248 410,265 394,266 C388,266 385,262 382,258 L340,420 L400,470 C440,420 452,370 450,320 C449,285 446,255 440,229 Z";
    const L_BASE = [168, 420];
    const R_BASE = [370, 420];
    const CORE_BASE = [270, 505];
    const groups = ["#fEdge", "#fBody", "#fBand"].map((id) => q<SVGGElement>(id));
    const pL = groups.map((g) => g.querySelector(".pL")!);
    const pR = groups.map((g) => g.querySelector(".pR")!);
    const pM = groups.map((g) => g.querySelector(".pM")!);
    pL.forEach((p) => p.setAttribute("d", L_D));
    pR.forEach((p) => p.setAttribute("d", R_D));
    const fFlame = q<SVGGElement>("#fFlame");
    const fCore = q<SVGGElement>("#fCore");
    const fShine = q<SVGPathElement>("#fShine");
    const fEmbers = q<SVGGElement>("#fEmbers");
    const stops = (id: string) => [...root.querySelectorAll<SVGStopElement>(`${id} stop`)];
    const STOPS = {
      body: stops("#gBody"),
      band: stops("#gBand"),
      core: stops("#gCore"),
    };

    interface FlamePalette {
      body: number[][];
      band: number[][];
      core: number[][];
    }

    const F: {
      col: FlamePalette | null;
      tgt: FlamePalette | null;
      tong: number[];
      vel: number[];
      tgtTong: number[];
      heat: number;
      growAt: number;
      core: number;
      coreVel: number;
      flare: number;
    } = {
      col: null,
      tgt: null,
      tong: [0, 0],
      vel: [0, 0],
      tgtTong: [0, 0],
      heat: 0,
      growAt: 0,
      core: 1,
      coreVel: 0,
      flare: 0,
    };

    const palette = (T: (typeof TIERS)[number]): FlamePalette => ({
      body: T.body.map(hex),
      band: T.band.map(hex),
      core: T.core.map(hex),
    });

    function paint(c: FlamePalette) {
      (["body", "band", "core"] as const).forEach((k) =>
        STOPS[k].forEach((st, i) => st.setAttribute("stop-color", rgb(c[k][i])))
      );
    }

    const UI: Record<
      ThemeName,
      {
        max: string;
        quotes: string[];
        stages: { name: string; light: string[]; seg: string[]; stat: string[] }[];
      }
    > = {
      fire: {
        max: "max heat",
        quotes: QUOTES,
        stages: TIERS.map((T) => ({
          name: T.name,
          light: T.light,
          seg: [T.band[0], T.body[2]],
          stat: [T.body[1], T.core[0]],
        })),
      },
      butterflies: {
        max: "in full flight",
        quotes: [
          "Every task is a small metamorphosis.",
          "You are becoming something.",
          "Soft progress is still progress.",
          "Out of the cocoon, into the day.",
          "Light work, light wings.",
          "Growth takes the time it takes.",
          "One more step towards flight.",
          "Let it go. Watch it fly.",
        ],
        stages: [
          { name: "egg", light: ["#f4f8e4", "#fff3da", "#cddcaa", "#2e3a12", "#5f8f22"], seg: ["#b5e27a", "#ffd9a6"], stat: ["#ffd9a6", "#8fcf4f"] },
          { name: "caterpillar", light: ["#e8f8dc", "#fff6cc", "#b8d999", "#24400f", "#4f9a22"], seg: ["#8fd655", "#d8f59a"], stat: ["#7cc93f", "#fff3a8"] },
          { name: "cocoon", light: ["#e3fbef", "#f3efff", "#a6dcc2", "#123d2c", "#22966c"], seg: ["#3fbf92", "#c4f7df"], stat: ["#3fbf92", "#ffd76a"] },
          { name: "butterfly", light: ["#ffe6f2", "#fff0d9", "#f1b2c9", "#3d1426", "#df3d78"], seg: ["#ff4f86", "#ffd8a8"], stat: ["#ff6b98", "#ffd8a8"] },
          { name: "morpho", light: ["#e7e8ff", "#dff3ff", "#aeb4f2", "#1b1d52", "#4b52e0"], seg: ["#4b52e8", "#9fe0ff"], stat: ["#6a70f0", "#bfe9ff"] },
          { name: "luna", light: ["#dcfff3", "#f1fff9", "#95dcc6", "#083c33", "#0e927a"], seg: ["#22bf98", "#c6fde9"], stat: ["#2fc9a2", "#e6fff6"] },
        ],
      },
      garden: {
        max: "in full bloom",
        quotes: [
          "Roots first, blooms later.",
          "Something good is growing.",
          "Water what you want to grow.",
          "Slow growth is real growth.",
          "Look at you, blooming.",
          "Another seed in the ground.",
          "Tend it a little every day.",
          "Patience grows the best things.",
        ],
        stages: [
          { name: "seed", light: ["#f7efe4", "#fff6e8", "#dcc4a3", "#3a2814", "#9a6a34"], seg: ["#a0703a", "#e8c48e"], stat: ["#c48a4a", "#7d92ff"] },
          { name: "sprout", light: ["#ebefff", "#f6fbe9", "#bfc8f4", "#1b2157", "#3d5cff"], seg: ["#3d5cff", "#9fb0ff"], stat: ["#7d92ff", "#3d5cff"] },
          { name: "seedling", light: ["#e6ebff", "#eefbf0", "#b4bff2", "#171d55", "#3550f0"], seg: ["#2f4ae8", "#8fe0b0"], stat: ["#6d84ff", "#3d5cff"] },
          { name: "bud", light: ["#ffe8e6", "#eef1ff", "#f2b6ae", "#45130d", "#e2402c"], seg: ["#e8402a", "#ff9e86"], stat: ["#ff7a5c", "#3d5cff"] },
          { name: "bloom", light: ["#ffe2e0", "#fff2e6", "#f1a9a0", "#46110b", "#dc3422"], seg: ["#e02f22", "#ffc0a0"], stat: ["#ef3b2d", "#ffd8c4"] },
          { name: "full bloom", light: ["#ffe3ef", "#efe9ff", "#e8a9c8", "#3e1235", "#c8337f"], seg: ["#d7336e", "#c9b6ff"], stat: ["#e8407a", "#ffd8c4"] },
        ],
      },
    };

    const STAT_ICONS: Record<ThemeName, string> = {
      fire: FIRE_ICON,
      butterflies:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><g class="bw"><path class="fl-o" d="M11.4 11.6C9.6 7 5.6 4.4 3.6 5.6c-1.9 1.2-.2 5.6 7.8 6.6Z"/><path class="fl-i" d="M11.4 12.6c-3.6.4-6 2.6-5 4.3 1 1.6 3.7.1 5-3.6Z"/></g><g class="bw" style="animation-direction:normal"><path class="fl-o" d="M12.6 11.6C14.4 7 18.4 4.4 20.4 5.6c1.9 1.2.2 5.6-7.8 6.6Z"/><path class="fl-i" d="M12.6 12.6c3.6.4 6 2.6 5 4.3-1 1.6-3.7.1-5-3.6Z"/></g><rect x="11.3" y="8.5" width="1.4" height="9" rx=".7" fill="#fff"/></svg>',
      garden:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="stem" d="M11.3 13h1.4v9h-1.4zM12 19c1.5-2.6 4-3.4 6-3-1 2.4-3.4 3.6-6 3Z"/><g class="bloom"><circle class="fl-o" cx="12" cy="4.6" r="2.9"/><circle class="fl-o" cx="15.7" cy="7.3" r="2.9"/><circle class="fl-o" cx="14.3" cy="11.6" r="2.9"/><circle class="fl-o" cx="9.7" cy="11.6" r="2.9"/><circle class="fl-o" cx="8.3" cy="7.3" r="2.9"/><circle class="fl-i" cx="12" cy="8.4" r="2"/></g></svg>',
    };
    let statThemeShown: ThemeName | null = null;

    function rng(seed: number) {
      let s = (seed >>> 0) || 1;
      return () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
      };
    }

    function f1(n: number) {
      return n.toFixed(1);
    }

    function spiral(r: number, turns: number) {
      let d = "";
      const steps = Math.round(turns * 14);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * turns * Math.PI * 2;
        const rr = r * t;
        d += `${i ? "L" : "M"}${f1(Math.cos(a) * rr)},${f1(Math.sin(a) * rr)}`;
      }
      return d;
    }

    const M: {
      k: number;
      theme: ThemeName | null;
      introAt: number;
      flare: number;
      refs: Record<string, Element>;
      embers: Element[];
    } = { k: -1, theme: null, introAt: -1e9, flare: 0, refs: {}, embers: [] };

    const MINK = "#0d0a10";
    const mf1 = (n: number) => n.toFixed(1);
    const tf = (px: number, py: number, ops: string) =>
      `translate(${px} ${py}) ${ops} translate(${-px} ${-py})`;
    const eob = (x: number) => {
      x = Math.min(1, Math.max(0, x));
      const c = 1.6;
      return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
    };
    const prog = (t: number, delay = 0, dur = 620) =>
      eob((t - M.introAt - delay) / dur);
    const grad = (id: string, a: string, b: string, x2 = 0, y2 = 1) =>
      `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    const sticker = (d: string, fill: string, w = 26) =>
      `<path d="${d}" fill="${MINK}" stroke="${MINK}" stroke-width="${w}" stroke-linejoin="round"/><path d="${d}" fill="${fill}"/>`;
    const circ = (cx: number, cy: number, r: number) =>
      `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0Z`;
    const LEAF_D = "M80,470 C160,385 352,385 432,470 C352,525 160,525 80,470Z";

    function mascotIntro(delay: number) {
      M.introAt = performance.now() + delay;
    }
    function mascotFlare(s: number) {
      M.flare = Math.max(M.flare, s);
    }

    const WING: Record<number, { up: string[]; lo: string[]; band: string; body: string }> = {
      3: { up: ["#ffc2da", "#ff4f86"], lo: ["#ffe1b8", "#ff8a4c"], band: "#fff3f8", body: "#3d1730" },
      4: { up: ["#cfd2ff", "#4b52e8"], lo: ["#cdefff", "#3f97f0"], band: "#f1f2ff", body: "#1d1f55" },
      5: { up: ["#d0fdec", "#22bf98"], lo: ["#ecfff7", "#5fdcbc"], band: "#f2fffb", body: "#0b3d34" },
    };
    const UP_D = "M246,250 C200,150 110,96 66,138 C26,182 66,282 150,302 C190,312 230,302 246,290Z";
    const LO_D = "M246,300 C200,300 130,330 124,392 C118,442 170,468 210,432 C236,406 246,360 246,320Z";
    const LO_TAIL_D =
      "M246,300 C200,300 130,330 124,392 C120,430 140,452 150,470 C158,500 170,520 186,512 C196,500 186,470 200,446 C232,410 246,360 246,320Z";

    function buildButterflyStage(k: number) {
      let h = "<defs>";
      if (k === 0) {
        h += grad("mgLeaf", "#c2ea86", "#5aa02c") + grad("mgEgg", "#fffbf2", "#ffcf94");
        h += `</defs><g id="mLeaf">${sticker(LEAF_D, "url(#mgLeaf)")}<path d="M104,470 L410,470" stroke="#4a8a22" stroke-width="8" stroke-linecap="round"/></g>
          <g id="mEgg">${sticker("M256,170 C330,170 346,300 346,360 C346,420 305,456 256,456 C207,456 166,420 166,360 C166,300 182,170 256,170Z", "url(#mgEgg)")}
            <circle cx="290" cy="300" r="13" fill="#ffc58a" opacity=".7"/><circle cx="230" cy="390" r="10" fill="#ffc58a" opacity=".6"/><circle cx="300" cy="400" r="7" fill="#ffc58a" opacity=".6"/>
            <path d="M210,250 C198,290 198,320 204,348" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="16" stroke-linecap="round"/></g>`;
        return h;
      }
      if (k === 1) {
        h += grad("mgLeaf", "#c2ea86", "#5aa02c") + grad("mgCat", "#d6f79e", "#5fb52f") + grad("mgHead", "#c8f08a", "#4f9a22");
        h += `</defs><g id="mLeaf">${sticker(LEAF_D, "url(#mgLeaf)")}<path d="M104,470 L410,470" stroke="#4a8a22" stroke-width="8" stroke-linecap="round"/></g>`;
        const xs = [130, 186, 242, 298, 352];
        xs.forEach((x, i) => {
          h += `<g id="mSeg${i}">${sticker(circ(x, 412, 46), "url(#mgCat)")}<circle cx="${x}" cy="392" r="10" fill="#fff3a8"/><circle cx="${x - 14}" cy="458" r="7" fill="${MINK}"/><circle cx="${x + 14}" cy="458" r="7" fill="${MINK}"/></g>`;
        });
        h += `<g id="mHead">${sticker(circ(412, 372, 60), "url(#mgHead)")}
            <path d="M392,318 C384,282 372,262 352,250 M432,318 C440,280 452,262 472,254" fill="none" stroke="${MINK}" stroke-width="9" stroke-linecap="round"/>
            <circle cx="352" cy="250" r="12" fill="#ff8ab0" stroke="${MINK}" stroke-width="7"/><circle cx="472" cy="254" r="12" fill="#ff8ab0" stroke="${MINK}" stroke-width="7"/>
            <circle cx="396" cy="362" r="15" fill="#fff"/><circle cx="436" cy="362" r="15" fill="#fff"/>
            <circle id="mEyeL" cx="399" cy="364" r="8" fill="${MINK}"/><circle id="mEyeR" cx="439" cy="364" r="8" fill="${MINK}"/>
            <circle cx="384" cy="392" r="9" fill="#ff9bb8" opacity=".75"/><circle cx="448" cy="392" r="9" fill="#ff9bb8" opacity=".75"/>
            <path d="M404,398 Q416,410 428,398" fill="none" stroke="${MINK}" stroke-width="6" stroke-linecap="round"/></g>`;
        return h;
      }
      if (k === 2) {
        h += grad("mgPod", "#d2fae6", "#34b487") + grad("mgTwig", "#b48a5e", "#7a5634");
        h += `</defs><g id="mTwig">${sticker("M100,74 C190,58 320,58 412,80 C420,90 410,100 400,98 C320,82 190,82 104,96 C92,96 90,80 100,74Z", "url(#mgTwig)", 22)}
            <path d="M330,66 C350,30 392,22 416,36 C400,62 368,72 330,66Z" fill="#7cc93f" stroke="${MINK}" stroke-width="10" stroke-linejoin="round"/></g>
          <g id="mPod"><path d="M256,88 L256,128" stroke="${MINK}" stroke-width="8"/>
            ${sticker("M256,122 C302,132 332,204 336,282 C340,372 300,442 256,472 C212,442 172,372 176,282 C180,204 210,132 256,122Z", "url(#mgPod)")}
            <path d="M196,250 Q256,272 316,250 M186,330 Q256,354 326,330 M200,404 Q256,424 312,404" fill="none" stroke="#1f8f68" stroke-width="8" stroke-linecap="round" opacity=".55"/>
            <circle cx="226" cy="196" r="9" fill="#ffd76a" stroke="${MINK}" stroke-width="5"/><circle cx="256" cy="190" r="9" fill="#ffd76a" stroke="${MINK}" stroke-width="5"/><circle cx="286" cy="196" r="9" fill="#ffd76a" stroke="${MINK}" stroke-width="5"/>
            <path id="mShimmer" d="M212,200 C200,260 200,340 222,420" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" opacity=".7"/></g>`;
        return h;
      }
      const W = WING[k];
      const lo = k === 5 ? LO_TAIL_D : LO_D;
      h += grad("mgUp", W.up[0], W.up[1], 1, 1) + grad("mgLo", W.lo[0], W.lo[1], 1, 1);
      const wingSide = `
        <g class="mUp">${sticker(UP_D, "url(#mgUp)")}<path d="${UP_D}" fill="${W.band}" opacity=".55" transform="${tf(246, 280, "scale(.62)")}"/>
          <circle cx="104" cy="160" r="17" fill="#fff" opacity=".9"/><circle cx="146" cy="250" r="10" fill="#fff" opacity=".85"/></g>
        <g class="mLo">${sticker(lo, "url(#mgLo)")}<path d="${lo}" fill="${W.band}" opacity=".5" transform="${tf(246, 330, "scale(.6)")}"/>
          <circle cx="168" cy="404" r="12" fill="#fff" opacity=".85"/></g>`;
      h += `</defs><g id="mFly">
          <g id="mWL">${wingSide}</g>
          <g id="mWR"><g transform="translate(512 0) scale(-1 1)">${wingSide}</g></g>
          <g id="mBody">${sticker("M256,200 C272,200 277,232 277,300 C277,380 268,430 256,442 C244,430 235,380 235,300 C235,232 240,200 256,200Z", W.body, 20)}
            ${sticker(circ(256, 184, 26), W.body, 18)}
            <g id="mAnt"><path d="M246,164 C236,130 222,108 202,96 M266,164 C276,130 290,108 310,96" fill="none" stroke="${MINK}" stroke-width="8" stroke-linecap="round"/>
            <circle cx="202" cy="96" r="11" fill="${W.up[1]}" stroke="${MINK}" stroke-width="6"/><circle cx="310" cy="96" r="11" fill="${W.up[1]}" stroke="${MINK}" stroke-width="6"/></g>
            <path d="M248,230 C244,270 244,320 248,360" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="7" stroke-linecap="round"/></g>
        </g>`;
      return h;
    }

    const STEM_TOP = [0, 340, 268, 212, 182, 160];
    function roseBlob(r: number, seed: number) {
      const rand = rng(seed);
      const n = 9;
      const pts: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = r * (0.84 + rand() * 0.3);
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      let d = `M${mf1(pts[0][0])},${mf1(pts[0][1])}`;
      for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n];
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        const p3 = pts[(i + 2) % n];
        d += ` C${mf1(p1[0] + (p2[0] - p0[0]) / 6)},${mf1(p1[1] + (p2[1] - p0[1]) / 6)} ${mf1(p2[0] - (p3[0] - p1[0]) / 6)},${mf1(p2[1] - (p3[1] - p1[1]) / 6)} ${mf1(p2[0])},${mf1(p2[1])}`;
      }
      return d + "Z";
    }
    const LEAF_G = "M0,0 C26,-40 88,-46 124,0 C88,46 26,40 0,0Z";
    function rose(id: string, x: number, y: number, r: number, seed: number) {
      return `<g id="${id}" transform="translate(${x} ${y})"><g class="mRoseIn">${sticker(roseBlob(r, seed), "url(#mgRose)", 22)}
        <path d="${roseBlob(r * 0.62, seed + 7)}" fill="#ff8a6e" opacity=".55"/>
        <path d="${spiral(r * 0.6, 2.3)}" fill="none" stroke="#ffe3d3" stroke-width="${Math.max(5, r * 0.11).toFixed(1)}" stroke-linecap="round"/>
        <path d="M${mf1(-r * 0.55)},${mf1(-r * 0.45)} q${mf1(r * 0.2)},${mf1(-r * 0.22)} ${mf1(r * 0.42)},${mf1(-r * 0.12)}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="${Math.max(4, r * 0.08).toFixed(1)}" stroke-linecap="round"/></g></g>`;
    }

    function buildGardenStage(k: number) {
      const h =
        "<defs>" +
        grad("mgSoil", "#b07c45", "#6b4423") +
        grad("mgLeafB", "#93a6ff", "#3d5cff", 1, 0) +
        grad("mgRose", "#ff8f70", "#df2f22") +
        grad("mgSeed", "#e2ae6c", "#8a5a2b") +
        "</defs>";
      const soil = `<g id="mSoil">${sticker("M110,502 C140,436 372,436 402,502Z", "url(#mgSoil)", 22)}<circle cx="190" cy="482" r="6" fill="#4f3018"/><circle cx="320" cy="476" r="5" fill="#4f3018"/><circle cx="260" cy="490" r="4" fill="#4f3018"/></g>`;
      if (k === 0) {
        return (
          h +
          soil +
          `<g id="mSeed"><g transform="translate(256 470) scale(1.45) translate(-256 -516)">${sticker("M256,380 C292,392 304,436 292,466 C282,488 230,488 220,466 C208,436 220,392 256,380Z", "url(#mgSeed)")}
            <path d="M256,394 C248,420 248,446 256,470" fill="none" stroke="#6b4423" stroke-width="7" stroke-linecap="round" opacity=".6"/>
            <path d="M236,410 C230,428 230,442 234,452" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="9" stroke-linecap="round"/>
            <g id="mPeek"><path d="M256,382 C252,350 262,330 282,322 C284,344 274,362 256,382Z" fill="#7d92ff" stroke="${MINK}" stroke-width="9" stroke-linejoin="round"/></g></g></g>`
        );
      }
      const top = STEM_TOP[k];
      const stemD = `M256,470 C246,${470 - (470 - top) * 0.35} 268,${470 - (470 - top) * 0.7} 256,${top}`;
      let plant = `<path d="${stemD}" fill="none" stroke="${MINK}" stroke-width="34" stroke-linecap="round"/><path d="${stemD}" fill="none" stroke="#3d5cff" stroke-width="16" stroke-linecap="round"/>`;
      const LEAVES: Record<number, [number, number, number][]> = {
        1: [[0.96, -1, 0.55], [0.96, 1, 0.55]],
        2: [[0.55, -1, 0.85], [0.62, 1, 0.8], [0.97, -1, 0.5], [0.97, 1, 0.5]],
        3: [[0.3, -1, 0.95], [0.38, 1, 0.9], [0.66, -1, 0.75], [0.72, 1, 0.7]],
        4: [[0.28, -1, 1], [0.36, 1, 0.95], [0.62, -1, 0.8], [0.68, 1, 0.75]],
        5: [[0.26, -1, 1.05], [0.34, 1, 1], [0.58, -1, 0.85], [0.64, 1, 0.8]],
      };
      LEAVES[k].forEach(([f, side, sz], i) => {
        const y = 470 - (470 - top) * f;
        const x = 256 + (side < 0 ? -4 : 4);
        plant += `<g class="mLeafG" data-side="${side}" data-x="${x}" data-y="${y}" data-i="${i}" transform="translate(${x} ${y})"><g class="mLeafIn" transform="scale(${side * sz} ${sz}) rotate(-28)">${sticker(LEAF_G, "url(#mgLeafB)", 18)}<path d="M8,0 L104,0" stroke="${MINK}" stroke-width="7" stroke-linecap="round"/></g></g>`;
      });
      if (k === 3) {
        plant += `<g id="mBud" transform="translate(256 ${top})"><g class="mBudIn">${sticker("M0,-78 C32,-48 40,-14 32,8 C22,30 -22,30 -32,8 C-40,-14 -32,-48 0,-78Z", "url(#mgRose)", 22)}
          <path d="M-30,10 L-44,-14 L-12,-4Z M30,10 L44,-14 L12,-4Z" fill="#3d5cff" stroke="${MINK}" stroke-width="9" stroke-linejoin="round"/>
          <path d="M-12,-46 C-20,-28 -20,-12 -16,0" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="9" stroke-linecap="round"/></g></g>`;
      }
      if (k === 4) plant += rose("mRose", 256, top - 30, 74, 11);
      if (k === 5) {
        const b1 = `M256,${top + 150} C230,${top + 120} 200,${top + 110} 176,${top + 70}`;
        const b2 = `M256,${top + 170} C284,${top + 140} 312,${top + 132} 338,${top + 96}`;
        plant =
          `<path d="${b1}" fill="none" stroke="${MINK}" stroke-width="28" stroke-linecap="round"/><path d="${b1}" fill="none" stroke="#3d5cff" stroke-width="12" stroke-linecap="round"/>
          <path d="${b2}" fill="none" stroke="${MINK}" stroke-width="28" stroke-linecap="round"/><path d="${b2}" fill="none" stroke="#3d5cff" stroke-width="12" stroke-linecap="round"/>` +
          plant;
        plant +=
          rose("mRoseL", 176, top + 66, 42, 23) +
          rose("mRoseR", 338, top + 92, 38, 31) +
          rose("mRose", 256, top - 34, 84, 11);
      }
      return h + `<g id="mPlant">${plant}</g>` + soil;
    }

    function buildMascot(name: ThemeName, k: number) {
      M.k = k;
      M.theme = name;
      M.refs = {};
      let html = "";
      if (name === "butterflies") html = buildButterflyStage(k);
      else html = buildGardenStage(k);
      const nEmb = [0, 1, 2, 3, 4, 5][k];
      html += `<g id="mEmb">${'<circle r="0"/>'.repeat(nEmb)}</g>`;
      mascotEl.innerHTML = html;
      mascotEl.querySelectorAll('[id^="m"]').forEach((el) => {
        M.refs[el.id] = el;
      });
      M.embers = [...M.refs.mEmb.children];
      if (REDUCED) drawMascot(0);
    }

    let mLastT = 0;
    function drawMascot(t: number) {
      if (!M.theme) return;
      const R = M.refs;
      const k = M.k;
      const h = F.heat;
      const live = !REDUCED;
      const dtm = Math.min(0.05, mLastT ? Math.max(0, (t - mLastT) / 1000) : 0.016);
      mLastT = t;
      const sp = lerp(0.85, 1.5, h);
      const amp = live ? lerp(0.7, 1.2, h) : 0;
      M.flare *= Math.pow(0.05, dtm);
      const fl = M.flare;
      const Pfn = live ? (d: number, dur?: number) => prog(t, d, dur) : () => 1;

      if (M.theme === "butterflies") {
        if (k === 0) {
          const burst =
            Math.pow(Math.max(0, Math.sin(t * 0.0021 * sp)), 10) *
            Math.sin(t * 0.045) *
            9 *
            amp;
          const r =
            Math.sin(t * 0.0035 * sp) * 3 * amp +
            burst +
            fl * Math.sin(t * 0.05) * 10;
          const p = Pfn(0);
          R.mEgg.setAttribute(
            "transform",
            tf(256, 456, `rotate(${r.toFixed(2)}) scale(${(p * (1 + fl * 0.06)).toFixed(3)})`)
          );
          R.mLeaf.setAttribute(
            "transform",
            tf(256, 470, `scale(${Pfn(0, 420).toFixed(3)} 1)`)
          );
        } else if (k === 1) {
          const lp = Pfn(0, 420);
          R.mLeaf.setAttribute("transform", tf(256, 470, `scale(${lp.toFixed(3)} 1)`));
          for (let i = 0; i < 5; i++) {
            const lift =
              Math.max(0, Math.sin(t * 0.0062 * sp - i * 0.85)) * 26 * amp +
              fl * 18 * Math.max(0, Math.sin(t * 0.03 - i));
            const p = Pfn(120 + i * 70, 460);
            R["mSeg" + i].setAttribute(
              "transform",
              tf(130 + i * 56, 458, `translate(0 ${(-lift).toFixed(1)}) scale(${p.toFixed(3)})`)
            );
          }
          const hl = Math.max(0, Math.sin(t * 0.0062 * sp - 5 * 0.85)) * 22 * amp;
          const tilt = Math.sin(t * 0.0031 * sp) * 6 * amp;
          R.mHead.setAttribute(
            "transform",
            tf(412, 430, `translate(0 ${(-hl).toFixed(1)}) rotate(${tilt.toFixed(2)}) scale(${Pfn(500, 520).toFixed(3)})`)
          );
          const look = Math.sin(t * 0.0013) * 3;
          R.mEyeL.setAttribute("cx", (399 + look).toFixed(1));
          R.mEyeR.setAttribute("cx", (439 + look).toFixed(1));
        } else if (k === 2) {
          const tw =
            Math.pow(Math.max(0, Math.sin(t * 0.0017 * sp)), 14) *
            Math.sin(t * 0.06) *
            5 *
            amp;
          const r =
            Math.sin(t * 0.0024 * sp) * 6 * amp +
            tw +
            fl * Math.sin(t * 0.04) * 8;
          R.mPod.setAttribute(
            "transform",
            tf(256, 88, `rotate(${r.toFixed(2)}) scale(1 ${Pfn(120).toFixed(3)})`)
          );
          R.mTwig.setAttribute(
            "transform",
            tf(256, 80, `scale(${Pfn(0, 400).toFixed(3)} 1)`)
          );
          const sh = (t * 0.0005 * sp) % 1;
          R.mShimmer.setAttribute(
            "opacity",
            (live ? Math.max(0, Math.sin(sh * Math.PI)) * 0.8 : 0.6).toFixed(2)
          );
          R.mShimmer.setAttribute("transform", `translate(${(sh * 70).toFixed(1)} 0)`);
        } else {
          const beat = t * 0.011 * sp * (1 + fl * 0.8);
          const openW = live
            ? 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.cos(beat), 0.7)
            : 1;
          const unfold = Pfn(150, 700);
          const f = openW * unfold;
          const fLo = live
            ? 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.cos(beat - 0.35), 0.7) * unfold
            : 1;
          const setW = (g: Element, s1: number, s2: number) => {
            g.querySelectorAll(".mUp").forEach((u) =>
              u.setAttribute("transform", tf(256, 0, `scale(${Math.max(0.02, s1).toFixed(3)} 1)`))
            );
            g.querySelectorAll(".mLo").forEach((u) =>
              u.setAttribute("transform", tf(256, 0, `scale(${Math.max(0.02, s2).toFixed(3)} 1)`))
            );
          };
          setW(R.mWL, f, fLo);
          setW(R.mWR, f, fLo);
          const bob = Math.sin(t * 0.004 * sp) * 12 * amp - fl * 20;
          const lean = Math.sin(t * 0.0019 * sp) * 4 * amp;
          R.mFly.setAttribute(
            "transform",
            `translate(0 ${bob.toFixed(1)}) ${tf(256, 300, `rotate(${lean.toFixed(2)}) scale(${(Pfn(0, 520) * (1 + fl * 0.06)).toFixed(3)})`)}`
          );
          R.mAnt.setAttribute(
            "transform",
            tf(256, 164, `rotate(${(Math.sin(t * 0.006 * sp + 1) * 4 * amp).toFixed(2)})`)
          );
        }
      } else {
        if (k === 0) {
          const hop =
            Math.pow(Math.max(0, Math.sin(t * 0.0024 * sp)), 6) * 14 * amp +
            fl * 16;
          const r = Math.sin(t * 0.004 * sp) * 4 * amp;
          R.mSeed.setAttribute(
            "transform",
            `translate(0 ${(-hop).toFixed(1)}) ${tf(256, 470, `rotate(${r.toFixed(2)}) scale(${Pfn(0).toFixed(3)})`)}`
          );
          const peek = live ? 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.0018)) : 1;
          R.mPeek.setAttribute(
            "transform",
            tf(256, 382, `scale(${(peek * Pfn(500)).toFixed(3)})`)
          );
        } else {
          const sway =
            Math.sin(t * 0.0021 * sp) * 3.2 * amp +
            Math.sin(t * 0.0057 * sp) * 0.8 * amp +
            fl * Math.sin(t * 0.03) * 4;
          R.mPlant.setAttribute(
            "transform",
            tf(256, 470, `rotate(${sway.toFixed(2)}) scale(1 ${Pfn(0, 560).toFixed(3)})`)
          );
          mascotEl.querySelectorAll<SVGGElement>(".mLeafG").forEach((g) => {
            const i = +(g.dataset.i || 0);
            const side = +(g.dataset.side || 1);
            const fl2 = Math.sin(t * 0.005 * sp + i * 1.3) * 6 * amp * side;
            const p = Pfn(300 + i * 90, 480);
            g.setAttribute(
              "transform",
              `translate(${g.dataset.x} ${g.dataset.y}) rotate(${fl2.toFixed(2)}) scale(${p.toFixed(3)})`
            );
          });
          const breathe = 1 + Math.sin(t * 0.0042 * sp) * 0.035 * amp + fl * 0.14;
          if (R.mBud)
            R.mBud
              .querySelector(".mBudIn")!
              .setAttribute(
                "transform",
                `scale(${(Pfn(650) * (1 + Math.sin(t * 0.0045 * sp) * 0.05 * amp + fl * 0.12)).toFixed(3)} ${(Pfn(650) * breathe).toFixed(3)})`
              );
          ["mRose", "mRoseL", "mRoseR"].forEach((id, i) => {
            if (!R[id]) return;
            const spin = Math.sin(t * 0.0025 * sp + i) * 5 * amp;
            R[id]
              .querySelector(".mRoseIn")!
              .setAttribute(
                "transform",
                `rotate(${spin.toFixed(2)}) scale(${(Pfn(700 + i * 120) * breathe).toFixed(3)})`
              );
          });
        }
      }

      const S = UI[M.theme].stages[k];
      M.embers.forEach((e, i, all) => {
        const qVal = (t * 0.00038 * sp + i / all.length) % 1;
        const fall = M.theme === "garden" && k >= 4;
        const x = 256 + Math.sin(i * 2.3 + t * 0.0015) * 120 + (i % 2 ? 40 : -40);
        const y = fall ? 40 + qVal * 300 : 330 - qVal * 340;
        e.setAttribute("cx", x.toFixed(1));
        e.setAttribute("cy", y.toFixed(1));
        e.setAttribute("r", ((fall ? 11 : 8) * (1 - qVal * 0.6)).toFixed(1));
        e.setAttribute("fill", i % 2 ? S.seg[1] : "#ffffff");
        e.setAttribute("stroke", MINK);
        e.setAttribute("stroke-width", "4");
        e.setAttribute(
          "opacity",
          live ? (qVal < 0.15 ? qVal / 0.15 : 1 - (qVal - 0.15) / 0.85).toFixed(2) : "0"
        );
      });
    }

    function applyThemeUI(k: number) {
      const S = UI[theme].stages[k];
      const [b1, b2, lip, ink, acc] = S.light;
      toast.style.setProperty("--t-bg1", b1);
      toast.style.setProperty("--t-bg2", b2);
      toast.style.setProperty("--t-lip", lip);
      toast.style.setProperty("--t-ink", ink);
      toast.style.setProperty("--tier", acc);
      toastTier.textContent = S.name;
      root.style.setProperty("--stat-a", S.stat[0]);
      root.style.setProperty("--stat-b", S.stat[1]);
      if (statThemeShown !== theme) {
        q("#statIcon").innerHTML = STAT_ICONS[theme];
        statThemeShown = theme;
      }
      if (theme !== "fire" && (M.k !== k || M.theme !== theme))
        buildMascot(theme, k);
    }

    function buildEmbers(k: number) {
      const n = [0, 1, 2, 3, 4, 5][k];
      fEmbers.innerHTML = Array.from({ length: n }, () => "<path/>").join("");
    }
    const ember = (x: number, y: number, s: number) =>
      `M${x},${y - 9 * s} C${x + 6 * s},${y - 2 * s} ${x + 5 * s},${y + 6 * s} ${x},${y + 6 * s} C${x - 5 * s},${y + 6 * s} ${x - 6 * s},${y - 2 * s} ${x},${y - 9 * s}Z`;

    function applyTier(k: number) {
      const T = TIERS[k];
      F.tgt = palette(T);
      if (!F.col || REDUCED) {
        F.col = palette(T);
        paint(F.col);
      }
      F.tgtTong = T.tongues.slice();
      F.heat = Math.min(1, Math.max(0, (state.completed - 1) / (MAX_HEAT - 1)));
      const size = Math.round(lerp(56, 78, F.heat));
      for (const el of [flameEl, mascotEl]) {
        el.style.width = size + "px";
        el.style.height = Math.round((size * 600) / 592) + "px";
      }
      if (REDUCED || tier === -1) {
        F.tong = T.tongues.slice();
      }
      root.style.setProperty("--fire", T.body[1]);
      root.style.setProperty("--fire-hi", T.core[0]);
      if (k !== tier) buildEmbers(k);
      tier = k;
      applyThemeUI(k);
      if (REDUCED) drawFlame(0);
    }

    function regrow(delay: number) {
      F.tong = [0, 0];
      F.vel = [0, 0];
      F.core = 0;
      F.coreVel = 0;
      F.growAt = performance.now() + delay;
    }
    function flare(strength: number) {
      F.flare = Math.max(F.flare, strength);
    }

    let lastT = 0;
    function drawFlame(t: number) {
      const rawDt = lastT ? Math.max(0, (t - lastT) / 1000) : 0.016;
      lastT = t;
      const dt = Math.min(0.05, rawDt);
      const cdt = Math.min(1, rawDt);
      const T = TIERS[tier];
      const h = F.heat;
      const live = !REDUCED;
      const sp = lerp(0.8, 1.6, h);
      const amp = live ? lerp(0.6, 1.25, h) : 0;

      if (live && F.col && F.tgt) {
        const e = 1 - Math.pow(0.02, cdt);
        (["body", "band", "core"] as const).forEach((key) => {
          F.col![key] = F.col![key].map((c, i) =>
            c.map((v, j) => lerp(v, F.tgt![key][i][j], e))
          );
        });
        paint(F.col);
      }

      const waiting = performance.now() < F.growAt;
      for (let i = 0; i < 2; i++) {
        const target = waiting ? 0 : F.tgtTong[i];
        if (live) {
          F.vel[i] += ((target - F.tong[i]) * 180 - F.vel[i] * 14) * dt;
          F.tong[i] += F.vel[i] * dt;
        } else F.tong[i] = target;
      }
      if (live) {
        const ct = waiting ? 0 : 1;
        F.coreVel += ((ct - F.core) * 160 - F.coreVel * 12) * dt;
        F.core += F.coreVel * dt;
      } else F.core = 1;
      F.flare *= Math.pow(0.04, dt);

      const tx =
        Math.sin(t * 0.0021 * sp) * 16 * amp +
        Math.sin(t * 0.0053 * sp) * 5 * amp;
      const ty =
        -(Math.sin(t * 0.0037 * sp) * 0.5 + 0.5) * 22 * amp - F.flare * 40;
      const md = mainD(tx, ty);
      pM.forEach((p) => p.setAttribute("d", md));

      const tongue = (base: number[], s: number, phase: number, dir: number) => {
        const r = Math.sin(t * 0.0042 * sp + phase) * 5 * amp * dir;
        const b = 1 + Math.sin(t * 0.0061 * sp + phase) * 0.07 * amp;
        const sc = Math.max(0, s);
        return `translate(${base[0]} ${base[1]}) rotate(${r.toFixed(2)}) scale(${(sc * (2 - b)).toFixed(3)} ${(sc * b).toFixed(3)}) translate(${-base[0]} ${-base[1]})`;
      };
      const tl = tongue(L_BASE, F.tong[0], 0, -1);
      const tr = tongue(R_BASE, F.tong[1], 1.9, 1);
      pL.forEach((p) => p.setAttribute("transform", tl));
      pR.forEach((p) => p.setAttribute("transform", tr));

      const cy =
        Math.max(0, F.core) *
        (0.9 +
          Math.sin(t * 0.009 * sp) * 0.06 * amp +
          Math.sin(t * 0.023 * sp) * 0.025 * amp);
      const cx =
        Math.max(0, F.core) * (0.9 - Math.sin(t * 0.009 * sp) * 0.03 * amp);
      const ck = -tx * 0.25;
      fCore.setAttribute(
        "transform",
        `translate(${CORE_BASE[0]} ${CORE_BASE[1]}) skewX(${ck.toFixed(2)}) scale(${cx.toFixed(3)} ${cy.toFixed(3)}) translate(${-CORE_BASE[0]} ${-CORE_BASE[1]})`
      );
      fShine.setAttribute(
        "stroke-opacity",
        (0.38 + Math.sin(t * 0.004) * 0.12 * (live ? 1 : 0)).toFixed(2)
      );

      const st = 1 + Math.sin(t * 0.0029 * sp) * 0.025 * amp + F.flare * 0.12;
      fFlame.setAttribute(
        "transform",
        `translate(256 510) scale(${(2 - st).toFixed(3)} ${st.toFixed(3)}) translate(-256 -510)`
      );

      const ec = F.col ? rgb(F.col.body[0]) : T.body[0];
      [...fEmbers.children].forEach((e, i, all) => {
        const kVal = (t * 0.00042 * sp + i / all.length) % 1;
        const x =
          256 +
          Math.sin(i * 2.7 + t * 0.0016) * 70 +
          (i % 2 ? 60 : -50) * (1 - kVal);
        const y = 60 - kVal * 150;
        e.setAttribute("d", ember(x, y, 1.6 * (1 - kVal * 0.75)));
        e.setAttribute("fill", ec);
        e.setAttribute(
          "opacity",
          live ? String(kVal < 0.15 ? kVal / 0.15 : 1 - (kVal - 0.15) / 0.85) : "0"
        );
      });
    }

    let segFills: HTMLElement[] = [];
    function buildSegs() {
      segsEl.innerHTML = UI[theme].stages
        .map(
          (S) =>
            `<i class="hseg"><b style="--a:${S.seg[0]};--b:${S.seg[1]}"></b></i>`
        )
        .join("");
      segFills = [...segsEl.querySelectorAll<HTMLElement>("b")];
    }

    function segPct(n: number, i: number) {
      const T = TIERS[i];
      const next = TIERS[i + 1];
      if (n < T.at) return 0;
      if (!next) return 100;
      if (n >= next.at) return 100;
      return Math.max(8, ((n - T.at + 1) / (next.at - T.at + 1)) * 100);
    }

    function noteFor(n: number) {
      const k = tierFor(n);
      const next = TIERS[k + 1];
      const ui = UI[theme];
      return next ? `${next.at - n} more to ${ui.stages[k + 1].name}` : ui.max;
    }

    function fillHeat(prev: number, n: number, delay: number) {
      heatNote.textContent = noteFor(n);
      segFills.forEach((b, i) => {
        const a = segPct(prev, i);
        const z = segPct(n, i);
        b.style.width = z + "%";
        if (REDUCED || a === z) return;
        b.animate([{ width: a + "%" }, { width: z + "%" }], {
          duration: 700,
          delay: delay + Math.max(0, i - tierFor(prev)) * 160,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "backwards",
        });
      });
    }

    function setOdo(el: HTMLElement, value: number) {
      el.innerHTML = String(value)
        .split("")
        .map((d) => `<span class="dg"><span class="dg-col"><span>${d}</span></span></span>`)
        .join("");
    }

    function rollOdo(el: HTMLElement, from: number, to: number, delay = 0) {
      const b = String(to);
      const a = String(from).padStart(b.length, " ");
      el.innerHTML = "";
      for (let i = 0; i < b.length; i++) {
        const dg = document.createElement("span");
        dg.className = "dg";
        const col = document.createElement("span");
        col.className = "dg-col";
        dg.appendChild(col);
        el.appendChild(dg);
        if (a[i] === b[i] || REDUCED) {
          col.innerHTML = `<span>${b[i]}</span>`;
          continue;
        }
        col.innerHTML = `<span>${a[i] === " " ? "&nbsp;" : a[i]}</span><span>${b[i]}</span>`;
        col.animate(
          [
            { transform: "translateY(0)" },
            { transform: "translateY(-56%)", offset: 0.6 },
            { transform: "translateY(-50%)" },
          ],
          {
            duration: 560,
            delay: delay + (b.length - 1 - i) * 80,
            easing: "cubic-bezier(0.3, 0, 0.2, 1)",
            fill: "forwards",
          }
        );
      }
    }

    let lastQuote = -1;
    function showQuote(delay: number) {
      let qIdx: number;
      const QS = UI[theme].quotes;
      do {
        qIdx = (Math.random() * QS.length) | 0;
      } while (qIdx === lastQuote && QS.length > 1);
      lastQuote = qIdx;
      quoteEl.innerHTML = QS[qIdx]
        .split(" ")
        .map((w) => `<span>${esc(w)} </span>`)
        .join("");
      if (REDUCED) return;
      [...quoteEl.children].forEach((s, i) =>
        s.animate(
          [
            { opacity: 0, transform: "translateY(70%) rotate(-8deg) scale(0.9)" },
            { opacity: 1, transform: "translateY(-8%) rotate(2deg) scale(1.04)", offset: 0.65 },
            { opacity: 1, transform: "none" },
          ],
          {
            duration: 460,
            delay: delay + i * 70,
            easing: "cubic-bezier(0.3, 0, 0.2, 1)",
            fill: "backwards",
          }
        )
      );
    }

    let open = false;
    let raf = 0;
    let hideTimer = 0;

    function loop(t: number) {
      if (destroyed) return;
      if (theme === "fire") drawFlame(t);
      else drawMascot(t);
      raf = open ? scheduleFrame(loop) : 0;
    }

    function scheduleHide(ms: number) {
      clearScheduledTimeout(hideTimer);
      hideTimer = scheduleTimeout(hideToast, ms);
    }

    function hideToast() {
      if (!open) return;
      open = false;
      toast
        .animate(
          [
            { opacity: 1, transform: "none" },
            { opacity: 0, transform: "translateY(-14px) scale(0.97)", filter: "blur(4px)" },
          ],
          { duration: 240, easing: "cubic-bezier(0.4, 0, 1, 1)" }
        )
        .onfinish = () => {
          if (!open && !destroyed) toast.hidden = true;
        };
    }

    toast.addEventListener("click", hideToast, { signal });
    toast.addEventListener("pointerenter", () => clearScheduledTimeout(hideTimer), {
      signal,
    });
    toast.addEventListener(
      "pointerleave",
      () => {
        if (open) scheduleHide(1800);
      },
      { signal }
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") hideToast();
      },
      { signal }
    );

    function completeTask(bump = true) {
      const prev = bump ? state.completed : state.completed - 1;
      if (bump) {
        state.completed += 1;
        save();
      }
      rollOdo(statOdo, prev, state.completed, 700);
      scheduleTimeout(() => {
        statEl.classList.remove("bump");
        void statEl.offsetWidth;
        statEl.classList.add("bump");
      }, 700);

      const fresh = !open;
      const newTier = tierFor(state.completed);
      const levelUp = newTier !== tier;
      applyTier(newTier);
      open = true;
      toast.hidden = false;
      if (!raf) raf = scheduleFrame(loop);

      if (REDUCED) {
        pops.forEach((p) => (p.style.opacity = "1"));
        setOdo(toastOdo, state.completed);
        fillHeat(prev, state.completed, 0);
        showQuote(0);
        scheduleHide(5200);
        return;
      }

      let t = 0;
      if (fresh) {
        toast.getAnimations().forEach((a) => a.cancel());
        pops.forEach((p) => (p.style.opacity = "0"));
        setOdo(toastOdo, prev);
        quoteEl.innerHTML = "";
        toast.animate(
          [
            { opacity: 0, transform: "translateY(-28px) scale(0.94)", filter: "blur(6px)" },
            { opacity: 1, transform: "translateY(3px) scale(1.01)", filter: "blur(0)", offset: 0.65 },
            { opacity: 1, transform: "none", filter: "blur(0)" },
          ],
          { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
        t = 200;
        if (theme === "fire") regrow(t + 380);
        else mascotIntro(t + 200);
        iconEl().style.opacity = "0";
        iconEl().animate(
          [
            { opacity: 0, transform: "scale(0.2, 0)" },
            { opacity: 1, transform: "scale(1.1, 1.18)", offset: 0.55 },
            { opacity: 1, transform: "scale(0.96, 0.94)", offset: 0.8 },
            { opacity: 1, transform: "none" },
          ],
          { duration: 620, delay: t, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "forwards" }
        );
        pops.slice(1).forEach((p, i) =>
          p.animate(
            [{ opacity: 0, transform: "translateY(12px) scale(0.9)" }, { opacity: 1, transform: "none" }],
            { duration: 420, delay: t + 120 + i * 80, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
          )
        );
        rollOdo(toastOdo, prev, state.completed, t + 320);
        showQuote(t + 420);
        fillHeat(prev, state.completed, t + 500);
        scheduleHide(5600);
      } else {
        const f = levelUp ? 1.3 : 1.12;
        if (theme === "fire") flare(levelUp ? 1 : 0.5);
        else mascotFlare(levelUp ? 1 : 0.5);
        iconEl().animate(
          [
            { transform: "none" },
            { transform: `scale(${f}, ${f * 1.1})`, offset: 0.4 },
            { transform: "none" },
          ],
          { duration: levelUp ? 700 : 520, easing: "cubic-bezier(0.3, 0, 0.2, 1)" }
        );
        if (levelUp)
          toastTier.animate(
            [{ transform: "scale(1.25)", opacity: 0.4 }, { transform: "none", opacity: 1 }],
            { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        rollOdo(toastOdo, prev, state.completed, 80);
        showQuote(160);
        fillHeat(prev, state.completed, 120);
        scheduleHide(4200);
      }
    }

    setOdo(statOdo, state.completed);
    buildSegs();
    applyTier(tierFor(state.completed));
    fillHeat(state.completed, state.completed, 0);

    /* ---------------- Butterflies ---------------- */
    const fx = q<HTMLDivElement>("#fx");
    const HUES = [
      { hi: "#fffdf3", lo: "#f5d993", vein: "#fff8e2", ant: "#e3cf9c", glow: "rgba(255,232,160,0.9)" },
      { hi: "#ffffff", lo: "#cfe3ff", vein: "#ffffff", ant: "#c4d8f2", glow: "rgba(165,205,255,0.95)" },
      { hi: "#c4e8ff", lo: "#3f8ef0", vein: "#e0f3ff", ant: "#86b8ee", glow: "rgba(110,180,255,0.9)" },
      { hi: "#f7f2ff", lo: "#9b95ff", vein: "#ffffff", ant: "#b8afff", glow: "rgba(150,135,255,0.95)" },
    ];
    const PICK = [0, 1, 1, 2, 2, 3];
    let bid = 0;

    function butterflySVG(c: (typeof HUES)[number]) {
      const id = "b" + bid++;
      const upper = "M0 -1 C -1 -8 -6 -17 -14 -18 C -19 -18 -21 -13 -19 -8 C -17 -3 -9 0 0 0 Z";
      const lower = "M0 0 C -5 1 -12 3 -13 8 C -14 12 -11 15 -7 13 C -3 11 -1 6 0 1 Z";
      const wing = `
        <path d="${upper}" fill="url(#${id}g)"/>
        <path d="${lower}" fill="url(#${id}g)"/>
        <path d="M-1 -1 C -5 -6 -9 -11 -13 -15 M-1 -.5 C -6 -3 -12 -6 -17 -9 M-1 1 C -4 4 -7 8 -9 11" stroke="${c.vein}" stroke-width=".55" opacity=".45" fill="none" stroke-linecap="round"/>
        <ellipse cx="-12" cy="-10" rx="3.2" ry="2.2" fill="${c.vein}" opacity=".35" transform="rotate(-35 -12 -10)"/>`;
      return `<svg viewBox="-26 -22 52 44">
        <defs>
          <radialGradient id="${id}g" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="21">
            <stop offset="0" stop-color="${c.hi}"/>
            <stop offset=".55" stop-color="${c.hi}" stop-opacity=".97"/>
            <stop offset="1" stop-color="${c.lo}" stop-opacity=".9"/>
          </radialGradient>
          <filter id="${id}n" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".3"/></filter>
          <filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.9"/></filter>
        </defs>
        <g class="wing" filter="url(#${id}f)" opacity=".9"><g transform="scale(.9)">${wing}</g></g>
        <g class="wing" filter="url(#${id}n)"><g transform="scale(-1.04 1.04)">${wing}</g></g>
        <ellipse cx="0" cy="1" rx="1.1" ry="5.6" fill="${c.lo}" opacity=".85"/>
        <path d="M-.3 -4.5 C -1.6 -9 -3.4 -12 -5 -13 M.3 -4.5 C 1.6 -9 3.4 -12 5 -13" stroke="${c.ant}" stroke-width=".45" fill="none" stroke-linecap="round"/>
      </svg>`;
    }

    function drift(
      node: HTMLElement,
      p: {
        x: number;
        y: number;
        vx: number;
        vy: number;
        size: number;
        butterfly?: boolean;
        life: number;
        phase: number;
        freq: number;
        delay: number;
        spin?: number;
        half: number;
        halfY: number;
      }
    ) {
      const born = performance.now() + p.delay;
      let last = born;
      let rot = p.butterfly ? 0 : Math.random() * 360;
      node.style.opacity = "0";
      function step(now: number) {
        if (destroyed) return;
        if (now < born) {
          scheduleFrame(step);
          return;
        }
        const age = now - born;
        const dt = clamp((now - last) / 16.667, 0, 2.5);
        last = now;
        if (age > p.life) {
          node.remove();
          return;
        }
        p.vx += Math.sin(age * p.freq + p.phase) * (p.butterfly ? 0.09 : 0.03) * dt;
        p.vy += (-0.028 + Math.cos(age * p.freq * 1.6 + p.phase) * 0.035) * dt;
        p.vx *= Math.pow(0.982, dt);
        p.vy *= Math.pow(0.982, dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.butterfly) rot += (clamp(p.vx * 12, -30, 30) - rot) * 0.08 * dt;
        else rot += (p.spin || 0) * dt;
        const t = age / p.life;
        const pop = Math.min(1, age / 320);
        const s = p.size * (0.5 + 0.5 * (1 - Math.pow(1 - pop, 3)));
        let o = t > 0.65 ? (1 - t) / 0.35 : pop;
        if (!p.butterfly) o *= 0.55 + 0.45 * Math.sin(age * 0.02 + p.phase);
        node.style.opacity = String(Math.max(0, o));
        node.style.transform = `translate3d(${p.x - p.half}px, ${p.y - p.halfY}px, 0) rotate(${rot}deg) scale(${s})`;
        scheduleFrame(step);
      }
      scheduleFrame(step);
    }

    function celebrate(el: HTMLElement) {
      if (REDUCED) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;

      const bloom = document.createElement("div");
      bloom.className = "bloom";
      bloom.style.left = cx + "px";
      bloom.style.top = cy + "px";
      fx.appendChild(bloom);
      bloom.addEventListener("animationend", () => bloom.remove(), {
        once: true,
        signal,
      });

      const n = 5;
      const glowing = new Set([(Math.random() * n) | 0, (Math.random() * n) | 0]);
      for (let i = 0; i < n; i++) {
        const c = HUES[PICK[(Math.random() * PICK.length) | 0]];
        const depth = Math.random();
        const size = 0.6 + depth * 0.8;
        const blur =
          depth > 0.85
            ? (depth - 0.85) * 8
            : depth < 0.25
            ? (0.25 - depth) * 4
            : 0;
        const b = document.createElement("div");
        b.className = "bfly";
        b.innerHTML = butterflySVG(c);
        b.style.setProperty("--flap", 540 + Math.random() * 240 + "ms");
        const halo = glowing.has(i)
          ? ` drop-shadow(0 0 6px ${c.glow.replace(/[\d.]+\)$/, "0.35)")})`
          : "";
        const f = `${blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : ""}${halo}`.trim();
        (b.firstElementChild as HTMLElement).style.filter = f || "none";
        b.style.zIndex = String(Math.round(depth * 10));
        fx.appendChild(b);
        const angle =
          ((-90 + (i - (n - 1) / 2) * 20 + (Math.random() * 16 - 8)) * Math.PI) /
          180;
        const speed = 1.3 + Math.random() * 1.5;
        drift(b, {
          x: r.left + r.width * (0.15 + Math.random() * 0.7),
          y: r.top + r.height * (0.25 + Math.random() * 0.5),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size,
          butterfly: true,
          life: 3000 + Math.random() * 1500,
          phase: Math.random() * Math.PI * 2,
          freq: 0.0018 + Math.random() * 0.0018,
          delay: i * 80,
          half: 28,
          halfY: 23,
        });
      }

      for (let i = 0; i < 10; i++) {
        const c = HUES[PICK[(Math.random() * PICK.length) | 0]];
        const e = document.createElement("div");
        e.className = "ember";
        e.style.background = c.hi;
        fx.appendChild(e);
        drift(e, {
          x: r.left + Math.random() * r.width,
          y: r.top + r.height * (0.3 + Math.random() * 0.6),
          vx: (Math.random() - 0.5) * 1,
          vy: -0.4 - Math.random() * 1.1,
          size: 0.35 + Math.random() * 0.75,
          life: 1800 + Math.random() * 1800,
          phase: Math.random() * Math.PI * 2,
          freq: 0.003 + Math.random() * 0.003,
          delay: Math.random() * 400,
          spin: 0,
          half: 2,
          halfY: 2,
        });
      }
    }

    /* ---------------- Garden ---------------- */
    const VINE = "#3d5cff";
    const ROSE = ["#ef3b2d", "#ef3b2d", "#f0533f", "#e83a5a"];
    const SWIRL = "#ffd8c4";
    const INK = "#0a0a0a";
    const SVGNS = "http://www.w3.org/2000/svg";

    const bez = (p0: number[], p1: number[], p2: number[], p3: number[], t: number) => {
      const u = 1 - t;
      return [
        u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
      ];
    };

    function blob(r: number, rand: () => number) {
      const pts = Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2;
        const rr = r * (0.82 + rand() * 0.36);
        return [Math.cos(a) * rr, Math.sin(a) * rr];
      });
      const n = pts.length;
      let d = `M${f1(pts[0][0])},${f1(pts[0][1])}`;
      for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n];
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        const p3 = pts[(i + 2) % n];
        d += ` C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`;
      }
      return d + "Z";
    }

    function drawGarden(card: HTMLElement, seed: number, animate: boolean) {
      card.querySelector(".garden")?.remove();
      if (!seed) return;
      const rand = rng(seed);
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      const svg = document.createElementNS(SVGNS, "svg");
      svg.setAttribute("class", "garden");
      svg.setAttribute("aria-hidden", "true");

      const anchors: (() => [number[], number[], number[]])[] = [
        () => [[w, h * (0.25 + rand() * 0.5)], [1, 0], [0, rand() < 0.5 ? 1 : -1]],
        () => [[0, h * (0.25 + rand() * 0.5)], [-1, 0], [0, rand() < 0.5 ? 1 : -1]],
        () => [[w * (0.62 + rand() * 0.3), 0], [0, -1], [rand() < 0.6 ? -1 : 1, 0]],
        () => [[w * (0.08 + rand() * 0.3), h], [0, 1], [rand() < 0.6 ? 1 : -1, 0]],
        () => [[w * (0.1 + rand() * 0.25), 0], [0, -1], [1, 0]],
      ];
      const order = anchors
        .map((_, i) => i)
        .sort(() => rand() - 0.5)
        .slice(0, 3);
      let html = "";

      order.forEach((ai, v) => {
        const [Ppt, N, T] = anchors[ai]();
        const out = 14 + rand() * 14;
        const along = 36 + rand() * 40;
        const p0 = [Ppt[0] - N[0] * 8, Ppt[1] - N[1] * 8];
        const p1 = [
          Ppt[0] + N[0] * out * 0.9 + T[0] * along * 0.15,
          Ppt[1] + N[1] * out * 0.9 + T[1] * along * 0.15,
        ];
        const p2 = [
          Ppt[0] + N[0] * out * 1.2 + T[0] * along * 0.6,
          Ppt[1] + N[1] * out * 1.2 + T[1] * along * 0.6,
        ];
        const p3 = [
          Ppt[0] + N[0] * out * 0.7 + T[0] * along,
          Ppt[1] + N[1] * out * 0.7 + T[1] * along,
        ];
        const curlR = 5 + rand() * 3;
        const dir = rand() < 0.5 ? 1 : -1;
        const cx = p3[0] + T[0] * curlR;
        const cy = p3[1] + T[1] * curlR;
        const a0 = Math.atan2(-T[1], -T[0]);
        let curl = "";
        for (let i = 1; i <= 12; i++) {
          const t = i / 12;
          const a = a0 + t * Math.PI * 2.2 * dir;
          const rr = curlR * (1 - t * 0.75);
          curl += ` L${f1(cx + Math.cos(a) * rr)},${f1(cy + Math.sin(a) * rr)}`;
        }
        const vineD = `M${f1(p0[0])},${f1(p0[1])} C${f1(p1[0])},${f1(p1[1])} ${f1(p2[0])},${f1(p2[1])} ${f1(p3[0])},${f1(p3[1])}${curl}`;
        html += `<path class="vine" d="${vineD}" fill="none" stroke="${VINE}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
        const delay = v * 220;

        [0.38, 0.68].forEach((t, li) => {
          const p = bez(p0, p1, p2, p3, t);
          const qPt = bez(p0, p1, p2, p3, t + 0.02);
          const ang =
            (Math.atan2(qPt[1] - p[1], qPt[0] - p[0]) * 180) / Math.PI +
            (li % 2 ? 48 : -48) * (rand() < 0.5 ? 1 : -1);
          const s = 0.85 + rand() * 0.4;
          html += `<g class="leaf" data-d="${delay + 260 + li * 140}" transform="translate(${f1(p[0])} ${f1(p[1])}) rotate(${f1(ang)}) scale(${f1(s)})"><g class="grow">
            <path d="M0 0 C3 -5.5 10 -6.5 15 0 C10 6.5 3 5.5 0 0Z" fill="${VINE}"/>
            <path d="M1.5 0 L12.5 0" stroke="${INK}" stroke-width=".9" stroke-linecap="round"/></g></g>`;
        });

        const rp = bez(p0, p1, p2, p3, 0.86 + rand() * 0.1);
        const isRose = rand() < 0.75 || v === 0;
        const r = isRose ? 10 + rand() * 5 : 3.5;
        const rot = f1(rand() * 360);
        html += `<g class="rose" data-d="${delay + 520}" transform="translate(${f1(rp[0] + N[0] * 3)} ${f1(rp[1] + N[1] * 3)}) rotate(${rot})"><g class="grow">
          <path d="${blob(r, rand)}" fill="${ROSE[(rand() * ROSE.length) | 0]}"/>
          ${isRose ? `<path d="${spiral(r * 0.62, 2.2)}" fill="none" stroke="${SWIRL}" stroke-width=".9" stroke-linecap="round"/>
          <path d="M${f1(-r * 0.6)},${f1(r * 0.5)} q${f1(r * 0.2)},${f1(-r * 0.18)} ${f1(r * 0.4)},0 t${f1(r * 0.4)},0" fill="none" stroke="${SWIRL}" stroke-width=".8" stroke-linecap="round"/>` : ""}
        </g></g>`;
      });

      svg.innerHTML = html;
      card.prepend(svg);
      if (!animate || REDUCED) return;

      svg.querySelectorAll<SVGPathElement>(".vine").forEach((path, i) => {
        const len = path.getTotalLength();
        path.style.strokeDasharray = String(len);
        path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
          duration: 900,
          delay: i * 220,
          easing: "cubic-bezier(0.45, 0, 0.2, 1)",
          fill: "backwards",
        });
      });
      svg.querySelectorAll<SVGGElement>(".leaf").forEach((g) =>
        g.firstElementChild!.animate(
          [
            { transform: "scale(0) rotate(-30deg)" },
            { transform: "scale(1.12) rotate(4deg)", offset: 0.65 },
            { transform: "none" },
          ],
          {
            duration: 480,
            delay: +(g.dataset.d || 0),
            easing: "cubic-bezier(0.3, 0, 0.2, 1)",
            fill: "backwards",
          }
        )
      );
      svg.querySelectorAll<SVGGElement>(".rose").forEach((g) =>
        g.firstElementChild!.animate(
          [
            { transform: "scale(0) rotate(-70deg)" },
            { transform: "scale(1.15) rotate(8deg)", offset: 0.6 },
            { transform: "none" },
          ],
          {
            duration: 620,
            delay: +(g.dataset.d || 0),
            easing: "cubic-bezier(0.3, 0, 0.2, 1)",
            fill: "backwards",
          }
        )
      );
    }

    function grow(el: HTMLElement) {
      const t = state.tasks[el.dataset.id!];
      t.garden = ((Math.random() * 4294967295) >>> 0) || 1;
      save();
      drawGarden(el, t.garden, true);
    }

    const seedOf = (t: Task) =>
      (t.garden ||= ((Math.random() * 4294967295) >>> 0) || 1);

    function drawGardens(animate: boolean) {
      if (theme !== "garden") return;
      state.order.done.forEach((id, i) => {
        const el = boardEl.querySelector<HTMLElement>(`.card[data-id="${id}"]`);
        if (!el || el.classList.contains("hidden")) return;
        const t = state.tasks[id];
        if (!t) return;
        const fresh = !t.garden;
        seedOf(t);
        if (animate)
          scheduleTimeout(() => drawGarden(el, t.garden!, true), i * 140);
        else drawGarden(el, t.garden!, fresh);
      });
      save();
    }

    /* ---------------- Themes ---------------- */
    const themesEl = q<HTMLDivElement>("#themes");
    const thumb = themesEl.querySelector<HTMLSpanElement>(".th-thumb")!;
    const themeBtns = [...themesEl.querySelectorAll<HTMLButtonElement>("button")];

    function placeThumb() {
      const b = themeBtns.find((x) => x.dataset.theme === theme);
      if (!b) return;
      thumb.style.width = b.offsetWidth + "px";
      thumb.style.transform = `translateX(${b.offsetLeft}px)`;
    }

    function setTheme(name: ThemeName, byUser: boolean) {
      const prevTheme = theme;
      theme = name;
      root.dataset.theme = name;
      try {
        localStorage.setItem(THEME_KEY, name);
      } catch {
        // ignore storage errors
      }
      themeBtns.forEach((b) => {
        const on = b.dataset.theme === name;
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      placeThumb();
      if (!byUser || prevTheme === name) {
        buildSegs();
        applyTier(tierFor(state.completed));
        fillHeat(state.completed, state.completed, 0);
        if (name === "garden") drawGardens(false);
        return;
      }

      const btn = themeBtns.find((x) => x.dataset.theme === name)!;
      btn.classList.remove("picked");
      void btn.offsetWidth;
      btn.classList.add("picked");
      if (prevTheme === "garden")
        boardEl.querySelectorAll(".garden").forEach((g) => g.remove());
      hideToast();
      buildSegs();
      applyTier(tierFor(state.completed));
      fillHeat(state.completed, state.completed, 0);
      if (name === "garden") drawGardens(true);
      if (name === "butterflies") celebrate(btn);
      if (state.completed > 0) completeTask(false);
      announce(`Theme: ${name}`);
    }

    themeBtns.forEach((b) =>
      b.addEventListener(
        "click",
        () => setTheme(b.dataset.theme as ThemeName, true),
        { signal }
      )
    );
    themesEl.addEventListener(
      "keydown",
      (e) => {
        const dir = ({
          ArrowRight: 1,
          ArrowDown: 1,
          ArrowLeft: -1,
          ArrowUp: -1,
        } as Record<string, number>)[e.key];
        if (!dir) return;
        e.preventDefault();
        const next =
          THEMES[(THEMES.indexOf(theme) + dir + THEMES.length) % THEMES.length];
        setTheme(next, true);
        themeBtns.find((x) => x.dataset.theme === next)?.focus();
      },
      { signal }
    );
    window.addEventListener("resize", placeThumb, { signal });
    document.fonts?.ready.then(() => {
      if (!destroyed) placeThumb();
    });
    setTheme(theme, false);

    function celebrateDone(el: HTMLElement) {
      const t = state.tasks[el.dataset.id!];
      completeTask();
      if (theme === "butterflies") celebrate(el);
      if (theme === "garden") grow(el);
      else if (t) {
        seedOf(t);
        save();
      }
    }

    /* ---------------- Modal ---------------- */
    const modal = q<HTMLDivElement>("#modal");
    modal.hidden = true;
    const form = q<HTMLFormElement>("#taskForm");
    const tagInput = q<HTMLInputElement>("#tagInput");
    const tagChips = q<HTMLDivElement>("#tagChips");
    let editing: EditingState | null = null;
    let lastFocus: HTMLElement | null = null;

    function seg(
      container: HTMLElement,
      options: string[],
      value: string,
      onPick: (v: string) => void,
      renderLabel?: (o: string) => string
    ) {
      container.innerHTML = options
        .map(
          (o) =>
            `<button type="button" role="radio" aria-checked="${o === value}" data-v="${esc(o)}">${renderLabel ? renderLabel(o) : esc(o)}</button>`
        )
        .join("");
      container.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
        if (!b) return;
        onPick(b.dataset.v!);
        container
          .querySelectorAll("button")
          .forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      };
    }

    function renderTags() {
      if (!editing) return;
      tagChips.innerHTML = editing.tags
        .map(
          (t, i) =>
            `<span class="chip-x">${esc(t)}<button type="button" data-i="${i}" aria-label="Remove ${esc(t)}">${I.x}</button></span>`
        )
        .join("");
    }

    tagChips.addEventListener(
      "click",
      (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-i]");
        if (b && editing) {
          editing.tags.splice(+b.dataset.i!, 1);
          renderTags();
        }
      },
      { signal }
    );

    tagInput.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Enter" && editing) {
          e.preventDefault();
          const v = tagInput.value.trim();
          if (v && !editing.tags.includes(v)) {
            editing.tags.push(v);
            renderTags();
          }
          tagInput.value = "";
        }
      },
      { signal }
    );

    function openModal(id: string | null, status?: ColId) {
      const t = id ? state.tasks[id] : null;
      editing = {
        id,
        status: id ? statusOf(id) || "todo" : status || "todo",
        priority: t ? t.priority : "medium",
        due: t ? t.due : "none",
        tags: t ? [...t.tags] : [],
      };
      q("#modalTitle").textContent = id ? "Edit task" : "New task";
      q("#saveBtn").textContent = id ? "Save changes" : "Create task";
      q<HTMLButtonElement>("#deleteBtn").style.display = id ? "" : "none";
      const titleInput = form.elements.namedItem("title") as HTMLInputElement;
      const descInput = form.elements.namedItem("desc") as HTMLTextAreaElement;
      titleInput.value = t ? t.title : "";
      descInput.value = t ? t.desc : "";
      tagInput.value = "";
      seg(
        q("#segStatus"),
        COLS.map((c) => c.id),
        editing.status,
        (v) => {
          if (editing) editing.status = v as ColId;
        },
        (v) => COLS.find((c) => c.id === v)!.title
      );
      seg(
        q("#segPrio"),
        Object.keys(PRIO),
        editing.priority,
        (v) => {
          if (editing) editing.priority = v as Priority;
        },
        (v) =>
          `<span class="dot" style="background:${PRIO[v as Priority]}"></span>${v}`
      );
      seg(q("#segDue"), DUE, editing.due, (v) => {
        if (editing) editing.due = v as Due;
      });
      renderTags();
      lastFocus = document.activeElement as HTMLElement | null;
      modal.hidden = false;
      scheduleFrame(() => {
        modal.classList.add("open");
        titleInput.focus();
      });
    }

    function closeModal() {
      modal.classList.remove("open");
      scheduleTimeout(() => {
        modal.hidden = true;
        lastFocus?.focus?.();
      }, 220);
    }

    modal.addEventListener(
      "click",
      (e) => {
        if ((e.target as HTMLElement).closest("[data-close]")) closeModal();
      },
      { signal }
    );

    modal.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") closeModal();
        if (e.key === "Tab") {
          const f = [
            ...modal.querySelectorAll<HTMLElement>("button, input, textarea"),
          ].filter((x) => x.offsetParent);
          if (!f.length) return;
          if (e.shiftKey && document.activeElement === f[0]) {
            e.preventDefault();
            f[f.length - 1].focus();
          } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
            e.preventDefault();
            f[0].focus();
          }
        }
      },
      { signal }
    );

    form.addEventListener(
      "submit",
      (e) => {
        e.preventDefault();
        if (!editing) return;
        const titleInput = form.elements.namedItem("title") as HTMLInputElement;
        const descInput = form.elements.namedItem("desc") as HTMLTextAreaElement;
        const title = titleInput.value.trim();
        if (!title) return;
        const pendingTag = tagInput.value.trim();
        if (pendingTag && !editing.tags.includes(pendingTag))
          editing.tags.push(pendingTag);
        let id = editing.id;
        let prev: ColId | null = null;
        if (id) {
          prev = statusOf(id) || null;
          Object.assign(state.tasks[id], {
            title,
            desc: descInput.value.trim(),
            priority: editing.priority,
            due: editing.due,
            tags: editing.tags,
          });
          if (prev && prev !== editing.status) {
            state.order[prev].splice(state.order[prev].indexOf(id), 1);
            state.order[editing.status].push(id);
          }
        } else {
          id = "t" + Date.now().toString(36);
          state.tasks[id] = {
            id,
            title,
            desc: descInput.value.trim(),
            priority: editing.priority,
            due: editing.due,
            tags: editing.tags,
            comments: 0,
            files: 0,
            people: 1,
          };
          state.order[editing.status].push(id);
        }
        const completed = editing.status === "done" && prev !== "done";
        save();
        render();
        closeModal();
        const el = boardEl.querySelector<HTMLElement>(`.card[data-id="${id}"]`);
        if (el) {
          el.classList.add(completed ? "completed-flash" : "landed");
          el.addEventListener(
            "animationend",
            () => el.classList.remove("landed", "completed-flash"),
            { once: true, signal }
          );
          if (completed) scheduleTimeout(() => celebrateDone(el), 120);
        }
      },
      { signal }
    );

    q("#deleteBtn").addEventListener(
      "click",
      () => {
        if (!editing?.id) return;
        const id = editing.id;
        const s = statusOf(id);
        if (s) state.order[s].splice(state.order[s].indexOf(id), 1);
        delete state.tasks[id];
        save();
        render();
        closeModal();
        announce("Task deleted.");
      },
      { signal }
    );

    q("#newTask").addEventListener("click", () => openModal(null, "todo"), {
      signal,
    });
    q<HTMLInputElement>("#search").addEventListener(
      "input",
      (e) => {
        query = (e.target as HTMLInputElement).value.trim().toLowerCase();
        render();
      },
      { signal }
    );

    /* ---------------- Misc ---------------- */
    const live = q<HTMLDivElement>("#live");
    function announce(msg: string) {
      live.textContent = "";
      scheduleTimeout(() => {
        live.textContent = msg;
      }, 30);
    }

    render();

    return () => {
      destroyed = true;
      ac.abort();
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      rafs.forEach((id) => window.cancelAnimationFrame(id));
      rafs.clear();
      document.body.classList.remove("kb-dragging");
      root.querySelectorAll(".ghost").forEach((g) => g.remove());
      fx.innerHTML = "";
      boardEl.innerHTML = "";
      segsEl.innerHTML = "";
      fEmbers.innerHTML = "";
      mascotEl.innerHTML = "";
      toast.hidden = true;
      modal.hidden = true;
      modal.classList.remove("open");
    };
  }, []);

  return (
    <div className="kb-root" ref={rootRef}>
      <main className="page">
        <div className="topbar">
          {onNavigate ? (
            <button
              type="button"
              className="pill"
              onClick={() => onNavigate("home")}
            >
              <svg className="i" viewBox="0 0 24 24">
                <path d="m15 18-6-6 6-6" />
              </svg>
              Syed Subhan
            </button>
          ) : (
            <a className="pill" href="https://www.syedsubhan.in">
              <svg className="i" viewBox="0 0 24 24">
                <path d="m15 18-6-6 6-6" />
              </svg>
              Syed Subhan
            </a>
          )}

          <div
            className="themes"
            id="themes"
            role="radiogroup"
            aria-label="Celebration theme"
          >
            <span className="th-thumb" aria-hidden="true" />
            <button
              type="button"
              role="radio"
              data-theme="fire"
              aria-checked="false"
              title="Fire streak"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  className="th-flame"
                  d="M12 2.5c.4 3.1 4.9 5 4.9 10.2A4.9 4.9 0 0 1 12 17.6a4.9 4.9 0 0 1-4.9-4.9c0-2.2 1-3.6 2.2-4.6-.1 1.9.7 3.2 1.9 3.6-.6-3 .2-6.5.8-9.2Z"
                  transform="translate(0 2)"
                />
              </svg>
              <span className="th-label">Fire</span>
            </button>
            <button
              type="button"
              role="radio"
              data-theme="butterflies"
              aria-checked="false"
              title="Butterflies"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <g className="th-wl">
                  <path d="M11.4 11.6C9.6 7 5.6 4.4 3.6 5.6c-1.9 1.2-.2 5.6 7.8 6.6Z" />
                  <path d="M11.4 12.6c-3.6.4-6 2.6-5 4.3 1 1.6 3.7.1 5-3.6Z" />
                </g>
                <g className="th-wr">
                  <path d="M12.6 11.6C14.4 7 18.4 4.4 20.4 5.6c1.9 1.2.2 5.6-7.8 6.6Z" />
                  <path d="M12.6 12.6c3.6.4 6 2.6 5 4.3-1 1.6-3.7.1-5-3.6Z" />
                </g>
                <rect x="11.3" y="8.5" width="1.4" height="9" rx=".7" />
              </svg>
              <span className="th-label">Butterflies</span>
            </button>
            <button
              type="button"
              role="radio"
              data-theme="garden"
              aria-checked="false"
              title="Garden"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  className="stem"
                  d="M11.3 13h1.4v9h-1.4zM12 19c1.5-2.6 4-3.4 6-3-1 2.4-3.4 3.6-6 3Z"
                />
                <g className="th-bloom">
                  <circle className="petal" cx="12" cy="4.6" r="2.9" />
                  <circle className="petal" cx="15.7" cy="7.3" r="2.9" />
                  <circle className="petal" cx="14.3" cy="11.6" r="2.9" />
                  <circle className="petal" cx="9.7" cy="11.6" r="2.9" />
                  <circle className="petal" cx="8.3" cy="7.3" r="2.9" />
                  <circle cx="12" cy="8.4" r="2" fill="#171717" />
                </g>
              </svg>
              <span className="th-label">Garden</span>
            </button>
          </div>
        </div>

        <div className="head">
          <div>
            <h1>Kanban</h1>
            <p className="sub" id="summary" />
          </div>
          <div className="actions">
            <div className="stat sp sp-fire" id="kb-stat" title="Tasks completed">
              <span id="statIcon" style={{ display: "contents" }} />
              <span className="odo" id="statOdo">
                0
              </span>
            </div>
            <label className="search">
              <svg className="i" viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                id="search"
                placeholder="Search"
                aria-label="Search tasks"
                enterKeyHint="search"
              />
            </label>
            <button
              type="button"
              className="btn-primary"
              id="newTask"
              aria-label="New task"
            >
              <svg className="i" viewBox="0 0 24 24">
                <path d="M5 12h14" />
                <path d="M12 5v14" />
              </svg>
              <span className="label">New task</span>
            </button>
          </div>
        </div>

        <div className="board" id="board" />
      </main>

      <div className="fx" id="fx" aria-hidden="true" />

      <div className="modal-root" id="modal">
        <div className="backdrop" data-close="true" />
        <div
          className="sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modalTitle"
        >
          <div className="sheet-head">
            <h2 id="modalTitle">Edit task</h2>
            <button
              type="button"
              className="icon-btn"
              data-close="true"
              aria-label="Close"
            >
              <svg className="i" viewBox="0 0 24 24">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
          <form id="taskForm" autoComplete="off">
            <label className="field">
              <span>Title</span>
              <input
                className="input"
                name="title"
                placeholder="What needs doing?"
                required
              />
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                className="input"
                name="desc"
                rows={3}
                placeholder="Add details"
              />
            </label>
            <div className="field">
              <span>Status</span>
              <div
                className="seg"
                role="radiogroup"
                aria-label="Status"
                id="segStatus"
              />
            </div>
            <div className="field">
              <span>Priority</span>
              <div
                className="seg"
                role="radiogroup"
                aria-label="Priority"
                id="segPrio"
              />
            </div>
            <div className="field">
              <span>Due</span>
              <div
                className="seg"
                role="radiogroup"
                aria-label="Due"
                id="segDue"
              />
            </div>
            <div className="field">
              <span>Tags</span>
              <input
                className="input"
                id="tagInput"
                placeholder="Type and press Enter"
              />
              <div className="chips" id="tagChips" />
            </div>
            <div className="sheet-foot">
              <button
                type="button"
                className="btn-del"
                id="deleteBtn"
                aria-label="Delete task"
              >
                <svg className="i" viewBox="0 0 24 24">
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
              </button>
              <button type="submit" className="btn-primary" id="saveBtn">
                Save changes
              </button>
            </div>
          </form>
        </div>
      </div>

      <div
        className="toast"
        id="toast"
        role="status"
        aria-live="polite"
        title="Click to dismiss"
      >
        <div className="flame-stage" aria-hidden="true">
          <svg
            className="flame pop"
            id="kb-flame"
            viewBox="-40 -70 592 600"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="gBody"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="0"
                y2="510"
              >
                <stop offset="0" />
                <stop offset=".5" />
                <stop offset="1" />
              </linearGradient>
              <linearGradient
                id="gBand"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="120"
                x2="0"
                y2="510"
              >
                <stop offset="0" />
                <stop offset="1" />
              </linearGradient>
              <linearGradient
                id="gCore"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="240"
                x2="0"
                y2="510"
              >
                <stop offset="0" />
                <stop offset="1" />
              </linearGradient>
            </defs>
            <g id="fEmbers" />
            <g id="fFlame">
              <g
                id="fEdge"
                fill="#0d0a10"
                stroke="#0d0a10"
                strokeWidth="30"
                strokeLinejoin="round"
              >
                <path className="pL" />
                <path className="pR" />
                <path className="pM" />
              </g>
              <g id="fBody" fill="url(#gBody)">
                <path className="pL" />
                <path className="pR" />
                <path className="pM" />
              </g>
              <g
                id="fBand"
                fill="url(#gBand)"
                transform="translate(256 505) scale(.8) translate(-256 -505)"
              >
                <path className="pL" />
                <path className="pR" />
                <path className="pM" />
              </g>
              <g id="fCore">
                <path
                  fill="url(#gCore)"
                  d="M283,241 C276,262 282,285 298,308 C308,322 312,340 312,360 C325,352 333,346 339,340 C362,370 375,395 372,425 C368,475 330,505 290,509 L250,509 C205,503 170,470 167,430 C165,405 168,385 172,368 C180,378 188,383 198,380 C200,335 220,290 243,262 C255,250 268,244 283,241 Z"
                />
              </g>
              <path
                id="fShine"
                d="M128,400 C120,350 140,300 175,262"
                fill="none"
                stroke="#fff"
                strokeOpacity=".5"
                strokeWidth="16"
                strokeLinecap="round"
              />
            </g>
          </svg>
          <svg
            className="mascot"
            id="kb-mascot"
            viewBox="-40 -70 592 600"
            aria-hidden="true"
          />
        </div>
        <div className="toast-main">
          <div className="toast-top pop">
            <span className="toast-count">
              <span className="odo" id="toastOdo">
                0
              </span>
            </span>
            <span className="toast-label">tasks done</span>
            <span className="tier-chip" id="toastTier">
              spark
            </span>
          </div>
          <div className="quote" id="quote" />
          <div className="heat pop">
            <div className="segs" id="segs" />
            <span className="heat-note" id="heatNote" />
          </div>
        </div>
      </div>

      <div className="sr-only" aria-live="polite" id="live" />
    </div>
  );
}
