/**
 * 每翻到一页都要重新布置的东西：导航、问候、卡片上的光、逐个浮现、会晃的花签。
 */
import { stage } from "./stage.js";
import { wind } from "./wind.js";
import { prefs } from "./prefs.js";
import { fillDrawer } from "./notes.js";
import data from "./data.js";

const pages = Object.values(data.pages || {});
const canHover = window.matchMedia("(hover: hover)").matches;

/* ---- 导航：叫法下面写清楚它实际上是什么；那一道光会从上一页滑过来 ---- */
let lastMark = null;

function dressNav(signal) {
  const list = document.querySelector(".navbar-container .desktop .navbar-list");
  const root = (data.root || "/").replace(/\/$/, "");
  const nameOf = (href) => pages.find((p) => root + p.path === new URL(href, window.location.href).pathname);
  document.querySelectorAll(".navbar-item > a, .drawer-navbar-item > a").forEach((a) => {
    const info = nameOf(a.href);
    if (!info || a.dataset.plain) return;
    a.dataset.plain = info.plain;
    // 桌面导航里的叫法是光秃秃的一段文字：包一层，小字才能挂在这两个字的正下方，
    // 而不是连图标一起算的正中（那样看上去是歪的）
    let name = a.querySelector("span");
    if (!name) {
      const text = [...a.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (text) {
        name = document.createElement("span");
        name.className = "nav-name";
        name.textContent = text.textContent.trim();
        text.replaceWith(name);
      }
    }
    name?.setAttribute("data-plain", info.plain);
    a.setAttribute("aria-label", `${info.name}（${info.plain}）`);
  });
  document.querySelectorAll(".search-popup-trigger").forEach((trigger) => {
    if (trigger.tabIndex === 0) return;
    trigger.tabIndex = 0;
    trigger.setAttribute("role", "button");
    trigger.setAttribute("aria-label", "搜索（/）");
    trigger.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") (event.preventDefault(), trigger.click());
    }, { signal });
  });
  if (!list || !list.offsetParent) return;

  // 文章页和 404 不属于任何一处，不点亮
  const here = window.location.pathname.slice(root.length);
  const section = pages.find((p) => (p.path === "/" ? /^\/(page\/\d+\/?)?$/.test(here) : here.startsWith(p.path)));
  const items = [...list.querySelectorAll(".navbar-item > a")];
  const current = section && items.find((a) => new URL(a.href).pathname === root + section.path);
  items.forEach((a) => a.classList.toggle("active", a === current));

  const mark = document.createElement("li");
  mark.className = "nav-mark";
  mark.setAttribute("aria-hidden", "true");
  list.append(mark);
  const to = (a, instant) => {
    mark.classList.toggle("is-instant", Boolean(instant));
    if (!a) return mark.classList.remove("is-on");
    const x = a.parentElement.offsetLeft + a.offsetLeft;
    mark.classList.add("is-on");
    mark.style.width = `${a.offsetWidth}px`;
    mark.style.transform = `translateX(${x}px)`;
    return { x, width: a.offsetWidth };
  };
  if (lastMark) {
    mark.classList.add("is-on", "is-instant");
    mark.style.width = `${lastMark.width}px`;
    mark.style.transform = `translateX(${lastMark.x}px)`;
    void mark.offsetWidth;
  }
  lastMark = to(current, !lastMark) || null;
  // 字体换上、窗口变宽窄之后位置会变，重新对一次
  const settle = () => {
    if (signal.aborted || !current) return;
    const x = current.parentElement.offsetLeft + current.offsetLeft;
    if (lastMark && lastMark.x === x && lastMark.width === current.offsetWidth) return;
    lastMark = to(current, true) || null;
  };
  document.fonts?.ready.then(settle);
  window.addEventListener("resize", settle, { passive: true, signal });
  list.addEventListener("pointerover", (event) => {
    const a = event.target.closest(".navbar-item > a");
    if (a) to(a);
  }, { signal });
  list.addEventListener("pointerleave", () => to(current), { signal });
}

/* ---- 问候 ---- */
function greet() {
  const line = document.querySelector(".home-sidebar-container .announcement");
  if (!line || line.querySelector(".greeting")) return;
  const hour = new Date().getHours();
  const found = (data.hours || []).find((h) => hour >= h.from && hour < h.to);
  if (!found) return;
  const greeting = document.createElement("span");
  greeting.className = "greeting";
  greeting.textContent = found.text;
  line.prepend(greeting);
}

