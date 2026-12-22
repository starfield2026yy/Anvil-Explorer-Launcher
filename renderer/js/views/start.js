// 开始页：人物独立浮在壁纸中央，右侧是互不相干的一列信息
import { state, navigate } from '../app.js';
import { capsule, icon, toast, ensureJavaPrompt, modal, javaPicker } from '../ui.js';
import { SkinViewer } from '../skin.js';
import { typeBlock, loaderLabel } from '../icons.js';

const W = window.ael;

// 当前页的启动按钮重绘函数（导航走了就置空，避免改到别人家的按钮）
let activePaint = null;
let lastProgressAt = 0;

// 启动状态由主进程推：launching（进程还没出来）/ running（游戏窗口出来了）/ idle（退出了）
if (W.onLaunchState) {
  W.onLaunchState((d) => { if (d && activePaint) activePaint(d); });
}

// 启动时的细粒度进度（比如第一次自动装 Java、下载运行库）直接显示在启动胶囊上
if (W.onLaunchProgress) {
  W.onLaunchProgress((d) => {
    const span = document.querySelector('.launch-btn span');
    if (!span || !d || !d.text) return;
    lastProgressAt = Date.now();
    const pct = Math.round((d.p || 0) * 100);
    span.textContent = d.p >= 1 ? d.text : `${d.text} ${pct}%`;
  });
}

// 游戏一启动就崩：先说人话（为什么崩、怎么办），原始日志收进第二个弹窗，别一上来糊一脸堆栈
const escLog = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 服务器说「验证不了你」：令牌不对，但游戏本身跑得起来，所以不会崩、不会报错。
// 这种情况必须主动提示，否则玩家只会以为联机坏了 / 服务器抽了。
if (W.onLaunchAuthWarn) {
  W.onLaunchAuthWarn(({ line } = {}) => {
    modal({
      title: '服务器没认出你是谁',
      text: '游戏起来了、单机能玩，但联机时服务器拒绝了你的登录身份（日志里是 “Failed to verify username”）。\n\n常见原因只有一个：这个微软账号的登录凭据已经有问题了——改过密码、超过 90 天没登录、在别处撤销过授权，或者游戏启动时令牌刚好过期。\n\n怎么办：到「账号管理」把微软账号重新登录一次，再启动。存档、设置、皮肤都不受影响。\n\n如果你用的是离线账号，那服务器本来就不认（离线身份只能进正版验证关掉的服务器），这不是 bug。',
      cls: 'crash-modal',
      buttons: [{ label: '去重新登录', value: 'acc', cls: 'sm selected' }, { label: '知道了', value: null, cls: 'sm' }],
    }).then((v) => { if (v === 'acc') navigate('accounts'); });
  });
}

if (W.onLaunchCrash) {
  W.onLaunchCrash(({ code, tail, diagnosis }) => {
    const d = diagnosis || {};
    const raw = String(tail || '').split('\n').slice(-30).join('\n');

    let html = '';
    if (d.title) {
      const row = (k, v) => `<div class="crash-row"><span class="crash-k">${k}</span><span>${escLog(v)}</span></div>`;
      html = `<b>${escLog(d.title)}</b>`
        + (d.why ? row('原因', d.why) : '')
        + (d.fix ? row('怎么办', d.fix) : '')
        + (d.tips && d.tips.length ? row('另外', d.tips.join(' ')) : '')
        + `<div class="crash-foot">退出码 ${escLog(code)}${d.crashFile ? ' · 崩溃报告 ' + escLog(d.crashFile.split(/[\\/]/).pop()) : ''}</div>`;
    } else {
      html = escLog(`游戏没有启动成功（退出码 ${code}），下面是最后的日志：\n\n` + raw);
    }

    modal({
      title: d.title ? '游戏没启动起来' : '游戏没有启动成功',
      text: html,
      cls: 'crash-modal',
      buttons: [
        { label: '看原始日志', value: 'log', cls: 'sm' },
        { label: '知道了', value: null, cls: 'sm selected' },
      ],
    }).then((v) => {
      if (v !== 'log') return;
      const body = (d.excerpt ? d.excerpt + '\n\n———— 进程最后 30 行 ————\n\n' : '') + raw +
        (d.logFile ? '\n\n完整日志：' + d.logFile : '');
      modal({
        title: '原始日志（给作者看的）',
        text: escLog(body),
        cls: 'crash-modal',
        buttons: [{ label: '知道了', value: null, cls: 'sm selected' }],
      });
    });
  });
}

