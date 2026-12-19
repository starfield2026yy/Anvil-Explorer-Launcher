// 皮肤库：把换过的皮肤都收在一个抽屉里，看的是「渲染出来的样子」而不是贴图册。
//
// 缩略图是 2D 纸娃娃：直接把皮肤正面的头/身/臂/腿（含第二层）按像素画到 canvas，
// 效果跟 3D 模型正面一致（正面本来就是平的），但一张卡片一个 canvas 也不需要 WebGL，
// 几十张一起摆也不会把显卡上下文吃光。
//
// 存档规则：文件名就是身份。同名文件再加一次不会多存一份，直接跳过。
import { el, capsule, iconButton, toast, modal, emptyState } from '../ui.js';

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
  leftLeg: [16, 52, 4, 12],
  leftLegOverlay: [0, 48, 4, 12],
};

/** 64×32 的老皮肤补成 64×64（左臂左腿由右臂右腿镜像），高清皮肤按倍数换算 */
function normalize(image) {
  const w = image.width, h = image.height;
  if (w === 64 && h === 64) return { src: image, unit: 1 };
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
    mirror(40, 16, 16, 16, 32, 48);
    mirror(0, 16, 16, 16, 16, 48);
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
  const w = image.width, h = image.height;
  if (w !== 64 || h !== 64) return false;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0, 64, 64);
  const data = ctx.getImageData(47, 20, 1, 12).data;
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

export async function openSkinLibrary({ accountId, variant = 'classic', currentPath = '', onApplied = null } = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.classList.add('on');
  const wrap = el(`<div class="modal skin-modal">
    <h3>皮肤库</h3>
    <p class="skin-sub">换过的皮肤都在这儿，看的是一张张渲染出来的正面像。点一个就能换到当前账号上；同名文件只会存一份。带「内置」标的是启动器自带的那几张，不是你换过的。</p>
    <div class="skin-tools"></div>
    <div class="skin-grid"></div>
    <div class="modal-actions"></div>
  </div>`);
  const grid = wrap.querySelector('.skin-grid');
  const tools = wrap.querySelector('.skin-tools');

  const close = (v) => { root.classList.remove('on'); root.innerHTML = ''; return v; };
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
    const canvas = document.createElement('canvas');
    canvas.className = 'skin-canvas';
    shot.appendChild(canvas);
    loadImage(item.url)
      .then((img) => {
        const w = img.width, h = img.height;
        const okSize = w % 64 === 0 && (h === w || h === w / 2);
        if (!okSize) {
          shot.insertAdjacentHTML('beforeend', '<span class="skin-bad">尺寸不对<br>（须为 64 的倍数）</span>');
          return;
        }
        // 细不细手臂由贴图自己决定，比名字或账号模型可靠
        drawFront(canvas, img, { slim: detectSlim(img), scale: 6 });
      })
      .catch(() => { shot.insertAdjacentHTML('beforeend', '<span class="skin-bad">读不出来</span>'); });

    b.addEventListener('click', async () => {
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
        await W.updateAccount(accountId, { skinPath: item.path });
        toast(`已换成「${item.name}」，下次启动生效`);
        if (onApplied) await onApplied(item);
        close(true);
      } catch (e) {
        toast(`替换失败：${e && e.message ? e.message : e}`);
      }
    });
    return b;
  }

  async function reload() {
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
