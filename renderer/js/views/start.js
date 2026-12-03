// 开始页：人物独立浮在壁纸中央，右侧是互不相干的一列信息
import { state, navigate } from '../app.js';
import { capsule, icon, toast, ensureJavaPrompt, modal, javaPicker } from '../ui.js';
import { SkinViewer } from '../skin.js';
import { typeBlock, loaderLabel } from '../icons.js';

const W = window.ael;

// 启动时的细粒度进度（比如第一次自动装 Java、下载运行库）直接显示在启动胶囊上
if (W.onLaunchProgress) {
  W.onLaunchProgress((d) => {
    const span = document.querySelector('.launch-btn span');
    if (!span || !d || !d.text) return;
    const pct = Math.round((d.p || 0) * 100);
    span.textContent = d.p >= 1 ? d.text : `${d.text} ${pct}%`;
  });
}

// 游戏一启动就崩：把日志末尾摊开给玩家看，而不是只闪一句 toast
if (W.onLaunchCrash) {
  W.onLaunchCrash(({ code, tail }) => {
    const btn = document.querySelector('.launch-btn');
    if (btn) { btn.classList.remove('selected'); const sp = btn.querySelector('span'); if (sp) sp.textContent = '启动'; }
    const lines = String(tail || '').split('\n').slice(-24).join('\n');
    modal({
      title: '游戏没有启动成功',
      text: `退出码 ${code}。下面是最后的日志：\n\n` + lines + '\n\n完整日志在数据目录的 logs/launch-latest.log。',
      buttons: [{ label: '知道了', value: null, cls: 'sm selected' }],
    });
  });
}

export function renderStart(data, ctx) {
  const acc = state.accounts.find((a) => a.id === state.config.selectedAccount);
  const inst = state.instances.find((i) => i.id === state.config.selectedInstance) || state.instances[0];

  const page = document.createElement('div');
  page.className = 'start-page';

  /* ---------- 中间：整个人物 ---------- */
  const hero = document.createElement('div');
  hero.className = 'start-hero';
  const heroCanvas = document.createElement('div');
  heroCanvas.className = 'hero-canvas';
  heroCanvas.title = '按住拖动可以转视角';
  hero.appendChild(heroCanvas);

  /* ---------- 右侧：信息 ---------- */
  const side = document.createElement('div');
  side.className = 'start-panel';

  const headBtn = document.createElement('button');
  headBtn.className = 'start-head';
  headBtn.title = '点击管理账号';
  const headCanvas = document.createElement('div');
  headCanvas.className = 'head-canvas';
  headBtn.appendChild(headCanvas);

  const name = document.createElement('h2');
  name.className = 'start-name';
  name.textContent = acc ? acc.name : '未登录';

  const type = document.createElement('p');
  type.className = 'start-type';
  type.textContent = acc ? (acc.type === 'microsoft' ? '微软账户' : '离线账户') : '点头像添加账号';

  const gap = document.createElement('div');
  gap.className = 'start-gap';

  const instRow = document.createElement('button');
  instRow.className = 'instance-line';
  instRow.innerHTML = inst
    ? `<div class="li-icon">${typeBlock(inst)}</div>
       <div class="li-text">
         <span class="li-name">${inst.name}</span>
         <span class="li-sub">${inst.version} · ${loaderLabel(inst.loader)}${inst.loaderVersion ? ' ' + inst.loaderVersion : ''}</span>
       </div>`
    : `<div class="li-icon">${typeBlock(null)}</div>
       <div class="li-text">
         <span class="li-name">还没有实例</span>
         <span class="li-sub">到「下载」页装一个版本</span>
       </div>`;

  // Java 行：显示这个实例实际会用哪个运行时，点了可以单独给它换
  const javaRow = document.createElement('button');
  javaRow.className = 'instance-line java-line';
  function paintJava() {
    const p = inst ? (inst.javaPath || state.config.javaPath) : state.config.javaPath;
    const label = p ? `Java：${p.split(/[\\/]/).pop()}${inst && inst.javaPath ? '（本实例）' : ''}` : 'Java：自动选择';
    javaRow.innerHTML = `<div class="li-text" style="text-align:center"><span class="li-sub">${label}</span></div>`;
  }
  paintJava();
  javaRow.addEventListener('click', async () => {
    if (!inst) return navigate('download');
    const cur = inst.javaPath || state.config.javaPath;
    const res = await javaPicker({ mode: 'use', instanceId: inst.id, current: cur });
    if (!res) return;
    inst.javaPath = res.path || '';
    paintJava();
    toast(res.path ? `这个实例改用 Java ${res.major || ''}` : '这个实例改回自动选择');
  });

  const launchBtn = capsule({
    label: '启动',
    icon: 'play',
    cls: 'launch-btn',
    onClick: async () => {
      try {
        if (!acc) return navigate('accounts');
        if (!inst) return navigate('download');
        launchBtn.classList.add('selected');
        launchBtn.querySelector('span').textContent = '启动中…';
        await ensureJavaPrompt({ instanceId: inst.id, gameVersion: inst.version });
        toast('正在启动游戏…');
        await W.launch(inst.id);
      } catch (e) {
        toast(e.message || '启动失败');
      } finally {
        launchBtn.classList.remove('selected');
        launchBtn.querySelector('span').textContent = '启动';
      }
    },
  });

  side.append(headBtn, name, type, gap, instRow, javaRow, launchBtn);
  page.append(hero, side);

  headBtn.addEventListener('click', () => navigate('accounts'));
  name.addEventListener('click', () => navigate('accounts'));
  instRow.addEventListener('click', () => navigate('versions'));

  const viewers = [];
  queueMicrotask(async () => {
    const skinPath = acc ? acc.skinPath : '/assets/skins/steve.png';
    const url = skinPath.startsWith('/assets') ? skinPath : await W.mediaDataUrl(skinPath);
    const variant = acc ? acc.variant : 'classic';
    const src = url || '/assets/skins/steve.png';

    const headView = new SkinViewer(headCanvas, { headOnly: true, autoRotate: false, interactive: false, fit: 0.92 });
    headView.load(src, variant);
    viewers.push(headView);

    const bodyView = new SkinViewer(heroCanvas, { autoRotate: true, fit: 0.94 });
    bodyView.load(src, variant);
    viewers.push(bodyView);
  });

  ctx.cleanup(() => viewers.forEach((v) => v.destroy()));
  return page;
}
