// 皮肤库：把换过的皮肤都收在一个抽屉里，看的是「渲染出来的样子」而不是贴图册。
//
// 缩略图是 2D 纸娃娃：直接把皮肤正面的头/身/臂/腿（含第二层）按像素画到 canvas，
// 效果跟 3D 模型正面一致（正面本来就是平的），但一张卡片一个 canvas 也不需要 WebGL，
// 几十张一起摆也不会把显卡上下文吃光。
//
// 存档规则：文件名就是身份。同名文件再加一次不会多存一份，直接跳过。
import { el, capsule, iconButton, toast, modal, emptyState } from '../ui.js';
import { SkinViewer } from '../skin.js';

const W = window.ael;

/* ---------------- 正面纸娃娃 ---------------- */

// 64 网格里各部位「正面」的取图起点与尺寸（[x, y, w, h]）
const FRONT = {
  head: [8, 8, 8, 8],
  headOverlay: [40, 8, 8, 8],
  body: [20, 20, 8, 12],
  bodyOverlay: [20, 36, 8, 12],
  rightArm: [44, 20, 4, 12],
  rightArmOverlay: [44, 36, 4, 12],
  leftArm: [36, 52, 4, 12],
  leftArmOverlay: [52, 52, 4, 12],
  rightLeg: [4, 20, 4, 12],
  rightLegOverlay: [4, 36, 4, 12],
  leftLeg: [20, 52, 4, 12],
  leftLegOverlay: [4, 52, 4, 12],
};

/** 64×32 的老皮肤补成 64×64（左臂左腿由右臂右腿镜像），高清皮肤按倍数换算 */
function normalize(image) {
  const w = image.width, h = image.height;
  if (w === 64 && h === 64) return { src: image, unit: 1 };
  if (w === 64 && h === 32) {
    // 老皮肤只有右臂右腿，左半边靠镜像。以前整块 16×16 隔着翻，
    // 翻出来的正面其实是背面/侧面，脸和腿就花了；这里只把「正面那一小块」镜像过去。
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, 64, 32);
    const mirrorTo = (sx, sy, sw, sh, dx, dy) => {
      ctx.save();
      ctx.translate(dx + sw, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
      ctx.restore();
    };
    mirrorTo(44, 20, 4, 12, 36, 52);   // 右臂正面 → 左臂正面
    mirrorTo(4, 20, 4, 12, 20, 52);    // 右腿正面 → 左腿正面
    return { src: c, unit: 1 };
  }
  return { src: image, unit: w / 64 };
}

/**
 * 把一张皮肤画成站立的正面像。
 * slim（Alex）的手臂在贴图里本身就是 3 宽（44~46 / 36~38），第 47、39 列是不用的空白，
 * 所以取图起点不用偏移，只要画的时候窄 1 像素、整体往中间收 1 像素即可。
 */
export function drawFront(canvas, image, { slim = false, scale = 8 } = {}) {
  const { src, unit } = normalize(image);
  const WU = 16, HU = 32;               // 正面占位：臂 4 + 身 8 + 臂 4，高 8+12+12
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(WU * scale * dpr);
  canvas.height = Math.round(HU * scale * dpr);
  canvas.style.width = `${WU * scale}px`;
  canvas.style.height = `${HU * scale}px`;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const px = (key, dx, dy, w = null, h = null, ox = 0) => {
    const [sx, sy, sw, sh] = FRONT[key];
    const width = w ?? sw;
    ctx.drawImage(
      src,
      (sx + ox) * unit, sy * unit, width * unit, (h ?? sh) * unit,
      dx * scale, dy * scale, width * scale, (h ?? sh) * scale,
    );
  };

  // 细手臂是 3 宽：整体比粗手臂窄 2 像素，所以要往身体上贴 1 像素，
  // 否则两只手会跟身体之间各空出一条 1 像素的缝（看着像飘着）
  const armW = slim ? 3 : 4;
  const armOx = 0;                      // 细手臂的贴图本身就从第 44 / 36 列开始，不用偏移
  const armRx = slim ? 1 : 0;           // 右臂左边界：细手臂贴到 x=1，跟身体不留缝
  const armLx = slim ? 12 : 12;         // 左臂左边界（16 - 1 - 3 = 12，粗手臂 16-4=12）
  // 先腿，再身体，再手臂，最后头：跟真人叠放顺序一致，第二层随后补上
  px('rightLeg', 4, 20);
  px('leftLeg', 8, 20);
  px('body', 4, 8);
  px('rightArm', armRx, 8, armW, 12, armOx);
  px('leftArm', armLx, 8, armW, 12, armOx);
  px('head', 4, 0);

  px('rightLegOverlay', 4, 20);
  px('leftLegOverlay', 8, 20);
  px('bodyOverlay', 4, 8);
  px('rightArmOverlay', armRx, 8, armW, 12, armOx);
  px('leftArmOverlay', armLx, 8, armW, 12, armOx);
  px('headOverlay', 4, 0);
}

