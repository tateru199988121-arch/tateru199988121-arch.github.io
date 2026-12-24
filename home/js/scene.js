// 整合首頁主場景（這段是 Claude 寫的）：單一 renderer、單一主迴圈、一份 three.js。
// 內容：開場粒子姓名（view-space，跟著 DOM .hero-stage）→ 粒子噴流融入隧道星塵 → 各作品的發光螢幕 →
// 主打站前粒子重組成圖形 → 隧道盡頭過場到 3D 節點網（network.js，由同一個 renderer 繪製）。
// 作品螢幕與隧道的建構取自 v2/02 的 space.js（Codex 初版，Gemini／Claude 修正）。
import * as THREE from '../vendor/three/three.module.js';

const INK = 0x070c0c;
const PITCH = 26;
const DOCK = 12.5;
const EDGE = 6;

// 把一組四角點（光暈外緣，含邊框與角括號）留在安全框內：放不下先縮小，再平移回框內
const probe = new THREE.Vector3();
function keepInside(group, corners, camera, safe) {
  for (let pass = 0; pass < 3; pass++) {
    group.updateMatrixWorld(true);
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    corners.forEach(corner => {
      probe.copy(corner).applyMatrix4(group.matrixWorld).project(camera);
      left = Math.min(left, probe.x);
      right = Math.max(right, probe.x);
      bottom = Math.min(bottom, probe.y);
      top = Math.max(top, probe.y);
    });
    const fit = Math.min(1, (safe.right - safe.left) / (right - left), (safe.top - safe.bottom) / (top - bottom));
    const dx = Math.max(0, safe.left - left) - Math.max(0, right - safe.right);
    const dy = Math.max(0, safe.bottom - bottom) - Math.max(0, top - safe.top);
    if (fit === 1 && !dx && !dy) return;
    if (fit < 1) {
      group.scale.multiplyScalar(fit * 0.998);
      continue;
    }
    const reach = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - group.position.z);
    group.position.x += dx * reach * camera.aspect;
    group.position.y += dy * reach;
  }
}
// ───────── 粒子星球（view-space）與主打圖形（world-space） ─────────
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 粒子星球（view-space）：緩慢自轉的星球＋星環＋四顆繞行的小行星（每顆也是一團粒子）。
// kind：0＝星球表面、1＝小行星、2＝星環、3＝軌道微塵。座標以星球半徑為 1。
const MOONS = [
  { R: 1.95, speed: 0.34, tilt: 0.28, size: 0.17, phase: 0.0 },
  { R: 2.4, speed: 0.26, tilt: -0.4, size: 0.12, phase: 2.2 },
  { R: 2.85, speed: 0.19, tilt: 0.55, size: 0.2, phase: 4.1 },
  { R: 3.3, speed: 0.14, tilt: -0.18, size: 0.1, phase: 5.4 }
];

function samplePlanet(count, rand) {
  const body = Math.floor(count * 0.62);
  const ring = Math.floor(count * 0.12);
  const moon = Math.floor(count * 0.2);
  const pos = new Float32Array(count * 3);
  const kind = new Float32Array(count);
  const orb = new Float32Array(count * 4);
  let i = 0;
  // 星球表面：用緯度條紋與經度雜訊做出疏密，自轉時才看得出在轉
  for (; i < body; i++) {
    let lat;
    let lon;
    for (let tries = 0; tries < 24; tries++) {
      lat = Math.asin(rand() * 2 - 1);
      lon = rand() * Math.PI * 2;
      const dens = 0.52 + 0.3 * Math.sin(lat * 6 + Math.sin(lon * 2) * 1.4) + 0.22 * Math.sin(lon * 3 + lat * 2.2);
      if (rand() < Math.min(1, Math.max(0.16, dens))) break;
    }
    const r = 1 + (rand() - 0.5) * 0.035;
    pos.set([Math.cos(lat) * Math.cos(lon) * r, Math.sin(lat) * r, Math.cos(lat) * Math.sin(lon) * r], i * 3);
  }
  // 星環：赤道面，中間留一道縫
  for (let k = 0; k < ring; k++, i++) {
    let rr = 1.42 + rand() * 0.62;
    if (rr > 1.7 && rr < 1.78) rr += 0.12;
    const a = rand() * Math.PI * 2;
    pos.set([Math.cos(a) * rr, (rand() - 0.5) * 0.012, Math.sin(a) * rr], i * 3);
    kind[i] = 2;
  }
  // 小行星：每顆一團小球
  for (let k = 0; k < moon; k++, i++) {
    const m = MOONS[k % MOONS.length];
    const u = rand() * 2 - 1;
    const lon = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const rr = m.size * (0.75 + rand() * 0.25);
    pos.set([s * Math.cos(lon) * rr, u * rr, s * Math.sin(lon) * rr], i * 3);
    kind[i] = 1;
    orb.set([m.R, m.speed, m.phase, m.tilt], i * 4);
  }
  // 軌道微塵：沿著每顆小行星的軌道淡淡鋪一圈
  for (; i < count; i++) {
    const m = MOONS[i % MOONS.length];
    pos.set([rand() * Math.PI * 2, 0, 0], i * 3);
    kind[i] = 3;
    orb.set([m.R, m.speed, m.phase, m.tilt], i * 4);
  }
  return { positions: pos, kind, orb, bodyCount: body + ring };
}