/* ---- 头像上方的光环：一圈外环，里面两道朝相反方向转的弧，旁边偶尔亮起一粒星 ---- */
const HALO = `<svg viewBox="0 0 120 46" focusable="false">
  <defs><linearGradient id="lake-halo-ink" x1="0" y1="0" x2="1" y2="0"><stop class="halo-a" offset="0"/><stop class="halo-b" offset=".55"/><stop class="halo-c" offset="1"/></linearGradient></defs>
  <ellipse class="halo-ring" cx="60" cy="23" rx="52" ry="12.5"/>
  <ellipse class="halo-arc" cx="60" cy="23" rx="38" ry="8.8" pathLength="100"/>
  <ellipse class="halo-arc is-inner" cx="60" cy="23" rx="24" ry="5.4" pathLength="100"/>
  <path class="halo-star" d="M11 3.5l1.1 3 3 1.1-3 1.1-1.1 3-1.1-3-3-1.1 3-1.1z"/>
  <path class="halo-star" style="animation-delay:-1.3s" d="M106 26l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z"/>
  <path class="halo-star" style="animation-delay:-2.4s" d="M88 1l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>
</svg>`;

function crown() {
  if (data.effects?.halo === false) return;
  document.querySelectorAll(".home-sidebar-container .sidebar-content .avatar").forEach((avatar) => {
    if (avatar.querySelector(".lake-halo")) return;
    const halo = document.createElement("span");
    halo.className = "lake-halo";
    halo.setAttribute("aria-hidden", "true");
    halo.innerHTML = HALO;
    avatar.append(halo);
  });
}

/* ---- 光跟着指针走 ---- */
function lightCards(signal) {
  if (!canHover) return;
  document.querySelectorAll(".home-article-item, .ticket, .sidebar-content").forEach((card) => {
    card.classList.add("lit");
    card.addEventListener("pointermove", (event) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${event.clientX - r.left}px`);
      card.style.setProperty("--my", `${event.clientY - r.top}px`);
    }, { passive: true, signal });
  });
}

/* ---- 滚到了才浮现。第一屏里的不处理，它们由翻页动画负责。
 *      要等滚动位置定下来再调用（按后退回来时，位置是后恢复的） ---- */
export function reveal(signal) {
  if (!prefs.motion || !("IntersectionObserver" in window)) return;
  const items = [
    ...document.querySelectorAll(".home-article-item, .archive-item a, .archive-item-header, .ticket, .lake-afterword, .article-nav"),
  ].filter((node) => node.getBoundingClientRect().top > window.innerHeight * 0.98);
  if (!items.length) return;
  items.forEach((node) => node.classList.add("to-reveal"));
  const watcher = new IntersectionObserver(
    (entries) => {
      entries.filter((entry) => entry.isIntersecting).forEach((entry, i) => {
        entry.target.style.setProperty("--wait", `${Math.min(i, 5) * 60}ms`);
        entry.target.classList.replace("to-reveal", "revealed");
        watcher.unobserve(entry.target);
      });
    },
    { threshold: 0.05, rootMargin: "0px 0px -40px 0px" },
  );
  items.forEach((node) => watcher.observe(node));
  signal.addEventListener("abort", () => watcher.disconnect());
}

/* ---- 花签：一张一张都是小摆锤，风大了会自己翻面 ---- */
function hangSlips(signal) {
  const list = document.querySelector(".slips");
  if (!list) return;
  const slips = [...list.querySelectorAll(".slip")].map((node, i) => ({
    node,
    a: (i % 2 ? 1 : -1) * 2,
    v: 0,
    k: 9 + ((i * 37) % 10) * 0.5,
    phase: (i * 1.7) % 6.28,
    give: 0.75 + ((i * 13) % 7) * 0.08,
    flipped: 0,
  }));
  list.addEventListener("pointermove", (event) => {
    const node = event.target.closest(".slip");
    const slip = node && slips.find((s) => s.node === node);
    if (slip && stage.moving) slip.v += Math.max(-14, Math.min(14, event.movementX)) * 1.6;
  }, { passive: true, signal });

  let time = 0;
  const off = stage.onFrame((dt) => {
    if (!dt) return;
    time += dt;
    for (const s of slips) {
      const rest = wind.x * 6.5 * s.give + Math.sin(time * 0.8 + s.phase) * 0.9;
      s.v += ((rest - s.a) * s.k - s.v * 1.5) * dt;
      s.a += s.v * dt;
      s.node.style.setProperty("--swing", `${s.a.toFixed(2)}deg`);
      if (s.flipped > 0) {
        s.flipped -= dt;
        if (s.flipped <= 0) s.node.classList.remove("is-flipped");
      } else if (wind.x > 0.95 && Math.random() < dt * 0.5 * (wind.x - 0.6)) {
        s.flipped = 1.8 + Math.random() * 2;
        s.node.classList.add("is-flipped");
      }
    }
  });
  signal.addEventListener("abort", off);
}

export function dress(signal) {
  dressNav(signal);
  greet();
  crown();
  lightCards(signal);
  hangSlips(signal);
  fillDrawer();
}
