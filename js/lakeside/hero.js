/**
 * 湖畔：开场、会换句子的那一行、时刻与风力、观测台、樱枝。
 */
import { stage } from "./stage.js";
import { wind } from "./wind.js";
import { sound } from "./sound.js";
import { toast } from "./ui.js";
import { el, latestNote, launchBoats, notes } from "./notes.js";
import data from "./data.js";

const root = document.documentElement;
const ui = data.ui || {};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---- 开场：每次新打开浏览器，第一次进首页时 ----
 * 合不合幕得在第一帧之前决定，等不到这里，所以那一步写在首页模板
 * （theme-overrides/layout/pages/home/home-banner.ejs）的一小段内联脚本里：
 * 它给 <html> 加上 lake-arriving，把状态放在 window.lakeArrival。这里只负责把幕拉开。
 */
export const isArriving = () => root.classList.contains("lake-arriving");

export function markArrived() {
  try {
    sessionStorage.setItem("lakeside-arrived", "1");
  } catch (_) {
    /* 存不了的话，下次进首页会再看到一次开场 */
  }
}

export async function lowerCurtain() {
  const state = window.lakeArrival || {};
  clearTimeout(state.failsafe);
  const curtain = document.querySelector(".lake-arrival");
  const skipped = new Promise((resolve) => (state.skipped ? resolve() : (state.onskip = resolve)));
  // 等那行字写完、让人看清再拉开；点一下、滚一下、按任意键都可以跳过
  const called = performance.now();
  while (state.inked === undefined && !state.skipped && performance.now() - called < 1500) await wait(40);
  const inked = state.inked ?? performance.now();
  await Promise.race([wait(Math.max(0, 2000 - (performance.now() - inked))), skipped]);
  curtain?.classList.add("is-leaving");
  stage.open();
  if (stage.moving) {
    wind.gust(2.6, 2.4);
    stage.petals.surge(1, 22);
  }
  await Promise.race([wait(420), skipped.then(() => wait(120))]);
  root.classList.add("lake-arrived");
  root.classList.remove("lake-arriving");
  setTimeout(() => {
    curtain?.remove();
    root.classList.remove("lake-arrived", "lake-ink");
  }, 2400);
}

/** 写字：一个字一个字洇出来 */
export function ink(target, text, step = 60) {
  target.replaceChildren(
    ...[...text].map((char, i) => {
      const span = el("span", "ink", char);
      span.style.animationDelay = `${i * step}ms`;
      return span;
    }),
  );
}

/* ---- 那一行字 ---- */
function reciteVerses(host, lines, signal) {
  const text = host.querySelector(".lake-verse-text");
  if (!text) return;
  // 给读屏软件留一份不会变的
  const steady = el("span", "lake-sr", lines[0].text);
  text.setAttribute("aria-hidden", "true");
  host.append(steady);

  let timer = 0;
  let order = [];
  const show = (line) => {
    const full = line.term ? `${line.term}　${line.text}` : line.text;
    host.dataset.text = full;
    ink(text, full, 46);
    if (line.term) [...text.children].slice(0, line.term.length).forEach((span) => span.classList.add("is-term"));
    host.classList.remove("is-leaving");
    return full.length;
  };
  const next = () => {
    if (signal.aborted) return;
    if (!stage.moving || root.classList.contains("lake-arriving") || document.hidden || window.scrollY > window.innerHeight * 0.7) {
      timer = setTimeout(next, 1200);
      return;
    }
    if (!order.length) {
      const short = lines.filter((line, i) => i === 0 || line.text.length <= (window.innerWidth < 640 ? 17 : 24));
      order = short.slice(1).sort(() => Math.random() - 0.5).concat(short[0]);
      // 最新文章的那一句排在最前面：开场那行之后，先念它
      const first = latestNote ? order.findIndex((line) => line.term === latestNote.term) : -1;
      if (first > 0) order.unshift(...order.splice(first, 1));
    }
    host.classList.add("is-leaving");
    timer = setTimeout(() => {
      const length = show(order.shift());
      timer = setTimeout(next, 3600 + length * 170);
    }, 620);
  };
  if (lines[0].text) show(lines[0]);
  if (lines.length > 1) timer = setTimeout(next, 6800);
  signal.addEventListener("abort", () => clearTimeout(timer));
}

