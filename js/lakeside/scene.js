/**
 * 湖：一直在场的背景。
 *
 * 用两张底图（昼 / 夜，其实是同一片湖）做底，在 WebGL2 里重新长出一片会动的水：
 *   - 水面是天空的实时倒影，指针划过、点击、花瓣落水都会留下波纹
 *   - 夜里星轨绕着天极慢慢转；白天云在走，樱枝随风晃
 *   - 镜头可以从「看向远处」摇到「低头看水」，每个页面停在湖边的不同位置
 *   - 昼夜交替时，新的天色从按下的地方晕开，水和花瓣不停
 *
 * 页面切换时这一层不会被替换，只有镜头在动。
 * 底图可以换：图里水线、天极、观测台的位置写在 source/_data/lakeside.yml 的 scene 里。
 */

const VERT = `#version 300 es
in vec2 a;
out vec2 uv;
void main(){ uv = a * .5 + .5; gl_Position = vec4(a, 0., 1.); }`;

/* ---- 波纹：各向异性的波动方程。越靠近地平线，波走得越慢、压得越扁 ---- */
const SIM = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform sampler2D uPrev;
uniform vec2 uTexel;
uniform float uHorizon, uAspect, uShift;
uniform vec4 uDrops[10];
uniform int uDropCount;
void main(){
  float d = (1. - uv.y) - uHorizon;
  if (d < 0.) { o = vec4(0.); return; }
  // 镜头上下摇的时候，波纹跟着水面一起走，而不是留在屏幕上原来的位置
  vec2 at = uv + vec2(0., uShift);
  if (at.y < 0. || at.y > 1.) { o = vec4(0.); return; }
  vec2 c = texture(uPrev, at).rg;
  float l = texture(uPrev, at - vec2(uTexel.x, 0.)).r;
  float r = texture(uPrev, at + vec2(uTexel.x, 0.)).r;
  float b = texture(uPrev, at - vec2(0., uTexel.y)).r;
  float t = texture(uPrev, at + vec2(0., uTexel.y)).r;
  float s = clamp(d * 1.15 + .30, .30, 1.);
  float kx = .23 * (.35 + .65 * s * s);
  float ky = kx * s * s;
  float h = 2. * c.r - c.g + kx * (l + r - 2. * c.r) + ky * (t + b - 2. * c.r);
  h *= .9865;
  for (int i = 0; i < uDropCount; i++) {
    vec4 q = uDrops[i];
    vec2 v = (uv - q.xy) * vec2(uAspect, 1.);
    v.y /= max(s, .5);
    h += q.w * exp(-dot(v, v) / (q.z * q.z));
  }
  // 边缘吸收，免得波撞到屏幕边弹回来
  vec2 e = smoothstep(vec2(0.), vec2(.03), uv) * smoothstep(vec2(0.), vec2(.03), 1. - uv);
  h *= mix(.9, 1., e.x * e.y) * mix(.86, 1., smoothstep(.015, .13, d));
  o = vec4(clamp(h, -2., 2.), c.r, 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;

uniform sampler2D uDay, uNight, uRipple;
uniform vec2 uRes, uView, uTexel, uPointer;
uniform float uTime, uFlow, uMix, uHorizon, uBlur, uVeil, uYaw, uWind, uLamp, uSpin, uBeam,
              uStretch, uOpen, uLantern, uRippleOn, uFocusDay, uFocusNight, uA, uBranches;
uniform vec4 uMeteor[2];
uniform vec4 uDusk;               // 圆心 x、y（屏幕坐标，y 向下），半径（以屏高为单位，负数表示没有在换），目标天色
uniform vec4 uTexDay, uTexNight;  // 1/宽, 1/高, 清晰取样时用哪一级 mip, 收紧边缘的力度
uniform vec2 uBias;               // 底图比 1344 宽多少（取对数），虚化量按 1344 宽来算
uniform vec2 uWater;              // 两张图里水线的位置
uniform vec2 uPole, uDome, uDoor; // 夜图里天极、圆顶的灯、门口的灯

const float REF = 1344.;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float lum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }
float inWater = 0.;
float gMix = 0.;   // 这一个像素此刻是昼（0）还是夜（1）

/*
 * 取样。lod 是想要的虚化程度，0 = 尽量清楚；从清楚到虚是连续过渡的，中间没有跳变。
 * 同样是中心加上下左右五个点：
 *   清楚的一头，用它们把边缘收紧（底图比屏幕小的时候，直接放大会发虚），
 *   结果夹在这五个点之内，不会出白边；
 *   虚的一头，把这五个点摊开做平均，避免 mip 的方块感。
 */
vec3 pic(sampler2D t, vec4 info, float bias, vec2 p, float lod){
  float k = smoothstep(0., .3, lod);
  float level = mix(info.z, lod + bias, k);
  vec3 c = textureLod(t, p, level).rgb;
  float pull = mix(-4. * info.w, .6667, k);     // 负数是收紧，正数是摊开
  if (abs(pull) < .03) return c;
  vec2 e = mix(info.xy * .8 * exp2(info.z), vec2(1., uA) * (.75 * exp2(lod) / REF), k);
  vec3 a = textureLod(t, p + vec2(e.x, 0.), level).rgb, b = textureLod(t, p - vec2(e.x, 0.), level).rgb;
  vec3 u = textureLod(t, p + vec2(0., e.y), level).rgb, v = textureLod(t, p - vec2(0., e.y), level).rgb;
  vec3 lo = min(c, min(min(a, b), min(u, v))), hi = max(c, max(max(a, b), max(u, v)));
  return clamp(c + ((a + b + u + v) * .25 - c) * pull, lo, hi);
}

/* 昼：云慢慢地挪，两侧的樱枝随风晃 */
vec3 day(vec2 p, float lod){
  float left  = smoothstep(.25, .12, p.x) * smoothstep(.30, .37, p.y) * smoothstep(.70, .62, p.y);
  float right = smoothstep(.74, .86, p.x) * smoothstep(.20, .27, p.y) * smoothstep(.64, .56, p.y);
  left *= uBranches; right *= uBranches;
  float sway = clamp(uWind, -1.6, 1.6) * .010 + sin(uTime * .9 + p.x * 9.) * .0022 + sin(uTime * 1.7 + p.x * 23.) * .0009;
  p.y += left  * pow(clamp(p.x / .24, 0., 1.), 1.6) * sway;
  p.y -= right * pow(clamp((1. - p.x) / .28, 0., 1.), 1.6) * sway;
  float still = max(max(left, right), smoothstep(uWater.x - .25, uWater.x - .16, p.y));
  // 云很慢地来回挪，整片天一起动。不用「两份错开再叠化」的做法：
  // 那样每一刻都是两张图叠在一起，底图一清楚，云边就能看出重影
  p.x += (1. - still) * (.0062 * sin(uTime * .045) + .0016 * sin(uTime * .11 + p.y * 5.));
  return pic(uDay, uTexDay, uBias.x, p, lod);
}

/* 夜：把星星从底图里提出来单独转，山和天文台不动 */
vec3 night(vec2 p, float lod){
  vec3 c = pic(uNight, uTexNight, uBias.y, p, lod);
  float sky = smoothstep(uWater.y - .097, uWater.y - .177, p.y);
  if (sky > 0.) {
    vec3 base = pic(uNight, uTexNight, uBias.y, p, max(4.2, lod));
    vec2 q = (p - uPole) * vec2(uA, 1.);
    float cs = cos(uSpin), sn = sin(uSpin);
    q = mat2(cs, -sn, sn, cs) * q;
    q.y = -abs(q.y);
    q = q / vec2(uA, 1.) + uPole;
    q.x = 1. - abs(1. - abs(q.x));
    float ok = smoothstep(.015, .04, q.y) * smoothstep(uWater.y - .112, uWater.y - .192, q.y);
    float l2 = max(min(lod, 2.2), inWater * 1.9) + uBias.y;
    vec3 s = textureLod(uNight, q, l2).rgb;
    float star = max(0., lum(s) - lum(textureLod(uNight, q, 4.4 + uBias.y).rgb) - .012) * ok;
    vec2 cell = floor(q * vec2(168., 94.));
    float tw = .62 + .95 * pow(.5 + .5 * sin(uTime * (1. + 2.2 * hash(cell)) + hash(cell + 9.) * 6.283), 2.);
    vec3 turned = base + star * vec3(1.02, .98, 1.14) * (1.35 * tw + uBeam * .9) * (1. - inWater * .45);
    c = mix(c, turned, sky);
  }
  // 天文台有人：圆顶一点灯，门口一点灯
  vec2 k = vec2(uA, 1.);
  float breathe = .86 + .14 * sin(uTime * .7);
  float g1 = exp(-dot((p - uDome) * k, (p - uDome) * k) * 5200.);
  float g2 = exp(-dot((p - uDoor) * k, (p - uDoor) * k) * 3000.);
  float halo = exp(-dot((p - uDome) * k, (p - uDome) * k) * 150.);
  c += vec3(1., .80, .54) * uLamp * breathe * (g1 * .75 + g2 * .42 + halo * .13);
  // 导星激光：从圆顶打向天极
  if (uBeam > .001) {
    vec2 d0 = (uDome + vec2(0., -.018)) * k, d1 = vec2(.60, -.12) * k;
    vec2 ba = d1 - d0, pa = p * k - d0;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
    float dist = length(pa - ba * h);
    float line = exp(-dist * dist * 420000.) * .78 + exp(-dist * dist * 7000.) * .15;
    c += vec3(1., .80, .50) * line * uBeam * (1. - h * .74) * step(p.y, uDome.y);
  }
  for (int i = 0; i < 2; i++) {
    vec4 m = uMeteor[i];
    if (m.w <= 0. || m.w >= 1.) continue;
    vec2 dir = vec2(cos(m.z), sin(m.z));
    vec2 head = m.xy * k + dir * m.w * .52;
    float len = .16 * sin(m.w * 3.1416) + .01;
    vec2 pa = p * k - head;
    float h = clamp(dot(pa, -dir) / len, 0., 1.);
    float dist = length(pa + dir * h * len);
    c += vec3(.95, .92, 1.) * exp(-dist * dist * 420000. / (1. + lod * lod * 6.)) * (1. - h) * (1. - h) * sin(m.w * 3.1416) * 1.1;
  }
  return c;
}

/* 同一片天：x 是屏幕横向 0..1，h 是离水面多高（以屏高为单位） */
vec3 sky(float x, float h, float lod){
  vec3 c = vec3(0.);
  float sx = x - .5;
  if (gMix < .999) c += (1. - gMix) * day(vec2(uFocusDay + uYaw + sx * uView.x, uWater.x - .004 - h * uView.y), lod);
  if (gMix > .001) c += gMix * night(vec2(uFocusNight + uYaw + sx * uView.x, uWater.y - .004 - h * uView.y), lod);
  return c;
}

void main(){
  float asp = uRes.x / uRes.y;
  float y = 1. - uv.y;
  float d = y - uHorizon;
  vec3 col;

  // 昼夜交替：圈里是新的天色，圈外还是原来的，边缘是软的
  gMix = uMix;
  float rim = 0.;
  if (uDusk.z >= 0.) {
    float r = length((vec2(uv.x, y) - uDusk.xy) * vec2(asp, 1.));
    gMix = mix(uMix, uDusk.w, 1. - smoothstep(uDusk.z - .30, uDusk.z, r));
    rim = exp(-pow((r - uDusk.z + .15) / .085, 2.));
  }

  if (d <= 0.) {
    col = sky(uv.x, -d, uBlur);
  } else {
    // —— 水面 ——
    float z = 1. / (d + .045);
    vec2 w = vec2((uv.x - .5) * asp * z, z);
    float t = uTime;
    // uFlow 是「风一路吹过来的距离」，由外面逐帧累加。
    // 不能写成 时间 × 风速：风速一变，整片水纹就会瞬间错位
    float n1 = noise(vec2(w.x * 1.15 + uFlow, w.y * 3.4 - t * .42));
    float n2 = noise(vec2(w.x * 2.60 - t * .13, w.y * 7.2 + t * .36) + 7.3);
    float n3 = noise(vec2(uv.x * asp * 5.5 + t * .07, d * 46. - t * .22) + 3.1);
    float calm = smoothstep(0., .16, d);
    vec2 off = vec2((n2 - .5) * .010, (n1 - .5) * .042 + (n2 - .5) * .020 + (n3 - .5) * .010) * (.22 + calm);

    vec2 g = vec2(0.);
    if (uRippleOn > .5) {
      float l = texture(uRipple, uv - vec2(uTexel.x, 0.)).r, r = texture(uRipple, uv + vec2(uTexel.x, 0.)).r;
      float b = texture(uRipple, uv - vec2(0., uTexel.y)).r, u = texture(uRipple, uv + vec2(0., uTexel.y)).r;
      g = vec2(r - l, u - b);
      off += g * vec2(.10, .16);
    }

    float h = max(0., d + off.y) * uStretch;
    inWater = 1.;
    // 倒影贴着对岸的地方几乎是清楚的，越靠近眼前越软：水的质感交给波纹的扭动，不靠把画面抹虚
    col = sky(uv.x + off.x, h, max(uBlur, .03 + d * .46));

    // 离眼睛越近，越看得见水本身的颜色
    vec3 deep = mix(vec3(.46, .47, .74), vec3(.060, .070, .155), gMix);
    col = mix(col, deep, smoothstep(.02, 1.15, d) * mix(.30, .46, gMix));
    col *= mix(.97, .90, gMix);

    // 水平的碎光
    float glint = pow(max(0., n1 * .55 + n3 * .62 - .62), 2.) * 5.5 * exp(-d * 2.4);
    vec3 shine = mix(vec3(1., .93, .95), vec3(.92, .74, .84), gMix);
    col += shine * glint * mix(.42, .34, gMix);

    // 波纹的受光面与背光面
    float crest = g.y * .85 + g.x * .28;
    col += shine * clamp(crest, 0., .5) * mix(.62, .60, gMix);
    col -= vec3(.10, .09, .07) * clamp(-crest, 0., .5) * mix(1.9, .9, gMix);

    // 水线
    col += shine * exp(-d * 420.) * .16;
  }

  // 贴着水线的雾
  float fog = exp(-abs(d) * 26.) * (.35 + .65 * noise(vec2(uv.x * 3.2 - uTime * .028, y * 9. + uTime * .012)));
  col = mix(col, mix(vec3(.90, .83, .93), vec3(.56, .46, .60), gMix), fog * mix(.34, .26, gMix));

  // 天色交界处的一圈微光
  col += mix(vec3(1., .84, .90), vec3(.62, .60, 1.), uDusk.w) * rim * .085;

  // 夜里手里提着一点光
  if (uLantern > .001) {
    vec2 q = (uv - uPointer) * vec2(asp, 1.);
    float r2 = dot(q, q);
    col += vec3(.95, .66, .62) * uLantern * gMix * (exp(-r2 * 34.) * .085 + exp(-r2 * 420.) * .05);
    if (d > 0.) col += vec3(1., .74, .62) * uLantern * gMix * exp(-q.x * q.x * 260.) * smoothstep(.28, 0., abs(q.y)) * .05;
  }

  // 读东西的时候把景压下去
  vec3 paper = mix(vec3(.962, .942, .975), vec3(.046, .052, .112), gMix);
  col = mix(col, paper, uVeil);
  float vig = dot(uv - .5, uv - .5);
  col *= 1. - vig * mix(.10, .42, gMix);

  // 第一次推门：从水线上下打开
  if (uOpen < 1.) {
    float edge = abs(d) - uOpen * 1.15;
    float shut = smoothstep(-.10, .02, edge);
    float seam = exp(-abs(d) * mix(900., 60., uOpen)) * (1. - uOpen) * smoothstep(0., .06, uOpen + .02);
    vec3 dark = mix(vec3(.905, .870, .935), vec3(.030, .034, .078), gMix);
    col = mix(col, dark, shut) + mix(vec3(-.12, -.22, -.10), vec3(1., .80, .88), gMix) * seam * .9;
  }

  col += (hash(gl_FragCoord.xy + fract(uTime)) - .5) / 255. * 1.6;
  o = vec4(col, 1.);
}`;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function compile(gl, vs, fs) {
  const program = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || "shader compile failed");
    }
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "program link failed");
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(program, i).name.replace("[0]", "");
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, u: uniforms };
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片没有加载成功：${src}`));
    img.src = src;
  });

