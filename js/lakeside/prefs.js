/**
 * 访客的偏好：风停了没有、声音开了没有、捞到过哪些纸条。只存在访客自己的浏览器里。
 */
const KEY = "lakeside";

const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (_) {
    return {};
  }
};

const state = load();
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (_) {
    /* 隐私模式下存不了，就只记在这一次访问里 */
  }
};

export const prefs = {
  /** 系统要求「减少动态」时默认不动，但访客可以自己打开 */
  get motion() {
    return state.motion ?? !reduced.matches;
  },
  set motion(value) {
    state.motion = value;
    save();
  },
  get sound() {
    return Boolean(state.sound);
  },
  set sound(value) {
    state.sound = value;
    save();
  },
  get found() {
    return Array.isArray(state.found) ? state.found : [];
  },
  /** 收下一张纸条，返回是不是第一次见到它 */
  keep(id) {
    const found = this.found;
    if (found.includes(id)) return false;
    state.found = [...found, id];
    save();
    return true;
  },
  onSystemChange(handler) {
    reduced.addEventListener("change", () => {
      if (state.motion === undefined) handler();
    });
  },
};
