/**
 * 第二种解释：湖上的纸船、捞起来的纸条、抽屉里收好的那一格、文章末尾的那一句。
 * 内容都在 source/_data/lakeside.yml 的 notes 里。
 */
import { stage } from "./stage.js";
import { prefs } from "./prefs.js";
import { wind } from "./wind.js";
import { sound } from "./sound.js";
import data from "./data.js";

export const notes = data.notes || [];
const ui = data.notes_ui || {};
const fill = (text, ...values) => values.reduce((out, v) => out.replace("%s", v), text || "");
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** 一列最多放这么多字；再多就会被挤到下一列，只剩一两个字孤零零地挂着 */
const COLUMN = 12;

/** 竖排时按句读分列，太短的并到一起，太长的对半分成两列 */
const clauses = (text) =>
  (text.match(/[^，。？！]+[，。？！]?/g) || [text])
    .reduce((out, part) => {
      const last = out[out.length - 1];
      if (last && last.length + part.length <= 8) out[out.length - 1] = last + part;
      else out.push(part);
      return out;
    }, [])
    .flatMap((part) => {
      if (part.length <= COLUMN) return [part];
      const half = Math.ceil(part.length / 2);
      return [part.slice(0, half), part.slice(half)];
    });

/** 最新一篇文章的那一句（设定集里 effects.newest 关掉就没有） */
export const latestNote = data.effects?.newest === false ? null : notes.find((n) => n.id === data.latest) || null;

/** 没捞到过的优先 */
export function nextNote(avoid = []) {
  const fresh = notes.filter((n) => !prefs.found.includes(n.id) && !avoid.includes(n.id));
  return pick(fresh.length ? fresh : notes.filter((n) => !avoid.includes(n.id))) || notes[0];
}

/* ---- 纸条 ---- */
let dialog = null;

function buildDialog() {
  dialog = el("dialog", "lake-note");
  dialog.setAttribute("aria-labelledby", "lake-note-term");
  dialog.innerHTML = `
    <div class="lake-note-paper">
      <p class="lake-note-label"></p>
      <div class="lake-note-verse">
        <h2 class="lake-note-term" id="lake-note-term"></h2>
        <p class="lake-note-text"></p>
      </div>
      <div class="lake-note-foot">
        <p class="lake-note-link"></p>
        <p class="lake-note-kept"></p>
        <button type="button" class="lake-note-close"></button>
      </div>
    </div>`;
  dialog.querySelector(".lake-note-label").textContent = ui.label || "";
  dialog.querySelector(".lake-note-close").textContent = ui.close || "关闭";
  document.body.append(dialog);
}

const centerOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });

function flight(paper, from) {
  const a = centerOf(from);
  const b = centerOf(paper.getBoundingClientRect());
  return `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(.12, .07) rotate(-9deg)`;
}

/** 打开一张纸条。from 是纸船所在的位置，纸条会从那里展开，折回去的时候也回到那里 */
export function openNote(note, { from, onClose } = {}) {
  if (!dialog) buildDialog();
  const paper = dialog.querySelector(".lake-note-paper");
  const fresh = prefs.keep(note.id);
  dialog.querySelector(".lake-note-term").textContent = note.term;
  dialog.querySelector(".lake-note-verse").classList.toggle("is-latin", /[A-Za-z]/.test(note.term));
  const text = dialog.querySelector(".lake-note-text");
  text.replaceChildren(...clauses(note.text).map((part) => el("span", "", part)));

  const link = dialog.querySelector(".lake-note-link");
  link.replaceChildren();
  if (note.posts.length) {
    const a = el("a", "", note.posts[0].title);
    a.href = note.posts[0].path;
    a.addEventListener("click", () => shut(true));
    link.append(el("span", "", ui.first), a);
  }
  const left = notes.length - prefs.found.length;
  dialog.querySelector(".lake-note-kept").textContent = left ? fill(ui.kept, prefs.found.length, left) : ui.all;
  dialog.classList.toggle("is-fresh", fresh);

  let closing = false;
  const controller = new AbortController();
  const { signal } = controller;
  async function shut(quick) {
    if (closing) return;
    closing = true;
    dialog.classList.add("is-closing");
    if (prefs.motion && !quick) {
      const back = from?.();
      await paper
        .animate(
          [
            { transform: "none", opacity: 1 },
            { transform: back ? flight(paper, back) : "translateY(24px) scale(.96)", opacity: back ? 0.9 : 0 },
          ],
          { duration: back ? 460 : 200, easing: "cubic-bezier(.5,0,.75,.2)", fill: "forwards" },
        )
        .finished.catch(() => {});
    }
    controller.abort();
    dialog.close();
    dialog.classList.remove("is-closing");
    paper.getAnimations().forEach((a) => a.cancel());
    onClose?.();
  }
  dialog.addEventListener("cancel", (event) => (event.preventDefault(), shut()), { signal });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest(".lake-note-close")) shut();
  }, { signal });

  dialog.showModal();
  sound.page();
  if (prefs.motion) {
    const start = from?.();
    paper.animate(
      start
        ? [
            { transform: flight(paper, start), opacity: 0.9 },
            { transform: "translateY(-10px) scale(.94, .5) rotate(-1.5deg)", opacity: 1, offset: 0.55 },
            { transform: "none", opacity: 1 },
          ]
        : [{ transform: "translateY(24px) scale(.96)", opacity: 0 }, { transform: "none", opacity: 1 }],
      { duration: start ? 760 : 320, easing: "cubic-bezier(.3,.7,.2,1)" },
    );
  }
}

