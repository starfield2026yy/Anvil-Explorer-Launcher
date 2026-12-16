// 液态玻璃渲染层：把 GitHub 上 bilalgursen/liquid-glass 的 WebGL 引擎接到本项目上。
//
// engine.js / dom-snapshot.js 是那份 MIT 项目的原样编译产物（tsc 从 engine.ts、
// dom-snapshot.ts 编出来，只加了 export，着色器与常量一个字没改），负责真正的折射：
// 一个共享的 WebGL2 上下文把每块玻璃画进自己的 2D canvas。那份工程原本套在 React 19 +
// Tailwind 里，这个文件就是替代它那层 React 适配器的最小原生实现：
//   · 把 .capsule / .side-dots / .win-btn 变成玻璃宿主（挂 canvas、喂几何与材质）
//   · 背景用 dom-snapshot 把页面画成一张纹理给透镜折射（WebGL 读不到 DOM 像素）
//   · 悬停/按下的膨胀用它原本的弹簧常数，选中态用 --glass-tint 染成烟熏玻璃
// 任何一环失败（没有 WebGL2、着色器挂了、画布被污染）都不接管，退回 style.css 的纯 CSS 近似。

import {
  clamp, lerp, rgbCss, stepSpring, SPRINGS, DESIGN_HEIGHT,
  getGlassEngine, surfaceColorOf,
} from './engine.js';
import { drawAround, drawDom } from './dom-snapshot.js';

/* 膨胀幅度：和原工程 glass-layer.tsx 里的常量一致 */
const PRESS_SCALE = 1.08;
const HOVER_GROW = 0.08;
const MAX_GROW_PX = 6;

/** host 元素 → 玻璃句柄 */
const mounted = new Map();
/** 出过一次错就整体退回 CSS 观感，别每帧在控制台刷 */
let broken = false;
/** installGlass 可能被 applyUiStyle 多次调用，只装一次 */
let installed = false;
let lastError = null;

/* ---------------- 宿主自身的 CSS ---------------- */

let injectedCss = null;
let observers = null;

function injectCss() {
  if (document.getElementById('glass-host-css')) return;
  const st = document.createElement('style');
  st.id = 'glass-host-css';
  injectedCss = st;
  st.textContent = `
[data-glass-host]{position:relative}
/* 液态玻璃是「默认样式 + 一层玻璃」：宿主自己的底色、描边、悬停/按下动画全部保留，
   玻璃画布只是叠在它上面（画布的 z-index 0 在宿主底色之上、文字之下）。
   不设 isolation：让胶囊自身的 transform 悬停照常生效。 */
[data-glass-host] > canvas{position:absolute;pointer-events:none;z-index:0}
/* 文字和图标浮在玻璃上面（canvas 是宿主的第一个子元素） */
[data-glass-host] > *:not(canvas){position:relative;z-index:1}
/* 引擎会在宿主上写 data-glass-tone：亮玻璃配深字，暗玻璃配白字 */
[data-glass-host][data-glass-tone="dark"]{color:#fff}
[data-glass-host][data-glass-tone="light"]{color:#141518}
`;
  document.head.appendChild(st);
}

/* ---------------- 整页快照（透镜要折射的那张纹理） ---------------- */

const scene = { canvas: null, ctx: null, dirty: true, dpr: 1, w: 0, h: 0 };

function invalidate() {
  scene.dirty = true;
  for (const g of mounted.values()) {
    g.view.dirty = true;
    g.view.repaint = true;
  }
  const engine = getGlassEngine();
  if (engine) engine.wake();
}

function ensureScene() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!scene.canvas) scene.canvas = document.createElement('canvas');
  if (scene.w !== w || scene.h !== h || scene.dpr !== dpr) {
    scene.w = w; scene.h = h; scene.dpr = dpr;
    scene.canvas.width = Math.max(2, Math.round(w * dpr));
    scene.canvas.height = Math.max(2, Math.round(h * dpr));
    scene.ctx = scene.canvas.getContext('2d');
    scene.dirty = true;
  }
  if (!scene.dirty) return scene;
  scene.dirty = false;
  const ctx = scene.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, scene.canvas.width, scene.canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawDom(ctx, document.body, {
    origin: { left: 0, top: 0 },
    // 玻璃自己不进画面，不然会自己折射自己
    skip: (el) => !!(el.hasAttribute && (el.hasAttribute('data-glass-host') || el.hasAttribute('data-glass-skip'))),
    onStale: () => invalidate(),
    cacheKey: `${document.documentElement.dataset.ui || ''}|${scene.w}x${scene.h}`,
  });
  return scene;
}

/* ---------------- 单块玻璃 ---------------- */

