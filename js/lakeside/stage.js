/**
 * 舞台：把湖、风、花瓣接到一起，管每一帧，也管镜头停在哪里。
 * 这一层在 #swup 外面，翻页时不会被换掉，只有镜头会动。
 */
import { Lake } from "./scene.js";
import { Petals, PetalPainter } from "./petals.js";
import { wind } from "./wind.js";
import { prefs } from "./prefs.js";
import data from "./data.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * 每个页面是湖边的一个位置。
 * pan 0 = 抬头望向远处，1 = 低头看水；yaw 左右；veil 是蒙在景上的一层薄雾，分 [昼, 夜]，让景稍微退到字后面；
 * blur 是把景抹虚，现在每一页都是 0：底图在大屏幕上本来就要放大，再抹就糊了，退到后面只靠那层薄雾。
 * back / front 是文字后面、前面各有多少花瓣；quiet 是前层花瓣经过正文时还剩多少。
 *
 * scroll：这一页的镜头跟着滚动走。往下滚 span 个屏高，镜头从上面的样子匀速走到 to 的样子。
 *         水线上移得比页面慢，所以远处的山像是真的在远处。
 */
const POSES = {
  home: {
    pan: 0, yaw: 0, zoom: 1.04, blur: 0, veil: [0, 0], back: 62, front: 26, quiet: 1,
    scroll: { span: 1.25, to: { pan: 0.6, zoom: 1.1, blur: 0, veil: [0.1, 0.07], back: 46, front: 12, quiet: 0.3 } },
  },
  list: { pan: 0.6, yaw: 0, zoom: 1.1, blur: 0, veil: [0.1, 0.07], back: 46, front: 12, quiet: 0.3 },
  post: { pan: 0.6, yaw: 0.02, zoom: 1.12, blur: 0, veil: [0.22, 0.15], back: 34, front: 8, quiet: 0.06 },
  categories: { pan: 0.52, yaw: -0.115, zoom: 1.14, blur: 0, veil: [0.08, 0.06], back: 46, front: 12, quiet: 0.45 },
  tags: { pan: 0.34, yaw: 0.05, zoom: 1.12, blur: 0, veil: [0.05, 0.04], back: 56, front: 18, quiet: 0.6 },
  archives: { pan: 0.5, yaw: -0.03, zoom: 1.12, blur: 0, veil: [0.09, 0.06], back: 46, front: 12, quiet: 0.35 },
  bookmarks: { pan: 0.44, yaw: 0.05, zoom: 1.12, blur: 0, veil: [0.08, 0.06], back: 46, front: 12, quiet: 0.35 },
  lost: { pan: 0, yaw: 0, zoom: 1.08, blur: 0, veil: [0.04, 0], back: 62, front: 22, quiet: 1 },
  page: { pan: 0.6, yaw: 0, zoom: 1.1, blur: 0, veil: [0.12, 0.09], back: 40, front: 10, quiet: 0.2 },
};

const KINDS = [
  [".lake-hero", "home"],
  [".home-content-container", "list"],
  [".post-page-container", "post"],
  [".cabinet", "categories"],
  [".slips", "tags"],
  [".archive-container", "archives"],
  [".ferry", "bookmarks"],
  [".lake-lost", "lost"],
  [".category-post-list, .tag-post-list", "archives"],
];

export const pageKind = () => (KINDS.find(([selector]) => document.querySelector(selector)) || [0, "page"])[1];

/** 跟不上时一档一档退让：先省看不出来的，实在不行才动画布的像素 */
const LEVELS = [
  { quality: 1, sim: 120, petals: 1 },
  { quality: 1, sim: 60, petals: 0.75 },
  { quality: 0.88, sim: 60, petals: 0.7 },
  { quality: 0.76, sim: 60, petals: 0.55 },
];

class Stage {
  constructor() {
    this.kind = "page";
    this.shut = false;
    this.alive = false;
    this.leaving = false;
    this.sweeping = null;
    this.listeners = new Set();
    this.last = 0;
    this.scrollY = window.scrollY;
    this.docHeight = 0;
    this.arrivedAt = -1e6;
    this.busyUntil = 0;
    this.calls = 0;
    this.density = clamp(Number(data.effects?.petals ?? 1), 0, 1.6);
    this.gov = { gaps: [], level: 0, hot: 0, calm: 0 };
  }

  get night() {
    return document.documentElement.classList.contains("dark");
  }

  get moving() {
    return this.alive && prefs.motion;
  }

  /**
   * after：等正文解析出来，才知道这是湖边的哪一处。
   * curtain()：为真时先合着幕，等 open() 再从水线拉开。
   * 结果也留在 this.ready 上，别处可以等它。
   */
  start(options = {}) {
    this.ready = this._start(options);
    return this.ready;
  }