/** 换一次天色用多少秒，以及那一圈是怎么长大的：起步不慢，中段最快，收尾放缓 */
const DUSK = 1.25;
const duskCurve = (t) => 0.3 * t + 0.7 * t * t * (3 - 2 * t);

/** 图里的位置，都是 0 ~ 1：横向从左到右，纵向从上到下。换底图时要跟着改 */
const CALIBRATION = {
  day: { water: 0.8115, branches: true },
  night: { water: 0.752, pole: [0.5134, 0.758], dome: [0.8132, 0.6746], door: [0.8365, 0.709] },
};

export class Lake {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{day:{src:string, large?:string}, night:{src:string, large?:string}}} images
   * @param {object} [calibration] 覆盖 CALIBRATION 里的值
   */
  constructor(canvas, images, calibration = {}) {
    this.canvas = canvas;
    this.images = images;
    this.map = {
      day: { ...CALIBRATION.day, ...calibration.day },
      night: { ...CALIBRATION.night, ...calibration.night },
    };
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "default",
    });
    if (!gl) throw new Error("webgl2 unavailable");
    this.gl = gl;

    this.time = 0;
    this.flow = 0;
    this.quality = 1;
    this.simRate = 120;
    this.ready = false;
    this.drops = [];
    this.meteors = [null, null];
    this.nextMeteor = 6;
    this.spin = 0;
    this.dusk = null;
    this.aspect = 16 / 9;
    this.sizes = { day: [1344, 756], night: [1344, 756] };

    // 镜头：pan 0 = 望向远处，1 = 低头看水
    this.pose = { pan: 0, yaw: 0, zoom: 1.04, blur: 0, veil: 0, mix: 1, open: 1, lamp: 0.55, beam: 0 };
    this.goal = { ...this.pose };
    this.pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, glow: 0, seen: false };

    this._initGL();
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.ready = false;
      this.lost = true;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this._initGL();
      this.resize();
      this._uploadAll();
    });
  }

  _initGL() {
    const { gl } = this;
    this.main = compile(gl, VERT, FRAG);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const blank = () => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([28, 30, 58]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return texture;
    };
    this.tex = { day: blank(), night: blank() };
    this.loaded = this.loaded || {};

    // 波纹需要可渲染的浮点纹理；没有就安静地退回不带波纹的水
    this.sim = null;
    const floatOk =
      gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
    if (floatOk) {
      try {
        this.simProgram = compile(gl, VERT, SIM);
        this.sim = { targets: [], index: 0, w: 0, h: 0 };
      } catch (_) {
        this.sim = null;
      }
    }
  }

  _buildSim() {
    const { gl, sim } = this;
    if (!sim) return;
    const aspect = this.width / this.height;
    const h = aspect > 1 ? 216 : 320;
    const w = Math.max(96, Math.round(h * aspect));
    if (sim.w === w && sim.h === h) return;
    sim.targets.forEach((t) => {
      gl.deleteTexture(t.texture);
      gl.deleteFramebuffer(t.fbo);
    });
    sim.w = w;
    sim.h = h;
    sim.targets = [0, 1].map(() => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, w, h, 0, gl.RG, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, fbo };
    });
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) this.sim = null;
  }

  /** 先取当前天色的那张，另一张等空下来再取 */
  async load(first) {
    const other = first === "day" ? "night" : "day";
    await this._fetch(first);
    this.ready = true;
    const later = () => this._fetch(other).catch(() => {});
    if ("requestIdleCallback" in window) requestIdleCallback(later, { timeout: 2500 });
    else setTimeout(later, 800);
  }

  /**
   * 取一张底图。有高清版就直接用高清版：它是重新放大过的 WebP，比原图的 JPEG 还小，
   * 没有理由先垫一张小的（垫了还会看到画面从糊「跳」到清楚）。取不到再退回原图。
   */
  async _fetch(which) {
    const { large, src } = this.images[which];
    if (large) {
      try {
        return await this._upload(which, large);
      } catch (_) { /* 退回原图 */ }
    }
    return this._upload(which, src);
  }

  async ensure(which) {
    if (!this.loaded[which]) await this._fetch(which);
  }

  async _upload(which, url) {
    const img = await loadImage(url);
    this.loaded[which] = img;
    this._texture(which, img);
  }

  _texture(which, img) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.tex[which]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    this.sizes[which] = [img.naturalWidth, img.naturalHeight];
    this.aspect = img.naturalWidth / img.naturalHeight;
    this._applySize();
  }

  _uploadAll() {
    Object.entries(this.loaded).forEach(([which, img]) => this._texture(which, img));
    this.ready = true;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this._applySize();
    this._buildSim();
  }

  /**
   * 画布的像素数只在窗口变了、底图换了、或者画质档位变了的时候才改，
   * 绝不在镜头移动的途中改：中途换分辨率，整幅画面会跳一下。
   */
  _applySize() {
    if (!this.width) return;
    const widest = Math.max(this.sizes.day[0], this.sizes.night[0]);
    // 底图有多少像素，画布就不必比它多太多
    const budget = widest > 2000 ? 4.2e6 : 2.6e6;
    let dpr = Math.min(window.devicePixelRatio || 1, this.width < 700 ? 1.5 : 2) * this.quality;
    const pixels = this.width * this.height * dpr * dpr;
    if (pixels > budget) dpr *= Math.sqrt(budget / pixels);
    const w = Math.max(2, Math.round(this.width * dpr));
    const h = Math.max(2, Math.round(this.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  setQuality(quality) {
    if (quality === this.quality) return;
    this.quality = quality;
    this._applySize();
  }

  /** 水线在屏幕上的位置，0 是顶，1 是底 */
  horizon(pan = this.pose.pan) {
    const tall = this.height > this.width;
    return mix(tall ? 0.745 : 0.772, -0.29, pan);
  }

  /** 此刻整体上有多「夜」：换天色的途中是个中间值 */
  get nightness() {
    const k = this.dusk;
    return k ? mix(this.pose.mix, k.to, smooth(0, 1, k.age / k.seconds)) : this.pose.mix;
  }

  look(goal) {
    Object.assign(this.goal, goal);
  }

  /** 立刻到位，用在首帧与「减少动态」里 */
  snap() {
    if (this.dusk) this.goal.mix = this.dusk.to;
    this.dusk = null;
    Object.assign(this.pose, this.goal);
  }

  /** 那一圈最远要走到哪（以屏高为单位）：盖过离圆心最远的屏幕角，再多出软边的宽度 */
  _reach(px, py) {
    const x = px / this.width;
    const y = py / this.height;
    const a = this.width / this.height;
    return Math.hypot(Math.max(x, 1 - x) * a, Math.max(y, 1 - y)) + 0.34;
  }

  /** 昼夜交替：新的天色从屏幕上的 (px, py) 晕开 */
  sweep(px, py, to) {
    // 上一次还没晕完就又按了一下：从已经变了的那一半继续
    if (this.dusk) this.pose.mix = this.dusk.to;
    this.goal.mix = this.pose.mix;
    this.dusk = { x: px / this.width, y: py / this.height, to, far: this._reach(px, py), r: 0, age: 0, seconds: DUSK };
  }

  /** 从 (px, py) 晕开的那一圈，过多少秒会漫到屏幕上的 (qx, qy)。写在湖面上的字靠它决定什么时候换颜色 */
  duskReaches(px, py, qx, qy) {
    const far = this._reach(px, py);
    const want = Math.hypot(qx - px, qy - py) / this.height + 0.15;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const t = (lo + hi) / 2;
      if (far * duskCurve(t) < want) lo = t;
      else hi = t;
    }
    return hi * DUSK;
  }

  /** 在屏幕像素坐标处滴一滴水 */
  drop(px, py, strength = 1, radius = 0.011, life = 0.42) {
    if (!this.sim) return;
    const x = px / this.width;
    const y = 1 - py / this.height;
    const depth = 1 - y - this.horizon();
    if (depth < 0.03) return;
    strength *= clamp(depth / 0.16, 0.2, 1);
    if (this.drops.length > 22) this.drops.shift();
    this.drops.push({ x, y, strength, radius, life, age: 0 });
  }

  move(px, py) {
    const p = this.pointer;
    p.tx = px / this.width;
    p.ty = 1 - py / this.height;
    if (!p.seen) {
      p.x = p.tx;
      p.y = p.ty;
      p.seen = true;
    }
    p.still = 0;
  }

  meteor(u, v, angle) {
    const slot = this.meteors[0] ? 1 : 0;
    this.meteors[slot] = {
      u: u ?? 0.12 + Math.random() * 0.62,
      v: v ?? 0.04 + Math.random() * 0.22,
      angle: angle ?? 0.32 + Math.random() * 0.42,
      t: 0,
      speed: 0.85 + Math.random() * 0.5,
    };
  }

  /** 在此刻看得见的那片夜空里落一颗流星。天空露得太少就不落，返回 false */
  callStar() {
    const f = this.frame();
    const water = this.map.night.water;
    const top = water - 0.004 - this.horizon() * f.sv; // 屏幕顶端对着图里的哪一行
    const low = water - 0.2; // 再往下就是山了
    if (low - top < 0.08) return false;
    this.meteor(f.night + f.yaw + (Math.random() - 0.6) * f.su * 0.7, top + (low - top) * (0.06 + Math.random() * 0.45));
    return true;
  }

  step(dt, wind) {
    const { pose, goal, pointer } = this;
    this.time += dt;
    // 风吹过水面的路程，一帧一帧加起来
    this.flow += dt * 0.1 * (1 + clamp(wind, -3.5, 3.5) * 0.8);
    const ease = (rate) => 1 - Math.exp(-dt * rate);

    // 镜头。跟着滚动走的时候几乎是一一对应；翻页则慢慢走过去。
    // 突然差得很远（比如跳到锚点），就缓半秒追上去，不硬切
    const far = Math.abs(goal.pan - pose.pan) > 0.2 || Math.abs(goal.zoom - pose.zoom) > 0.1;
    if (goal.follow && far) this._catching = 0.55;
    this._catching = Math.max(0, (this._catching || 0) - dt);
    const k = ease(goal.follow ? (this._catching > 0 ? 9 : 60) : goal.rate || 3.1);
    const follow = goal.follow;
    pose.pan += (goal.pan - pose.pan) * k;
    pose.yaw += (goal.yaw - pose.yaw) * (follow ? k : ease(2.6));
    pose.zoom += (goal.zoom - pose.zoom) * (follow ? k : ease(2.6));
    pose.blur += (goal.blur - pose.blur) * (follow ? k : ease(4.2));
    pose.veil += (goal.veil - pose.veil) * (follow ? k : ease(4.6));
    pose.lamp += (goal.lamp - pose.lamp) * ease(3);
    pose.beam += (goal.beam - pose.beam) * ease(1.5);
    if (pose.open < goal.open) pose.open = Math.min(goal.open, pose.open + dt * (0.16 + pose.open * 1.5));

    if (this.dusk) {
      const dusk = this.dusk;
      dusk.age += dt;
      const t = Math.min(1, dusk.age / dusk.seconds);
      dusk.r = dusk.far * duskCurve(t);
      if (t >= 1) {
        pose.mix = goal.mix = dusk.to;
        this.dusk = null;
      }
    } else {
      pose.mix += (goal.mix - pose.mix) * ease(3.2);
      if (Math.abs(goal.mix - pose.mix) < 0.002) pose.mix = goal.mix;
    }

    this.wind = wind;
    this.spin += dt * (0.0011 + pose.beam * 0.085);

    const px = pointer.x;
    const py = pointer.y;
    pointer.x += (pointer.tx - pointer.x) * ease(16);
    pointer.y += (pointer.ty - pointer.y) * ease(16);
    pointer.still = (pointer.still || 0) + dt;
    pointer.glow += ((pointer.seen && pointer.still < 6 ? 1 : 0) - pointer.glow) * ease(2);

    for (let i = 0; i < 2; i++) {
      const m = this.meteors[i];
      if (!m) continue;
      m.t += dt * m.speed;
      if (m.t >= 1) this.meteors[i] = null;
    }
    this.nextMeteor -= dt * (1 + pose.beam * 9);
    if (this.nextMeteor <= 0) {
      this.nextMeteor = 9 + Math.random() * 16;
      if (this.nightness > 0.8 && pose.pan < 0.5) this.meteor();
    }

    if (this.sim && this.ready) {
      const speed = Math.hypot((pointer.x - px) * (this.width / this.height), pointer.y - py) / Math.max(dt, 0.001);
      this.accumulator = Math.min((this.accumulator || 0) + dt, 0.05);
      const tick = 1 / this.simRate;
      let guard = 0;
      while (this.accumulator >= tick && guard++ < 5) {
        this.accumulator -= tick;
        this._stepSim(tick, speed);
      }
    }
  }

  _stepSim(tick, speed) {
    const { gl, sim, simProgram, pointer } = this;
    const horizon = this.horizon();
    const shift = horizon - (this._simHorizon ?? horizon);
    this._simHorizon = horizon;
    // 已经落在水里的水滴也要跟着水面走
    if (shift) for (const d of this.drops) d.y -= shift;

    const data = new Float32Array(40);
    let n = 0;
    if (speed > 0.05) {
      data.set([pointer.x, pointer.y, 0.013, clamp(speed * 0.011, 0, 0.026)], 0);
      n = 1;
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (n < 10) {
        const k = d.age / d.life;
        data.set([d.x, d.y, d.radius, d.strength * 0.16 * Math.cos(d.age * 34) * (1 - k) * (1 - k)], n * 4);
        n++;
      }
      d.age += tick;
      if (d.age >= d.life) this.drops.splice(i, 1);
    }
    const from = sim.targets[sim.index];
    const to = sim.targets[1 - sim.index];
    gl.useProgram(simProgram.program);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, sim.w, sim.h);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.uniform1i(simProgram.u.uPrev, 0);
    gl.uniform2f(simProgram.u.uTexel, 1 / sim.w, 1 / sim.h);
    gl.uniform1f(simProgram.u.uHorizon, horizon);
    gl.uniform1f(simProgram.u.uShift, shift);
    gl.uniform1f(simProgram.u.uAspect, this.width / this.height);
    gl.uniform4fv(simProgram.u.uDrops, data);
    gl.uniform1i(simProgram.u.uDropCount, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    sim.index = 1 - sim.index;
  }

  /** 图像在屏幕上的取景范围，物件（天文台、纸船）要靠它定位 */
  frame() {
    const A = this.aspect;
    const a = this.width / this.height;
    const zoom = this.pose.zoom;
    const fit = Math.max(1, a / A) * zoom;
    const su = a / (A * fit);
    const sv = 1 / fit;
    // 竖屏只看得到一小条：夜里把镜头偏向天文台，白天偏向右边的樱枝
    const narrow = smooth(1.45, 0.8, a);
    const bound = (c) => clamp(c, su / 2 + 0.004, 1 - su / 2 - 0.004);
    const room = Math.max(0, 0.5 - su / 2 - 0.004);
    const yaw = clamp(this.pose.yaw, -room, room);
    return {
      su,
      sv,
      yaw: narrow > 0.5 ? 0 : yaw,
      day: bound(mix(0.5, 0.86, narrow)),
      night: bound(mix(0.5, this.map.night.dome[0] - 0.023, narrow)),
    };
  }

  /** 把夜景底图里的一个点换算成屏幕像素 */
  project(u, v) {
    const f = this.frame();
    const x = (u - f.night - f.yaw) / f.su + 0.5;
    const y = this.horizon() - (this.map.night.water - 0.004 - v) / f.sv;
    return { x: x * this.width, y: y * this.height };
  }

  /** 清晰取样要用的四个数：1/宽、1/高、用哪一级 mip、边缘收紧多少 */
  _sampling(which, f) {
    const [w, h] = this.sizes[which];
    // 屏幕上一个像素对着底图里几个像素。小于 1 就是在放大
    const texels = (f.su * w) / this.canvas.width;
    const level = Math.max(0, Math.log2(texels));
    return [1 / w, 1 / h, level, clamp((1 / texels - 0.9) * 0.9, 0, 0.62)];
  }

  draw() {
    if (!this.ready || this.lost) return;
    const { gl, main, pose, pointer, sim, map } = this;
    const f = this.frame();
    const u = main.u;
    gl.useProgram(main.program);
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.day);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.night);
    gl.uniform1i(u.uDay, 0);
    gl.uniform1i(u.uNight, 1);
    if (sim && sim.targets.length) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, sim.targets[sim.index].texture);
      gl.uniform1i(u.uRipple, 2);
      gl.uniform2f(u.uTexel, 1 / sim.w, 1 / sim.h);
      gl.uniform1f(u.uRippleOn, 1);
    } else {
      gl.uniform1i(u.uRipple, 1);
      gl.uniform1f(u.uRippleOn, 0);
    }
    const both = this.loaded.day && this.loaded.night;
    const dusk = both ? this.dusk : null;
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uView, f.su, f.sv);
    gl.uniform2f(u.uPointer, pointer.x, pointer.y);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform1f(u.uFlow, this.flow);
    gl.uniform1f(u.uMix, this.loaded.day ? (this.loaded.night ? pose.mix : 0) : 1);
    gl.uniform4f(u.uDusk, dusk ? dusk.x : 0, dusk ? dusk.y : 0, dusk ? dusk.r : -1, dusk ? dusk.to : pose.mix);
    gl.uniform1f(u.uHorizon, this.horizon());
    gl.uniform1f(u.uBlur, pose.blur);
    gl.uniform1f(u.uVeil, pose.veil);
    gl.uniform1f(u.uYaw, f.yaw);
    gl.uniform1f(u.uWind, this.wind || 0);
    gl.uniform1f(u.uLamp, pose.lamp);
    gl.uniform1f(u.uSpin, this.spin);
    gl.uniform1f(u.uBeam, pose.beam);
    gl.uniform1f(u.uStretch, mix(1, 0.46, smooth(0, 1, pose.pan)));
    gl.uniform1f(u.uOpen, pose.open);
    gl.uniform1f(u.uLantern, pointer.glow);
    gl.uniform1f(u.uFocusDay, f.day);
    gl.uniform1f(u.uFocusNight, f.night);
    gl.uniform1f(u.uA, this.aspect);
    gl.uniform1f(u.uBranches, map.day.branches === false ? 0 : 1);
    gl.uniform4fv(u.uTexDay, this._sampling("day", f));
    gl.uniform4fv(u.uTexNight, this._sampling("night", f));
    gl.uniform2f(u.uBias, Math.log2(this.sizes.day[0] / 1344), Math.log2(this.sizes.night[0] / 1344));
    gl.uniform2f(u.uWater, map.day.water, map.night.water);
    gl.uniform2fv(u.uPole, map.night.pole);
    gl.uniform2fv(u.uDome, map.night.dome);
    gl.uniform2fv(u.uDoor, map.night.door);
    const meteors = new Float32Array(8);
    this.meteors.forEach((m, i) => m && meteors.set([m.u, m.v, m.angle, m.t], i * 4));
    gl.uniform4fv(u.uMeteor, meteors);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
