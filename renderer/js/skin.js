// 皮肤 3D 渲染：双层模型 + 拖拽旋转 + 空闲自转 + 松手回弹
import * as THREE from '../vendor/three.module.js';

const PARTS = [
  { key: 'head', size: [8, 8, 8], center: [0, 28, 0], base: [0, 0], overlay: [32, 0] },
  { key: 'body', size: [8, 12, 4], center: [0, 18, 0], base: [16, 16], overlay: [16, 32] },
  { key: 'rightArm', size: [4, 12, 4], center: [-6, 18, 0], base: [40, 16], overlay: [40, 32] },
  { key: 'leftArm', size: [4, 12, 4], center: [6, 18, 0], base: [32, 48], overlay: [48, 48] },
  { key: 'rightLeg', size: [4, 12, 4], center: [-2, 6, 0], base: [0, 16], overlay: [0, 32] },
  { key: 'leftLeg', size: [4, 12, 4], center: [2, 6, 0], base: [16, 48], overlay: [0, 48] },
];

function partSize(part, slim) {
  // 细手臂（Alex / slim）模型两只手臂都是 3 宽；UV 起点不变，右侧多出的 1 列是空白
  if (slim && (part.key === 'leftArm' || part.key === 'rightArm')) return [3, 12, 4];
  return part.size;
}

/** 细手臂时身体两侧的手臂要往内收 0.5，否则会飘在半空 */
function partCenter(part, slim) {
  if (slim && part.key === 'leftArm') return [5.5, part.center[1], part.center[2]];
  if (slim && part.key === 'rightArm') return [-5.5, part.center[1], part.center[2]];
  return part.center;
}

/** 依据宽高 w,h,d 生成六个面的 [u,v,uSize,vSize] */
function facesUV(origin, w, h, d) {
  const [x, y] = origin;
  return {
    top: [x + d, y, w, d],
    bottom: [x + d + w, y, w, d],
    right: [x, y + d, d, h],
    front: [x + d, y + d, w, h],
    left: [x + d + w, y + d, d, h],
    back: [x + 2 * d + w, y + d, w, h],
  };
}

function makeTexture(base, uv, size, unit) {
  const tex = base.clone();
  tex.needsUpdate = true;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  // 内缩一点点（按真实纹理像素算），避免最近邻采样越过区域边界取到隔壁色块（透明区多为白色，会形成白边）
  const inset = 0.02 * unit;
  const w = uv[2] * unit, h = uv[3] * unit;
  tex.repeat.set((w - inset * 2) / size, (h - inset * 2) / size);
  tex.offset.set((uv[0] * unit + inset) / size, 1 - (uv[1] * unit + h - inset) / size);
  return tex;
}

function facePlane(tex, w, h, transparent) {
  const mat = transparent
    ? new THREE.MeshLambertMaterial({ map: tex, transparent: true, opacity: 1, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.35 })
    : new THREE.MeshLambertMaterial({ map: tex, side: THREE.FrontSide });
  const geo = new THREE.PlaneGeometry(w, h);
  return new THREE.Mesh(geo, mat);
}


/**
 * 把皮肤统一成 64×64 布局的 canvas。
 * 1) 64×32 的老皮肤（yggdrasil 时代）：只有右臂/右腿，左臂左腿由右臂右腿镜像而来；
 * 2) 高清皮肤（128×128 等）：坐标仍是 64 网格，只是每格放大 N 倍，按 N 换算即可。
 */
function normalizeSkin(image) {
  const w = image.width, h = image.height;
  if (w === 64 && h === 64) return { canvas: image, unit: 1 };
  if (w === 64 && h === 32) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, 64, 32);
    const mirror = (sx, sy, dw, dh, dx, dy) => {
      ctx.save();
      ctx.translate(dx + dw, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(image, sx, sy, dw, dh, 0, 0, dw, dh);
      ctx.restore();
    };
    // 右臂 base (40,16,16,16) → 左臂 (32,48)；右腿 base (0,16,16,16) → 左腿 (16,48)
    mirror(40, 16, 16, 16, 32, 48);
    mirror(0, 16, 16, 16, 16, 48);
    return { canvas: c, unit: 1 };
  }
  return { canvas: image, unit: w / 64 };
}