/* ---- 湖上的纸船 ---- */
const BOAT = `<svg viewBox="0 0 80 54" aria-hidden="true">
  <path class="boat-sail" d="M40 5 59 33H21Z"/><path class="boat-sail-shade" d="M40 5 59 33H40Z"/>
  <path class="boat-hull" d="M3 19 26 33h28l23-14-13 29H16Z"/><path class="boat-hull-shade" d="M77 19 54 33 40 48h24Z"/>
  <path class="boat-fold" d="M26 33 40 48 54 33"/></svg>`;

// 远的小、走得慢，近的大、走得快。y 是水线以下的距离（以水面高度为单位）
const LANES = [
  { y: 0.16, size: 34, speed: 0.55, start: 0.3 },
  { y: 0.31, size: 50, speed: 0.8, start: 0.68 },
  { y: 0.52, size: 72, speed: 1.1, start: 0.16 },
];

export function launchBoats(host, signal) {
  if (data.effects?.boats === false || !notes.length) return;
  const narrow = window.innerWidth < 640;
  const fleet = LANES.slice(narrow ? 1 : 0).map((lane, i) => {
    const button = el("button", "lake-boat");
    button.type = "button";
    button.setAttribute("aria-label", ui.boat || "");
    button.innerHTML = `<span class="lake-boat-body">${BOAT}</span><span class="lake-boat-mirror">${BOAT}</span><span class="lake-boat-tip">${ui.boat || ""}</span>`;
    const size = lane.size * (narrow ? 0.82 : 1);
    button.style.setProperty("--boat", `${size}px`);
    host.append(button);
    return {
      button, size, lane,
      x: lane.start * window.innerWidth,
      phase: i * 2.1,
      wake: i * 0.7,
      hidden: false,
      note: null,
    };
  });
  // 最近的那只船留给最新文章的那一句，直到这位访客捞到过它；之后和别的船一样随机
  const nearest = fleet[fleet.length - 1];
  const assign = (boat) => {
    const reserved = latestNote && !prefs.found.includes(latestNote.id);
    if (reserved && boat === nearest) {
      boat.note = latestNote;
      return;
    }
    const taken = fleet.map((b) => b.note?.id).filter(Boolean);
    boat.note = nextNote(reserved ? [...taken, latestNote.id] : taken);
  };
  fleet.forEach((boat) => {
    assign(boat);
    boat.button.addEventListener("click", () => {
      boat.hidden = true;
      const { button } = boat;
      const at = () => {
        const r = button.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight ? r : null;
      };
      stage.lake?.drop(boat.sx, boat.sy, 1.1, 0.012, 0.5);
      button.style.opacity = "";
      button.classList.add("is-gone");
      openNote(boat.note, {
        from: at,
        onClose() {
          boat.hidden = false;
          button.classList.remove("is-gone");
          stage.lake?.drop(boat.sx, boat.sy, 0.9, 0.012, 0.5);
          assign(boat);
        },
      });
    }, { signal });
  });

  let shown = true;
  const place = (dt) => {
    const width = window.innerWidth;
    const height = stage.lake?.height || window.innerHeight;
    const water = stage.lake ? stage.lake.horizon() : 0.79;
    const still = !stage.moving;
    // 往下读的时候，船留在首屏那片水上，慢慢看不见
    const fade = 1 - Math.min(1, Math.max(0, (window.scrollY / window.innerHeight - 0.4) / 0.45));
    if ((fade > 0) !== shown) {
      shown = fade > 0;
      fleet.forEach((boat) => (boat.button.style.visibility = shown ? "" : "hidden"));
    }
    if (!shown) return;
    for (const boat of fleet) {
      const { lane, size, button } = boat;
      if (!boat.hidden) boat.x += (5 + wind.x * 17) * lane.speed * dt;
      if (boat.x > width + size * 1.5) {
        boat.x = -size * 2;
        assign(boat);
      }
      boat.phase += dt;
      const bob = still ? 0 : Math.sin(boat.phase * 1.3) * size * 0.025;
      const tilt = still ? -2 : Math.sin(boat.phase * 0.9) * 2.4 + wind.x * 2;
      const y = (water + (1 - (stage.lake ? stage.lake.horizon(0) : water)) * lane.y) * height + bob;
      boat.sx = boat.x;
      boat.sy = y;
      button.style.transform = `translate3d(${(boat.x - size / 2).toFixed(1)}px, ${(y - size * 0.6).toFixed(1)}px, 0)`;
      button.style.setProperty("--tilt", `${tilt.toFixed(2)}deg`);
      if (!boat.hidden) button.style.opacity = fade < 1 ? fade.toFixed(2) : "";
      boat.wake -= dt;
      if (boat.wake <= 0 && dt && !boat.hidden) {
        boat.wake = 1.3 + Math.random() * 1.4;
        stage.lake?.drop(boat.x - size * 0.3, y + size * 0.1, 0.22 + lane.y * 0.4, 0.007);
      }
    }
  };
  place(0);
  const off = stage.onFrame(place);
  signal.addEventListener("abort", () => {
    off();
    fleet.forEach((boat) => boat.button.remove());
  });
}