  async _start({ after, curtain }) {
    const root = document.documentElement;
    const canvas = document.getElementById("lake");
    // 入口脚本是 async 的，万一跑在样式表前面，量出来的尺寸会是错的
    const sheet = document.querySelector('link[rel="stylesheet"][href*="css/custom.css"]');
    if (sheet && !sheet.sheet) {
      await new Promise((done) => ["load", "error"].forEach((name) => sheet.addEventListener(name, done, { once: true })));
    }
    try {
      if (!canvas) throw new Error("canvas missing");
      // 底图和图里各处的位置都可以在 lakeside.yml 的 scene 里换
      const scene = data.scene || {};
      const file = (name) => (name ? `${data.root}${String(name).replace(/^\//, "")}` : undefined);
      const images = {
        day: { src: file(scene.day?.image || "images/banner-light.jpg"), large: file(scene.day?.large) },
        night: { src: file(scene.night?.image || "images/banner-dark.jpg"), large: file(scene.night?.large) },
      };
      const { image: _d, large: _dl, ...day } = scene.day || {};
      const { image: _n, large: _nl, ...night } = scene.night || {};
      this.lake = new Lake(canvas, images, { day, night });
      const front = document.createElement("canvas");
      front.id = "petals";
      front.setAttribute("aria-hidden", "true");
      document.body.append(front);
      this.front = front;
      this.gl = front.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, depth: false });
      this.painters = { back: new PetalPainter(this.lake.gl), front: new PetalPainter(this.gl) };
      canvas.addEventListener("webglcontextrestored", () => this.painters.back.init());
      front.addEventListener("webglcontextlost", (event) => event.preventDefault());
      front.addEventListener("webglcontextrestored", () => this.painters.front.init());
    } catch (error) {
      console.info("[lakeside] 这个浏览器没有 WebGL2，湖面换成静态图。", error.message);
      this.lake = null;
      root.classList.remove("lake-wait");
      root.classList.add("no-lake");
      return false;
    }

    this.petals = new Petals();
    this.petals.density = this.density;
    this.petals.feathers = data.effects?.feathers !== false;
    this.petals.onLand = (p) => this.lake.drop(p.x, p.y, 0.16 + p.z * 0.3, 0.008);
    this.resize();
    this.lake.pose.mix = this.lake.goal.mix = this.night ? 1 : 0;

    try {
      await Promise.all([this.lake.load(this.night ? "night" : "day"), after]);
    } catch (error) {
      root.classList.remove("lake-wait");
      root.classList.add("no-lake");
      this.lake = null;
      return false;
    }

    this.arrive(pageKind(), true);
    this.alive = true;
    this.startedAt = performance.now();
    root.classList.remove("lake-wait", "no-lake");
    root.classList.add("lake-on");
    this._listen();
    if (curtain?.()) this.lake.pose.open = this.lake.goal.open = 0;
    else this.petals.fill();
    this.applyMotion();
    return true;
  }

  open(instant) {
    if (!this.lake) return;
    this.lake.goal.open = 1;
    if (instant) this.lake.pose.open = 1;
  }

  _listen() {
    let timer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // 手机收起地址栏也会触发 resize，高度小变动不重建
        const w = window.innerWidth;
        if (w === this.lake.width && Math.abs(window.innerHeight - this._vh) < 130) return;
        this.resize();
        this.refresh();
      }, 120);
    });
    window.addEventListener("scroll", () => !this.moving && this.still(), { passive: true });
    document.addEventListener("visibilitychange", () => (document.hidden ? this._pause() : this.applyMotion()));
    new MutationObserver(() => this.syncTheme()).observe(document.documentElement, { attributeFilter: ["class"] });
    if ("ResizeObserver" in window) new ResizeObserver(() => this._measure()).observe(document.body);

    let lastMove = 0;
    let px = 0;
    let py = 0;
    window.addEventListener(
      "pointermove",
      (event) => {
        if (!this.moving || event.pointerType === "touch") return;
        const now = event.timeStamp;
        const dt = Math.max(8, now - lastMove) / 1000;
        const fresh = now - lastMove < 120;
        this.lake.move(event.clientX, event.clientY);
        this.petals.move(
          event.clientX, event.clientY,
          fresh ? (event.clientX - px) / dt : 0, fresh ? (event.clientY - py) / dt : 0, now,
        );
        lastMove = now;
        px = event.clientX;
        py = event.clientY;
      },
      { passive: true },
    );
  }

  _measure() {
    this.docHeight = document.documentElement.scrollHeight;
    const zone = document.querySelector(".article-content-container, .main-content");
    if (zone && this.petals) {
      const r = zone.getBoundingClientRect();
      this.petals.quietZone = [r.left, r.right];
    }
  }

  resize() {
    if (!this.lake) return;
    this._vh = window.innerHeight;
    this.lake.resize();
    const { width, height } = this.lake;
    this.petals.resize(width, height);
    this._sizeFront();
    document.documentElement.style.setProperty("--lake-horizon", this.lake.horizon(0).toFixed(4));
    this._measure();
  }

  _sizeFront() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * (this.lake.quality < 0.75 ? 0.75 : 1);
    this.front.width = Math.round(this.lake.width * dpr);
    this.front.height = Math.round(this.lake.height * dpr);
  }

  /** 点了链接，新的一页还没换上来：镜头先朝那一页开头的样子走过去 */
  depart(kind) {
    if (!this.lake) return;
    this.kind = kind;
    this.leaving = true;
    this.arrivedAt = performance.now();
    this.busyUntil = this.arrivedAt + 2600;
    this._camera();
  }

  /** 换了一个页面 */
  arrive(kind, instant) {
    this.kind = kind;
    this.leaving = false;
    this.arrivedAt = instant ? -1e6 : performance.now();
    this.busyUntil = performance.now() + 2000;
    this._measure();
    if (!this.lake) return;
    this.scrollY = window.scrollY;
    this._camera();
    if (instant) this.lake.snap();
    if (this.alive && !this.moving) this.still();
  }

  /** 关窗读书：花瓣停下，景再退一步 */
  setShut(shut) {
    this.shut = shut;
    this.arrivedAt = performance.now();
    this.refresh();
  }

  refresh() {
    if (!this.lake) return;
    this._camera();
    if (this.alive && !this.moving) this.still();
  }

  /** 昼夜交替：新的天色从 (x, y) 晕开。不能晕（没有湖、风停了）时返回 false，由 syncTheme 直接换 */
  sweepSky(x, y, night) {
    if (!this.lake || !this.moving) return false;
    const to = night ? 1 : 0;
    this.sweeping = to;
    this.lake.ensure(night ? "night" : "day").then(
      () => this.sweeping === to && this.lake.sweep(x, y, to),
      () => {
        this.sweeping = null;
        this.syncTheme(true);
      },
    );
    return true;
  }

  syncTheme(instant) {
    if (!this.lake) return;
    const goal = this.night ? 1 : 0;
    // 这一次由晕开的那一圈负责
    if (this.sweeping === goal && !instant) return;
    this.sweeping = null;
    if (this.lake.goal.mix === goal && !this.lake.dusk && !instant) return;
    this.lake.dusk = null;
    this.lake.look({ mix: goal });
    this.lake.ensure(goal ? "night" : "day").then(() => !this.moving && this.still()).catch(() => {});
    if (instant || !this.moving) {
      this.lake.pose.mix = goal;
      this._camera();
      this.lake.pose.veil = this.lake.goal.veil;
      this._draw();
    }
  }

  applyMotion() {
    document.documentElement.classList.toggle("lake-still", !prefs.motion);
    if (!this.alive) return;
    if (prefs.motion && !document.hidden) {
      if (this.raf) return;
      this.last = performance.now();
      this.gov.gaps.length = 0;
      this.raf = requestAnimationFrame((t) => this._tick(t));
      if (!this.petals.back.length) this.petals.fill();
    } else {
      this._pause();
      if (!document.hidden) this.still();
    }
  }

  _pause() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** 不动的时候也要好看：一张挑过位置的静止画面 */
  still() {
    if (!this.alive || this._stillQueued) return;
    this._stillQueued = true;
    requestAnimationFrame(() => {
      this._stillQueued = false;
      if (this.moving) return;
      this.scrollY = window.scrollY;
      this._camera(true);
      this.lake.snap();
      this.lake.pose.open = 1;
      if (!this.lake.time) this.lake.time = 12;
      this.petals.horizon = this.lake.horizon();
      this.petals.night = this.lake.pose.mix;
      this.petals.still();
      this._draw();
      this.listeners.forEach((fn) => fn(0, performance.now()));
    });
  }

  _camera(fixed) {
    const pose = POSES[this.kind];
    const link = pose.scroll;
    const vh = this._vh || window.innerHeight;
    // 新的一页还没换上来的时候，按「已经到了它的开头」来算
    const y = this.leaving ? 0 : this.scrollY;
    // 往下滚多少，镜头就低多少：一一对应，匀速
    let t = link ? clamp(y / (link.span * vh), 0, 1) : 0;
    if (fixed && link) t = y > vh * 0.5 ? 1 : 0;
    const to = link ? link.to : pose;
    const pick = (key) => mix(pose[key], to[key] ?? pose[key], t);
    const nightness = this.lake.nightness;
    const veil = (p) => mix(p.veil[0], p.veil[1], nightness);
    const goal = {
      pan: pick("pan"),
      yaw: pick("yaw"),
      zoom: pick("zoom"),
      blur: pick("blur"),
      veil: mix(veil(pose), veil(to), t),
    };
    if (this.shut) {
      goal.veil = Math.max(goal.veil, mix(0.72, 0.6, nightness));
      goal.blur = 2.2;
    }
    if (!fixed && this.lake.pointer.seen && (this.kind === "home" || this.kind === "lost")) {
      goal.yaw += (this.lake.pointer.x - 0.5) * 0.02 * (1 - t);
    }
    // 刚走到这一页的头一秒多是「走过来」，慢慢的；之后镜头贴着滚动走，不拖
    const since = (performance.now() - this.arrivedAt) / 1000;
    goal.follow = !this.leaving && since > 1.5;
    goal.rate = mix(3.1, 14, smooth(0.7, 1.5, since));
    this.lake.look(goal);
    const hidden = this.shut || this.lake.goal.open < 1;
    this.petals.setTarget(hidden ? 0 : pick("back"), hidden ? 0 : pick("front"));
    this.petals.quiet = pick("quiet");
    this.petals.branches = this.kind === "home" && nightness < 0.5 && t < 0.4;
  }

  _tick(now) {
    this.raf = requestAnimationFrame((t) => this._tick(t));
    const gap = now - this.last;
    if (gap < 11) return; // 高刷屏上不必跑满
    this.last = now;
    const dt = Math.min(gap / 1000, 1 / 20);
    this._watch(gap, now);

    const y = window.scrollY;
    const dy = y - this.scrollY;
    this.scrollY = y;
    if (dy && Math.abs(dy) < 400) {
      this.petals.scrolled(dy);
      wind.lift = clamp(wind.lift - dy * 0.012, -2.2, 2.2);
    }

    wind.update(dt);
    this._camera();
    this.lake.step(dt, wind.x);
    if (this.sweeping !== null && !this.lake.dusk && this.lake.pose.mix === this.sweeping) this.sweeping = null;
    this.petals.horizon = this.lake.horizon();
    this.petals.night = this.lake.nightness;
    this.petals.update(dt);
    this._draw();
    this.listeners.forEach((fn) => fn(dt, now));
  }

  _draw() {
    const { lake, petals, painters, gl, front } = this;
    const view = { width: lake.width, height: lake.height, night: lake.nightness };
    lake.draw();
    if (lake.ready && !lake.lost && lake.pose.open > 0.6) {
      lake.gl.viewport(0, 0, lake.canvas.width, lake.canvas.height);
      painters.back.draw(petals.back, view);
    }
    const busy = petals.front.length + petals.rings.length + petals.sparks.length;
    if (!busy && this._clean) return;
    gl.viewport(0, 0, front.width, front.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this._clean = !busy;
    if (!busy) return;
    painters.front.draw(petals.front, { ...view, shadow: view.night < 0.5 });
    painters.front.draw([...petals.rings, ...petals.sparks], view);
  }

  /**
   * 跟不上的时候自己退让，缓过来了再升回去。
   * 只在画面安稳的时候量：页面刚打开、正在翻页、主线程被别的事卡住的那些帧都不算，
   * 否则会把「页面在忙」误当成「显卡不够」，白白把画面降糊。
   */
  _watch(gap, now) {
    const gov = this.gov;
    const settled = document.readyState === "complete" && now - this.startedAt > 4000 && now > this.busyUntil;
    if (!settled || gap > 90) {
      gov.gaps.length = 0;
      return;
    }
    gov.gaps.push(gap);
    if (gov.gaps.length < 60) return;
    const sorted = gov.gaps.sort((a, b) => a - b);
    const median = sorted[30];
    gov.gaps = [];
    if (median > 22.5) {
      gov.calm = 0;
      if (++gov.hot >= 3 && gov.level < LEVELS.length - 1) this._setLevel(gov.level + 1);
    } else if (median < 15) {
      gov.hot = 0;
      if (++gov.calm >= 25 && gov.level > 0) this._setLevel(gov.level - 1);
    } else {
      gov.hot = 0;
    }
  }

  _setLevel(level) {
    const gov = this.gov;
    gov.level = level;
    gov.hot = gov.calm = 0;
    const { quality, sim, petals } = LEVELS[level];
    this.lake.simRate = sim;
    this.petals.density = this.density * petals;
    if (quality !== this.lake.quality) {
      this.lake.setQuality(quality);
      this._sizeFront();
      this._clean = false;
    }
  }

  onFrame(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 在屏幕上点了一下 */
  touch(x, y, petals) {
    if (!this.moving) return;
    this.lake.drop(x, y, 1.25, 0.012, 0.5);
    if (petals > 0 && this.density > 0) this.petals.burst(x, y, petals);
    else this.petals.ring(x, y, 0.9);
    // 夜里每点三下，会有一颗星应声落下来
    if (this.night && ++this.calls % 3 === 0) this.lake.callStar();
  }
}

export const stage = new Stage();
