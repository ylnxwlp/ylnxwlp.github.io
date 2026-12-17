/**
 * 花瓣。
 *
 * 每一片都是一张有弧度的小曲面，在三维里翻转，所以会有「侧过去只剩一条线」的瞬间，
 * 这是它看起来像花瓣而不是彩纸的原因。分两层：
 *   - 后层画在湖的画布里，在文字后面，会落到水上、漂一会儿、沉掉
 *   - 前层是一张独立的透明画布，在文字前面，只留少量，经过正文时会自己变淡
 */
import { wind } from "./wind.js";

const VERT = `#version 300 es
in vec2 g;
in vec4 iPos;   // x, y, 长度(px), 透明度
in vec4 iRot;   // rx, ry, rz, 弧度
in vec4 iMisc;  // 色偏, 虚化, 种类(0 花瓣 1 星屑 2 波环), 参数（花瓣里 1 表示这是一根羽毛）
uniform vec2 uView;
uniform vec3 uShadow; // 偏移 x, y, 是否影子
out vec2 q;
out vec3 n;
out vec4 misc;
out float alpha;
mat3 rx(float a){ float c = cos(a), s = sin(a); return mat3(1,0,0, 0,c,s, 0,-s,c); }
mat3 ry(float a){ float c = cos(a), s = sin(a); return mat3(c,0,-s, 0,1,0, s,0,c); }
mat3 rz(float a){ float c = cos(a), s = sin(a); return mat3(c,s,0, -s,c,0, 0,0,1); }
void main(){
  misc = iMisc;
  alpha = iPos.w;
  vec2 c = iPos.xy;
  if (iMisc.z > .5) {
    q = vec2(g.x, g.y * 2. - 1.);
    n = vec3(0., 0., 1.);
    vec2 e = q;
    if (iMisc.z < 1.5) { float a = iRot.z; e = mat2(cos(a), sin(a), -sin(a), cos(a)) * e; }
    else e.y *= iMisc.w;
    c += e * iPos.z;
  } else {
    q = g;
    float k = iRot.w;
    float wide = iMisc.w > .5 ? .27 : .385;
    vec3 p = vec3(g.x * wide, g.y - .5, k * (g.x * g.x * .17 + (g.y - .42) * (g.y - .42) * .78) - k * .10);
    vec3 dx = vec3(wide, 0., k * g.x * .34);
    vec3 dy = vec3(0., 1., k * (g.y - .42) * 1.56);
    mat3 R = rz(iRot.z) * ry(iRot.y) * rx(iRot.x);
    p = R * p;
    n = R * normalize(cross(dx, dy));
    c += vec2(p.x, -p.y) * iPos.z / (1. - p.z * .34);
    c += uShadow.xy * iPos.z;
  }
  gl_Position = vec4(c / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 q;
in vec3 n;
in vec4 misc;
in float alpha;
out vec4 o;
uniform float uNight;
uniform vec3 uShadow;
void main(){
  if (misc.z > 1.5) {
    // 波环：两三道，越往外越淡
    float r = length(q);
    float w = .012 + .03 * misc.x;
    float a = exp(-pow((r - .94 * misc.x) / w, 2.)) * .9
            + exp(-pow((r - .62 * misc.x) / w, 2.)) * .45
            + exp(-pow((r - .34 * misc.x) / w, 2.)) * .22;
    a *= alpha * smoothstep(1., .9, r);
    vec3 c = mix(vec3(.80, .33, .56), vec3(1., .86, .94), uNight);
    o = vec4(c * a, a);
    return;
  }
  if (misc.z > .5) {
    // 星屑：四个尖
    vec2 p = abs(q);
    float s = exp(-p.x * 22.) * exp(-p.y * 3.6) + exp(-p.y * 22.) * exp(-p.x * 3.6);
    s += exp(-dot(q, q) * 26.) * .7;
    s = clamp(s * 1.25 - .03, 0., 1.) * alpha;
    vec3 c = mix(vec3(1., .62, .80), vec3(1., .93, .97), uNight);
    o = vec4(c * s, s);
    return;
  }

  if (misc.w > .5) {
    // 羽毛：细长，两头收尖，根部一小段羽柄，中间一根羽轴
    float fx = abs(q.x), fu = clamp(q.y, 0., 1.);
    float fw = pow(sin(3.14159 * pow(fu, .8)), .62) * (1. - .2 * fu);
    fw = max(fw, .075 * smoothstep(.0, .02, fu) * smoothstep(.3, .0, fu));
    fw *= 1. - .1 * (.5 + .5 * sin(fu * 64. + fx * 7.)) * smoothstep(.3, 1., fx / max(fw, .001));
    float fe = min(fw - fx, (1. - q.y) * 3.);
    float faa = fwidth(fe) * 1.2 + misc.y;
    float fa = smoothstep(-faa * .35, faa, fe) * alpha;
    if (fa < .003) discard;
    if (uShadow.z > .5) {
      fa *= .13;
      o = vec4(vec3(.28, .12, .30) * fa, fa);
      return;
    }
    vec3 fN = normalize(n.z < 0. ? -n : n);
    float fshade = .84 + .2 * max(dot(fN, normalize(vec3(-.38, .62, .68))), 0.);
    vec3 fc = mix(vec3(.93, .93, 1.), vec3(1.), fu * .6) * (.93 + .07 * sin(fu * 46. - fx * 20.));
    fc = mix(fc, vec3(.80, .79, .93), smoothstep(.09, 0., fx) * .45) * fshade;
    fc = mix(fc * vec3(1., .965, .98), fc * vec3(.89, .89, 1.) + vec3(.7, .7, 1.) * pow(1. - abs(fN.z), 2.) * .2, uNight);
    o = vec4(fc * fa, fa);
    return;
  }

  float x = abs(q.x), t = q.y;
  // 倒卵形：底部收成一小截花爪，最宽处偏上，顶端一个很浅的缺口
  float u = clamp(t, 0., 1.);
  float w = u < .60 ? mix(.15, 1., pow(sin(u / .60 * 1.5708), 1.12)) : sqrt(max(0., 1. - pow((u - .60) / .418, 2.4)));
  w *= .96 * smoothstep(-.005, .035, t);
  float tip = .992 - .085 * exp(-pow(q.x / .15, 2.)) ;
  float e = min(w - x, (tip - t) * 2.4);
  float aa = fwidth(e) * 1.1 + misc.y;
  float a = smoothstep(-aa * .35, aa, e) * alpha;
  if (a < .003) discard;

  if (uShadow.z > .5) {
    a *= .15;
    o = vec4(vec3(.28, .12, .30) * a, a);
    return;
  }

  bool back = n.z < 0.;
  vec3 N = normalize(back ? -n : n);
  vec3 root = vec3(.955, .50, .67), body = vec3(1., .775, .865), edge = vec3(1., .925, .955);
  vec3 c = mix(root, body, smoothstep(-.02, .30, t));
  c = mix(c, edge, smoothstep(.26, .95, t) * .88);
  float vein = sin(q.x / (.22 + t * .95) * 15.) * .5 + .5;
  c -= vec3(.01, .075, .045) * vein * smoothstep(.95, .2, t) * .5;
  c = mix(c, c * vec3(1., .925, .965), misc.x);
  if (back) c = mix(c, vec3(.985, .83, .895), .5);

  float light = dot(N, normalize(vec3(-.38, .62, .68)));
  float shade = .885 + .16 * max(light, 0.);
  float rim = pow(1. - abs(N.z), 2.);
  vec3 dayCol = c * mix(vec3(1.), vec3(.93, .88, .96), (1. - shade) * 4.) + vec3(1., .90, .93) * rim * .08;
  vec3 nightCol = mix(c, vec3(.96, .90, .97), .22) * vec3(.90, .845, .965) * shade + vec3(.82, .76, 1.) * rim * .22;
  c = mix(dayCol, nightCol, uNight);
  o = vec4(c * a, a);
}`;