export function renderStart(data, ctx) {
  const inst = state.instances.find((i) => i.id === state.config.selectedInstance) || state.instances[0];
  // 这里显示的必须是「这个实例真正会用来启动的账号」，否则页面写着一个号、
  // 启动时用另一个号，玩家会以为参数串了（实例可以单独绑账号）
  const boundId = (inst && inst.accountId) || '';
  const acc = state.accounts.find((a) => a.id === boundId)
    || state.accounts.find((a) => a.id === state.config.selectedAccount)
    || null;
  const showingBound = !!(boundId && acc && acc.id === boundId && boundId !== state.config.selectedAccount);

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
  type.textContent = acc
    ? (acc.type === 'microsoft' ? '微软账户' : '离线账户') + (showingBound ? ' · 本实例指定' : '')
    : '点头像添加账号';

  // 皮肤文件丢了（外部路径失效）时这里也说一句，别等玩家自己发现
  const skinWarn = document.createElement('p');
  skinWarn.className = 'start-warn';
  skinWarn.style.display = 'none';
  skinWarn.textContent = '皮肤文件缺失，点此去重新选择';
  skinWarn.title = '皮肤图片已经不在原来的位置了';
  skinWarn.addEventListener('click', () => navigate('accounts'));
  // 没设过皮肤 = 用内置的 steve/alex，这不是“缺失”，不能报红。
  // 判断交给主进程（_skinBundled：路径必须在启动器自己的 assets 目录里），
  // 这里不再用「路径包含 assets/skins/」—— 失效的外部路径也会包含这段，会把警告吃掉
  const isBundledSkin = (a) => {
    if (!a) return true;
    if (typeof a._skinBundled === 'boolean') return a._skinBundled;
    const t = String(a.skinPath || '');
    return !t || t.startsWith('/assets/skins/');
  };
  if (acc && !isBundledSkin(acc)) {
    W.mediaDataUrl(acc.skinPath).then((u) => {
      if (!u && skinWarn.isConnected) skinWarn.style.display = '';
    }).catch(() => {});
  }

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

  // 启动按钮状态机
  // 以前 W.launch() 一返回就把按钮还原，玩家看到「闪一下就变回去」，以为点了没反应，
  // 于是反复点。现在：点了立刻转圈计时 → 游戏窗口出现 → 「游戏已启动」→ 关了窗口才还原。
  const launchBtn = capsule({ label: '启动', icon: 'play', cls: 'launch-btn' });

  let phase = 'idle';        // idle | launching | running
  let phaseSince = 0;
  let ticker = null;

  function stopTick() {
    if (ticker) { clearInterval(ticker); ticker = null; }
  }

  function startTick() {
    stopTick();
    ticker = setInterval(() => {
      if (phase !== 'launching') return stopTick();
      // 正在下运行库/装 Java 时有具体进度就让它显示，别被秒数盖掉
      if (Date.now() - lastProgressAt < 2500) return;
      const span = launchBtn.querySelector('span');
      if (!span) return;
      const sec = Math.floor((Date.now() - phaseSince) / 1000);
      span.textContent = sec >= 3 ? `启动中… ${sec} 秒` : '启动中…';
    }, 500);
  }

  function setPhase(next, data = {}) {
    phase = next;
    const span = launchBtn.querySelector('span');
    const ico = launchBtn.querySelector('svg');
    launchBtn.classList.toggle('launching', next === 'launching');
    launchBtn.classList.toggle('running', next === 'running');
    launchBtn.classList.toggle('selected', next === 'running');
    launchBtn.title = next === 'running' ? '游戏窗口已打开，关掉游戏后会回到「启动」' : '';
    if (ico) ico.style.display = next === 'launching' ? 'none' : '';

    let dot = launchBtn.querySelector('.launch-dot');
    if (next === 'running') {
      if (!dot) {
        dot = document.createElement('i');
        dot.className = 'launch-dot';
        launchBtn.insertBefore(dot, span);
      }
    } else if (dot) dot.remove();

    let spinner = launchBtn.querySelector('.launch-spinner');
    if (next === 'launching') {
      if (!spinner) {
        spinner = document.createElement('i');
        spinner.className = 'launch-spinner';
        launchBtn.insertBefore(spinner, span);
      }
      phaseSince = data.since || Date.now();
      if (span) span.textContent = '启动中…';
      startTick();
    } else {
      if (spinner) spinner.remove();
      stopTick();
      if (span) span.textContent = next === 'running' ? '游戏已启动' : '启动';
    }
  }

  launchBtn.addEventListener('click', async () => {
    if (phase === 'running') { toast('游戏已经在运行了，去任务栏找一下窗口'); return; }
    if (phase === 'launching') return;
    if (!acc) return navigate('accounts');
    if (!inst) return navigate('download');
    setPhase('launching');
    try {
      await ensureJavaPrompt({ instanceId: inst.id, gameVersion: inst.version });
      await W.launch(inst.id);
      // 这里绝不能收回状态：launch 只代表 Java 进程起来了，窗口还要再等十来秒
    } catch (e) {
      setPhase('idle');
      toast(e.message || '启动失败');
    }
  });

  // 从别的页面转回来时，接上正在进行的启动/已在运行的游戏
  activePaint = (d) => {
    if (d.state === 'running') setPhase('running');
    else if (d.state === 'launching') setPhase('launching', { since: d.since });
    else {
      // 起过窗口之后再退出，只是「游戏关了」，不是「启动失败」
      if (d.wasRunning) toast(d.code ? `游戏已退出（退出码 ${d.code}）` : '游戏已退出');
      setPhase('idle');
    }
  };
  if (W.launchState) {
    W.launchState().then((st) => {
      if (!st) return;
      if (st.state === 'running') setPhase('running');
      else if (st.state === 'launching') setPhase('launching', { since: st.since });
    }).catch(() => {});
  }

  side.append(headBtn, name, type, skinWarn, gap, instRow, javaRow, launchBtn);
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

  ctx.cleanup(() => { activePaint = null; stopTick(); viewers.forEach((v) => v.destroy()); });
  return page;
}
