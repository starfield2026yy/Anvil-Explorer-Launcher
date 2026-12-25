// 导入整合包：一个入口，所有类型都装成"能直接启动的实例"
//
// 这一套对齐 FCL 的行为：给一个压缩包，它自己认出 Minecraft 版本和加载器，
// 把原版 + 加载器一起装好，再把包里的文件铺进实例目录。
// 包里没写版本（论坛常见的"只有 mods/config 的 zip"）时，当场让你选版本和加载器，
// 而不是丢一句"先自己装个原版"。
import { state, refresh, navigate } from './app.js';
import { modal, pickList, toast, taskFloat, errorModal, isCancel } from './ui.js';

const W = window.ael;

const KIND_LABEL = {
  mrpack: 'Modrinth 整合包',
  curseforge: 'CurseForge 整合包',
  mmc: 'MultiMC / Prism 实例',
  plain: '普通整合包',
  unknown: '认不出来',
};

const LOADERS = [
  { label: '原版', desc: '不装加载器，只跑原版游戏', value: 'vanilla' },
  { label: 'Fabric', desc: '轻量，模组生态更新最快', value: 'fabric' },
  { label: 'Quilt', desc: 'Fabric 分支，兼容多数 Fabric 模组', value: 'quilt' },
  { label: 'Forge', desc: '老牌加载器，整合包用得最多', value: 'forge' },
  { label: 'NeoForge', desc: 'Forge 分支，1.20.2 之后的新包常用', value: 'neoforge' },
];

/**
 * 同一时刻只允许一个导入。
 * 之前后端用的是固定任务 id 'modpack'，第二次导入会把第一次的 AbortController abort，
 * 于是第一次弹「已取消导入」、界面看起来像"一直被取消"。现在：
 *   - 每次导入带自己的任务 id（进度/取消都按 id 走，互不干扰）
 *   - 前端在导入进行中直接拦住第二次点击，提示等它结束或先取消
 */
let busy = null;

/**
 * 给别的入口（下载页在线装整合包）复用同一把锁：
 * 拿到 id 说明它可以开工，装完记得 releaseImport(id)。
 */
export function acquireImport() {
  if (busy) return null;
  busy = 'modpack-' + Date.now().toString(36);
  return busy;
}
export function releaseImport(id) {
  if (busy === id) busy = null;
}
// 浮窗上点了取消，锁立刻放掉：别等那个 promise 自己收尾，
// 后端要是卡在不受 signal 管的环节上，玩家的下一次导入就永远进不来。
if (typeof window !== 'undefined') {
  window.addEventListener('ael:task-cancel', (e) => {
    const id = e && e.detail;
    if (!id || busy === id || (busy && String(id).startsWith('modpack'))) busy = null;
  });
}

async function pickGameVersion() {
  let all = [];
  try { all = await W.listVersions(); } catch { all = []; }
  const releases = all.filter((v) => v.type === 'release').slice(0, 80).map((v) => ({ label: v.id, desc: '正式版' }));
  const snaps = all.filter((v) => v.type === 'snapshot').slice(0, 20).map((v) => ({ label: v.id, desc: '快照' }));
  const list = [...releases, ...snaps];
  if (!list.length) {
    toast('拿不到版本清单，检查一下网络再试');
    return null;
  }
  return pickList('这个包没写游戏版本，选一个', list, '');
}

/**
 * 完整的导入流程：选文件 → 识别 → （必要时补选版本/加载器）→ 确认 → 装。
 * 返回导入出的实例；用户中途取消返回 null。
 */