/** 判断第二层的某个部位是否有任何不透明像素（全透明就直接不画，省性能也避免边缘毛刺） */
function hasOverlayContent(img, origin, w, h, d) {
  const scale = img.width / 64;
  const bw = (2 * d + 2 * w), bh = (d + h);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bw * scale));
  c.height = Math.max(1, Math.round(bh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, origin[0] * scale, origin[1] * scale, bw * scale, bh * scale, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 12) return true;
  }
  return false;
}

/** 生成一个部位（六个面拼成的盒子） */
function buildPart(tex, part, slim, inflate, transparent, unit, size) {
  const [w, h, d] = partSize(part, slim);
  const group = new THREE.Group();
  const sx = w + inflate * 2, sy = h + inflate * 2, sz = d + inflate * 2;
  const uvBlock = facesUV(part.base, w, h, d);
  const uvOver = facesUV(part.overlay, w, h, d);
  const uv = transparent ? uvOver : uvBlock;

  const add = (name, planeW, planeH, pos, rot) => {
    const mesh = facePlane(makeTexture(tex, uv[name], size, unit), planeW, planeH, transparent);
    mesh.position.set(...pos);
    if (rot) mesh.rotation.set(...rot);
    group.add(mesh);
  };

  add('front', sx, sy, [0, 0, sz / 2], null);
  add('back', sx, sy, [0, 0, -sz / 2], [0, Math.PI, 0]);
  // 模型面朝 +Z，玩家的右手边是 -X。贴图里 (0,8) 那块是「右」，所以 -X 用 right，+X 用 left
  add('left', sz, sy, [sx / 2, 0, 0], [0, Math.PI / 2, 0]);
  add('right', sz, sy, [-sx / 2, 0, 0], [0, -Math.PI / 2, 0]);
  add('top', sx, sz, [0, sy / 2, 0], [-Math.PI / 2, 0, 0]);
  add('bottom', sx, sz, [0, -sy / 2, 0], [Math.PI / 2, 0, 0]);

  const c = partCenter(part, slim);
  group.position.set(c[0], c[1] - 16, c[2]);
  return group;
}

