/**
 * 界面上的小物件：提示、昼夜切换、左下角的三个按钮、键盘快捷键。
 */
import { stage } from "./stage.js";
import { prefs } from "./prefs.js";
import { wind } from "./wind.js";
import { sound } from "./sound.js";
import data from "./data.js";

const says = data.says || {};
const root = document.documentElement;

/* ---- 提示 ---- */
let toastTimer = 0;
export function toast(text) {
  if (!text) return;
  let el = document.querySelector(".lake-toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "lake-toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-on"), 1400 + Math.min(1800, text.length * 80));
}

/* ---- 昼夜：新的天色像一滴墨，从按下的地方晕开 ---- */
let bypass = false;

function flip() {
  const native = document.querySelector(".tool-dark-light-toggle");
  if (!native) return;
  bypass = true;
  try {
    native.click();
  } finally {
    bypass = false;
  }
}

// 直接写在湖面上的字（标题、导航、页面抬头）。它们压着的是天，所以要等那一圈漫到了再换颜色
const ON_LAKE = [
  ".lake-title-col > span", ".lake-verse", ".lake-reading", ".lake-descend", ".lake-hero .social-contacts a", ".lake-hero .social-contacts a i",
  ".navbar-container .logo-title", ".navbar-container .logo-title h1", ".navbar-container .desktop .navbar-item > a", ".navbar-container .navbar-item.search i",
  ".lake-heading-plain", ".lake-heading .page-title-header", ".lake-heading-lede", ".archive-item-header",
  ".ferry-nav a", ".ferry-nav a i", ".ferry-routes h2", ".post-toc-wrap .toc-title", ".post-toc-wrap .nav-text", ".lake-lost > :is(p, h1)",
].join(",");

/** 导航上每个叫法下面那行小字是伪元素，要单独点名 */
const ON_LAKE_AFTER = ".navbar-container .desktop .nav-name";

/** 记下这些字现在的颜色；返回的函数在换完主题后调用，让每个字在那一圈漫到它的时候再变 */
function holdInk(x, y) {
  const nodes = [...document.querySelectorAll(ON_LAKE)]
    .filter((node) => {
      const r = node.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
    })
    .slice(0, 80);
  const before = nodes.map((node) => {
    const style = getComputedStyle(node);
    return { color: style.color, textShadow: style.textShadow };
  });
  const tails = [...document.querySelectorAll(ON_LAKE_AFTER)].filter((node) => node.offsetParent);
  const tailsBefore = tails.map((node) => getComputedStyle(node, "::after").color);
  const timing = (wait) => ({ duration: 380, delay: Math.max(0, wait * 1000 - 190), easing: "ease-in-out", fill: "backwards" });
  return () => {
    nodes.forEach((node, i) => {
      const style = getComputedStyle(node);
      const r = node.getBoundingClientRect();
      const wait = stage.lake.duskReaches(x, y, r.left + r.width / 2, r.top + r.height / 2);
      node.animate({ color: [before[i].color, style.color], textShadow: [before[i].textShadow, style.textShadow] }, timing(wait));
    });
    tails.forEach((node, i) => {
      const r = node.getBoundingClientRect();
      const wait = stage.lake.duskReaches(x, y, r.left + r.width / 2, r.bottom + 8);
      try {
        node.animate({ color: [tailsBefore[i], getComputedStyle(node, "::after").color] }, { ...timing(wait), pseudoElement: "::after" });
      } catch (_) { /* 不认 pseudoElement 的浏览器：小字直接换色 */ }
    });
  };
}

/**
 * 新的天色在湖的画布里从 (x, y) 晕开，水和花瓣一直在动。
 *
 * 换主题时浏览器要给整页重算一遍样式，这一步省不掉，但可以让它只占一帧：
 *   - 先换页面的颜色，再让那一圈开始晕。反过来的话，晕到一半会被这一步打断。
 *   - 换的那一瞬间关掉所有颜色过渡。量过：主题和这里一共有几百个元素带着 0.2 ~ 0.5 秒的过渡，
 *     让它们一起慢慢变色，接下来半秒里每一帧都要重算、重画，画面就一顿一顿的。
 * 所以卡片的颜色是一下子换过去的，慢慢晕开的是天，和写在天上的那几行字。
 */
export function toggleSky(x = window.innerWidth / 2, y = window.innerHeight / 2) {
  const toNight = !stage.night;
  sound.chord(toNight);
  const live = stage.moving;
  const releaseInk = live ? holdInk(x, y) : null;
  root.classList.add("lake-dusk");
  flip();
  if (!live || !stage.sweepSky(x, y, toNight)) stage.syncTheme(true);
  else releaseInk();
  syncDock();
  // 等换完的那一帧画出来，再把过渡还回去
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      root.classList.remove("lake-dusk");
      toast(toNight ? says.night : says.day);
    }),
  );
}