export async function importPackFlow(presetPath = null) {
  if (busy) {
    // 玩家已经又点了一次导入，说明上一个他不要了：直接把它停掉接着干，
    // 别用一句「正在导入」把人挡在门外（上一个卡住时能挡到天荒地老）。
    try { await window.ael.cancelTask(busy); } catch {}
    busy = null;
  }
  // presetPath：从资源管理器拖进来的文件，跳过「挑文件」那一步
  let picked;
  if (presetPath) {
    picked = { path: presetPath, name: String(presetPath).split(/[\\/]/).pop() };
  } else {
    try { picked = await W.pickModpack(); } catch (e) { return toast(e.message); }
    if (!picked) return null;
  }

  let info;
  try { info = await W.analyzeModpack(picked.path); } catch (e) { return toast(e.message); }

  if (info.kind === 'unknown') {
    await modal({
      title: '认不出这个包',
      text: '它既不是 Modrinth / CurseForge 整合包，也不像 MultiMC 实例，里面也没有 mods / config 之类的目录。\n\n如果只是想往现有实例里塞文件，去实例页用「导入文件」。',
      buttons: [{ label: '知道了', value: true, cls: 'sm selected' }],
    });
    return null;
  }

  // 包里没写版本（普通压缩包最常见）→ 当场问版本 + 加载器
  const override = {};
  if (!info.gameVersion) {
    const gv = await pickGameVersion();
    if (!gv) return null;
    override.gameVersion = gv;
    const ld = await pickList('用哪个加载器', LOADERS, 'vanilla');
    if (!ld) return null;
    override.loader = ld;
    override.loaderVersion = '';
  } else if (info.kind === 'plain') {
    const ld = await pickList('用哪个加载器', LOADERS, info.loader || 'vanilla');
    if (!ld) return null;
    override.loader = ld;
    override.loaderVersion = '';
  }

  const gv = override.gameVersion || info.gameVersion;
  const loader = override.loader || info.loader;
  const loaderVersion = override.loader !== undefined ? override.loaderVersion : info.loaderVersion;
  const loaderText = !loader || loader === 'vanilla'
    ? '原版'
    : `${loader}${loaderVersion ? ' ' + loaderVersion : '（装最新）'}`;

  const lines = [
    `包类型：${KIND_LABEL[info.kind] || info.kind}`,
    `游戏版本：${gv}${info.gameVersion ? '' : '（你选的）'}${info.source && info.gameVersion ? `（来自 ${info.source}）` : ''}`,
    `加载器：${loaderText}`,
    info.files ? `包内文件：${info.files} 个` : '',
    '',
    '导入会依次做：装原版 → 装加载器 → 把包里的文件铺进实例目录。原版已经装过会跳过下载。',
  ].filter((x) => x !== '');

  const go = await modal({
    title: '导入这个整合包？',
    text: lines.join('\n'),
    input: { placeholder: '实例名称', value: info.name, maxlength: 40 },
    buttons: [{ label: '取消', value: null, cls: 'sm' }, { label: '导入', value: '__input__', cls: 'sm selected' }],
  });
  if (!go) return null;

  const instName = go || info.name;
  const taskId = 'modpack-' + Date.now().toString(36);
  const task = taskFloat(`导入 ${instName}`, taskId);
  busy = taskId;
  try {
    // taskId 必须带过去：浮窗的取消键和主进程 taskSignal 的 key 是同一个，
    // 不带的话取消发过去主进程找不到任务，取消变成空按。
    const inst = await W.importModpack({ file: picked.path, name: instName, taskId, ...override });
    task.update(1, '导入完成');
    await refresh('instances');
    state.config.selectedInstance = inst.id;
    navigate('versions');
    toast(`已导入「${inst.name}」：${inst.version} · ${inst.loader === 'vanilla' ? '原版' : inst.loader}，可以直接启动`);
    return inst;
  } catch (e) {
    if (isCancel(e)) { toast('已取消导入'); return null; }
    toast('导入失败：' + (e.message || e));
    return null;
  } finally {
    task.done();
    // 不管成功、失败还是取消，这把锁都得放掉，否则下一次导入会被
    // 「正在导入，等它装完或者先点取消」永远挡在门外。
    releaseImport(taskId);
  }
}