export class SkinViewer {
  constructor(container, opts = {}) {
    this.container = container;
    this.opts = { headOnly: false, autoRotate: true, interactive: true, onDemand: false, ...opts };
    this.rotation = 0;
    this.tilt = 0;
    this.velocity = 0;
    this.dragging = false;
    this.model = null;
    this.variant = 'classic';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 500);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;';

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 2.1);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.4);
    dir.position.set(30, 60, 80);
    this.scene.add(dir);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-40, 10, 40);
    this.scene.add(fill);

    this.loader = new THREE.TextureLoader();
    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._tick = this._tick.bind(this);

    const el = this.renderer.domElement;
    if (this.opts.interactive) {
      el.addEventListener('pointerdown', this._onDown);
      window.addEventListener('pointermove', this._onMove);
      window.addEventListener('pointerup', this._onUp);
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.zoom = Math.max(-400, Math.min(60, (this.zoom || 0) + e.deltaY * 0.2));
      }, { passive: false });
    }

    this._resize();
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(container);
    this._raf = requestAnimationFrame(this._tick);
  }

  /** 按需渲染：停下来的画面不再重绘，省电省显卡（皮肤库一次摆十几张时必须的） */
  _resume() {
    if (!this._paused) return;
    this._paused = false;
    this._raf = requestAnimationFrame(this._tick);
  }

  _resize() {
    this._resume();
    const r = this.container.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.opts.headOnly ? 18 : 26;
    this.camera.updateProjectionMatrix();
  }

  /** 载入皮肤：url 可为 http / data: / 相对路径 */
  load(url, variant = 'classic') {
    this.variant = variant === 'slim' ? 'slim' : 'classic';
    if (this.model) {
      this.pivot.remove(this.model);
      this.model.traverse((o) => {
        if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose?.(); o.material.dispose(); }
      });
      this.model = null;
    }
    if (!url) return;
    this.loader.load(url, (loaded) => {
      const { canvas, unit } = normalizeSkin(loaded.image);
      let tex = loaded;
      if (canvas !== loaded.image) {
        tex = new THREE.CanvasTexture(canvas);
        loaded.dispose?.();
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      const skinSize = canvas.width;
      const slim = this.variant === 'slim';
      const src = canvas;
      const root = new THREE.Group();
      for (const part of PARTS) {
        if (this.opts.headOnly && part.key !== 'head') continue;
        root.add(buildPart(tex, part, slim, 0, false, unit, skinSize));
        const [w, h, d] = partSize(part, slim);
        // 细手臂皮肤的手臂第二层在原版里几乎没有内容，且窄臂的叠加会贴到身体上，
        // 干脆跳过，避免发丝/肤色块穿进躯干
        const skipOverlay = slim && (part.key === 'leftArm' || part.key === 'rightArm');
        if (!skipOverlay && src && hasOverlayContent(src, part.overlay, w, h, d)) {
          root.add(buildPart(tex, part, slim, 0.5, true, unit, skinSize));
        }
      }
      this.model = root;
      this.pivot.add(root);

      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      this.pivot.position.y = 0;
      this.pivotOffset = center.y;

      // 按视口宽高比拟合：取垂直/水平视角中较小的一个，保证整只模型都在框内
      const r = this.container.getBoundingClientRect();
      const aspect = Math.max(0.2, r.width / Math.max(1, r.height));
      const vFov = (this.camera.fov * Math.PI) / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
      const radius = ((size.length() / 2) * (this.opts.headOnly ? 0.80 : 0.90)) / (this.opts.fit || 1);
      const dist = radius / Math.sin(Math.min(vFov, hFov) / 2);
      this.camera.position.set(0, center.y + (this.opts.headOnly ? 0.5 : 2), dist);
      this.camera.lookAt(0, center.y, 0);
      this.baseY = center.y;
      this._resume();
    });
  }

  _onDown(e) {
    this._resume();
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.velocity = 0;
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
  }

  _onMove(e) {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.rotation += dx * 0.008;
    this.velocity = dx * 0.008;
    this.tilt = Math.max(-0.35, Math.min(0.45, this.tilt - dy * 0.004));
  }

  _onUp() {
    this.dragging = false;
  }

  _tick() {
    this._raf = requestAnimationFrame(this._tick);
    if (!this.opts.interactive) {
      // 静态展示（例如头像特写）：永远正面，不跟人物一起转
      this.rotation = 0;
      this.velocity = 0;
      this.tilt = 0;
    } else if (this.dragging) {
      // 拖拽中不自动转
    } else {
      if (Math.abs(this.velocity) > 0.0008) {
        this.rotation += this.velocity;
        this.velocity *= 0.94;
      } else {
        this.velocity = 0;
        if (this.opts.autoRotate) this.rotation += 0.0035;
      }
      this.tilt *= 0.95;
    }
    if (this.pivot) {
      this.pivot.rotation.y = this.rotation;
      this.pivot.rotation.x = this.tilt * 0.35;
    }
    this.renderer.render(this.scene, this.camera);

    // 静止且不需要自转：画完这一帧就停，等下次拖动/尺寸变化再唤醒
    if (this.opts.onDemand && !this.dragging && Math.abs(this.velocity) < 0.0008 && !this.opts.autoRotate) {
      cancelAnimationFrame(this._raf);
      this._paused = true;
    }
  }

  destroy() {
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    this.renderer.dispose();
    this.container.innerHTML = '';
  }
}
