/**
 * 翻页：一阵风把旧的一页吹走，镜头走到湖边的另一处，新的一页顺着同一阵风落下来。
 *
 * 接在主题自带的 Swup 上。湖面和花瓣在容器外面，全程不停，所以看起来不是「换了一页」，
 * 而是「走到了另一个地方」。点开文章时，列表里的标题会一路走到文章页的标题上，返回时再走回来。
 */
import { stage, pageKind } from "./stage.js";
import { wind } from "./wind.js";
import { prefs } from "./prefs.js";
import { sound } from "./sound.js";
import data from "./data.js";

const root = document.documentElement;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const base = (data.root || "/").replace(/\/$/, "");
const ORDER = ["home", "categories", "tags", "archives", "bookmarks"];

/** 从地址猜出要去哪：种类、离湖畔有多深、在导航里排第几 */
function placeOf(url) {
  const path = decodeURI(new URL(url, window.location.href).pathname).slice(base.length);
  const page = Number((path.match(/\/page\/(\d+)/) || [])[1] || 1);
  if (/^\/\d{4}\/\d{2}\/\d{2}\//.test(path)) return { kind: "post", depth: 2, index: 0, page };
  const key = ORDER.slice(1).find((name) => path.startsWith(data.pages?.[name]?.path || `/${name}/`));
  if (!key) return { kind: page > 1 ? "list" : "home", depth: 0, index: 0, page };
  const inner = path.replace(/\/page\/\d+\/?$/, "/").split("/").filter(Boolean).length > 1;
  return { kind: inner ? "archives" : key, depth: inner ? 1 : 0, index: ORDER.indexOf(key), page };
}

function heading(from, to, visit) {
  if (visit.history?.popstate && visit.history.direction === "backwards") return -1;
  if (to.depth !== from.depth) return Math.sign(to.depth - from.depth);
  if (to.index !== from.index) return Math.sign(to.index - from.index);
  return to.page < from.page ? -1 : 1;
}

/* ---- 哪些东西一块一块地走 ---- */
const PIECES = [
  ".lake-hero > *",
  ".home-sidebar-container .sidebar-content", ".home-sidebar-container .sidebar-links",
  ".home-article-item", ".home-paginator",
  ".lake-heading", ".drawer", ".slip", ".slip-rest", ".archive-item", ".lake-back",
  ".ferry-nav", ".ferry-routes h2", ".ticket",
  ".article-title", ".article-header", ".article-content > *", ".toc-content-container",
  ".lake-lost > *", ".page-template-container", ".main-content-footer",
].join(",");

const inView = (node) => {
  const r = node.getBoundingClientRect();
  return r.bottom > 60 && r.top < window.innerHeight && r.height > 0;
};
const sheet = () => document.querySelector(".article-content-container");

/**
 * 把这一屏拆成会动的块。title 是要自己走过去的标题：
 * 装着它的卡片不能整体淡掉，否则标题也跟着没了，所以一层一层剥开，壳只淡底色，其余的照常走。
 */
function unpack(title) {
  const moving = [];
  const shells = sheet() ? [sheet()] : [];
  for (const piece of [...document.querySelectorAll(PIECES)].filter(inView).slice(0, 60)) {
    if (!title || !piece.contains(title)) {
      moving.push(piece);
      continue;
    }
    let node = piece;
    while (node && node !== title) {
      const inner = [...node.children].find((child) => child.contains(title));
      shells.push(node);
      moving.push(...[...node.children].filter((child) => child !== inner && inView(child)));
      node = inner;
    }
  }
  return { moving, shells };
}

function fadeShells(shells, opening, options) {
  for (const node of shells) {
    const now = getComputedStyle(node);
    const none = "rgba(0, 0, 0, 0)";
    const pair = (value, empty = none) => (opening ? [empty, value] : [value, empty]);
    node.animate(
      { backgroundColor: pair(now.backgroundColor), borderColor: pair(now.borderTopColor), boxShadow: pair(now.boxShadow, "none") },
      options,
    );
  }
}

/*
 * 离场和进场都只改透明度，不位移、不旋转。
 * 量过：文字只要在位移或旋转的动画里，边缘就是糊的，落定才清楚；只淡入淡出则和静止时一样清楚。
 * 「被风吹走」的感觉交给花瓣、风和镜头。
 */
function leave(title) {
  const { moving, shells } = unpack(title);
  const options = { duration: 200, easing: "ease-in", fill: "forwards" };
  moving.forEach((node, i) => {
    node.animate({ opacity: [getComputedStyle(node).opacity, 0] }, { ...options, delay: Math.min(i, 10) * 9 });
  });
  fadeShells(shells, false, options);
  return wait(250);
}

/** quick：按了后退、前进，是回到看过的地方，出现得快一些 */
function enter(title, quick) {
  document.querySelectorAll(".to-reveal").forEach((node) => inView(node) && node.classList.remove("to-reveal"));
  const { moving, shells } = unpack(title);
  const step = Math.min(quick ? 20 : 32, (quick ? 220 : 400) / Math.max(1, moving.length));
  moving.forEach((node, i) => {
    node.animate(
      { opacity: [0, getComputedStyle(node).opacity] },
      { duration: quick ? 360 : 460, delay: 20 + i * step, easing: "ease-out", fill: "backwards" },
    );
  });
  fadeShells(shells, true, { duration: quick ? 300 : 400, easing: "ease-out" });
}

/* ---- 标题一路走过去 ---- */
const samePath = (a, b) =>
  decodeURI(new URL(a, window.location.href).pathname) === decodeURI(new URL(b, window.location.href).pathname);

/** 返回要动的那个块级元素 */
function findTitle(kind, url) {
  if (kind === "post") {
    const title = document.querySelector("h1.article-title-regular");
    return title && inView(title) ? title : null;
  }
  const link = [...document.querySelectorAll(".home-article-title a, .archive-list-container a, .drawer-papers a")].find(
    (a) => samePath(a.href, url) && inView(a),
  );
  return link ? link.closest(".home-article-title") || link : null;
}

/** 量文字本身，而不是它外面那个框 */
function measure(node) {
  const text = node.querySelector("a, .article-title") || node;
  const range = document.createRange();
  range.selectNodeContents(text);
  const line = range.getClientRects()[0] || text.getBoundingClientRect();
  const style = getComputedStyle(text);
  return { left: line.left, top: line.top, size: parseFloat(style.fontSize), color: style.color };
}

/**
 * 新旧两页之间有一小段空档（Swup 在换内容，主题在重新布置），标题不能跟着消失：
 * 旧页被换掉之前，在原地留一个替身，等新页的标题从这里出发时再撤掉。
 */
function standIn(node) {
  const text = node.querySelector("a, .article-title") || node;
  const box = node.getBoundingClientRect();
  const frame = getComputedStyle(node);
  const type = getComputedStyle(text);
  const ghost = document.createElement("div");
  ghost.className = "lake-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.textContent = text.textContent.trim();
  Object.assign(ghost.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    padding: frame.padding,
    borderWidth: frame.borderWidth,
    textAlign: frame.textAlign,
    textWrap: frame.textWrap || "",
    fontFamily: type.fontFamily,
    fontSize: type.fontSize,
    fontWeight: type.fontWeight,
    lineHeight: type.lineHeight,
    letterSpacing: type.letterSpacing,
    color: type.color,
  });
  document.body.append(ghost);
  return ghost;
}