function mount(host) {
  if (broken || mounted.has(host)) return;
  const engine = getGlassEngine();
  if (!engine || !host.isConnected) return;

  injectCss();
  host.setAttribute('data-glass-host', '');

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  // 内联写死：宿主是个 flex 胶囊，canvas 必须是绝对定位，否则会挤开文字（踩过）
  canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:0';
  host.insertBefore(canvas, host.firstChild);
  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); host.removeAttribute('data-glass-host'); return; }

  const press = { x: 0, v: 0 };
  const growX = { x: 0, v: 0 };
  const growY = { x: 0, v: 0 };
  let w = 0, h = 0, corner = null;
  let surface = [1, 1, 1];
  let color = [1, 1, 1];
  let tint = 0.08;
  let hovered = false;
  let pressed = false;
  let ready = false;

  const recolor = () => {
    const st = getComputedStyle(host);
    const s = engine.resolveColor(surfaceColorOf(host.parentElement));
    surface = [s[0], s[1], s[2]];
    // 宿主可以用 --glass-tint 指定玻璃颜色（选中态靠它变烟熏色）
    const custom = st.getPropertyValue('--glass-tint').trim();
    const t = custom ? engine.resolveColor(custom) : [1, 1, 1, 1];
    color = [t[0], t[1], t[2]];
    const lum = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
    const tone = lum > 0.5 ? 'light' : 'dark';
    if (host.dataset.glassTone !== tone) host.dataset.glassTone = tone;
    const tv = parseFloat(st.getPropertyValue('--glass-opacity'));
    tint = Number.isFinite(tv) ? clamp(tv) : 0.08;
  };

  const measure = () => {
    w = host.offsetWidth;
    h = host.offsetHeight;
    const style = getComputedStyle(host);
    const pxOf = (r) => (r.endsWith('%') ? (Math.min(w, h) * parseFloat(r)) / 100 : parseFloat(r) || 0);
    const r = pxOf(style.borderTopLeftRadius);
    corner = r >= Math.min(w, h) / 2 - 0.5 ? null : r;
    recolor();
  };

  const fail = (e) => {
    if (broken) return;
    broken = true;
    lastError = String(e && e.stack || e);
    console.warn('[glass] 渲染失败，退回纯 CSS 观感：', e);
    uninstallGlass();
  };

  const view = {
    canvas,
    ctx,
    dirty: true,
    // 引擎只画 visible 的玻璃；先当真，IntersectionObserver 再把看不见的关掉
    visible: true,
    button: true,
    pull: false,
    grow: 1,
    step(dt, still) {
      if (still) {
        press.x = press.v = 0;
        growX.x = growX.v = growY.x = growY.v = 0;
        return false;
      }
      const a = stepSpring(press, pressed ? 1 : 0, SPRINGS.press, dt);
      const b = stepSpring(growX, hovered ? 1 : 0, SPRINGS.hoverX, dt);
      const c = stepSpring(growY, hovered ? 1 : 0, SPRINGS.hoverY, dt);
      return a || b || c;
    },
    lens(refresh) {
      if (refresh) measure();
      if (w < 2 || h < 2) return null;

      const pc = clamp(press.x, 0, 1.15);
      // 玻璃比宿主大一圈，canvas 留出余量，不然膨胀时边缘会被切掉
      const padX = Math.ceil(8 + h * HOVER_GROW + 2);
      const padTop = padX;
      const padBottom = Math.ceil(18 + h * 0.12);
      const k = lerp(1, Math.min(PRESS_SCALE, 1 + (2 * MAX_GROW_PX) / Math.max(w, 1)), pc);
      const grow = h * HOVER_GROW;
      const hx = (w / 2) * k + grow * growX.x;
      const hy = (h / 2) * k + grow * growY.x;
      const unit = Math.max(1, h) / DESIGN_HEIGHT;
      const bevel = lerp(DESIGN_HEIGHT * 0.42, 62, pc);
      const radius = corner === null ? 999 : corner * (hy / (h / 2));
      const rect = host.getBoundingClientRect();
      const cw = w + 2 * padX;
      const ch = h + padTop + padBottom;

      return {
        left: -padX - host.clientLeft,
        top: -padTop - host.clientTop,
        width: cw,
        height: ch,
        unit,
        cx: padX + w / 2,
        cy: padTop + h / 2,
        hx,
        hy,
        radius,
        bodyX: 0,
        bevel: corner === null ? bevel : Math.min(bevel, (radius / unit) * 1.2),
        band: corner === null ? undefined : bevel * 0.35,
        shadow: 0.12 * lerp(0.55, 1, pc),
        shadowSoftness: 34 * lerp(0.6, 1, pc),
        shadowOffset: 22 * lerp(0.5, 1, pc),
        strength: 1,
        color,
        surface,
        edgeClear: 0.2,
        cursorLight: true,
        pointerLight: true,
        // 边缘镜像周围的东西：壁纸的颜色会映在玻璃边上
        reflection: {
          height: h,
          paint: (around, reach) => {
            const r = host.getBoundingClientRect();
            drawAround(around, document.body, {
              left: r.left - padX + (r.width - w) / 2,
              top: r.top - padTop + (r.height - h) / 2,
              width: cw,
              height: ch,
            }, reach, {
              skip: (el) => el === host || !!(el.hasAttribute && el.hasAttribute('data-glass-host')),
              onStale: () => invalidate(),
            });
          },
        },
        // 把整页快照里对应的那一块贴进玻璃的画布，透镜再把它掰弯
        refraction: {
          paint: (back) => {
            const sc = ensureScene();
            back.save();
            back.fillStyle = rgbCss(surface);
            back.fillRect(0, 0, cw, ch);
            const r = host.getBoundingClientRect();
            const sx = (r.left - padX + (r.width - w) / 2) * sc.dpr;
            const sy = (r.top - padTop + (r.height - h) / 2) * sc.dpr;
            back.drawImage(sc.canvas, sx, sy, cw * sc.dpr, ch * sc.dpr, 0, 0, cw, ch);
            back.restore();
            return true;
          },
          refract: lerp(44, 37, pc),
          magnify: 0,
          dispersion: 0.12,
          blurCenter: 0.35,
          blurEdge: 2.2,
          frost: tint,
          blur: 0,
        },
        screenX: rect.left + rect.width / 2,
        screenY: rect.top + rect.height / 2,
        scale: rect.width / Math.max(w, 1e-3),
      };
    },
    drawn() {
      if (ready) return;
      ready = true;
      host.setAttribute('data-glass-ready', '');
    },
    lost: () => { fail('WebGL2 上下文丢失'); },
  };

  const onEnter = () => { hovered = true; engine.wake(); };
  const onLeave = () => { hovered = false; engine.wake(); };
  const onDown = () => { pressed = true; view.dirty = true; engine.wake(); };
  const onUp = () => { if (!pressed) return; pressed = false; view.dirty = true; engine.wake(); };
  host.addEventListener('pointerenter', onEnter);
  host.addEventListener('pointerleave', onLeave);
  host.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  // 选中态换色（class 变了）：重读颜色
  const mo = new MutationObserver(() => { view.dirty = true; recolor(); engine.wake(); });
  mo.observe(host, { attributes: true, attributeFilter: ['class'] });

  const ro = new ResizeObserver(() => { view.dirty = true; engine.wake(); });
  ro.observe(host);

  const io = new IntersectionObserver((es) => {
    const on = !!es[0] && es[0].isIntersecting;
    if (on === view.visible) return;
    view.visible = on;
    if (on) view.dirty = true;
    engine.wake();
  });
  io.observe(host);

  const handle = {
    host,
    view,
    canvas,
    teardown() {
      mo.disconnect(); ro.disconnect(); io.disconnect();
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      try { engine.remove(view); } catch {}
      canvas.remove();
      delete host.dataset.glassHost;
      delete host.dataset.glassReady;
      delete host.dataset.glassTone;
    },
  };

  try {
    measure();
    engine.add(view);
  } catch (e) {
    handle.teardown();
    fail(e);
    return;
  }
  mounted.set(host, handle);
}

