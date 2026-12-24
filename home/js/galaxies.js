// 分類星系（這段是 Claude 寫的）：三個星系，每個有一顆大星球，小行星沿軌道真的在公轉。
// 對外介面與舊的節點網相同：setActive / resize / update / render / focusNode / resetCamera / setInsetRight / destroy，
// 另外多了 focusGalaxy。資料模型見 galaxy-config.js（節點、軌道、色調）。
import * as DEFAULT_THREE from "../vendor/three/three.module.js";

const TONES = {
  amber: { base: [255, 200, 120], dark: [118, 66, 18], light: [255, 232, 190], color: 0xffc878, emissive: 0x7a4208, css: "255, 200, 120" },
  mint: { base: [127, 232, 196], dark: [14, 84, 66], light: [214, 255, 240], color: 0x7fe8c4, emissive: 0x0a5f4a, css: "127, 232, 196" },
  ivory: { base: [236, 231, 218], dark: [104, 98, 86], light: [255, 253, 246], color: 0xf1ecde, emissive: 0x4d493c, css: "241, 236, 222" }
};

const lerpC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, a = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashString(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

// 星球表面貼圖：氣態（橫向雲帶）、岩石（隕石坑與斑塊）、冰（斜向流紋）三種質感
function makePlanetTexture(THREE, kind, tone, seed) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const rand = makeRng(seed);
  const t = TONES[tone];
  if (kind === "gas") {
    const phase = rand() * 6;
    for (let y = 0; y < H; y += 2) {
      const v = 0.5 + 0.5 * Math.sin(y * 0.085 + phase + Math.sin(y * 0.031 + phase) * 1.7);
      ctx.fillStyle = rgb(lerpC(t.base, t.dark, v * 0.78));
      ctx.fillRect(0, y, W, 2);
    }
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = rgb(lerpC(t.light, t.dark, rand()), 0.18 + rand() * 0.2);
      ctx.beginPath();
      ctx.ellipse(rand() * W, rand() * H, 14 + rand() * 60, 2 + rand() * 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 一顆大風暴斑
    ctx.fillStyle = rgb(t.dark, 0.38);
    ctx.beginPath();
    ctx.ellipse(W * (0.2 + rand() * 0.6), H * (0.55 + rand() * 0.2), 34, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "rock") {
    ctx.fillStyle = rgb(lerpC(t.base, t.dark, 0.35));
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) {
      const light = rand() < 0.45;
      ctx.fillStyle = rgb(light ? t.light : t.dark, 0.08 + rand() * 0.2);
      ctx.beginPath();
      ctx.arc(rand() * W, rand() * H, 2 + rand() * 20, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 26; i++) {
      const x = rand() * W;
      const y = rand() * H;
      const r = 5 + rand() * 16;
      ctx.strokeStyle = rgb(t.dark, 0.5);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgb(t.light, 0.3);
      ctx.beginPath();
      ctx.arc(x + 1.5, y + 1.5, r - 1, 0.3, 2.2);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = rgb(lerpC(t.base, t.light, 0.35));
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = rgb(rand() < 0.5 ? t.dark : t.light, 0.1 + rand() * 0.22);
      ctx.lineWidth = 1 + rand() * 4;
      const x = rand() * W;
      const y = rand() * H;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + 40, y + 12 + rand() * 20, x + 90, y - 10, x + 140 + rand() * 80, y + 18);
      ctx.stroke();
    }
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = rgb(t.light, 0.35);
      ctx.beginPath();
      ctx.ellipse(rand() * W, rand() * H, 8 + rand() * 24, 4 + rand() * 9, rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGlowTexture(THREE, css) {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(${css}, 0.9)`);
  g.addColorStop(0.28, `rgba(${css}, 0.26)`);
  g.addColorStop(1, `rgba(${css}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class GalaxyModule {
  constructor({ THREE = DEFAULT_THREE, renderer, canvas, labelsLayer, data = null, reducedMotion = false, onSelectNode = null, onFocusChange = null } = {}) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.canvas = canvas;
    this.labelsLayer = labelsLayer;
    this.model = data || { galaxies: [], vaultOf: {} };
    this.reducedMotion = Boolean(reducedMotion);
    this.onSelectNode = typeof onSelectNode === "function" ? onSelectNode : null;
    this.onFocusChange = typeof onFocusChange === "function" ? onFocusChange : null;

    this.active = false;
    this.destroyed = false;
    this.fade = 1;
    this.width = canvas?.clientWidth || window.innerWidth || 1280;
    this.height = canvas?.clientHeight || window.innerHeight || 720;
    this.elapsed = 0;

    this.nodes = new Map();
    this.galaxies = new Map();
    this.hitMeshes = [];
    this.fadeMaterials = [];
    this.textures = [];
    this.geometries = [];

    this.hoveredId = null;
    this.selectedId = null;
    this.focusedGalaxy = null;

    this.pointer = new THREE.Vector2(-99, -99);
    this.raycaster = new THREE.Raycaster();
    this.tmp = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();

    // 球座標軌道相機：target 是看向的點
    this.orbitTarget = new THREE.Vector3(0, -0.4, 1.2);
    this.spherical = { radius: 28, theta: 0, phi: 1.06 };
    this.sphericalDelta = { theta: 0, phi: 0 };
    this.tween = null;
    this.inset = 0;
    this.insetTarget = 0;

    this.isDragging = false;
    this.dragMoved = false;
    this.activePointerId = null;
    this.downPos = { x: 0, y: 0 };
    this.lastPos = { x: 0, y: 0 };

    this._initScene();
    this._bindEvents();
    this._applyDefaultView(true);
    if (this.labelsLayer) this.labelsLayer.style.display = "none";
  }

  // ───────── 場景 ─────────
  _initScene() {
    const { THREE } = this;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, this.width / Math.max(this.height, 1), 0.1, 200);
    this.scene.add(new THREE.AmbientLight(0xcfe3dc, 0.55));
    const key = new THREE.DirectionalLight(0xfff1dc, 1.05);
    key.position.set(8, 16, 14);
    this.scene.add(key);

    this._buildStars();
    this.model.galaxies.forEach((galaxy) => this._buildGalaxy(galaxy));
    this._buildLabels();
  }

  _buildStars() {
    const { THREE } = this;
    const count = 1600;
    const pos = new Float32Array(count * 3);
    const rand = makeRng(77);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 140;
      pos[i * 3 + 1] = (rand() - 0.5) * 70;
      pos[i * 3 + 2] = -rand() * 70 - 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = this._fadeMat(new THREE.PointsMaterial({ color: 0xcfe9df, size: 0.14, transparent: true, opacity: 0.55, depthWrite: false }), 0.55);
    this.stars = new THREE.Points(geo, mat);
    this.geometries.push(geo);
    this.scene.add(this.stars);
  }

  _fadeMat(material, logical) {
    material.userData = material.userData || {};
    material.userData.logicalOpacity = logical ?? material.opacity;
    material.userData.originallyTransparent = Boolean(material.transparent);
    this.fadeMaterials.push(material);
    return material;
  }

  _applyFade(opacity) {
    const f = Math.min(Math.max(Number.isFinite(opacity) ? opacity : 1, 0), 1);
    this.fade = f;
    for (const mat of this.fadeMaterials) {
      const eff = (mat.userData.logicalOpacity ?? 1) * f;
      mat.transparent = mat.userData.originallyTransparent || eff < 0.999;
      mat.opacity = eff;
    }
    if (this.labelsLayer) this.labelsLayer.style.opacity = String(f);
  }

  _buildGalaxy(def) {
    const { THREE } = this;
    const tone = TONES[def.tone];
    const group = new THREE.Group();
    group.position.set(...def.center);
    this.scene.add(group);
    const galaxy = { def, group, tone, nodes: [], radius: 4, bigNode: null };
    this.galaxies.set(def.id, galaxy);

    const light = new THREE.PointLight(tone.color, def.id === "projects" ? 2.6 : 1.7, 26, 1.4);
    light.position.set(0, 1.6, 2.4);
    group.add(light);

    def.nodes.forEach((n, index) => {
      const node = this._buildNode(n, galaxy, index);
      galaxy.nodes.push(node);
      this.nodes.set(n.id, node);
      if (n.role === "big") galaxy.bigNode = node;
      if (n.orbit) galaxy.radius = Math.max(galaxy.radius, n.orbit + n.radius);
    });
    if (def.id === "projects") galaxy.radius = Math.max(galaxy.radius, 10.6);
  }

  _buildNode(n, galaxy, index) {
    const { THREE } = this;
    const tone = TONES[n.tone];
    const seed = hashString(n.id) + index * 131;
    const rand = makeRng(seed);
    const isBig = n.role === "big";

    // 軌道：每顆行星一個傾斜的軌道面（大星球在星系中心，不繞行）
    const pivot = new THREE.Group();
    const tiltX = isBig ? 0 : (rand() - 0.5) * 0.52;
    const tiltZ = isBig ? 0 : (rand() - 0.5) * 0.3;
    pivot.rotation.set(tiltX, 0, tiltZ);
    const parent = n.parent && this.nodes.get(n.parent);
    (parent ? parent.pivotHost : galaxy.group).add(pivot);

    const body = new THREE.Group();
    pivot.add(body);

    const tex = makePlanetTexture(THREE, n.tex || "rock", n.tone, seed);
    this.textures.push(tex);
    const geo = new THREE.SphereGeometry(n.radius, isBig ? 64 : 40, isBig ? 40 : 28);
    this.geometries.push(geo);
    const mat = this._fadeMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: tone.emissive,
        emissiveMap: tex,
        emissiveIntensity: isBig ? 0.7 : n.featured ? 0.5 : 0.38,
        roughness: n.tex === "ice" ? 0.45 : 0.8,
        metalness: n.tex === "ice" ? 0.18 : 0.04
      }),
      1
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.z = (rand() - 0.5) * 0.5;
    body.add(mesh);

    // 星環
    if (n.ring) {
      const inner = n.radius * 1.55;
      const outer = n.radius * (isBig ? 2.5 : 2.15);
      const ringGeo = new THREE.RingGeometry(inner, outer, 96, 1);
      this.geometries.push(ringGeo);
      const ringMat = this._fadeMat(new THREE.MeshBasicMaterial({ color: tone.color, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }), 0.34);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2 + 0.38;
      ring.rotation.y = 0.18;
      body.add(ring);
      const ringGeo2 = new THREE.RingGeometry(outer * 1.08, outer * 1.2, 96, 1);
      this.geometries.push(ringGeo2);
      const ring2 = new THREE.Mesh(ringGeo2, this._fadeMat(new THREE.MeshBasicMaterial({ color: tone.color, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }), 0.16));
      ring2.rotation.copy(ring.rotation);
      body.add(ring2);
    }

    // 大星球：外暈
    let glow = null;
    if (isBig) {
      const glowTex = makeGlowTexture(THREE, tone.css);
      this.textures.push(glowTex);
      glow = new THREE.Sprite(this._fadeMat(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }), 0.7));
      glow.scale.setScalar(n.radius * 7.2);
      body.add(glow);
    } else if (n.featured) {
      const glowTex = makeGlowTexture(THREE, tone.css);
      this.textures.push(glowTex);
      glow = new THREE.Sprite(this._fadeMat(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending }), 0.42));
      glow.scale.setScalar(n.radius * 5);
      body.add(glow);
    }

    // 看得見的軌道線
    let orbitLine = null;
    if (n.orbit) {
      const pts = [];
      for (let i = 0; i < 160; i++) {
        const a = (i / 160) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * n.orbit, 0, Math.sin(a) * n.orbit));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      this.geometries.push(lineGeo);
      orbitLine = new THREE.LineLoop(lineGeo, this._fadeMat(new THREE.LineBasicMaterial({ color: tone.color, transparent: true, opacity: 0.13 }), 0.13));
      pivot.add(orbitLine);
    }

    // 好點的隱形碰撞球
    const hitGeo = new THREE.SphereGeometry(Math.max(n.radius * 1.45, 0.62), 12, 8);
    this.geometries.push(hitGeo);
    const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.nodeId = n.id;
    body.add(hit);
    this.hitMeshes.push(hit);

    const node = {
      def: n,
      id: n.id,
      galaxy: galaxy.def.id,
      pivot,
      body,
      mesh,
      mat,
      glow,
      ring: n.ring,
      orbitLine,
      pivotHost: body, // 子衛星掛在這個節點身上
      angle: n.phase ?? rand() * Math.PI * 2,
      speedMul: 1,
      scale: 1,
      spin: 0.12 + rand() * 0.28,
      tagEl: null,
      slot: 0
    };
    if (!isBig && n.orbit) body.position.set(Math.cos(node.angle) * n.orbit, 0, Math.sin(node.angle) * n.orbit);
    return node;
  }

  // ───────── 標籤（DOM 按鈕：滑鼠與鍵盤都能用） ─────────
  _buildLabels() {
    if (!this.labelsLayer) return;
    this.labelsLayer.innerHTML = "";
    this.titles = [];
    this.galaxies.forEach((galaxy) => {
      const def = galaxy.def;
      const big = galaxy.bigNode;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "galaxy-title";
      el.dataset.tone = def.tone;
      el.dataset.galaxy = def.id;
      el.innerHTML = `<b>${def.name}</b><span>${def.hint}</span>`;
      el.setAttribute("aria-label", `${def.name}星系：${def.hint}`);
      el.addEventListener("click", () => {
        const same = big.def.label === def.name;
        this.focusGalaxy(def.id);
        if (same) this.onSelectNode?.(big.id);
        else this.onSelectNode?.(null);
      });
      this.labelsLayer.appendChild(el);
      // 標題與大星球同名時，標題本身就是大星球的標籤
      this.titles.push({ galaxy, el, same: big.def.label === def.name });
    });

    this.nodes.forEach((node) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "node-label";
      btn.dataset.kind = node.def.role === "big" ? "big" : node.def.role === "moon" ? "moon" : "planet";
      btn.dataset.tone = node.def.tone;
      btn.dataset.nodeId = node.id;
      btn.dataset.galaxy = node.galaxy;
      if (node.def.featured) btn.dataset.flagship = "true";
      btn.textContent = node.def.label;
      btn.addEventListener("click", () => {
        if (node.def.role === "big") this.focusGalaxy(node.galaxy);
        else this.focusNode(node.id);
        this.onSelectNode?.(node.id);
      });
      btn.addEventListener("pointerenter", () => { this.hoveredId = node.id; });
      btn.addEventListener("pointerleave", () => { if (this.hoveredId === node.id) this.hoveredId = null; });
      btn.addEventListener("focus", () => { this.hoveredId = node.id; });
      btn.addEventListener("blur", () => { if (this.hoveredId === node.id) this.hoveredId = null; });
      node.tagEl = btn;
      this.labelsLayer.appendChild(btn);
    });
    this.measureLabelSizes();
  }

  measureLabelSizes() {
    const sizeOf = (el, fallbackW, fallbackH) => {
      const prev = el.style.visibility;
      el.style.visibility = "hidden";
      const r = el.getBoundingClientRect();
      el.style.visibility = prev;
      return { w: r.width || fallbackW, h: r.height || fallbackH };
    };
    if (!this.labelsLayer) return;
    const was = this.labelsLayer.style.display;
    if (was === "none") this.labelsLayer.style.display = "";
    this.nodes.forEach((node) => {
      if (!node.tagEl) return;
      const s = sizeOf(node.tagEl, 120, 24);
      node.tagW = s.w;
      node.tagH = s.h;
    });
    (this.titles || []).forEach((t) => {
      const s = sizeOf(t.el, 130, 44);
      t.w = s.w;
      t.h = s.h;
    });
    if (was === "none") this.labelsLayer.style.display = "none";
  }

  // ───────── 事件 ─────────
  _bindEvents() {
    if (!this.canvas) return;
    const rectOf = () => this.canvas.getBoundingClientRect();
    const toNdc = (e) => {
      const rect = rectOf();
      // 抽屜開啟時投影有位移，射線座標必須對應同一個畫面
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };
    const pick = () => {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
      return hits.length ? hits[0].object.userData.nodeId : null;
    };

    this._onPointerDown = (e) => {
      if (!this.active) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      this.isDragging = true;
      this.dragMoved = false;
      this.activePointerId = e.pointerId;
      this.downPos = { x: e.clientX, y: e.clientY };
      this.lastPos = { x: e.clientX, y: e.clientY };
    };
    this._onPointerMove = (e) => {
      if (!this.active) return;
      const rect = toNdc(e) || rectOf();
      if (!rect.width || !rect.height) return;
      if (this.isDragging && e.pointerId === this.activePointerId) {
        if (Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y) > 4) {
          this.dragMoved = true;
          this.tween = null;
        }
        const dx = e.clientX - this.lastPos.x;
        const dy = e.clientY - this.lastPos.y;
        this.lastPos = { x: e.clientX, y: e.clientY };
        const scale = (2 * Math.PI) / Math.max(rect.height, 300);
        this.sphericalDelta.theta -= dx * scale * 0.7;
        this.sphericalDelta.phi -= dy * scale * 0.7;
        this.canvas.style.cursor = "grabbing";
        return;
      }
      const id = pick();
      this.hoveredId = id;
      this.canvas.style.cursor = id ? "pointer" : "grab";
    };
    this._onPointerUp = (e) => {
      if (!this.active) return;
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      const wasDrag = this.dragMoved || Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y) > 4;
      this.isDragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      if (wasDrag) {
        this.canvas.style.cursor = this.hoveredId ? "pointer" : "grab";
        return;
      }
      toNdc(e);
      const id = pick();
      if (id) {
        const node = this.nodes.get(id);
        if (node.def.role === "big") this.focusGalaxy(node.galaxy);
        else this.focusNode(id);
        this.onSelectNode?.(id);
      } else {
        this.resetCamera();
        this.onSelectNode?.(null);
      }
    };
    this._onPointerLeave = () => {
      this.isDragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      this.hoveredId = null;
      this.canvas.style.cursor = "";
    };
    this.canvas.addEventListener("pointerdown", this._onPointerDown, { passive: true });
    this.canvas.addEventListener("pointermove", this._onPointerMove, { passive: true });
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerLeave);
    this.canvas.addEventListener("pointerleave", this._onPointerLeave);
  }

  // ───────── 相機 ─────────
  _fit(radius) {
    const aspect = this.width / Math.max(this.height, 1);
    return radius * Math.max(1, Math.pow(1.78 / aspect, 0.85));
  }

  _defaultView() {
    return { target: new this.THREE.Vector3(0, -0.4, 1.2), radius: this._fit(29), theta: 0, phi: 1.04 };
  }

  _applyDefaultView(force = false) {
    const v = this._defaultView();
    if (force) {
      this.orbitTarget.copy(v.target);
      this.spherical.radius = v.radius;
      this.spherical.theta = v.theta;
      this.spherical.phi = v.phi;
      this._placeCamera();
    }
    return v;
  }

  _placeCamera() {
    const { radius, theta, phi } = this.spherical;
    const sinPhi = Math.sin(phi);
    this.camera.position.set(
      this.orbitTarget.x + radius * sinPhi * Math.sin(theta),
      this.orbitTarget.y + radius * Math.cos(phi),
      this.orbitTarget.z + radius * sinPhi * Math.cos(theta)
    );
    this.camera.lookAt(this.orbitTarget);
  }

  _flyTo(view, follow = null, duration = 1.15) {
    if (this.reducedMotion) {
      this.orbitTarget.copy(view.target);
      Object.assign(this.spherical, { radius: view.radius, theta: view.theta, phi: view.phi });
      this._placeCamera();
      return;
    }
    let toTheta = view.theta;
    while (toTheta - this.spherical.theta > Math.PI) toTheta -= Math.PI * 2;
    while (toTheta - this.spherical.theta < -Math.PI) toTheta += Math.PI * 2;
    this.tween = {
      t: 0,
      duration,
      follow,
      fromTarget: this.orbitTarget.clone(),
      fromR: this.spherical.radius,
      fromTheta: this.spherical.theta,
      fromPhi: this.spherical.phi,
      to: { target: view.target.clone(), radius: view.radius, theta: toTheta, phi: view.phi }
    };
    this.sphericalDelta.theta = 0;
    this.sphericalDelta.phi = 0;
  }

  _worldPos(node, out) {
    return node.body.getWorldPosition(out);
  }

  focusGalaxy(id) {
    const galaxy = this.galaxies.get(id);
    if (!galaxy || this.destroyed) return;
    this.focusedGalaxy = id;
    this.selectedId = galaxy.bigNode.id;
    const c = new this.THREE.Vector3(...galaxy.def.center);
    const r = this._fit(Math.max(galaxy.radius * 2.15, 15));
    this._flyTo({ target: c.add(new this.THREE.Vector3(0, -0.3, 0)), radius: r, theta: 0, phi: 1.12 });
    this.onFocusChange?.(id);
  }

  focusNode(id) {
    const node = this.nodes.get(id);
    if (!node || this.destroyed) return;
    if (node.def.role === "big") {
      this.focusGalaxy(node.galaxy);
      return;
    }
    this.focusedGalaxy = node.galaxy;
    this.selectedId = id;
    const p = this._worldPos(node, this.tmp);
    this._flyTo({ target: p.clone(), radius: Math.max(5.2, node.def.radius * 8), theta: 0.15, phi: 1.2 }, id, 1.05);
    this.onFocusChange?.(node.galaxy);
  }

  resetCamera() {
    if (this.destroyed) return;
    const wasFocused = this.focusedGalaxy !== null || this.selectedId !== null;
    this.selectedId = null;
    this.focusedGalaxy = null;
    this._flyTo(this._defaultView());
    if (wasFocused) this.onFocusChange?.(null);
  }

  isBusy() {
    return Boolean(this.tween) || this.isDragging || Math.abs(this.sphericalDelta.theta) > 1e-4 || Math.abs(this.sphericalDelta.phi) > 1e-4;
  }

  // 右側抽屜開啟時，把畫面中心往左挪，讓選中的星球落在看得見的區域
  setInsetRight(px) {
    this.insetTarget = Math.max(0, Number(px) || 0);
    if (this.reducedMotion) this._applyInset(true);
  }

  _applyInset(force = false) {
    const target = this.insetTarget || 0;
    const cur = this.inset || 0;
    const next = force ? target : cur + (target - cur) * 0.14;
    const settled = Math.abs(next - target) < 0.5 ? target : next;
    if (!force && settled === cur) return;
    this.inset = settled;
    const w = this.width || 1;
    const h = this.height || 1;
    if (settled > 0.5) this.camera.setViewOffset(w, h, settled / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  // ───────── 生命週期 ─────────
  setActive(bool) {
    if (this.destroyed) return;
    const next = Boolean(bool);
    this.active = next;
    if (this.labelsLayer) this.labelsLayer.style.display = next ? "" : "none";
    if (!next) {
      // 捲離節點網就回到遠景，再捲回來不會停在上次放大的星系
      if (this.focusedGalaxy !== null || this.selectedId !== null) this.resetCamera();
      this.isDragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      this.hoveredId = null;
      if (this.canvas) this.canvas.style.cursor = "";
    } else {
      this.measureLabelSizes();
      this.updateLabels();
    }
  }

  resize(width, height) {
    if (this.destroyed) return;
    this.width = Math.max(Number(width) || 1, 1);
    this.height = Math.max(Number(height) || 1, 1);
    this.camera.aspect = this.width / this.height;
    this._applyInset(true);
    if (!this.tween && this.focusedGalaxy === null) {
      const v = this._defaultView();
      this.spherical.radius = v.radius;
    }
    this.measureLabelSizes();
    if (this.active) this.updateLabels();
  }

  update(deltaSeconds = 0.016, elapsedSeconds) {
    if (!this.active || this.destroyed) return;
    const dt = Math.min(Math.max(Number(deltaSeconds) || 0, 0), 0.05);
    this._applyInset();
    this.elapsed = typeof elapsedSeconds === "number" && Number.isFinite(elapsedSeconds) ? elapsedSeconds : this.elapsed + dt;

    // 行星公轉：滑鼠停著、或已選中的行星會慢慢停下來，方便點選
    const lerpK = 1 - Math.pow(1 - 0.12, dt * 60);
    this.nodes.forEach((node) => {
      const paused = node.id === this.hoveredId || node.id === this.selectedId;
      node.speedMul += ((paused ? 0 : 1) - node.speedMul) * lerpK;
      if (!this.reducedMotion && node.def.orbit) {
        node.angle += dt * (node.def.speed || 0.1) * node.speedMul;
        node.body.position.set(Math.cos(node.angle) * node.def.orbit, 0, Math.sin(node.angle) * node.def.orbit);
      }
      if (!this.reducedMotion) node.mesh.rotation.y += dt * node.spin;
      const grow = paused ? 1.22 : 1;
      node.scale += (grow - node.scale) * lerpK;
      node.mesh.scale.setScalar(node.scale);
      if (node.orbitLine) {
        const wantOp = node.galaxy === this.focusedGalaxy ? 0.3 : 0.13;
        const mat = node.orbitLine.material;
        mat.userData.logicalOpacity += (wantOp - mat.userData.logicalOpacity) * lerpK;
        mat.opacity = mat.userData.logicalOpacity * this.fade;
      }
    });

    // 相機：飛行補間，或拖曳慣性
    if (this.tween) {
      const tw = this.tween;
      tw.t += dt;
      const raw = Math.min(tw.t / tw.duration, 1);
      const e = easeInOut(raw);
      if (tw.follow) {
        const n = this.nodes.get(tw.follow);
        if (n) tw.to.target.copy(this._worldPos(n, this.tmpB));
      }
      this.orbitTarget.lerpVectors(tw.fromTarget, tw.to.target, e);
      this.spherical.radius = tw.fromR + (tw.to.radius - tw.fromR) * e;
      this.spherical.theta = tw.fromTheta + (tw.to.theta - tw.fromTheta) * e;
      this.spherical.phi = tw.fromPhi + (tw.to.phi - tw.fromPhi) * e;
      if (raw >= 1) this.tween = null;
    } else {
      const damp = 1 - Math.pow(1 - 0.06, dt * 60);
      this.spherical.theta += this.sphericalDelta.theta * damp;
      this.spherical.phi = Math.min(Math.max(this.spherical.phi + this.sphericalDelta.phi * damp, 0.35), Math.PI * 0.62);
      this.sphericalDelta.theta *= 1 - damp;
      this.sphericalDelta.phi *= 1 - damp;
    }
    this._placeCamera();

    this.updateLabels();
  }

  // ───────── 標籤佈局：不重疊 ─────────
  _project(worldPos, width, height) {
    this.tmp.copy(worldPos).project(this.camera);
    if (this.tmp.z > 1 || this.tmp.z < -1) return null;
    return { x: (this.tmp.x * 0.5 + 0.5) * width, y: (-this.tmp.y * 0.5 + 0.5) * height, z: this.tmp.z };
  }

  updateLabels() {
    if (!this.labelsLayer || !this.active) return;
    const width = this.width || 0;
    const height = this.height || 0;
    if (!width || !height) return;
    this.camera.updateMatrixWorld();
    this.scene.updateMatrixWorld(true);
    const layerRect = this.labelsLayer.getBoundingClientRect();
    const blocked = [];
    for (const sel of [".net-hud", ".net-contact", "#drawer:not([hidden])", ".flight-rail", "#starmap-btn", ".masthead"]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      blocked.push({ left: r.left - layerRect.left - 4, right: r.right - layerRect.left + 4, top: r.top - layerRect.top - 4, bottom: r.bottom - layerRect.top + 4 });
    }

    const zoomed = this.focusedGalaxy;
    const entries = [];
    const hideEl = (el) => {
      el.style.visibility = "hidden";
      el.style.pointerEvents = "none";
    };

    // 星系名稱（遠看一定顯示；飛進某星系後，其他星系淡化）
    this.titles.forEach((t) => {
      const big = t.galaxy.bigNode;
      const p = this._project(this._worldPos(big, new this.THREE.Vector3()).add(new this.THREE.Vector3(0, big.def.radius * 1.2 + (t.same ? 0.7 : 1.5), 0)), width, height);
      // 飛進同名星系後，標題改由大星球標籤接手，避免重複
      if (!p || (t.same && zoomed === t.galaxy.def.id)) { hideEl(t.el); return; }
      t.el.classList.toggle("is-dim", Boolean(zoomed) && zoomed !== t.galaxy.def.id);
      const dim = Boolean(zoomed) && zoomed !== t.galaxy.def.id;
      entries.push({ el: t.el, x: p.x, y: p.y, z: p.z, w: t.w || 130, h: t.h || 44, priority: dim ? 4 : 1, node: null });
    });

    // 行星名稱：遠看只顯示大星球；飛進星系後該星系全部展開；滑鼠或鍵盤指到的一律顯示
    this.nodes.forEach((node) => {
      const el = node.tagEl;
      if (!el) return;
      const isBig = node.def.role === "big";
      const sameAsTitle = isBig && this.titles.find((t) => t.galaxy.bigNode === node)?.same;
      const emphasized = node.id === this.hoveredId || node.id === this.selectedId;
      const expanded = zoomed === node.galaxy;
      const show = emphasized || expanded || (isBig && !sameAsTitle);
      const lift = node.def.radius * (isBig ? 1.15 : 1.05) + 0.42;
      const wp = this._worldPos(node, new this.THREE.Vector3());
      const p = this._project(wp.add(new this.THREE.Vector3(0, lift, 0)), width, height);
      el.classList.toggle("is-quiet", !show);
      if (!p) { hideEl(el); return; }
      if (sameAsTitle && zoomed !== node.galaxy && !emphasized) { hideEl(el); return; }
      entries.push({ el, x: p.x, y: p.y, z: p.z, w: node.tagW || 120, h: node.tagH || 24, priority: emphasized ? 0 : isBig ? 2 : 3, node, quiet: !show });
    });

    entries.sort((a, b) => a.priority - b.priority || a.z - b.z);
    const placed = [...blocked];
    const hit = (r) => placed.some((q) => !(r.right <= q.left || r.left >= q.right || r.bottom <= q.top || r.top >= q.bottom));
    for (const entry of entries) {
      const { el, x, y, w, h } = entry;
      const margin = 8;
      const cx = Math.min(Math.max(x, margin + w / 2), width - margin - w / 2);
      const cyBase = y;
      const step = h + 3;
      const prev = entry.node ? entry.node.slot : 0;
      const slots = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6];
      const order = [prev, ...slots.filter((v) => v !== prev)];
      let chosen = null;
      if (entry.quiet) {
        // 不顯示的標籤只需要待在鍵盤焦點可到的位置，不參與避讓
        chosen = { yy: cyBase, slot: 0, rect: null };
      } else {
        search: for (const slot of order) {
          for (const dx of [0, w * 0.55, -w * 0.55, w * 1.1, -w * 1.1]) {
            const yy = cyBase + slot * step;
            const cxx = Math.min(Math.max(cx + dx, margin + w / 2), width - margin - w / 2);
            const rect = { left: cxx - w / 2 - 6, right: cxx + w / 2 + 6, top: yy - h * 1.25 - 4, bottom: yy - h * 0.25 + 4 };   // 外加安全間距
            if (rect.top < 4 || rect.bottom > height - 4) continue;
            if (!hit(rect)) { chosen = { yy, slot, rect, cxx }; break search; }
          }
        }
        if (!chosen && entry.priority <= 1) chosen = { yy: cyBase, slot: 0, rect: { left: cx - w / 2, right: cx + w / 2, top: cyBase - h * 1.25, bottom: cyBase - h * 0.25 } };
      }
      if (!chosen) { hideEl(el); continue; }
      if (entry.node) entry.node.slot = chosen.slot;
      if (chosen.rect) placed.push(chosen.rect);
      el.style.visibility = "visible";
      el.style.pointerEvents = entry.quiet ? "none" : "";
      el.style.transform = `translate3d(${(chosen.cxx ?? cx).toFixed(1)}px, ${chosen.yy.toFixed(1)}px, 0) translate(-50%, -125%)`;
    }
  }

  render(opacity = 1) {
    if (!this.active || this.destroyed || !this.renderer) return;
    const clamped = Math.min(Math.max(Number.isFinite(opacity) ? opacity : 1, 0), 1);
    if (clamped <= 0.001) {
      if (this.labelsLayer) this.labelsLayer.style.opacity = "0";
      return;
    }
    if (Math.abs(clamped - this.fade) > 0.0005) this._applyFade(clamped);
    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    if (this.destroyed) return;
    this.setActive(false);
    this.destroyed = true;
    if (this.canvas) {
      this.canvas.removeEventListener("pointerdown", this._onPointerDown);
      this.canvas.removeEventListener("pointermove", this._onPointerMove);
      this.canvas.removeEventListener("pointerup", this._onPointerUp);
      this.canvas.removeEventListener("pointercancel", this._onPointerLeave);
      this.canvas.removeEventListener("pointerleave", this._onPointerLeave);
    }
    if (this.labelsLayer) this.labelsLayer.innerHTML = "";
    const mats = new Set(this.fadeMaterials);
    this.scene?.traverse((obj) => {
      if (obj.material) (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => mats.add(m));
    });
    mats.forEach((m) => m.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.textures.forEach((t) => t.dispose());
    this.nodes.clear();
    this.galaxies.clear();
    this.hitMeshes = [];
    this.fadeMaterials = [];
    this.textures = [];
    this.geometries = [];
    this.scene = null;
  }
}
