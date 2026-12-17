/**
 * 入口是 async 的模块脚本：取到就运行，不等整页解析完。
 * 页面底部有几个会卡住解析的脚本（访问统计、mermaid），湖面不必陪着等。
 * 所以有两个时刻：
 *   whenBody  正文已经在了，可以布置这一页
 *   whenPage  整页都在了，排在页脚后面的东西（文章右上的工具栏）这时才有
 */
const loading = () => document.readyState === "loading";

export const whenPage = new Promise((resolve) => {
  if (!loading()) resolve();
  else document.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
});

export const whenBody = new Promise((resolve) => {
  // 页脚的外框排在正文后面，它出现了，正文就齐了
  const there = () => !loading() || Boolean(document.querySelector(".main-content-footer"));
  if (there()) return resolve();
  const watcher = new MutationObserver(() => there() && done());
  const done = () => {
    watcher.disconnect();
    resolve();
  };
  watcher.observe(document.documentElement, { childList: true, subtree: true });
  whenPage.then(done);
});