/**
 * 页面一直开着、钟走过了天亮或天黑的那一刻：天色自己换过去（和手动切换是同一个晕开的过程）。
 * 刚打开页面时该是什么天色，由 scripts/lakeside.js 注入在 head 最前面的那一小段决定，算法和这里一样。
 */
export function followClock() {
  const sky = { auto: true, dawn: 6, dusk: 18, ...(data.sky || {}) };
  if (sky.auto === false) return;
  const check = () => {
    if (document.hidden) return;
    const now = new Date();
    const hour = now.getHours();
    const day = hour >= sky.dawn && hour < sky.dusk;
    if (hour < sky.dawn) now.setDate(now.getDate() - 1);
    const id = (day ? "d" : "n") + now.toDateString();
    try {
      if (localStorage.getItem("lakeside-sky") === id) return;
      localStorage.setItem("lakeside-sky", id);
    } catch (_) {
      return;
    }
    if (stage.night === day) toggleSky();
  };
  setInterval(check, 30000);
  document.addEventListener("visibilitychange", check);
}

/* ---- 阅读进度条顶端的那一卷瑞士卷：页面滚多少，它就滚多少 ---- */
export function rollCake() {
  const bar = document.querySelector(".progress-bar-container .scroll-progress-bar");
  if (!bar) return;
  let queued = false;
  const turn = () => {
    queued = false;
    const room = document.documentElement.scrollHeight - window.innerHeight;
    const travelled = room > 0 ? (window.scrollY / room) * window.innerWidth : 0;
    // 半径 11 像素的东西滚过这段路，要转这么多
    bar.style.setProperty("--roll", `${(travelled / 11).toFixed(3)}rad`);
  };
  window.addEventListener("scroll", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(turn);
  }, { passive: true });
  turn();
}

/* ---- 左下角：昼夜、风、声 ---- */
let dock = null;

function syncDock() {
  if (!dock) return;
  const set = (act, icon, label, off) => {
    const button = dock.querySelector(`[data-act="${act}"]`);
    if (!button) return;
    button.querySelector("i").className = `fa-regular ${icon}`;
    button.querySelector("span").textContent = label;
    button.setAttribute("aria-label", label);
    button.classList.toggle("is-off", Boolean(off));
  };
  set("sky", stage.night ? "fa-sun-bright" : "fa-moon-stars", stage.night ? "切换到白天" : "切换到夜晚");
  set("wind", "fa-wind", prefs.motion ? "让风停下（暂停动画）" : "让风吹起来（恢复动画）", !prefs.motion);
  set("sound", sound.on ? "fa-bell" : "fa-bell-slash", sound.on ? "关掉湖边的声音" : "打开湖边的声音", !sound.on);
}