/* ---------------- 对外 ---------------- */

export const GLASS_SELECTOR = '.capsule, .side-dots, .win-btn';

export function syncGlass(root = document) {
  if (broken || !installed) return;
  if (document.documentElement.dataset.ui !== 'glass') return;
  for (const [el, g] of [...mounted]) {
    if (!el.isConnected) {
      g.teardown();
      mounted.delete(el);
    }
  }
  for (const el of root.querySelectorAll(GLASS_SELECTOR)) {
    if (!mounted.has(el)) mount(el);
  }
}

/** 内部状态，排查用（README 里不写，仅调试） */
export function glassStatus() {
  return { broken, installed, mounted: mounted.size, err: lastError };
}

export function uninstallGlass() {
  installed = false;
  // 先掐掉观察器和监听：否则切回「默认」后页面一刷新（设置页自己就会重建），
  // 观察器又调 syncGlass 把玻璃装回来——表现就是「切不回默认，两层叠着」
  if (observers) {
    observers.domObs.disconnect();
    observers.wpObs.disconnect();
    window.removeEventListener('resize', observers.onResize);
    document.removeEventListener('scroll', observers.onScroll, true);
    observers = null;
  }
  for (const [el, g] of [...mounted]) {
    g.teardown();
    mounted.delete(el);
  }
  injectedCss?.remove();
  injectedCss = null;
  scene.dirty = true;
}

export function installGlass() {
  if (installed) return true;
  if (document.documentElement.dataset.ui !== 'glass') return false;
  if (!getGlassEngine()) {
    console.warn('[glass] 这台机器没有 WebGL2，保持纯 CSS 观感');
    return false;
  }
  injectCss();
  let queued = false;
  const kick = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; syncGlass(); });
  };
  const domObs = new MutationObserver(kick);
  domObs.observe(document.body, { childList: true, subtree: true });
  const onResize = () => { invalidate(); kick(); };
  window.addEventListener('resize', onResize);
  // 页面里滚动的区域：玻璃位置变了，快照跟着重画
  const onScroll = () => invalidate();
  document.addEventListener('scroll', onScroll, true);
  // 换壁纸、切页面之后 DOM 变了，快照要重画
  const wpObs = new MutationObserver(() => invalidate());
  wpObs.observe(document.getElementById('wallpaper') || document.body, {
    attributes: true, attributeFilter: ['style'],
  });
  observers = { domObs, wpObs, onResize, onScroll, kick };
  installed = true;
  kick();
  return true;
}