function buildPlanet(renderer, count, rand, lite) {
  const sample = samplePlanet(count, rand);
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4);
  const pos = sample.positions;
  for (let i = 0; i < count; i++) seed.set([rand(), rand(), rand(), rand()], i * 4);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aHalo', new THREE.BufferAttribute(sample.kind, 1));
  geo.setAttribute('aOrb', new THREE.BufferAttribute(sample.orb, 4));
  const uniforms = {
    uCenter: { value: new THREE.Vector2() },
    uHalf: { value: new THREE.Vector2(1, 1) },
    uPointer: { value: new THREE.Vector2(99, 99) },
    uHover: { value: 0 },
    uReach: { value: 1.4 },
    uStream: { value: 0 },
    uIntro: { value: 0 },
    uTime: { value: 0 },
    uAlpha: { value: 1 },
    uDensity: { value: 1 },
    uSize: { value: lite ? 2.1 : 1.6 },
    uDepth: { value: DOCK }
  };
  const vertexShader = `
      attribute vec4 aSeed;
      attribute float aHalo;
      attribute vec4 aOrb;
      #ifdef BEAM
      attribute float aEnd;
      #endif
      uniform vec2 uCenter, uHalf, uPointer;
      uniform float uHover, uReach, uStream, uIntro, uTime, uDensity, uSize, uDepth;
      varying vec3 vCol;
      varying float vA;
      vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
      vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
      vec3 rotZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }
      void main() {
        float ph = aSeed.x * 6.2831853;
        vec3 p = position;
        float kind = aHalo;
        float baseA = 1.1;
        if (kind < .5) {
          // 星球自轉＋軸傾斜
          p = rotZ(rotX(rotY(p, uTime * .11), .42), -.22);
        } else if (kind < 1.5) {
          // 小行星：沿傾斜的圓軌道公轉，自己也在轉
          float a = uTime * aOrb.y + aOrb.z;
          vec3 c = rotX(vec3(cos(a) * aOrb.x, 0., sin(a) * aOrb.x), aOrb.w);
          p = rotY(p, uTime * .6 + ph) + c;
          p = rotZ(rotX(p, .42), -.22);
          baseA = 1.0;
        } else if (kind < 2.5) {
          p = rotZ(rotX(rotY(p, uTime * .03), .42), -.22);
          baseA = .75;
        } else {
          vec3 c = rotX(vec3(cos(position.x) * aOrb.x, 0., sin(position.x) * aOrb.x), aOrb.w);
          p = rotZ(rotX(c, .42), -.22);
          baseA = .28;
        }
        vec3 v = vec3(uCenter + p.xy * uHalf, -uDepth + p.z * uHalf.x);
        // 開場：從散亂狀態聚攏
        float gather = smoothstep(0., 1., uIntro);
        vec2 scatterDir = vec2(cos(ph * 3.1), sin(ph * 2.3));
        v.xy += scatterDir * (1. - gather) * (4. + aSeed.y * 14.) * uHalf.y / 4.;
        v.z += (1. - gather) * (aSeed.w - .5) * 16.;
        // 呼吸
        v.xy += vec2(sin(uTime * .9 + ph), cos(uTime * .8 + ph * 1.3)) * .01 * uHalf.y;
        // 滑鼠散開（距離越近推得越遠，之後自己重聚）
        vec2 away = v.xy - uPointer;
        float d = length(away);
        float near = 1. - smoothstep(0., uReach, d);
        v.xy += normalize(away + vec2(.0001)) * near * near * uHover * (.7 + aSeed.y * 1.6) * uReach * .9;
        v.z += near * uHover * (aSeed.z - .3) * 3.;
        // 往下捲：星球被吸成光束噴向鏡頭兩側
        float k = uStream * uStream;
        vec3 dir = vec3(normalize(v.xy + vec2(.0001)) * (.35 + aSeed.y * 1.3), 1.2 + aSeed.z * 1.6);
        float travel = k * (10. + 34. * aSeed.x);
        #ifdef BEAM
        v += dir * travel * (aEnd > .5 ? 1. : .1);
        #else
        v += dir * travel;
        #endif
        vec4 mv = vec4(v, 1.);
        float dist = max(.6, -v.z);
        gl_PointSize = clamp(uSize * (1. + aSeed.z * 1.1) * uDensity * (uDepth / max(4., dist)), 1.5 * uDensity, 9. * uDensity);
        float tw = .8 + .2 * sin(ph + uTime * (.7 + aSeed.y));
        // 遠側（背面）的粒子較暗，球體才有立體感
        float depthShade = .5 + .5 * smoothstep(-1.1, 1.1, p.z);
        vA = baseA * depthShade * tw * (1. - smoothstep(.55, 1., uStream)) * smoothstep(.0, .12, dist - .2) * gather;
        vec3 mint = vec3(.62, .98, .84);
        vec3 amber = vec3(1., .78, .42);
        vec3 white = vec3(1., .98, .9);
        vCol = aSeed.z < .30 ? amber : (aSeed.z > .88 ? white : mint);
        vCol = mix(vCol, white, .15 + near * .5);
        #ifdef BEAM
        float beamOn = smoothstep(.03, .22, uStream) * (1. - smoothstep(.82, 1., uStream));
        vA = .075 * beamOn * (aEnd > .5 ? 1. : .12) * smoothstep(.0, .12, dist - .2) * gather;
        vCol = mix(vCol, white, aEnd * .15);
        #else
        vA *= 1. - .85 * smoothstep(.1, .4, uStream);
        #endif
        gl_Position = projectionMatrix * mv;
      }
    `;
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader,
    fragmentShader: `
      uniform float uAlpha;
      varying vec3 vCol;
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - .5);
        float glow = 1. - smoothstep(.1, .5, r);
        float core = 1. - smoothstep(0., .22, r);
        gl_FragColor = vec4(mix(vCol, vec3(1.), core * .3), (glow * .8 + core * .45) * vA * uAlpha);
      }
    `
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  // 光束：星球與星環的每個粒子拉成一條線（一端留在原位、一端被吸往鏡頭），與粒子共用同一支 shader
  let beams = null;
  const beamCount = lite ? 0 : Math.min(sample.bodyCount, 16000);
  if (beamCount) {
    const bp = new Float32Array(beamCount * 6);
    const bs = new Float32Array(beamCount * 8);
    const bh = new Float32Array(beamCount * 2);
    const bo = new Float32Array(beamCount * 8);
    const be = new Float32Array(beamCount * 2);
    for (let i = 0; i < beamCount; i++) {
      for (let e = 0; e < 2; e++) {
        bp.set(pos.subarray(i * 3, i * 3 + 3), (i * 2 + e) * 3);
        bs.set(seed.subarray(i * 4, i * 4 + 4), (i * 2 + e) * 4);
        bo.set(sample.orb.subarray(i * 4, i * 4 + 4), (i * 2 + e) * 4);
        bh[i * 2 + e] = sample.kind[i];
        be[i * 2 + e] = e;
      }
    }
    const bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    bgeo.setAttribute('aSeed', new THREE.BufferAttribute(bs, 4));
    bgeo.setAttribute('aHalo', new THREE.BufferAttribute(bh, 1));
    bgeo.setAttribute('aOrb', new THREE.BufferAttribute(bo, 4));
    bgeo.setAttribute('aEnd', new THREE.BufferAttribute(be, 1));
    const bmat = new THREE.ShaderMaterial({
      uniforms,
      defines: { BEAM: 1 },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      vertexShader,
      fragmentShader: `
        uniform float uAlpha;
        varying vec3 vCol;
        varying float vA;
        void main() { gl_FragColor = vec4(vCol, vA * uAlpha); }
      `
    });
    beams = new THREE.LineSegments(bgeo, bmat);
    beams.frustumCulled = false;
    beams.renderOrder = 5;
    beams.visible = false;
  }
  return { points: pts, beams, uniforms, geo, mat };
}

