/**
 * 滚轮滚得顺一点。
 *
 * 鼠标滚轮是一格一格的，浏览器每格只给很短的一小段动画，连着滚的时候是一顿一顿的；
 * 首页的镜头又是跟着滚动一比一走的，于是整片湖也跟着一顿一顿。
 * 这里把滚轮要走的距离先记下来，再让页面像挂在一根阻尼弹簧上那样跟过去：
 * 速度是连续变化的，起步不突兀，收尾慢慢停，连着滚的时候每一格会顺着上一格的速度接上。
 *
 * 只接管鼠标滚轮。触控板、触屏、键盘、拖滚动条本来就是顺的，都不碰；
 * 指针下面有自己能滚的东西（代码块、目录、搜索结果）时也不碰。
 */
import { prefs } from "./prefs.js";

const STIFF = 10.5; // 越大跟得越紧，越小越「飘」
const root = document.documentElement;

/** 从指针下面的元素往上找：有没有在这个方向上还能自己滚的 */
function scrollsItself(node, dy) {
  for (let el = node; el && el !== document.body && el !== root; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const overflow = getComputedStyle(el).overflowY;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
  }
  return false;
}

export function glide() {
  let target = 0;
  let current = 0;
  let last = 0;
  let speed = 0;
  let frame = 0;
  let before = 0;

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const step = (now) => {
    const dt = Math.min(0.05, (now - before) / 1000);
    before = now;
    // 别的东西动了滚动条（键盘、拖动、翻页、点目录）：让给它
    if (Math.abs(window.scrollY - last) > 2) return stop();
    // 临界阻尼：不会冲过头再弹回来
    const x = STIFF * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const gap = current - target;
    const push = (speed + STIFF * gap) * dt;
    speed = (speed - STIFF * push) * decay;
    current = target + (gap + push) * decay;
    if (Math.abs(target - current) < 0.4 && Math.abs(speed) < 6) {
      current = target;
      speed = 0;
    }
    window.scrollTo({ top: current, behavior: "instant" });
    last = window.scrollY;
    frame = current === target ? 0 : requestAnimationFrame(step);
  };

  window.addEventListener(
    "wheel",
    (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || !prefs.motion) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      // 触控板发来的是一连串很小的像素值，本来就顺
      if (event.deltaMode === 0 && Math.abs(event.deltaY) < 40) return;
      if (document.querySelector("dialog[open]") || getComputedStyle(document.body).overflowY === "hidden" || getComputedStyle(root).overflowY === "hidden") return;
      if (scrollsItself(event.target, event.deltaY)) return;
      const room = root.scrollHeight - window.innerHeight;
      if (room <= 0) return;
      event.preventDefault();
      if (!frame) {
        target = current = window.scrollY;
        speed = 0;
      }
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? window.innerHeight : 1;
      target = Math.max(0, Math.min(room, target + event.deltaY * unit));
      if (!frame) {
        last = window.scrollY;
        before = performance.now();
        frame = requestAnimationFrame(step);
      }
    },
    { passive: false },
  );
}