export function buildDock() {
  dock = document.createElement("div");
  dock.className = "lake-dock";
  dock.setAttribute("role", "group");
  dock.setAttribute("aria-label", "天色、风与声音");
  const acts = ["sky", "wind"].concat(data.effects?.sound === false ? [] : ["sound"]);
  // 小屏上收成一颗，点开才是三颗，免得挡住正文
  dock.innerHTML =
    `<button type="button" class="lake-dock-fold" aria-expanded="false" aria-label="天色、风与声音"><i class="fa-regular fa-water" aria-hidden="true"></i></button>` +
    acts.map((act) => `<button type="button" data-act="${act}"><i aria-hidden="true"></i><span></span></button>`).join("");
  const fold = dock.querySelector(".lake-dock-fold");
  const unfold = (open) => {
    dock.classList.toggle("is-open", open);
    fold.setAttribute("aria-expanded", String(open));
  };
  document.addEventListener("pointerdown", (event) => !dock.contains(event.target) && unfold(false), { passive: true });
  dock.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button === fold) return unfold(!dock.classList.contains("is-open"));
    const r = button.getBoundingClientRect();
    const act = button.dataset.act;
    if (act === "sky") toggleSky(r.left + r.width / 2, r.top + r.height / 2);
    if (act === "wind") setMotion(!prefs.motion);
    if (act === "sound") setSound(!sound.on);
  });
  document.body.append(dock);
  syncDock();
  let last = window.scrollY;
  window.addEventListener("scroll", () => {
    const y = window.scrollY;
    if (Math.abs(y - last) < 12) return;
    root.classList.toggle("lake-down", y > last && y > 160);
    if (y > last) unfold(false);
    last = y;
  }, { passive: true });
  prefs.onSystemChange(() => {
    stage.applyMotion();
    syncDock();
  });
}

function setMotion(on) {
  prefs.motion = on;
  stage.applyMotion();
  if (on) wind.gust(1.8, 1.8);
  syncDock();
  toast(on ? says.wind_on : says.wind_off);
}

async function setSound(on) {
  prefs.sound = on;
  await sound.toggle(on);
  syncDock();
  toast(on ? says.sound_on : says.sound_off);
}

/** 上次来的时候开着声音的话，等第一次点击再响（浏览器不许自动播放） */
export function resumeSound() {
  if (!prefs.sound || data.effects?.sound === false) return;
  const wake = (event) => {
    window.removeEventListener("click", wake, true);
    if (!sound.on && !event.target?.closest?.('[data-act="sound"]')) sound.toggle(true).then(syncDock);
  };
  window.addEventListener("click", wake, true);
}

/* ---- 键盘：Ctrl/⌘+K 或 / 搜索，D 昼夜，F 关窗，Esc 开窗 ---- */
export function bindKeys({ toggleWindow, isShut }) {
  document.addEventListener(
    "click",
    (event) => {
      if (bypass) return;
      const native = event.target?.closest?.(".tool-dark-light-toggle");
      if (!native) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      toggleSky(event.clientX || undefined, event.clientY || undefined);
    },
    { capture: true },
  );

  document.addEventListener("keydown", (event) => {
    if (!event.key || event.isComposing) return;
    const target = event.target;
    const typing = target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || "");
    const search = () => {
      const trigger = document.querySelector(".search-popup-trigger");
      if (!trigger) return;
      event.preventDefault();
      trigger.click();
    };
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "k") return search();
    if (key === "escape" && isShut()) return toggleWindow(false);
    if (typing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) return;
    if (key === "/") search();
    else if (key === "f" && document.querySelector(".post-page-container")) {
      event.preventDefault();
      toggleWindow(!isShut());
    } else if (key === "d") {
      const r = dock?.querySelector('[data-act="sky"]')?.getBoundingClientRect();
      toggleSky(r ? r.left + r.width / 2 : undefined, r ? r.top + r.height / 2 : undefined);
    }
  });
}

/* ---- 点击：水面起一圈波纹，带起几片花瓣 ---- */
export function bindTouches() {
  let kind = "mouse";
  const respond = (event) => {
    const el = event.target instanceof Element ? event.target : document.body;
    if (el.closest("input, textarea, select, .waline-container, .wl-editor, iframe")) return;
    const x = event.clientX;
    const y = event.clientY;
    if (!x && !y) return; // 键盘触发的点击没有位置
    // 读正文、选代码的时候收着点，只留一圈波纹
    let amount = 7;
    if (el.closest(".article-content, .drawer-notes, dialog")) amount = 2;
    if (el.closest("pre, code, figure.highlight, .code-container")) amount = 0;
    stage.touch(x, y, amount);
    sound.drop(x / window.innerWidth);
  };
  document.addEventListener("pointerdown", (event) => {
    kind = event.pointerType;
    if (kind === "mouse" && event.button === 0) respond(event);
  }, { passive: true });
  // 触屏等真正点下去再响应，滑动翻页不算
  document.addEventListener("click", (event) => kind !== "mouse" && respond(event), { passive: true, capture: true });
}