// 主打作品站前：音波、BOM 樹、晶片（與 v2/01 同一套圖形語彙，座標範圍約 -1..1）
function buildShapes(count, rand) {
  const wave = new Float32Array(count * 3);
  const tree = new Float32Array(count * 3);
  const chip = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  const jit = a => (rand() + rand() + rand() - 1.5) * a;
  const nodes = [[0, .62, .15], [-.5, .1, .11], [.5, .1, .11], [-.78, -.5, .09], [-.27, -.5, .09], [.27, -.5, .09], [.78, -.5, .09]];
  for (let i = 0; i < count; i++) {
    seed.set([rand(), rand(), rand(), rand()], i * 4);
    // 音波
    const col = Math.floor(rand() * 72);
    const x = (col - 35.5) / 36;
    const env = Math.pow(Math.max(0, 1 - Math.abs(x)), .48);
    const bar = (.16 + .68 * Math.abs(Math.sin(col * .58) * Math.cos(col * .21))) * env;
    wave.set([x * 1.15 + jit(.016), (rand() * 2 - 1) * bar * .8 + jit(.03), jit(.3)], i * 3);
    // BOM 樹
    const node = Math.floor(rand() * nodes.length);
    const [nx, ny, w] = nodes[node];
    if (node === 0 || rand() < .58) {
      const along = (2 * rand() - 1) * w;
      const side = rand() < .72 ? (rand() < .5 ? -w : w) : (2 * rand() - 1) * w;
      const horiz = rand() < .5;
      tree.set([nx + (horiz ? along : side) + jit(.015), ny + (horiz ? side : along) + jit(.015), jit(.25)], i * 3);
    } else {
      const parent = nodes[Math.floor((node - 1) / 2)];
      const midY = (parent[1] + ny) / 2;
      const seg = rand();
      const t = rand();
      if (seg < .5) tree.set([parent[0] + (nx - parent[0]) * t, midY + jit(.02), jit(.25)], i * 3);
      else if (seg < .75) tree.set([parent[0] + jit(.02), parent[1] - parent[2] + (midY - parent[1] + parent[2]) * t, jit(.25)], i * 3);
      else tree.set([nx + jit(.02), midY + (ny + w - midY) * t, jit(.25)], i * 3);
    }
    // 晶片：外框＋腳位＋內部格點
    const part = rand();
    let cx, cy;
    if (part < .46) {
      const e = [.26, .36, .47, .55][i % 4];
      cx = (rand() * 2 - 1) * e;
      cy = (rand() < .5 ? -1 : 1) * e;
    } else if (part < .8) {
      cx = (Math.floor(rand() * 14) - 6.5) * .072;
      cy = (rand() < .5 ? -1 : 1) * (.56 + rand() * .22);
    } else {
      cx = (Math.floor(rand() * 13) - 6) * .034;
      cy = (Math.floor(rand() * 13) - 6) * .034;
    }
    if (rand() < .5) [cx, cy] = [cy, cx];
    chip.set([cx * 1.1 + jit(.012), cy * 1.1 + jit(.012), jit(.3) + cy * .25], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(wave, 3));
  geo.setAttribute('aTree', new THREE.BufferAttribute(tree, 3));
  geo.setAttribute('aChip', new THREE.BufferAttribute(chip, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const uniforms = {
    uW: { value: new THREE.Vector3(1, 0, 0) },
    uAssemble: { value: 0 },
    uDisperse: { value: 0 },
    uTime: { value: 0 },
    uAlpha: { value: 0 },
    uDensity: { value: 1 }
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aTree, aChip;
      attribute vec4 aSeed;
      uniform vec3 uW;
      uniform float uAssemble, uDisperse, uTime, uDensity;
      varying vec3 vCol;
      varying float vA;
      void main() {
        float ph = aSeed.x * 6.2831853;
        vec3 s = position * uW.x + aTree * uW.y + aChip * uW.z;
        s.y += uW.x * sin(s.x * 9. - uTime * 3.2) * .05 * (.4 + aSeed.y);
        s.xy += vec2(cos(ph + uTime * .5), sin(ph * 1.3 + uTime * .45)) * .012;
        // 聚攏：從遠處散亂狀態收斂
        vec3 scatter = (vec3(aSeed.y, aSeed.z, aSeed.w) - .5) * vec3(5., 3.4, 6.);
        s += scatter * (1. - uAssemble) * (1. - uAssemble);
        // 散開：往外、往鏡頭方向噴出
        vec3 away = vec3(normalize(s.xy + vec2(.001)) * (.5 + aSeed.y), 1.4 + aSeed.z) * (1.2 + aSeed.w * 2.2);
        s += away * uDisperse * uDisperse * 1.6;
        vec4 mv = modelViewMatrix * vec4(s, 1.);
        float dist = max(1., -mv.z);
        gl_PointSize = clamp((1.2 + aSeed.z * 2.0) * 120. / dist, 1.2, 6.) * uDensity;
        vA = (.55 + .45 * aSeed.z) * (1. - smoothstep(.8, 1., uDisperse));
        vCol = aSeed.y < .35 ? vec3(1., .78, .42) : vec3(.62, .98, .84);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uAlpha;
      varying vec3 vCol;
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - .5);
        float glow = 1. - smoothstep(.08, .5, r);
        gl_FragColor = vec4(vCol * .8, glow * glow * vA * uAlpha * .42);
      }
    `
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 8;
  return { points: pts, uniforms, geo, mat };
}

// 作品區段 data-shape 對應的粒子圖形：音波、BOM 樹、晶片
const SHAPE_WEIGHTS = { wave: [1, 0, 0], bom: [0, 1, 0], chip: [0, 0, 1] };
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createExperience(opts) {
  const { canvas, stations, heroStage, pointer, mode, onLost, onNetSelect, onNetLive, netLabels } = opts;
  const lite = mode === 'lite';
  const NET_STATION = stations.length - 1;   // 節點網固定是最後一站
  const FLAGSHIPS = stations.flatMap((el, station) => (SHAPE_WEIGHTS[el.dataset.shape] ? [{ station, w: SHAPE_WEIGHTS[el.dataset.shape] }] : []));
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: !lite,
    powerPreference: 'high-performance'
  });
  renderer.setClearColor(INK, 0);
  renderer.autoClear = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, lite ? 2 : 1.5));

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(INK, 0.0125);
  const tunnel = new THREE.Group();
  if (!lite) scene.add(tunnel);

  const baseFov = 44;
  const camera = new THREE.PerspectiveCamera(baseFov, 1, 0.15, 280);

  let seed = 1089;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let destroyed = false;
  const cards = [];
  const farZ = -PITCH * (NET_STATION + 1) - 40;

  function lineSet(vertices, color, opacity, useFog = true) {
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    return new THREE.LineSegments(buffer, new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      fog: useFog
    }));
  }

  function circle(radius, color, opacity, start = 0, length = Math.PI * 2, useFog = true) {
    const points = [];
    for (let i = 0; i <= 120; i++) {
      const angle = start + length * i / 120;
      points.push(new THREE.Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0));
    }
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color, opacity, transparent: true, depthWrite: false, fog: useFog })
    );
  }

  // WebGL 線寬固定 1px，主要結構改用有實際寬度的發光細條
  function beamSet(vertices, width, color, opacity) {
    const positions = [];
    const index = [];
    for (let i = 0; i < vertices.length; i += 6) {
      const [ax, ay, az, bx, by, bz] = vertices.slice(i, i + 6);
      const dx = bx - ax;
      const dy = by - ay;
      const length = Math.hypot(dx, dy);
      const sx = length > 0.001 ? -dy / length * width / 2 : width / 2;
      const sy = length > 0.001 ? dx / length * width / 2 : 0;
      const n = positions.length / 3;
      positions.push(ax - sx, ay - sy, az, ax + sx, ay + sy, az, bx - sx, by - sy, bz, bx + sx, by + sy, bz);
      index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    }
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    buffer.setIndex(index);
    return new THREE.Mesh(buffer, new THREE.MeshBasicMaterial({
      color, opacity, transparent: true, depthWrite: false, side: THREE.DoubleSide
    }));
  }

  function gate(radius, width, color, opacity, start = 0, length = Math.PI * 2) {
    return new THREE.Mesh(
      new THREE.RingGeometry(radius, radius + width, 128, 1, start, length),
      new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
  }

  function sparks(positions, colors, sizes, opacity) {
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    buffer.setAttribute('tint', new THREE.Float32BufferAttribute(colors, 3));
    buffer.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { opacity: { value: opacity }, density: { value: renderer.getPixelRatio() } },
      vertexShader: `
        attribute vec3 tint;
        attribute float size;
        uniform float density;
        varying vec3 vTint;
        varying float vFog;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.);
          vFog = exp(-max(0., -view.z - 8.) * .018);
          gl_PointSize = clamp(size * 13. / max(1., -view.z), .85, 7.) * density;
          vTint = tint;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: `
        uniform float opacity;
        varying vec3 vTint;
        varying float vFog;
        void main() {
          float glow = max(0., 1. - length(gl_PointCoord - vec2(.5)) * 2.);
          gl_FragColor = vec4(vTint, glow * glow * opacity * vFog);
        }
      `
    });
    return new THREE.Points(buffer, material);
  }
  // 1. 循環星塵場（GPU 沿相機 Z 軸自動循環，全航道皆有粒子）
  const starCount = 1500;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    const angle = random() * Math.PI * 2;
    const radius = 5.5 + Math.pow(random(), 0.72) * 30;
    starPos[i * 3] = Math.cos(angle) * radius;
    starPos[i * 3 + 1] = Math.sin(angle) * radius * 0.68;
    starPos[i * 3 + 2] = (random() - 0.5) * 140;
    const isGold = i % 4 === 0;
    starCol[i * 3] = isGold ? 1.0 : 0.62;
    starCol[i * 3 + 1] = isGold ? 0.72 : 0.96;
    starCol[i * 3 + 2] = isGold ? 0.36 : 0.85;
    starSize[i] = 1.1 + random() * 3.9;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('tint', new THREE.BufferAttribute(starCol, 3));
  starGeo.setAttribute('size', new THREE.BufferAttribute(starSize, 1));
  const starUniforms = {
    uCamZ: { value: DOCK },
    uDensity: { value: renderer.getPixelRatio() },
    uOpacity: { value: 1 }
  };
  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: starUniforms,
    vertexShader: `
      attribute vec3 tint;
      attribute float size;
      uniform float uCamZ;
      uniform float uDensity;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float relZ = mod(p.z - uCamZ + 120.0, 140.0) - 120.0;
        p.z = uCamZ + relZ;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -view.z);
        vAlpha = smoothstep(120.0, 26.0, dist) * smoothstep(1.0, 5.5, dist);
        gl_PointSize = clamp(size * 14.0 / dist, 1.0, 7.5) * uDensity;
        vTint = tint;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        float d = max(0.0, 1.0 - length(gl_PointCoord - vec2(0.5)) * 2.0);
        gl_FragColor = vec4(vTint, d * d * uOpacity * vAlpha);
      }
    `
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  tunnel.add(starField);
  // 2. 速度感應拉伸光束：沿切線展開的細長面片，越近越粗，捲動越快拖尾越長
  const streakCount = 460;
  const streakPos = new Float32Array(streakCount * 12);
  const streakCol = new Float32Array(streakCount * 12);
  const streakTail = new Float32Array(streakCount * 4);
  const streakSide = new Float32Array(streakCount * 4);
  const streakSeed = new Float32Array(streakCount * 4);
  const streakIndex = [];
  for (let i = 0; i < streakCount; i++) {
    const angle = random() * Math.PI * 2;
    const radius = 5.2 + Math.pow(random(), 0.78) * 17;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius * 0.7;
    const z = random() * 140;
    const tint = i % 3 === 0 ? [1.0, 0.78, 0.42] : [0.60, 0.96, 0.84];
    const s = 0.65 + random() * 0.9;
    for (let v = 0; v < 4; v++) {
      const k = i * 4 + v;
      streakPos.set([x, y, z], k * 3);
      streakCol.set(tint, k * 3);
      streakTail[k] = v >> 1;
      streakSide[k] = v & 1 ? 1 : -1;
      streakSeed[k] = s;
    }
    const b = i * 4;
    streakIndex.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  streakGeo.setAttribute('tint', new THREE.BufferAttribute(streakCol, 3));
  streakGeo.setAttribute('aTail', new THREE.BufferAttribute(streakTail, 1));
  streakGeo.setAttribute('aSide', new THREE.BufferAttribute(streakSide, 1));
  streakGeo.setAttribute('aSeed', new THREE.BufferAttribute(streakSeed, 1));
  streakGeo.setIndex(streakIndex);
  const streakUniforms = {
    uCamZ: { value: DOCK },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uDir: { value: 1 }
  };
  const streakMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: streakUniforms,
    vertexShader: `
      attribute vec3 tint;
      attribute float aTail;
      attribute float aSide;
      attribute float aSeed;
      uniform float uCamZ;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uDir;
      varying vec3 vTint;
      varying float vTail;
      varying float vSide;
      varying float vDist;
      void main() {
        vec3 p = position;
        float flow = p.z + uTime * (4.2 * aSeed);
        float relZ = mod(flow - uCamZ + 104.0, 140.0) - 104.0;
        // 拖尾留在行進軌跡上：前進時往遠方消失點延伸
        float stretch = min(48.0, (1.3 + uSpeed * 18.0) * aSeed);
        relZ -= aTail * stretch * uDir;
        float width = max(0.022, -relZ * 0.0011);
        p.xy += normalize(vec2(-p.y, p.x)) * aSide * width;
        p.z = uCamZ + relZ;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        vDist = -view.z;
        vTail = aTail;
        vSide = aSide;
        vTint = tint;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform float uSpeed;
      varying vec3 vTint;
      varying float vTail;
      varying float vSide;
      varying float vDist;
      void main() {
        float fade = (1.0 - smoothstep(26.0, 100.0, vDist)) * smoothstep(0.8, 5.0, vDist);
        float edge = 1.0 - abs(vSide) * 0.6;
        float alpha = fade * edge * mix(1.0, 0.08, vTail) * (0.5 + min(0.5, uSpeed * 0.7));
        gl_FragColor = vec4(vTint, alpha);
      }
    `
  });
  const streaks = new THREE.Mesh(streakGeo, streakMat);
  streaks.frustumCulled = false;
  tunnel.add(streaks);
  // 3. 地平格線、中央琥珀導引雙軌、天頂導軌線
  const floorGrid = [];
  const floorY = -5.6;
  const ceilY = 7.6;
  const gridStep = 4;
  for (let x = -44; x <= 44; x += gridStep) {
    floorGrid.push(x, floorY, 18, x, floorY, farZ);
  }
  for (let z = 18; z >= farZ; z -= gridStep) {
    floorGrid.push(-44, floorY, z, 44, floorY, z);
  }
  tunnel.add(lineSet(floorGrid, 0x7fe8c4, 0.58, true));

  const runwayLines = [];
  for (const x of [-4.2, 4.2, -11.5, 11.5]) {
    runwayLines.push(x, floorY + 0.04, 18, x, floorY + 0.04, farZ);
  }
  tunnel.add(beamSet(runwayLines, 0.09, 0xffc878, 0.85));

  const ceilRails = [];
  for (const x of [-10.5, -5.5, 5.5, 10.5]) {
    ceilRails.push(x, ceilY, 18, x, ceilY, farZ);
  }
  tunnel.add(beamSet(ceilRails, 0.05, 0x7fe0bd, 0.55));

  // 4. 連續兩側隧道結構（每 6.5 單位一組拱架，飛行途中始終有結構掠過）
  const tunnelMint = [];
  const tunnelGold = [];
  const ribSpacing = 6.5;
  for (let z = 6; z > farZ + 12; z -= ribSpacing) {
    const isMajor = Math.abs(Math.round(z / ribSpacing)) % 4 === 0;
    const xOut = isMajor ? 10.8 : 12.2;
    const xTop = isMajor ? 7.4 : 8.8;
    const targetArr = isMajor ? tunnelGold : tunnelMint;
    for (const side of [-1, 1]) {
      const x = side * xOut;
      const xt = side * xTop;
      // 垂直側柱與頂斜拱
      targetArr.push(x, floorY, z, x, 5.2, z);
      targetArr.push(x, 5.2, z, xt, ceilY, z);
      // 底座斜撐
      targetArr.push(x, floorY, z, x - side * 1.6, floorY, z);
      // 內側發光刻度橫條
      targetArr.push(x, -1.6, z, x - side * 0.9, -1.6, z);
      targetArr.push(x, 2.2, z, x - side * 0.9, 2.2, z);
    }
    if (isMajor) {
      tunnelGold.push(-xTop, ceilY, z, xTop, ceilY, z);
    }
  }
  tunnel.add(beamSet(tunnelMint, 0.045, 0x9af0cf, 0.6));
  tunnel.add(beamSet(tunnelGold, 0.1, 0xffc878, 0.85));
  // 6. 大而亮的發光作品螢幕（各作品站）
  const cardWidth = 10.4;
  const cardHeight = 6.5;
  const faceGeo = new THREE.PlaneGeometry(cardWidth, cardHeight);
  const glowWidth = cardWidth * 1.28;
  const glowHeight = cardHeight * 1.32;
  const glowGeo = new THREE.PlaneGeometry(glowWidth, glowHeight);
  const glowCorners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) =>
    new THREE.Vector3(x * glowWidth / 2, y * glowHeight / 2, 0.14));
  const backingGeo = new THREE.BoxGeometry(cardWidth + 0.24, cardHeight + 0.24, 0.18);
  const backingEdges = new THREE.EdgesGeometry(backingGeo);

  const backingMat = new THREE.MeshBasicMaterial({ color: 0x0d1b18, fog: false });
  const outerEdgeMat = new THREE.LineBasicMaterial({ color: 0xbfffe8, transparent: true, opacity: 0.95, fog: false });
  const goldTrimMat = new THREE.MeshBasicMaterial({ color: 0xffd282, fog: false });

  function makeGlowMaterial() {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uIntensity: { value: 0.85 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          vec2 p = abs(vUv - 0.5) * 2.0;
          vec2 edgeDist = max(p - vec2(0.76, 0.74), 0.0);
          float d = length(edgeDist * vec2(3.6, 3.3));
          float halo = exp(-d * 2.4) * 0.85;
          float rim = exp(-abs(max(p.x - 0.78, p.y - 0.76)) * 18.0) * 0.55;
          vec3 col = mix(vec3(0.45, 0.94, 0.78), vec3(1.0, 0.78, 0.42), clamp(rim * 1.6 + 0.35, 0.0, 1.0));
          float alpha = (halo + rim) * uIntensity;
          gl_FragColor = vec4(col, alpha);
        }
      `
    });
  }

  function makeScreenMaterial() {
    return new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        uMap: { value: null },
        uHasMap: { value: 0 },
        uFocus: { value: 1 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uHasMap;
        uniform float uFocus;
        varying vec2 vUv;
        void main() {
          vec3 col = vec3(0.08, 0.14, 0.13);
          if (uHasMap > 0.5) {
            col = texture2D(uMap, vUv).rgb;
            // 螢幕高亮與清晰對比（不受霧壓灰）
            col = (col - 0.5) * 1.06 + 0.5;
            col *= mix(0.72, 1.12, uFocus);
          }
          // 細緻螢幕微掃描線與邊緣高光
          float scan = 0.985 + 0.015 * sin(vUv.y * 420.0);
          float edge = smoothstep(0.46, 0.5, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
          col = col * scan + vec3(0.32, 0.25, 0.14) * edge * 0.45 * uFocus;
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `
    });
  }


  const loader = new THREE.TextureLoader();

  if (!lite) stations.forEach((station, stationIndex) => {
    const kind = station.dataset.kind;
    if (kind === 'work') {
      const group = new THREE.Group();
      group.position.set(0, 0, -stationIndex * PITCH);

      // 發光外暈平面
      const glowMat = makeGlowMaterial();
      const glowPlane = new THREE.Mesh(glowGeo, glowMat);
      glowPlane.position.z = -0.12;
      group.add(glowPlane);

      // 主機框與外發光線框
      group.add(new THREE.Mesh(backingGeo, backingMat));
      group.add(new THREE.LineSegments(backingEdges, outerEdgeMat));

      // 自發光琥珀金內框（上下左右四條亮框）
      const t = 0.055;
      const topBar = new THREE.Mesh(new THREE.PlaneGeometry(cardWidth + 0.16, t), goldTrimMat);
      topBar.position.set(0, cardHeight / 2 + 0.05, 0.115);
      const botBar = topBar.clone();
      botBar.position.y = -cardHeight / 2 - 0.05;
      const leftBar = new THREE.Mesh(new THREE.PlaneGeometry(t, cardHeight + 0.16), goldTrimMat);
      leftBar.position.set(-cardWidth / 2 - 0.05, 0, 0.115);
      const rightBar = leftBar.clone();
      rightBar.position.x = cardWidth / 2 + 0.05;
      group.add(topBar, botBar, leftBar, rightBar);

      // 四角加粗發光瞄準括號
      const cw = cardWidth / 2 + 0.42;
      const ch = cardHeight / 2 + 0.36;
      const cl = 0.72;
      const corners = [
        -cw, ch, 0.14, -cw + cl, ch, 0.14, -cw, ch, 0.14, -cw, ch - cl, 0.14,
        cw, ch, 0.14, cw - cl, ch, 0.14, cw, ch, 0.14, cw, ch - cl, 0.14,
        -cw, -ch, 0.14, -cw + cl, -ch, 0.14, -cw, -ch, 0.14, -cw, -ch + cl, 0.14,
        cw, -ch, 0.14, cw - cl, -ch, 0.14, cw, -ch, 0.14, cw, -ch + cl, 0.14
      ];
      group.add(lineSet(corners, 0xffd584, 0.96, false));

      // 底座能量支撐線，收在光暈範圍內
      const tether = [
        -cardWidth * 0.25, -cardHeight / 2 - 0.18, 0, -cardWidth * 0.25, -glowHeight / 2, 0,
        cardWidth * 0.25, -cardHeight / 2 - 0.18, 0, cardWidth * 0.25, -glowHeight / 2, 0
      ];
      group.add(lineSet(tether, 0x9ee5c7, 0.45, false));

      // 螢幕畫面
      const screenMat = makeScreenMaterial();
      const preview = station.querySelector('.screen-preview');
      const image = preview.querySelector('img');
      let ready = false;

      function applyTexture(texture) {
        if (destroyed) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        screenMat.uniforms.uMap.value = texture;
        screenMat.uniforms.uHasMap.value = 1;
        ready = true;
        station.classList.add('texture-ready');
      }

      if (image) {
        loader.load(image.getAttribute('src'), texture => {
          const { width, height } = texture.image;
          const ratio = width / height;
          const area = new THREE.Mesh(faceGeo, screenMat);
          area.position.z = 0.105;
          const targetRatio = cardWidth / cardHeight;
          area.scale.set(
            Math.min(1, ratio / targetRatio),
            Math.min(1, targetRatio / ratio),
            1
          );
          group.add(area);
          applyTexture(texture);
        });
      } else {
        const area = new THREE.Mesh(faceGeo, screenMat);
        area.position.z = 0.105;
        group.add(area);
        applyTexture(buildTextTexture(preview));
      }

      tunnel.add(group);
      cards.push({
        baseY: 0,
        baseX: 0,
        baseScale: 1,
        headroom: 0,
        stationIndex,
        station,
        group,
        glowMat,
        screenMat,
        get ready() { return ready; }
      });
    }
  });

  // ───────── 隧道盡頭的門環（飛近時變大，穿過後接節點網） ─────────
  const gateGroup = new THREE.Group();
  gateGroup.position.set(0, 0.3, -NET_STATION * PITCH - 9);
  [[8.2, 0.12, 0xffc878, 0.95], [7.4, 0.07, 0x9af0cf, 0.9], [9.6, 0.16, 0xffc878, 0.7], [6.4, 0.05, 0x9af0cf, 0.75]].forEach(([r, w, c, o], i) => {
    const ring = gate(r, w, c, o, 0, Math.PI * (i % 2 ? 1.6 : 1.85));
    ring.position.z = i * 3.2;
    ring.userData.spin = (i % 2 ? -1 : 1) * (0.18 + i * 0.07);
    gateGroup.add(ring);
  });
  gateGroup.visible = false;
  tunnel.add(gateGroup);

  // ───────── 粒子：姓名與主打圖形 ─────────
  const name = buildPlanet(renderer, lite ? 12000 : 36000, makeRng(20261223), lite);
  if (name) { scene.add(name.points); if (name.beams) scene.add(name.beams); }
  const shapes = lite ? null : buildShapes(9000, makeRng(777));
  if (shapes) {
    shapes.points.visible = false;
    scene.add(shapes.points);
  }

  // ───────── 轉場遮罩（隧道淡入墨色，節點網浮現） ─────────
  const veilScene = new THREE.Scene();
  const veilCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const veilMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { uA: { value: 0 }, uFlash: { value: 0 } },
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
      uniform float uA;
      uniform float uFlash;
      void main() {
        vec3 ink = vec3(.027, .047, .047);
        vec3 glow = vec3(1., .78, .42) * uFlash * .55;
        gl_FragColor = vec4(ink + glow, clamp(uA + uFlash * .35, 0., 1.));
      }
    `
  });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), veilMat);
  veil.frustumCulled = false;
  veilScene.add(veil);

  // ───────── 節點網（Gemini 由 v2/03 移植成模組；載入失敗時節點網退回為 DOM 內容） ─────────
  let net = null;
  let netLive = false;
  if (!lite) {
    import('./galaxies.js').then(({ GalaxyModule }) => {
      if (destroyed) return;
      net = new GalaxyModule({
        THREE,
        renderer,
        canvas,
        labelsLayer: netLabels,
        data: opts.netData,
        reducedMotion: false,
        onSelectNode: id => onNetSelect?.(id),
        onFocusChange: id => opts.onNetFocus?.(id)
      });
      net.resize(stageWidth, stageHeight);
      opts.onNetReady?.(net);
      start();
    }).catch(() => {
      net = null;
      document.documentElement.classList.add('net-failed');   // 節點網載不到：內容改回頁面上直接顯示
      opts.onNetReady?.(null);
    });
  }

  let target = 0;
  let progress = 0;
  let prevProgress = 0;
  let smoothSpeed = 0;
  let scrollDir = 1;
  let showing = true;
  let hidden = document.hidden;
  let animation = 0;
  let last = 0;
  let lastDraw = 0;
  let lastActivity = performance.now();
  let started = 0;
  let stageWidth = 0;
  let stageHeight = 0;
  let halfHeight = 0;
  const safe = { left: -1, right: 1, bottom: -1, top: 1 };
  const movable = new THREE.Vector2();
  const hoverPt = new THREE.Vector2(99, 99);
  let hover = 0;
  let intro = 0;
  const stats = { frames: 0, slow: 0 };

  function render(now) {
    animation = 0;
    if (hidden || !showing || destroyed) return;
    started ||= now;
    // 靜止超過 3 秒就降到約 30fps，減少風扇噪音；有任何捲動／滑鼠動作立即回到全速
    const pointerMoved = Math.abs(pointer.x - movable.x) + Math.abs(pointer.y - movable.y) > 0.004;
    if (Math.abs(target - progress) > 1e-4 || pointerMoved || intro < 1 || (net && net.isBusy?.())) lastActivity = now;
    if (now - lastActivity > 3000 && now - lastDraw < 30) {
      start();
      return;
    }
    lastDraw = now;
    const dt = last ? Math.min(50, now - last) : 16;
    last = now;
    const dtSec = Math.max(0.001, dt / 1000);
    const ease = 1 - Math.exp(-dt / 86);
    stats.frames++;
    if (dt > 24 && now - lastActivity < 3000) stats.slow++;

    prevProgress = progress;
    progress += (target - progress) * ease;
    const rawDelta = progress - prevProgress;
    const instantSpeed = Math.abs(rawDelta) / dtSec;
    if (Math.abs(rawDelta) > 0.0005) scrollDir = rawDelta > 0 ? 1 : -1;
    smoothSpeed += (Math.min(instantSpeed, 5.5) - smoothSpeed) * (1 - Math.exp(-dt / 120));

    movable.x += (pointer.x - movable.x) * ease;
    movable.y += (pointer.y - movable.y) * ease;
    const time = (now - started) / 1000;
    intro = Math.min(1, intro + dtSec / 1.9);

    const flightP = Math.min(progress, NET_STATION);
    const camZ = lite ? DOCK : DOCK - flightP * PITCH;
    camera.position.set(movable.x * 0.42, -movable.y * 0.28, camZ);
    camera.rotation.set(movable.y * 0.28 / DOCK, movable.x * 0.42 / DOCK, 0);
    const rush = lite ? 0 : Math.sin(Math.PI * smooth(0.12, 0.98, Math.min(progress, 1)));   // 開場→第一站：光束把鏡頭拉進隧道
    const nextFov = baseFov + (lite ? 0 : Math.min(9.0, smoothSpeed * 3.2) + rush * 16);
    if (Math.abs(camera.fov - nextFov) > 0.02) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    const fovHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * DOCK;
    const aspect = camera.aspect;

    // 粒子姓名：貼在鏡頭前，位置與大小跟著 DOM 的 .hero-stage
    if (name) {
      // 手機（lite）版：星球跟著頁面往上捲、離開首屏就隱藏，不會留在後面蓋住文字
      const liveBox = lite ? heroStage.getBoundingClientRect() : null;
      const nameVisible = lite ? liveBox.bottom > -40 && liveBox.top < window.innerHeight + 40 : progress < 1.0;
      name.points.visible = nameVisible;
      if (name.beams) name.beams.visible = nameVisible && progress > 0.03;
      if (nameVisible) {
        const live = heroStage.getBoundingClientRect();
        // 名字釘在開場位置：不跟著頁面往上捲，由粒子自己飛走
        const rect = { left: live.left, width: live.width, height: live.height, top: lite ? live.top : live.top + window.scrollY };
        const unit = fovHalf * 2 / stageHeight;
        // 星球半徑（像素）與中心：桌機靠右，文字在左；手機置中
        const radiusPx = lite ? Math.min(rect.height * 0.27, rect.width * 0.13) : Math.min(rect.height * 0.27, rect.width * 0.085);
        const hw = Math.max(0.01, radiusPx * unit);
        const cxPx = lite ? rect.left + rect.width / 2 : rect.left + rect.width - radiusPx * 3.4 - 20;
        const cyPx = rect.top + rect.height / 2;
        const u = name.uniforms;
        u.uHalf.value.set(hw, hw);
        u.uCenter.value.set((cxPx - stageWidth / 2) * unit, (stageHeight / 2 - cyPx) * unit);
        const inside = Math.abs(pointer.x) <= 1 && Math.abs(pointer.y) <= 1 && !pointer.idle;
        hover += ((inside ? 1 : 0) - hover) * ease;
        hoverPt.set(movable.x * fovHalf * aspect, -movable.y * fovHalf);
        u.uPointer.value.copy(hoverPt);
        u.uHover.value = hover;
        u.uReach.value = fovHalf * 0.26;
        u.uTime.value = time;
        u.uIntro.value = intro;
        u.uStream.value = lite ? 0 : smooth(0.05, 0.85, progress);
        u.uDensity.value = renderer.getPixelRatio();
      }
    }

    // 主打作品前的粒子圖形：進站前聚成圖形，靠近時散開，把畫面交給發光螢幕
    if (shapes) {
      let active = null;
      let dActive = 99;
      for (const f of FLAGSHIPS) {
        const d = f.station - progress;
        // 第一站（音波）從開場直接跑過來，不受 progress>0.3 限制，並用較寬的聚合／散開區間，確保看得到完整的波形
        const first = f.station === 1;
        if (d > (first ? 0.08 : 0.3) && d < 1.0 && d < dActive && (first || progress > 0.3)) {
          active = f;
          dActive = d;
        }
      }
      shapes.points.visible = Boolean(active);
      if (active) {
        const su = shapes.uniforms;
        su.uW.value.set(...active.w);
        const first = active.station === 1;
        su.uAssemble.value = first ? smooth(0.9, 0.62, dActive) : smooth(0.88, 0.66, dActive);
        su.uDisperse.value = first ? smooth(0.42, 0.15, dActive) : smooth(0.62, 0.32, dActive);
        su.uAlpha.value = first ? smooth(0.92, 0.8, dActive) * smooth(0.08, 0.22, dActive) : smooth(0.55, 0.85, progress) * smooth(0.95, 0.75, dActive);
        su.uTime.value = time;
        su.uDensity.value = renderer.getPixelRatio();
        // 圖形立在隧道裡、作品螢幕前方約 12 單位：鏡頭靠近時它變大、擦過鏡頭時散開，不會被螢幕擋住
        shapes.points.position.set(movable.x * -0.5, 0.2, -active.station * PITCH + 12);
        const sc = 3.6;
        shapes.points.scale.set(sc * Math.min(1.35, aspect * 0.74), sc, sc);
        shapes.points.rotation.y = Math.sin(time * 0.3) * 0.18;
      }
    }

    // 星塵與速度光束
    starUniforms.uCamZ.value = camZ;
    streakUniforms.uCamZ.value = camZ;
    streakUniforms.uTime.value = time;
    streakUniforms.uSpeed.value = smoothSpeed + rush * 3.2;
    streakUniforms.uDir.value = scrollDir;
    tunnel.visible = !lite;

    // 作品發光螢幕
    camera.updateMatrixWorld();
    cards.forEach(card => {
      const { stationIndex, group, glowMat, screenMat, ready, baseX, baseY, baseScale, headroom } = card;
      const distance = stationIndex - progress;
      const leaving = Math.max(0, -distance);
      const visible = ready && progress > 0.18 && leaving < 0.5 && distance < 4.2;
      group.visible = visible;
      if (!visible) return;
      const focus = Math.max(0, 1 - Math.abs(distance) * 1.35);
      screenMat.uniforms.uFocus.value = focus;
      glowMat.uniforms.uIntensity.value = 0.35 + focus * (0.68 + Math.sin(time * 2.2 + stationIndex) * 0.08);
      const tiltDir = stationIndex % 2 ? -1 : 1;
      group.rotation.y = Math.max(-0.28, Math.min(0.28, distance * 0.22 * tiltDir)) + movable.x * 0.036;
      group.rotation.x = Math.sin(time * 0.85 + stationIndex) * 0.014 + movable.y * 0.025;
      group.rotation.z = Math.max(-0.08, Math.min(0.08, distance * -0.04));
      const t = Math.max(0, Math.min(1, (leaving - 0.06) / 0.44));
      const lift = headroom * (1 - Math.exp(-leaving * halfHeight * 2 / headroom));
      group.scale.setScalar(baseScale * (1 - t * t * (3 - 2 * t)) + 0.001);
      group.position.x = baseX;
      group.position.z = -stationIndex * PITCH - leaving * PITCH;
      group.position.y = baseY + lift + Math.sin(time * 1.15 + stationIndex) * 0.04;
      keepInside(group, glowCorners, camera, safe);
    });

    // 隧道盡頭門環
    const gateOn = progress > NET_STATION - 1.8 && !lite;
    gateGroup.visible = gateOn;
    if (gateOn) gateGroup.children.forEach(r => { r.rotation.z += r.userData.spin * dtSec; });

    // 過場：隧道收進墨色，節點網浮現
    const veilA = lite ? 0 : smooth(NET_STATION - 0.65, NET_STATION - 0.15, progress);
    const flash = lite ? 0 : Math.sin(Math.PI * smooth(NET_STATION - 0.5, NET_STATION - 0.05, progress)) * 0.5;
    veilMat.uniforms.uA.value = veilA;
    veilMat.uniforms.uFlash.value = flash;
    const netMix = lite ? 0 : smooth(NET_STATION - 0.45, NET_STATION - 0.05, progress);
    const live = netMix > 0.92;
    if (live !== netLive) {
      netLive = live;
      onNetLive?.(live);
    }

    renderer.clear();
    if (!(veilA >= 1 && netMix > 0.99)) renderer.render(scene, camera);
    if (veilA > 0.001) renderer.render(veilScene, veilCam);
    if (net) {
      net.setActive(netMix > 0.02);
      if (netMix > 0.02) {
        net.update(dtSec, time);
        renderer.clearDepth();
        net.render(netMix);
      }
    }
    start();
  }

  function start() {
    if (!animation && showing && !hidden && !destroyed) animation = requestAnimationFrame(render);
  }

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    last = 0;
  }

  function resize() {
    stageWidth = canvas.clientWidth;
    stageHeight = canvas.clientHeight;
    if (!stageWidth || !stageHeight) return;
    camera.aspect = stageWidth / stageHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(stageWidth, stageHeight, false);
    starUniforms.uDensity.value = renderer.getPixelRatio();
    net?.resize(stageWidth, stageHeight);

    halfHeight = Math.tan(THREE.MathUtils.degToRad(baseFov / 2)) * DOCK;
    const unit = halfHeight * 2 / stageHeight;
    const navHeight = document.querySelector('.masthead')?.offsetHeight ?? 60;
    safe.left = -1 + 2 * EDGE / stageWidth;
    safe.right = -safe.left;
    safe.bottom = -1 + 2 * EDGE / stageHeight;
    safe.top = 1 - 2 * (navHeight + EDGE) / stageHeight;
    cards.forEach(card => {
      const preview = card.station.querySelector('.screen-preview');
      const rect = preview.getBoundingClientRect();
      const stationRect = card.station.getBoundingClientRect();
      card.baseX = (rect.left + rect.width / 2 - stageWidth / 2) * unit;
      card.baseY = (stationRect.top + stationRect.height / 2 - rect.top - rect.height / 2) * unit;
      card.baseScale = Math.min(
        rect.width * unit / (cardWidth + 0.84),
        rect.height * unit / (cardHeight + 0.72),
        stageWidth * 0.6 * unit / cardWidth,
        stageHeight * 0.7 * unit / cardHeight
      );
      card.headroom = Math.max(0.01, safe.top * halfHeight - card.baseY - glowHeight / 2 * card.baseScale);
    });
    start();
  }

  const lost = event => {
    event.preventDefault();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', lost);

  return {
    resize,
    stats,
    get net() { return net; },
    update(position, visible) {
      target = position;
      showing = visible;
      if (showing) start();
      else stop();
    },
    wake() {
      lastActivity = performance.now();
      start();
    },
    setHidden(value) {
      hidden = value;
      if (hidden) stop();
      else start();
    },
    destroy() {
      destroyed = true;
      stop();
      net?.destroy?.();
      canvas.removeEventListener('webglcontextlost', lost);
      cards.forEach(({ station }) => station.classList.remove('texture-ready'));
      scene.traverse(object => {
        object.geometry?.dispose();
        if (object.material) {
          object.material.uniforms?.uMap?.value?.dispose?.();
          object.material.dispose?.();
        }
      });
      veil.geometry.dispose();
      veilMat.dispose();
      renderer.dispose();
    }
  };
}

function buildTextTexture(preview) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  const live = preview.querySelector('.live-preview');

  // 換行：中文逐字可斷，英文整個單字不拆（避免 Podcas／t）
  function wrapText(text, x, y, max, lineHeight) {
    const raw = text.match(/[\u2E80-\u9FFF\uFF00-\uFFEF\u3000-\u303F]|[^\s\u2E80-\u9FFF\uFF00-\uFFEF\u3000-\u303F]+\s*|\s+/g) || [];
    // 單一詞比整行還寬（例如很長的 JSON 字串）時，退回逐字斷行，避免被畫面右緣截掉
    const tokens = raw.flatMap(t => (ctx.measureText(t.trimEnd()).width > max ? [...t] : [t]));
    let line = '';
    for (const token of tokens) {
      if (ctx.measureText((line + token).trimEnd()).width > max && line) {
        ctx.fillText(line.trimEnd(), x, y);
        y += lineHeight;
        line = '';
      }
      line += token;
    }
    if (line) ctx.fillText(line.trimEnd(), x, y);
    return y + lineHeight;
  }
  const textWithBreaks = el => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('br').forEach(br => br.replaceWith(' · '));
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };

  // 高亮深翠底板與微光格線
  ctx.fillStyle = '#0f1d19';
  ctx.fillRect(0, 0, 1280, 800);
  ctx.fillStyle = 'rgba(130, 210, 180, 0.12)';
  for (let i = 0; i < 1280; i += 48) ctx.fillRect(i, 0, 1, 800);
  for (let i = 0; i < 800; i += 48) ctx.fillRect(0, i, 1280, 1);

  ctx.fillStyle = 'rgba(14, 26, 23, 0.92)';
  ctx.fillRect(36, 36, 1208, 728);
  ctx.strokeStyle = '#ffd282';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, 1208, 728);

  if (live) {
    const grad = ctx.createRadialGradient(1080, 140, 30, 1080, 140, 560);
    grad.addColorStop(0, 'rgba(255, 160, 72, 0.45)');
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.fillRect(38, 38, 1204, 724);

    ctx.fillStyle = '#ffd282';
    ctx.font = '700 28px monospace';
    ctx.fillText(live.querySelector('.preview-kicker').textContent, 80, 120);

    ctx.fillStyle = '#fffdf6';
    ctx.font = '800 76px "PingFang TC", "Noto Sans TC", sans-serif';
    const nextY = wrapText(textWithBreaks(live.querySelector('strong')), 80, 235, 1100, 96);

    ctx.fillStyle = '#d5ebe0';
    ctx.font = '32px "PingFang TC", "Noto Sans TC", sans-serif';
    wrapText(textWithBreaks(live.querySelector('.preview-sub')), 80, nextY + 14, 1100, 44);

    ctx.strokeStyle = '#9ee5c7';
    ctx.lineWidth = 2;
    live.querySelectorAll('.preview-stats li').forEach((item, i) => {
      const x = 80 + 365 * i;
      ctx.fillStyle = 'rgba(20, 44, 36, 0.85)';
      ctx.fillRect(x, 515, 340, 76);
      ctx.strokeRect(x, 515, 340, 76);
      ctx.fillStyle = '#9ee5c7';
      ctx.font = '700 30px "PingFang TC", "Noto Sans TC", sans-serif';
      ctx.fillText(item.textContent, x + 22, 564);
    });

    const foot = live.querySelector('.preview-foot');
    if (foot) {
      ctx.fillStyle = '#ffd282';
      ctx.font = '24px monospace';
      wrapText(textWithBreaks(foot), 80, 665, 1120, 34);
    }
  } else {
    ctx.fillStyle = '#fffdf6';
    ctx.font = '800 54px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText(preview.querySelector('strong').textContent, 80, 126);

    ctx.font = '26px ui-monospace, "SFMono-Regular", Consolas, monospace';
    let y = 205;
    preview.querySelectorAll('code').forEach(line => {
      if (line.classList.contains('cmd')) ctx.fillStyle = '#ffd282';
      else if (line.classList.contains('note')) ctx.fillStyle = '#9ee5c7';
      else ctx.fillStyle = '#d8e7e0';
      y = wrapText(line.textContent, 80, y, 1120, 36) + 20;
    });
  }

  return new THREE.CanvasTexture(canvas);
}