const STRIDE = 12;
const MAX = 260;

/** 只负责画。可以接在任何一个 WebGL2 上下文后面 */
export class PetalPainter {
  constructor(gl) {
    this.gl = gl;
    this.data = new Float32Array(MAX * STRIDE);
    this.init();
  }

  init() {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    ["g", "iPos", "iRot", "iMisc"].forEach((name, i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    this.program = program;
    this.u = Object.fromEntries(
      ["uView", "uShadow", "uNight"].map((name) => [name, gl.getUniformLocation(program, name)]),
    );

    const cols = 6;
    const rows = 8;
    const verts = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x0 = (i / cols) * 2 - 1;
        const x1 = ((i + 1) / cols) * 2 - 1;
        const y0 = j / rows;
        const y1 = (j + 1) / rows;
        verts.push(x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1);
      }
    }
    this.count = verts.length / 2;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
      gl.vertexAttribDivisor(i + 1, 1);
    }
    gl.bindVertexArray(null);
  }

  draw(items, { width, height, night, shadow }) {
    const { gl, data, u } = this;
    let n = 0;
    for (const p of items) {
      if (n >= MAX) break;
      if (p.a <= 0.004) continue;
      const o = n * STRIDE;
      data[o] = p.x;
      data[o + 1] = p.y;
      data[o + 2] = p.size;
      data[o + 3] = p.a;
      data[o + 4] = p.rx || 0;
      data[o + 5] = p.ry || 0;
      data[o + 6] = p.rz || 0;
      data[o + 7] = p.curl || 0;
      data[o + 8] = p.tint || 0;
      data[o + 9] = p.soft || 0;
      data[o + 10] = p.kind || 0;
      data[o + 11] = p.arg || 0;
      n++;
    }
    if (!n) return;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, n * STRIDE));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(u.uView, width, height);
    gl.uniform1f(u.uNight, night);
    if (shadow) {
      gl.uniform3f(u.uShadow, 0.1, 0.22, 1);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.count, n);
    }
    gl.uniform3f(u.uShadow, 0, 0, 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.count, n);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