/**
 * 判断一张皮肤是不是细手臂（Alex 模型）。
 * 64×64 的贴图里，右臂正面只占 44~46 三列，第 47 列整列透明；
 * 粗手臂则会在 47 列上有内容。老 64×32 皮肤看不出左右臂，按粗手臂处理。
 */
function detectSlim(image) {
  if (!image) return false;
  if (image.height === 32) return false;      // 老皮肤看不出左右臂，按粗手臂
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  // 高清皮肤（128×128 / 256×256）先按最近邻压回 64×64，坐标才对得上
  ctx.drawImage(image, 0, 0, 64, 64);
  let data;
  try { data = ctx.getImageData(47, 20, 1, 12).data; } catch { return false; }
  // 细手臂：正面只占 44~46 三列，第 47 列整列透明
  for (let i = 3; i < data.length; i += 4) if (data[i] > 8) return false;
  return true;
}

/* ---------------- 抽屉本体 ---------------- */

/** 读一张皮肤的尺寸，判断是不是合法的皮肤图 */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片读不出来'));
    img.src = url;
  });
}

export async function openSkinLibrary({ accountId, accountName = '', accountType = '', variant = 'classic', currentPath = '', mode = '3d', onApplied = null } = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.classList.add('on');
  const wrap = el(`<div class="modal skin-modal">
    <h3>皮肤库</h3>
    <p class="skin-sub skin-target"></p>
    <p class="skin-sub">换过的皮肤都在这儿。${mode === '2d' ? '看的是渲染出来的正面像。' : '按住可以拖着转，松手就停在当前角度。'}点一个就能换到上面写的那个账号上；同名文件只会存一份。带「内置」标的是启动器自带的那几张，不是你换过的。</p>
    <p class="skin-sub skin-scope">这个库是这台电脑上的，所有账号共用一份：换个账号进来，看到的还是这一堆图，挑哪张就换到哪个账号。</p>
    <div class="skin-tools"></div>
    <div class="skin-grid"></div>
    <div class="modal-actions"></div>
  </div>`);
  const grid = wrap.querySelector('.skin-grid');
  const tools = wrap.querySelector('.skin-tools');
  // 说清楚这张皮肤会换到哪个账号上：账号页、三条杠都能进这里，
  // 而「当前选中的账号」和「这个实例要用的账号」不一定是同一个
  if (accountName) {
    const official = accountType === 'microsoft';
    wrap.querySelector('.skin-target').textContent =
      `换到：${accountName}（${official ? '微软正版账号 · 会直接上传到你账号，游戏里也生效' : '离线账号 · 只改本机文件'}）`;
  } else {
    wrap.querySelector('.skin-target').remove();
  }

  const viewers = [];
  const close = (v) => {
    // 3D 只活在皮肤库打开期间：关掉就把 WebGL 上下文全放掉，不留后台开销
    for (const view of viewers) { try { view.destroy(); } catch {} }
    viewers.length = 0;
    root.classList.remove('on');
    root.innerHTML = '';
    return v;
  };
  const mask = el('<div class="modal-mask"></div>');
  mask.addEventListener('click', () => close(null));

  let list = [];
  const currentName = String(currentPath || '').replace(/\\/g, '/').split('/').pop();

  function card(item) {
    const tag = item.builtin ? '<span class="skin-tag">内置</span>' : '';
    const b = el(`<button class="skin-card${item.name === currentName ? ' on' : ''}" title="${item.builtin ? `${item.name}（启动器内置）` : item.name}">
      <span class="skin-shot">${tag}</span>
      <span class="skin-name">${item.name}</span>
    </button>`);
    const shot = b.querySelector('.skin-shot');
    shot.classList.add(mode === '2d' ? 'is-2d' : 'is-3d');

    let slim = typeof item.slim === 'boolean' ? item.slim : null;
    let img = null;
    let viewer = null;
    let io = null;
    const guessSlim = () => {
      if (!img) return item.builtin ? false : variant === 'slim';
      return detectSlim(img) ? true : (item.builtin ? false : variant === 'slim');
    };

    // 2D 纸娃娃的 canvas（3D 模式不用它）
    const canvas = document.createElement('canvas');
    canvas.className = 'skin-canvas';

    const slimChip = el(`<span class="skin-slim" title="点一下切换粗细手臂，会记在这个皮肤上">手臂</span>`);
    shot.appendChild(slimChip);

    const paint2d = () => {
      if (!img) return;
      if (slim === null) slim = guessSlim();
      drawFront(canvas, img, { slim, scale: 6 });
      slimChip.textContent = slim ? '细手臂' : '粗手臂';
    };

    const classify = () => {
      if (slim === null) slim = guessSlim();
      slimChip.textContent = slim ? '细手臂' : '粗手臂';
      return slim;
    };

    // 3D：进场才建，滚出视野就销毁，保证同时存在的 WebGL 上下文就那么几个
    const stage = el('<div class="skin-stage"></div>');
    const mount3d = async () => {
      if (viewer) return;
      if (!img) await ready;
      if (viewer) return;
      const isSlim = classify();
      viewer = new SkinViewer(stage, { autoRotate: false, interactive: true, onDemand: true, fit: 1.26 });
      viewers.push(viewer);
      viewer.load(item.url, isSlim ? 'slim' : 'classic');
    };
    const unmount3d = () => {
      if (!viewer) return;
      try { viewer.destroy(); } catch {}
      const i = viewers.indexOf(viewer);
      if (i >= 0) viewers.splice(i, 1);
      viewer = null;
    };

    // 图先读进来：2D 直接画，3D 拿它判断粗细手臂、顺手校验尺寸
    const ready = loadImage(item.url)
      .then((image) => {
        const w = image.width, h = image.height;
        if (!(w % 64 === 0 && (h === w || h === w / 2))) {
          shot.insertAdjacentHTML('beforeend', '<span class="skin-bad">尺寸不对<br>（须为 64 的倍数）</span>');
          return null;
        }
        img = image;
        if (mode === '2d') paint2d();
        else { slimChip.textContent = classify() ? '细手臂' : '粗手臂'; if (viewer) viewer.load(item.url, classify() ? 'slim' : 'classic'); }
        return image;
      })
      .catch(() => { shot.insertAdjacentHTML('beforeend', '<span class="skin-bad">读不出来</span>'); return null; });

    if (mode === '2d') {
      shot.appendChild(canvas);
    } else {
      shot.appendChild(stage);
      io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (e.isIntersecting) mount3d();
          else unmount3d();
        }
      }, { root: grid, rootMargin: '80px' });
      io.observe(stage);
    }

    slimChip.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (mode === '2d' && !img) loadImage(item.url).then((i) => { img = i; paint2d(); }).catch(() => {});
      const now = slim === null ? guessSlim() : slim;
      slim = !now;
      slimChip.textContent = slim ? '细手臂' : '粗手臂';
      if (mode === '2d') paint2d();
      else if (viewer) viewer.load(item.url, slim ? 'slim' : 'classic');
      try {
        if (W.skinlibSetSlim) await W.skinlibSetSlim(item.file, slim);
        toast(slim ? '按细手臂显示' : '按粗手臂显示');
      } catch (e) {
        toast(`记不住这个设置：${e && e.message ? e.message : e}`);
      }
    });

    // 拖动转视角时不要顺手触发「替换皮肤」
    let downX = 0, downY = 0;
    b.addEventListener('pointerdown', (ev) => { downX = ev.clientX; downY = ev.clientY; });
    b.addEventListener('click', async (ev) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const ok = await modal({
        title: '替换当前皮肤',
        text: `要用「${item.name}」替换当前正在使用的皮肤吗？`,
        buttons: [
          { label: '取消', value: null, cls: 'sm' },
          { label: '确定', value: true, cls: 'sm selected' },
        ],
      });
      if (!ok) return;
      try {
        // 微软账号必须走正版上传（游戏只认账号上的皮肤），离线账号只改本机文件
        const v = (slim === null ? guessSlim() : slim) ? 'slim' : 'classic';
        const r = await W.applySkin(accountId, item.path, v);
        // 兜一层身份核对：万一主进程回的是别的账号，宁可报错也不要把这张图记到错的人身上
        if (r && r.account && r.account.id && r.account.id !== accountId) {
          throw new Error('换到了别的账号上，已经中止。关掉皮肤库重新打开再试一次');
        }
        toast(r && r.uploaded
          ? `已上传到你账号：「${item.name}」，进游戏也是这个皮肤`
          : `已换成「${item.name}」，下次启动生效`);
        if (onApplied) await onApplied(item);
        close(true);
      } catch (e) {
        toast(`替换失败：${e && e.message ? e.message : e}`, 5000);
      }
    });
    // 卡片被整体移除时把观察器和查看器一起收掉
    b.destroyCard = () => { try { io && io.disconnect(); } catch {} unmount3d(); };
    return b;
  }

  async function reload() {
    for (const c of grid.querySelectorAll('.skin-card')) { try { c.destroyCard && c.destroyCard(); } catch {} }
    grid.innerHTML = '<div class="skin-loading">读取中…</div>';
    try {
      list = await W.skinlibList();
    } catch (e) {
      list = [];
      console.warn('[skinlib] 读取失败', e);
    }
    grid.innerHTML = '';
    if (!list.length) {
      grid.appendChild(emptyState('库还是空的。点「新增」从电脑里选一张皮肤图加进来。'));
      return;
    }
    // 自己加过的排前面，内置的排在后面，一眼能分出「我换过的」和「启动器自带的」
    const ordered = list.slice().sort((a, b) => (Number(!!a.builtin) - Number(!!b.builtin)) || a.name.localeCompare(b.name, 'zh'));
    for (const item of ordered) grid.appendChild(card(item));
  }

  // 新增：从电脑里挑图片加进库（可多选），同名跳过
  const addBtn = capsule({
    label: '新增',
    icon: 'plus',
    cls: 'sm',
    onClick: async () => {
      try {
        const r = await W.skinlibAdd();
        if (!r) return;
        if (r.added && r.added.length) toast(`已加入 ${r.added.length} 张皮肤`);
        if (r.skipped && r.skipped.length) toast(`同名已存在，跳过 ${r.skipped.length} 张`, 2800);
        if (r.invalid && r.invalid.length) toast(`${r.invalid.length} 张不是 64 的倍数，没加进来`, 3200);
        if (!r.added?.length && !r.skipped?.length && !r.invalid?.length) return;
        await reload();
      } catch (e) {
        toast(`导入失败：${e && e.message ? e.message : e}`);
      }
    },
  });

  tools.append(addBtn);
  wrap.querySelector('.modal-actions').appendChild(capsule({ label: '关闭', cls: 'sm', onClick: () => close(null) }));
  root.innerHTML = '';
  root.appendChild(mask);
  root.appendChild(wrap);
  await reload();
  return null;
}
