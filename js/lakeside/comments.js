/**
 * 留言簿（giscus）。
 *
 * 评论的窗口是 giscus.app 嵌进来的一个 iframe，里面是别人家的页面：
 *   - 往里面递东西只能靠 postMessage；
 *   - 它的样式只能整份交给它一个样式表的地址，而且必须是公开的 https 地址
 *     （它在自己的页面里用 <link> 去取，取不到本机的文件）。
 *
 * 所以配色分两种情况：
 *   线上      用自己的两份样式 css/giscus-day.css / giscus-night.css，跟着页面的昼夜换；
 *   本地预览  自己的样式它取不到。线上已经部署过这两份样式的话就借线上的那一份来看，
 *             还没部署过就退回 giscus 自带的两套（颜色是 GitHub 的蓝和绿，只是为了能看）。
 *
 * 模板在 theme-overrides/layout/components/comments/giscus.ejs，那里说明了文章和讨论帖是怎么对上的。
 */
import data from "./data.js";

const GISCUS = "https://giscus.app";
const BUILT_IN = { day: "noborder_light", night: "transparent_dark" };
const root = document.documentElement;
const ready = new WeakSet(); // 已经加载完、听得见 postMessage 的窗口

const isLocal = window.location.protocol !== "https:" || /^(localhost$|127\.|0\.0\.0\.0$|\[::1\]$)/.test(window.location.hostname);
/** 自己的样式从哪个站点取。线上就是本站；本地预览时先当它没有，问过线上之后再说 */
let skinOrigin = isLocal ? null : window.location.origin;

const host = () => document.querySelector("#lake-comments");
const frame = () => document.querySelector("#lake-comments iframe.giscus-frame");

/** 这一刻该用哪一套配色 */
function skinNow(node = host()) {
  const which = root.classList.contains("dark") ? "night" : "day";
  const path = node?.dataset[which === "night" ? "skinNight" : "skinDay"];
  return skinOrigin && path ? new URL(path, skinOrigin).href : BUILT_IN[which];
}

/** 让已经在页面上的窗口换成这一刻该用的配色 */
function apply() {
  const node = frame();
  if (!node) return;
  const want = skinNow();
  let now = node.dataset.skin;
  if (!now) {
    try {
      now = new URL(node.src).searchParams.get("theme");
    } catch (_) { /* 还没有地址 */ }
  }
  node.dataset.skin = want;
  if (now === want) return;
  if (ready.has(node)) {
    node.contentWindow.postMessage({ giscus: { setConfig: { theme: want } } }, GISCUS);
  } else {
    // 还没加载完（它是滚到附近才开始加载的）：直接改它要去的地址
    try {
      const url = new URL(node.src);
      url.searchParams.set("theme", want);
      node.src = url.href;
    } catch (_) { /* 等它加载完再说 */ }
  }
}

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  // 窗口里传出第一句话，就说明它准备好了
  window.addEventListener("message", (event) => {
    if (event.origin !== GISCUS || typeof event.data !== "object" || !event.data?.giscus) return;
    const node = frame();
    if (!node || node.contentWindow !== event.source) return;
    ready.add(node);
    apply();
  });
  // 页面换天色，它跟着换
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ["class"] });
  // 本地预览：问一下线上有没有部署过自己的样式
  if (isLocal && data.site) {
    const online = String(data.site).replace(/\/$/, "");
    fetch(`${online}/css/giscus-day.css`, { method: "HEAD" })
      .then((response) => {
        if (!response.ok) return;
        skinOrigin = online;
        apply();
      })
      .catch(() => {});
  }
}

/** 这一页有留言簿的话，把它请出来。每换一页调用一次 */
export function comments() {
  const node = host();
  if (!node || node.dataset.on) return;
  node.dataset.on = "1";
  wire();
  const d = node.dataset;
  const script = document.createElement("script");
  script.src = `${GISCUS}/client.js`;
  script.async = true;
  script.crossOrigin = "anonymous";
  const options = {
    repo: d.repo,
    repoId: d.repoId,
    category: d.category,
    categoryId: d.categoryId,
    mapping: "specific",
    term: d.term,
    strict: "1",
    reactionsEnabled: d.reactions,
    emitMetadata: "0",
    inputPosition: d.inputPosition,
    theme: skinNow(node),
    lang: d.lang,
    loading: d.loading,
  };
  Object.entries(options).forEach(([key, value]) => {
    if (value) script.dataset[key] = value;
  });
  node.after(script);
}
