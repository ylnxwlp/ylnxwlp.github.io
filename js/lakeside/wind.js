/**
 * 风：整个世界共用的一股力。
 * 花瓣、樱枝、花签、水面都读同一个值，所以翻页、滚动、划过鼠标会同时牵动它们。
 * x 大于 0 往右吹。平时在 0.1 ~ 0.5 之间，翻页的那一阵能到 3 左右。
 */
export const wind = {
  x: 0.2,
  lift: 0,
  time: Math.random() * 100,
  _gusts: [],
  _nextBreath: 5,

  /** 来一阵风。power 带方向，seconds 是它大概持续多久 */
  gust(power, seconds = 0.9) {
    if (this._gusts.length > 5) this._gusts.shift();
    this._gusts.push({ power, seconds, age: 0 });
  },

  update(dt) {
    this.time += dt;
    const t = this.time;
    let x = 0.2 + 0.13 * Math.sin(t * 0.17) + 0.09 * Math.sin(t * 0.43 + 1.7);
    this._nextBreath -= dt;
    if (this._nextBreath <= 0) {
      this._nextBreath = 8 + Math.random() * 12;
      this.gust(0.5 + Math.random() * 0.5, 2.6);
    }
    for (let i = this._gusts.length - 1; i >= 0; i--) {
      const g = this._gusts[i];
      g.age += dt;
      const k = g.age / g.seconds;
      if (k >= 1) {
        this._gusts.splice(i, 1);
        continue;
      }
      // 起得快，收得慢
      x += g.power * Math.pow(Math.sin(Math.PI * Math.pow(k, 0.55)), 1.4);
    }
    this.x += (x - this.x) * (1 - Math.exp(-dt * 9));
    this.lift *= Math.exp(-dt * 4.5);
  },

  /** 给人看的风力等级 */
  level() {
    const v = Math.abs(this.x);
    if (v < 0.16) return 0;
    if (v < 0.34) return 1;
    if (v < 0.7) return 2;
    if (v < 1.3) return 3;
    return 4;
  },
};
