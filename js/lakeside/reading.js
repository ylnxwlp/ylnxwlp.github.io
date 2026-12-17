/**
 * 读文章：关窗、章节链接、读完之后的那一句、会开花的目录。
 */
import { stage } from "./stage.js";
import { wind } from "./wind.js";
import { toast } from "./ui.js";
import { afterword, el } from "./notes.js";
import { whenPage } from "./ready.js";
import data from "./data.js";

const root = document.documentElement;
const says = data.says || {};
const ui = data.ui || {};

/* ---- 关窗：只剩这一页 ---- */
export const isShut = () => root.classList.contains("lake-shut");

export function toggleWindow(shut, silent) {
  const next = Boolean(shut && document.querySelector(".post-page-container"));
  if (next === isShut()) return;
  root.classList.toggle("lake-shut", next);
  stage.setShut(next);
  if (!next) wind.gust(1.2, 1.4);
  document.querySelector(".lake-window")?.setAttribute("aria-pressed", String(next));
  if (!silent) toast(next ? says.window_shut : says.window_open);
}

let pill = null;
function buildPill() {
  if (pill) return;
  pill = el("button", "lake-reopen");
  pill.type = "button";
  pill.innerHTML = `<i class="fa-regular fa-house-window" aria-hidden="true"></i>`;
  pill.append(el("span", "", ui.reopen || "Esc"));
  pill.addEventListener("click", () => toggleWindow(false));
  document.body.append(pill);
}

function addWindowButton(signal) {
  const tools = document.querySelector(".post-tools-container .article-tools-list");
  if (!tools || tools.querySelector(".lake-window")) return;
  const item = el("li", "lake-window");
  item.tabIndex = 0;
  item.setAttribute("role", "button");
  item.setAttribute("aria-pressed", "false");
  item.setAttribute("aria-label", `${ui.shut}（F）`);
  item.title = `${ui.shut}（F）`;
  item.innerHTML = `<i class="fa-regular fa-house-window" aria-hidden="true"></i>`;
  item.addEventListener("click", () => toggleWindow(!isShut()), { signal });
  item.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") (event.preventDefault(), toggleWindow(!isShut()));
  }, { signal });
  tools.append(item);
}

/* ---- 章节链接 ---- */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    return false;
  }
}

function addAnchors(signal) {
  document
    .querySelectorAll(".article-content.markdown-body h2[id], .article-content.markdown-body h3[id]")
    .forEach((heading) => {
      if (heading.querySelector(".heading-anchor-btn")) return;
      const button = el("button", "heading-anchor-btn", "#");
      button.type = "button";
      button.title = ui.anchor || "";
      button.setAttribute("aria-label", ui.anchor || "");
      button.addEventListener("click", async () => {
        const hash = `#${encodeURIComponent(heading.id)}`;
        window.history.replaceState(window.history.state, "", hash);
        toast((await copy(`${window.location.origin}${window.location.pathname}${hash}`)) ? says.linked : says.failed);
      }, { signal });
      heading.append(button);
    });
}

/* ---- 目录是一根枝条，读到哪里花开到哪里 ---- */
function growBranch(signal) {
  const list = document.querySelector(".toc-content-container .post-toc ol.nav");
  if (!list) return;
  const links = [...list.querySelectorAll("a.nav-link")];
  const targets = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  let queued = false;
  const update = () => {
    queued = false;
    const line = window.innerHeight * 0.34;
    let current = -1;
    targets.forEach((t, i) => t && t.getBoundingClientRect().top <= line && (current = i));
    const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (bottom) current = links.length - 1;
    links.forEach((a, i) => {
      a.classList.toggle("is-open", i <= current);
      a.classList.toggle("is-here", i === current);
    });
    const here = links[current];
    const top = list.getBoundingClientRect().top;
    const grown = here ? here.getBoundingClientRect().top - top + here.offsetHeight / 2 : 0;
    list.style.setProperty("--grown", `${grown.toFixed(1)}px`);
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };
  update();
  window.addEventListener("scroll", queue, { passive: true, signal });
  window.addEventListener("resize", queue, { passive: true, signal });
}

/* ---- 读到最后：进度条顶端的瑞士卷轻轻跳一下。每篇只跳一次，不弹任何提示 ---- */
function reachTheEnd(signal) {
  const bar = document.querySelector(".progress-bar-container .scroll-progress-bar");
  let done = false;
  const check = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    // 太短的文章一打开就在底了，不算
    if (done || room < window.innerHeight * 1.2 || window.scrollY < room - 6) return;
    done = true;
    if (!bar) return;
    bar.classList.add("is-done");
    setTimeout(() => bar.classList.remove("is-done"), 1100);
  };
  window.addEventListener("scroll", check, { passive: true, signal });
}

export function reading(signal) {
  if (!document.querySelector(".post-page-container")) return;
  reachTheEnd(signal);
  buildPill();
  // 工具栏排在页脚后面，第一次打开时要等整页解析完才有
  whenPage.then(() => !signal.aborted && addWindowButton(signal));
  addAnchors(signal);
  growBranch(signal);
  afterword(signal);
}

/** 主题自己会把代码复制好，这里只负责回一句话 */
export function confirmCopies() {
  document.addEventListener("click", (event) => {
    if (event.target?.closest?.(".copy-button")) toast(says.copied);
  });
}