/** 花瓣的运动。后层与前层共用一套物理 */
export class Petals {
  constructor() {
    this.back = [];
    this.front = [];
    this.sparks = [];
    this.rings = [];
    this.width = 1;
    this.height = 1;
    this.target = { back: 0, front: 0 };
    this.density = 1;
    this.horizon = 0.77;
    this.night = 1;
    this.quietZone = null; // 正文所在的横向区间，前层花瓣经过时变淡
    this.quiet = 1;
    this.branches = false;
    this.feathers = true; // 夜里偶尔混进一根白羽
    this.pointer = { x: -999, y: -999, vx: 0, vy: 0 };
    this.onLand = null;
    this._shedAt = 0;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  setTarget(back, front) {
    this.target.back = back;
    this.target.front = front;
  }

  get scale() {
    return Math.min(1.3, Math.max(0.5, Math.sqrt((this.width * this.height) / (1440 * 900)))) * this.density;
  }

  _spawn(layer, anywhere) {
    const { width: w, height: h } = this;
    const near = layer === "front";
    const z = near ? (Math.random() < 0.24 ? rand(0.86, 1) : rand(0.5, 0.74)) : Math.pow(Math.random(), 1.3) * 0.5;
    const size = 9.5 + z * 12 + z * z * 19;
    const p = {
      layer,
      z,
      size,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      tumble: rand(0, TAU),
      spin: rand(1.1, 2.5) * (Math.random() < 0.5 ? -1 : 1) * (1.15 - z * 0.35),
      roll: rand(-0.5, 0.5),
      lean: rand(-0.7, 0.7),
      rz: rand(0, TAU),
      curl: rand(0.5, 1.15),
      tint: Math.random(),
      soft: z > 0.85 ? rand(0.1, 0.2) : z < 0.14 ? 0.12 : 0.02,
      fall: rand(26, 44) * (0.55 + z * 0.95),
      swing: rand(16, 40) * (0.5 + z * 0.9),
      base: z > 0.85 ? rand(0.62, 0.8) : near ? rand(0.82, 0.98) : rand(0.55, 0.9),
      a: 0,
      fade: 0,
      veil: 1,
      state: "fall",
      land: 0,
    };
    // 羽毛比花瓣长、落得慢、晃得开
    if (this.feathers && this.night > 0.6 && Math.random() < (near ? 0.07 : 0.04)) {
      Object.assign(p, {
        arg: 1,
        size: size * 1.75,
        curl: rand(0.15, 0.4),
        fall: p.fall * 0.55,
        swing: p.swing * 1.5,
        spin: p.spin * 0.55,
        base: Math.min(0.96, p.base + 0.1),
      });
    }
    const upwind = wind.x >= 0 ? -1 : 1;
    if (anywhere) {
      p.x = rand(-0.02, 1.02) * w;
      p.y = rand(-0.05, 0.96) * h;
    } else if (this.branches && Math.random() < 0.42) {
      const left = Math.random() < 0.5;
      p.x = left ? rand(0, 0.16) * w : rand(0.84, 1) * w;
      p.y = (left ? rand(0.34, 0.54) : rand(0.22, 0.46)) * h;
    } else if (Math.random() < 0.72) {
      p.x = rand(-0.28, 1.06) * w;
      if (upwind > 0) p.x = w - p.x;
      p.y = -size - rand(0, 40);
    } else {
      p.x = upwind < 0 ? -size : w + size;
      p.y = rand(0.02, 0.66) * h;
    }
    this._chooseLanding(p);
    return p;
  }

  _chooseLanding(p) {
    const water = this.horizon;
    if (p.layer === "front") {
      p.land = Infinity;
    } else if (water > 0.3) {
      // 远的落在水线附近，近的落得靠前
      p.land = (water + (1 - water) * (0.06 + p.z * 1.75 * rand(0.75, 1.1))) * this.height;
    } else {
      p.land = rand(0.1, 1.15) * this.height;
    }
  }

  /** 点击：几片花瓣、一圈波纹，夜里再溅几粒星屑 */
  burst(x, y, amount = 7) {
    for (let i = 0; i < amount; i++) {
      const angle = -Math.PI / 2 + rand(-1.5, 1.5);
      const speed = rand(90, 240);
      const p = this._spawn("front", true);
      Object.assign(p, {
        x: x + rand(-4, 4),
        y: y + rand(-4, 4),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        z: 0.6,
        size: rand(10, 17),
        soft: 0.02,
        fade: 1,
        base: 0.98,
        loud: rand(1, 1.7),
        guest: true,
      });
      this.front.push(p);
    }
    this.ring(x, y, 1);
    if (this.night > 0.5) {
      for (let i = 0; i < 5; i++) {
        const angle = rand(0, TAU);
        const speed = rand(30, 130);
        this.sparks.push({
          x, y, kind: 1, size: rand(5, 11), rz: rand(0, 0.8), age: 0, life: rand(0.45, 0.95),
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, a: 0,
        });
      }
    }
  }

  /** 碰了一下樱枝：从那里落下几片 */
  shed(x, y, amount = 2) {
    if (this.front.length > 110) return;
    for (let i = 0; i < amount; i++) {
      const layer = Math.random() < 0.6 ? "front" : "back";
      const p = this._spawn(layer, true);
      Object.assign(p, {
        x: x + rand(-46, 46), y: y + rand(-22, 26), vx: rand(-40, 40), vy: rand(-10, 40),
        size: rand(10, 19), soft: 0.02, fade: 0.3, loud: 1.4, guest: true,
      });
      this[layer].push(p);
    }
  }

  ring(x, y, power = 1) {
    this.rings.push({ x, y, kind: 2, size: 54 * power, tint: 0, arg: 0.72, age: 0, life: 0.95, a: 0, power });
  }

  /** 翻页的那一阵：从上风口涌进来一群 */
  surge(dir, amount) {
    const { width: w, height: h } = this;
    const n = Math.round(amount * this.scale);
    for (let i = 0; i < n; i++) {
      const layer = Math.random() < 0.55 ? "front" : "back";
      const p = this._spawn(layer, true);
      p.x = dir > 0 ? rand(-0.5, 0.06) * w : rand(0.94, 1.5) * w;
      p.y = rand(-0.12, 0.86) * h;
      p.vx = dir * rand(260, 620) * (0.5 + p.z);
      p.vy = rand(-30, 40);
      p.fade = 1;
      p.loud = rand(0.7, 1.2);
      p.guest = true;
      this[layer].push(p);
    }
  }

  move(x, y, vx, vy, now) {
    const p = this.pointer;
    p.x = x;
    p.y = y;
    p.vx = p.vx * 0.6 + vx * 0.4;
    p.vy = p.vy * 0.6 + vy * 0.4;
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 1300 && now - this._shedAt > 260 && this.front.length < 90) {
      this._shedAt = now;
      const petal = this._spawn("front", true);
      Object.assign(petal, {
        x, y, vx: p.vx * 0.12, vy: p.vy * 0.12, size: rand(9, 13), z: 0.55, fade: 1, loud: 0.8, guest: true, soft: 0.02,
      });
      this.front.push(petal);
    }
  }