/* ---- 时刻与风力 ---- */
function readInstruments(signal) {
  const clock = document.querySelector(".lake-clock");
  const breeze = document.querySelector(".lake-breeze");
  if (!clock || !breeze) return;
  const names = ui.breeze || [];
  let level = -1;
  const read = () => {
    const now = new Date();
    clock.textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const current = stage.moving ? wind.level() : 0;
    if (current !== level) {
      level = current;
      breeze.textContent = names[level] || "";
    }
  };
  read();
  const timer = setInterval(read, 1000);
  signal.addEventListener("abort", () => clearInterval(timer));
}

/* ---- 观测台：夜里，山顶那一点灯 ---- */
let beamTimer = 0;

function openObservatory(host, signal) {
  const copy = data.observatory || {};
  const button = el("button", "lake-dome");
  button.type = "button";
  const label = el("span", "lake-dome-label", copy.label);
  label.append(el("small", "", copy.hint));
  button.append(el("span", "lake-dome-ring"), label);
  host.append(button);
  button.addEventListener("click", () => {
    if (!stage.moving) return toast(data.says?.observatory);
    stage.lake.look({ beam: 1, lamp: 1 });
    sound.chime(5);
    toast(data.says?.observatory);
    clearTimeout(beamTimer);
    for (let i = 0; i < 4; i++) setTimeout(() => stage.lake.meteor(), 700 + i * 520 + Math.random() * 300);
    beamTimer = setTimeout(() => stage.lake.look({ beam: 0, lamp: 0.55 }), 15000);
  }, { signal });

  const place = () => {
    const { lake } = stage;
    if (!lake) return;
    const at = lake.project(0.8132, 0.6746);
    const top = host.getBoundingClientRect().top;
    const visible = stage.night && at.x > 30 && at.x < lake.width - 30 && lake.pose.pan < 0.5;
    button.hidden = !visible;
    if (!visible) return;
    button.classList.toggle("is-left", at.x > lake.width - 190);
    button.style.transform = `translate3d(${at.x.toFixed(1)}px, ${(at.y - top).toFixed(1)}px, 0)`;
  };
  place();
  const off = stage.onFrame(place);
  signal.addEventListener("abort", () => {
    off();
    button.remove();
  });
}

/* ---- 樱枝：白天碰一下会掉花瓣 ---- */
function brushBranches(host, signal) {
  let last = 0;
  let px = 0;
  let py = 0;
  host.addEventListener("pointermove", (event) => {
    if (!stage.moving || stage.night) return;
    const u = event.clientX / window.innerWidth;
    const v = event.clientY / window.innerHeight;
    const moved = Math.hypot(event.clientX - px, event.clientY - py);
    const touching = (u < 0.2 && v > 0.3 && v < 0.6) || (u > 0.78 && v > 0.16 && v < 0.5);
    if (!touching || moved < 14 || event.timeStamp - last < 110) return;
    last = event.timeStamp;
    px = event.clientX;
    py = event.clientY;
    stage.petals.shed(px, py, Math.random() < 0.4 ? 2 : 1);
  }, { passive: true, signal });
}

/** 那一行字站在水线上：水线随镜头动，它就跟着动，和页面滚了多少无关 */
function standOnWater(verse, signal) {
  if (!verse) return;
  const place = () => {
    const { lake } = stage;
    if (lake) verse.style.translate = `0 ${(lake.horizon() * lake.height).toFixed(1)}px`;
  };
  place();
  const off = stage.onFrame(place);
  signal.addEventListener("abort", off);
}

export function hero(signal) {
  const host = document.querySelector(".lake-hero");
  if (!host) return;
  const lines = [{ text: data.hero?.opening || "" }, ...notes.map(({ term, text }) => ({ term, text }))];
  reciteVerses(host.querySelector(".lake-verse"), lines, signal);
  readInstruments(signal);
  launchBoats(host, signal);
  stage.ready?.then((ok) => {
    if (!ok || signal.aborted) return;
    standOnWater(host.querySelector(".lake-verse"), signal);
    openObservatory(host, signal);
    brushBranches(host, signal);
  });
  host.classList.add("is-written");

  // 往下滚的时候，字比景先退场
  const leave = () => host.style.setProperty("--away", Math.min(1, window.scrollY / (window.innerHeight * 0.62)).toFixed(3));
  leave();
  window.addEventListener("scroll", leave, { passive: true, signal });
}

export function lost(signal) {
  const host = document.querySelector(".lake-lost");
  if (!host) return;
  const note = notes.find((n) => n.term === "空指针") || notes[0];
  const verse = host.querySelector(".lake-verse");
  if (note && verse) reciteVerses(verse, [{ text: `${note.term}　${note.text}` }], signal);
  launchBoats(host, signal);
}