/* ---- 抽屉里的那一格 ---- */
export function fillDrawer() {
  const drawer = document.querySelector("[data-lake-secret]");
  if (!drawer || !notes.length) return;
  const found = notes.filter((n) => prefs.found.includes(n.id));
  drawer.hidden = false;
  drawer.querySelector(".drawer-count").textContent = `${found.length} / ${notes.length}`;
  const list = drawer.querySelector(".drawer-notes");
  list.replaceChildren(
    ...found.map((note) => {
      const item = el("li");
      const button = el("button", "drawer-note");
      button.type = "button";
      const text = el("span", "drawer-note-text");
      text.append(...clauses(note.text).map((part) => el("span", "", part)));
      button.append(el("strong", "", note.term), text);
      button.addEventListener("click", () => openNote(note, { from: () => button.getBoundingClientRect() }));
      item.append(button);
      return item;
    }),
  );
  const left = notes.length - found.length;
  const tail = el("p", "drawer-blank", found.length ? (left ? fill(ui.blank, left) : ui.all) : ui.drawer_empty);
  drawer.querySelector(".drawer-blank")?.remove();
  list.after(tail);
  drawer.classList.toggle("is-empty", !found.length);
}

/* ---- 文章读完之后 ---- */
export function afterword(signal) {
  const content = document.querySelector(".article-content-container > .article-content");
  if (!content || document.querySelector(".lake-afterword")) return;
  const here = decodeURI(window.location.pathname);
  const related = notes.filter((n) => n.posts.some((p) => decodeURI(p.path) === here));
  if (!related.length) return;
  const note = related.find((n) => !prefs.found.includes(n.id)) || related[0];

  const box = el("aside", "lake-afterword");
  const verse = el("p", "lake-afterword-verse");
  verse.append(el("strong", "", note.term), el("span", "", note.text));
  box.append(el("p", "lake-afterword-lead", ui.afterword), verse);
  content.after(box);

  const watcher = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      watcher.disconnect();
      box.classList.add("is-read");
      prefs.keep(note.id);
      sound.chime(2);
    },
    { threshold: 0.7 },
  );
  watcher.observe(box);
  signal.addEventListener("abort", () => watcher.disconnect());
}