  scrolled(dy) {
    for (const p of this.back) p.y -= dy * (0.05 + p.z * 0.16);
    for (const p of this.front) p.y -= dy * (0.16 + p.z * 0.3);
  }

  fill() {
    for (const layer of ["back", "front"]) {
      const want = Math.round(this.target[layer] * this.scale);
      while (this[layer].length < want) {
        const p = this._spawn(layer, true);
        p.fade = 1;
        this[layer].push(p);
      }
    }
  }

  update(dt) {
    this._posed = null;
    const want = {
      back: Math.round(this.target.back * this.scale),
      front: Math.round(this.target.front * this.scale),
    };
    for (const layer of ["back", "front"]) {
      const list = this[layer];
      let residents = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (!p.guest) residents++;
        if (!this._advance(p, dt)) {
          if (!p.guest && residents <= want[layer]) list[i] = this._spawn(layer, false);
          else list.splice(i, 1);
        }
      }
      // 每帧最多补一片，免得成群出现
      if (residents < want[layer] && Math.random() < dt * 14) list.push(this._spawn(layer, false));
      if (residents > want[layer]) {
        const extra = list.find((p) => !p.guest && !p.leaving);
        if (extra) extra.leaving = true;
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      const k = s.age / s.life;
      if (k >= 1) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vx *= Math.exp(-dt * 3);
      s.vy = s.vy * Math.exp(-dt * 3) + 26 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.a = Math.sin(Math.PI * Math.min(1, k * 1.6 + 0.2)) * (1 - k) * 1.3;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) {
        this.rings.splice(i, 1);
        continue;
      }
      r.tint = 1 - Math.pow(1 - k, 2.4);
      r.a = (1 - k) * (1 - k) * 0.6;
    }
    this.pointer.vx *= Math.exp(-dt * 8);
    this.pointer.vy *= Math.exp(-dt * 8);
  }

  _advance(p, dt) {
    const { width: w, height: h, pointer } = this;
    const reach = 0.35 + p.z * 0.95;

    if (p.state === "float") {
      p.rest += dt;
      const bob = Math.sin(p.rest * 1.1 + p.tumble) * 0.08;
      p.rx += (1.16 + bob - p.rx) * Math.min(1, dt * 5);
      p.ry += (bob * 0.8 - p.ry) * Math.min(1, dt * 5);
      p.rz += dt * 0.06 * Math.sign(p.spin);
      p.vx += (wind.x * 15 * reach - p.vx) * Math.min(1, dt * 1.2);
      p.vy *= Math.exp(-dt * 4);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this._stir(p, dt, 0.5);
      p.fade = p.rest > p.stay ? Math.max(0, p.fade - dt * 0.5) : Math.min(1, p.fade + dt * 2);
      p.a = p.base * p.fade * 0.92;
      return p.fade > 0 && p.x > -60 && p.x < w + 60 && p.y > -80;
    }

    const windy = wind.x;
    p.tumble += p.spin * dt * (1 + Math.abs(windy) * 0.65 + (p.kick || 0));
    const edge = Math.sin(p.tumble);
    const vx = windy * 78 * reach + Math.cos(p.tumble) * p.swing;
    const vy = p.fall * (0.72 + 0.62 * edge * edge) * (1 - Math.min(0.75, Math.abs(windy) * 0.2)) + wind.lift * 60 * reach;
    const k = 1 - Math.exp(-dt * (p.guest ? 2.3 : 3));
    p.vx += (vx - p.vx) * k;
    p.vy += (vy - p.vy) * k;
    this._stir(p, dt, 1);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kick) p.kick = Math.max(0, p.kick - dt * 2.4);

    p.rx = p.tumble;
    p.ry = p.lean + Math.sin(p.tumble * 0.63 + p.tint * 6) * 0.55;
    p.rz += (p.roll + windy * 0.16) * dt;

    // 经过正文时自己变淡
    if (p.loud > 0) p.loud -= dt;
    let veil = 1;
    const zone = this.quietZone;
    if (zone && p.layer === "front" && !(p.loud > 0)) {
      const inside = Math.min(p.x - zone[0], zone[1] - p.x);
      const t = Math.min(1, Math.max(0, (inside + 24) / 60));
      veil = 1 + (this.quiet - 1) * t;
    }
    p.veil += (veil - p.veil) * Math.min(1, dt * 4);
    p.fade = p.leaving ? Math.max(0, p.fade - dt * 1.1) : Math.min(1, p.fade + dt * 1.6);
    p.a = p.base * p.fade * p.veil;

    if (p.leaving && p.fade <= 0) return false;
    if (p.y >= p.land && p.vy > 0) {
      if (p.y > h + 10 || Math.random() < 0.18) return false;
      p.state = "float";
      p.rest = 0;
      p.stay = rand(5, 15);
      p.rx = ((p.rx % Math.PI) + Math.PI) % Math.PI;
      if (this.onLand) this.onLand(p);
      return true;
    }
    return p.y < h + p.size * 2 && p.y > -h * 0.6 && p.x > -w * 0.6 && p.x < w * 1.6 && !(windy > 0 && p.x > w + 50) && !(windy < 0 && p.x < -50);
  }

  /** 指针经过带起的风 */
  _stir(p, dt, amount) {
    const { pointer } = this;
    const dx = p.x - pointer.x;
    const dy = p.y - pointer.y;
    const r2 = dx * dx + dy * dy;
    const R = 150;
    if (r2 > R * R) return;
    const speed = Math.hypot(pointer.vx, pointer.vy);
    if (speed < 20) return;
    const f = (1 - Math.sqrt(r2) / R) * amount * Math.min(1, dt * 60);
    p.vx += (pointer.vx * 0.05 - dy * 0.16) * f;
    p.vy += (pointer.vy * 0.05 + dx * 0.16) * f;
    p.kick = Math.min(3, (p.kick || 0) + speed * 0.0006 * f);
  }

  /** 「减少动态」时用的一张静止构图：数量少、位置是挑过的 */
  still() {
    this.front.length = this.sparks.length = this.rings.length = 0;
    const size = `${this.width}x${this.height}`;
    if (this._posed === size && this.back.length) return;
    this._posed = size;
    this.back.length = 0;
    if (!this.density) return;
    const spots = [
      [0.07, 0.3, 0.35], [0.16, 0.62, 0.2], [0.24, 0.18, 0.1], [0.33, 0.82, 0.45],
      [0.7, 0.14, 0.15], [0.79, 0.42, 0.3], [0.88, 0.68, 0.42], [0.95, 0.24, 0.25], [0.62, 0.86, 0.3],
    ];
    spots.forEach(([x, y, z], i) => {
      const p = this._spawn("back", true);
      p.x = x * this.width;
      p.y = y * this.height;
      p.z = z;
      p.size = 8 + z * 22;
      p.rx = 0.5 + i * 0.7;
      p.ry = p.lean;
      p.rz = i * 1.3;
      p.a = 0.85;
      this.back.push(p);
    });
  }
}