/**
 * 标题走过去：动的是替身，它滑向新标题的位置，一边走一边淡掉；
 * 真正的标题就在原位淡入，自始至终没有动过，所以落定的字是清楚的。
 * 新的一页里没有对应的标题时，替身原地淡掉。
 */
function carry(ghost, from, node) {
  if (!ghost) return;
  const gone = () => ghost.remove();
  if (!node) {
    ghost.animate({ opacity: [1, 0] }, { duration: 200, fill: "forwards" }).finished.then(gone, gone);
    return;
  }
  const to = measure(node);
  const box = ghost.getBoundingClientRect();
  ghost.style.transformOrigin = `${from.left - box.left}px ${from.top - box.top}px`;
  ghost
    .animate(
      {
        translate: ["0 0", `${to.left - from.left}px ${to.top - from.top}px`],
        scale: [1, to.size / from.size],
        opacity: [1, 0.85, 0],
        offset: [0, 0.35, 1],
      },
      { duration: 520, easing: "cubic-bezier(.3,.75,.15,1)", fill: "forwards" },
    )
    .finished.then(gone, gone);
  node.animate({ opacity: [0, 1] }, { duration: 420, delay: 150, easing: "ease-out", fill: "backwards" });
}

/* ---- 接到 Swup 上 ---- */
export function passage({ leaving, before, after, settled }) {
  const bind = (swup) => {
    if (!swup?.hooks) return;
    swup.options.animateHistoryBrowsing = true;
    const scrolling = swup.findPlugin?.("SwupScrollPlugin");
    if (scrolling) {
      scrolling.options.animateScroll = { betweenPages: false, samePageWithHash: prefs.motion, samePage: prefs.motion };
    }
    // 前进后退时滚动位置由插件恢复；离开网站前还给浏览器，刷新才回得到原处
    window.history.scrollRestoration = "manual";
    window.addEventListener("pagehide", () => (window.history.scrollRestoration = "auto"));
    window.addEventListener("pageshow", () => (window.history.scrollRestoration = "manual"));

    let trip = null;

    swup.hooks.on("visit:start", (visit) => {
      const from = placeOf(visit.from.url);
      const to = placeOf(visit.to.url);
      const dir = heading(from, to, visit);
      const moving = stage.moving;
      trip = { from, to, dir, moving, fromUrl: visit.from.url, toUrl: visit.to.url, origin: null, ghost: null, quick: Boolean(visit.history?.popstate) };
      leaving();
      // 后退、前进时滚动位置是后恢复的，等新的一页换上来再让镜头走，免得走两次
      if (!visit.history?.popstate) stage.depart(to.kind);
      sound.page();
      if (moving) {
        wind.gust(dir * 2.9, 1.05);
        stage.petals.surge(dir, 24);
      }
      const title = findTitle(from.kind, from.kind === "post" ? visit.from.url : visit.to.url);
      const pairs = (from.kind === "post") !== (to.kind === "post");
      trip.title = moving && pairs ? title : null;
    });

    swup.hooks.replace("animation:out:await", async () => {
      if (!trip?.moving) return;
      await leave(trip.title);
    });

    swup.hooks.before("content:replace", () => {
      if (trip?.title?.isConnected) {
        trip.origin = measure(trip.title);
        trip.ghost = standIn(trip.title);
      }
      if (trip?.moving) root.classList.add("lake-entering");
      before();
    });

    swup.hooks.on("page:view", () => {
      after();
      stage.arrive(pageKind());
    });

    swup.hooks.replace("animation:in:await", async () => {
      const now = trip;
      if (!now?.moving) return settled?.();
      // 等滚动位置恢复好再量
      await frame();
      await frame();
      settled?.();
      const title = now.origin && findTitle(now.to.kind, now.to.kind === "post" ? now.toUrl : now.fromUrl);
      enter(title, now.quick);
      carry(now.ghost, now.origin, title);
      root.classList.remove("lake-entering");
      await wait(160);
    });

    // 加载失败之类的意外，别把页面留在看不见的状态，也别留下替身
    swup.hooks.on("visit:end", () => {
      root.classList.remove("lake-entering");
      document.querySelectorAll(".lake-ghost").forEach((ghost) => ghost.getAnimations().length || ghost.remove());
    });
  };
  // 页面里有 <main id="swup">，Swup 还没建好的时候 window.swup 指的是那个元素，不能只看它有没有值
  const made = () => (window.swup?.hooks ? window.swup : null);
  if (made()) bind(made());
  else window.addEventListener("redefine:swup:ready", (event) => bind(event.detail?.swup || made()), { once: true });
}
