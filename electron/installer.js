// 安装 / 卸载向导的主进程部分。
//
// 设计要点：
//   · 不额外背一个 Electron 运行时——安装模式用的就是启动器自己（便携版 exe 会把自己解到 %TEMP%），
//     点「安装」时把解压出来的这份程序复制到目标目录，再写快捷方式和卸载项。
//   · 卸载要「卸干净」：安装目录、桌面/开始菜单快捷方式、卸载注册表项、临时解压残留、
//     崩溃报告目录全部列出来处理；唯一问一句的是玩家数据（存档/实例/皮肤库），默认保留。
//   · 数据放在 %APPDATA%\Anvil Explorer Launcher\data，不塞进安装目录——
//     否则「卸载」和「保住存档」两件事会打架，也才有「卸一半」的空间。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');

const APP_EXE = 'Anvil Explorer Launcher.exe';
const REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AnvilExplorerLauncher';
const MARK = 'install.json';

function exeDir() { return path.dirname(process.execPath); }
function isWin() { return process.platform === 'win32'; }

/** 装好之后 exe 旁边会有 install.json；用它区分「安装版」和「便携版」 */
function installedMark(dir = exeDir()) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, MARK), 'utf8')); } catch { return null; }
}

/** 标记的第二份副本：放在 %APPDATA% 里，跟安装目录不共命运。
 *  安装目录里的 install.json 被杀软/手滑删掉时，靠它仍然认得「我是安装版」，
 *  否则启动器会以为自己是便携版，转手把数据建回安装目录里，卸载就带走存档了。 */
function markHome() { return path.join(appDataHome(), 'installed.json'); }

function readMarkAt(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** 判定「当前这份程序是安装版吗」：先看 exe 旁边，再看 %APPDATA% 的副本（installDir 必须对得上） */
function installedInfo() {
  const local = installedMark();
  if (local) return local;
  const home = readMarkAt(markHome());
  if (home && home.installDir && path.resolve(home.installDir) === path.resolve(exeDir())) return home;
  return null;
}

function appDataHome() {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(base, 'Anvil Explorer Launcher');
}

function defaultTarget() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'Programs', 'Anvil Explorer Launcher');
}

function expandEnv(p) {
  return String(p).replace(/%([^%]+)%/g, (m, k) => (process.env[k] || m));
}

/** 系统真正的「桌面」/「开始菜单程序」目录。
 *  不能直接拼 %USERPROFILE%\Desktop：开了 OneDrive 备份的机器，桌面实际在
 *  %USERPROFILE%\OneDrive\Desktop，快捷方式会写到一个玩家根本看不到的旧目录里。 */
function shellFolder(name) {
  if (!isWin()) return '';
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', name], { windowsHide: true, encoding: 'utf8' });
    const m = out.match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m);
    if (m && m[1]) return expandEnv(m[1].trim());
  } catch {}
  return '';
}

function desktopPath() {
  const p = shellFolder('Desktop');
  if (p) return p;
  try { return path.join(os.homedir(), 'Desktop'); } catch { return ''; }
}
function startMenuPath() {
  const p = shellFolder('Programs');
  if (p) return p;
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(base, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
}

function freeBytes(dir) {
  // 目标是「还没建出来」的安装目录时，statfsSync 会直接抛，界面上就成了「还剩 —」
  let d = dir;
  for (let i = 0; i < 8 && d; i++) {
    try {
      const s = fs.statfsSync(d);
      return s.bavail * s.bsize;
    } catch {
      const up = path.dirname(d);
      if (!up || up === d) break;
      d = up;
    }
  }
  try { const s = fs.statfsSync(os.tmpdir()); return s.bavail * s.bsize; } catch { return null; }
}

function hasGameData(dir) {
  try { return exists(path.join(dir, 'minecraft')) || exists(path.join(dir, 'java')); } catch { return false; }
}

function dirSize(p) {
  let total = 0;
  const walk = (d) => {
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const f = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(f);
        else total += fs.statSync(f).size;
      } catch {}
    }
  };
  walk(p);
  return total;
}

function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} }

/* ---------------- 快捷方式 / 注册表 ---------------- */

function psQuote(s) { return `'${String(s).replace(/'/g, "''")}'`; }

function runPS(script) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => resolve({ ok: !err, err: err ? (stderr || err.message) : '' }));
  });
}

async function makeShortcut(lnk, targetExe) {
  if (!isWin() || !lnk) return false;
  const script = [
    '$s = (New-Object -ComObject WScript.Shell).CreateShortcut(' + psQuote(lnk) + ')',
    '$s.TargetPath = ' + psQuote(targetExe),
    '$s.WorkingDirectory = ' + psQuote(path.dirname(targetExe)),
    '$s.IconLocation = ' + psQuote(targetExe + ',0'),
    '$s.Description = ' + psQuote('Anvil Explorer Launcher'),
    '$s.Save()',
  ].join('; ');
  try { fs.mkdirSync(path.dirname(lnk), { recursive: true }); } catch {}
  const r = await runPS(script);
  return { ok: !!r.ok && exists(lnk), lnk, err: r.ok ? '' : r.err };
}

function removeShortcut(lnk) { if (isWin() && lnk) rmrf(lnk); }

async function writeRegistry(targetExe, version) {
  if (!isWin()) return;
  const sizeKb = Math.round(dirSize(path.dirname(targetExe)) / 1024);
  const add = (name, type, value) => new Promise((resolve) => {
    execFile('reg', ['add', REG_KEY, '/v', name, '/t', type, '/d', String(value), '/f'],
      { windowsHide: true }, () => resolve());
  });
  await add('DisplayName', 'REG_SZ', 'Anvil Explorer Launcher');
  await add('DisplayVersion', 'REG_SZ', version);
  await add('Publisher', 'REG_SZ', 'STARFIELD STUDIO');
  await add('DisplayIcon', 'REG_SZ', targetExe + ',0');
  await add('InstallLocation', 'REG_SZ', path.dirname(targetExe));
  await add('UninstallString', 'REG_SZ', `"${targetExe}" --uninstall`);
  await add('QuietUninstallString', 'REG_SZ', `"${targetExe}" --uninstall --quiet`);
  await add('EstimatedSize', 'REG_DWORD', sizeKb);
  await add('NoModify', 'REG_DWORD', 1);
  await add('NoRepair', 'REG_DWORD', 1);
}

function removeRegistry() {
  if (!isWin()) return;
  try { spawn('reg', ['delete', REG_KEY, '/f'], { windowsHide: true, detached: true, stdio: 'ignore' }).unref(); } catch {}
}

/* ---------------- 安装 ---------------- */

function copyList(src, target) {
  // 复制整份程序：排除数据目录、日志、以及目标自身（原地覆盖安装时要跳过）
  const skipDirs = new Set(['AnvilExplorerData', 'data', 'logs']);
  const entries = [];
  let list = [];
  try { list = fs.readdirSync(src, { withFileTypes: true }); } catch { return entries; }
  for (const e of list) {
    if (skipDirs.has(e.name)) continue;
    if (/\.log$/i.test(e.name)) continue;
    const from = path.join(src, e.name);
    const to = path.join(target, e.name);
    if (path.resolve(from) === path.resolve(target)) continue;
    entries.push({ from, to, name: e.name, dir: e.isDirectory() });
  }
  return entries;
}

/** 目录复制必须走 robocopy。
 *  Electron 运行时的 fs 被 asar 补丁包过：cpSync 遇到 resources\app.asar 会当目录去 opendir，
 *  抛 ENOTDIR / 卡在 2%；而且失败时已经建出空目录，重试再报 EEXIST。
 *  同一个 cpSync 用纯 node 跑是好的，只有打包后的 exe 会炸。
 *  robocopy 的退出码 0–8 都算成功（1=复制了、2=目标有额外文件、3=1+2…），大于 8 才是真失败。 */
function copyDir(from, to) {
  return new Promise((resolve, reject) => {
    execFile('robocopy', [from, to, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/R:2', '/W:1'], { windowsHide: true }, (err, stdout, stderr) => {
      if (!err) return resolve();
      const code = typeof err.code === 'number' ? err.code : null;
      if (code === null) return reject(new Error(`调用 robocopy 失败：${err.message}`));
      if (code > 8) return reject(new Error(String(stderr || stdout || `robocopy 退出码 ${code}`).trim().split(/\r?\n/).slice(-3).join(' ')));
      resolve();
    });
  });
}

async function install({ target, dataRoot: wantData, desktopShortcut = true, startMenuShortcut = true, language = 'zh-CN', version }, onProgress = () => {}) {
  const src = exeDir();
  const dst = target || defaultTarget();
  if (!isWin()) throw new Error('安装向导只能在 Windows 上运行');
  if (path.resolve(src) === path.resolve(dst)) throw new Error('目标目录就是当前程序所在目录，换一个位置');
  const free = freeBytes(path.dirname(dst)) ?? freeBytes(os.tmpdir());
  const need = dirSize(src) * 1.05;
  if (free != null && free < need) {
    throw new Error(`目标磁盘空间不够：还需要约 ${Math.ceil(need / 1048576)} MB，现在只剩 ${Math.floor(free / 1048576)} MB`);
  }

  fs.mkdirSync(dst, { recursive: true });
  const entries = copyList(src, dst);
  const totalUnits = entries.reduce((n, e) => n + (e.dir ? 3 : 1), 0) || 1;
  let done = 0;
  onProgress(0.02, '准备文件');
  for (const e of entries) {
    onProgress(0.02 + 0.8 * (done / totalUnits), `复制 ${e.name}`);
    try {
      if (e.dir) await copyDir(e.from, e.to);
      else fs.copyFileSync(e.from, e.to);
    } catch (err) {
      throw new Error(`复制 ${e.name} 失败：${err.message}`);
    }
    done += e.dir ? 3 : 1;
  }

  // 数据目录：默认 %APPDATA%，玩家可以在向导里另选（比如丢到 D 盘）。
  // 放在程序目录里面也能装，但卸载删程序目录时会一起没，界面上要提示。
  const defData = path.join(appDataHome(), 'data');
  let dataRoot = (wantData && String(wantData).trim()) || defData;
  // 相对路径一律按「相对 exe 当前目录」落下来，双击安装包时那个目录就是安装包所在的文件夹，
  // 会在玩家眼皮底下冒出一个空的 data。这里统一转绝对路径，落点不对就退回默认。
  try { dataRoot = path.resolve(dataRoot); } catch {}
  const inDir = (p, dir) => p === path.resolve(dir) || p.startsWith(path.resolve(dir) + path.sep);
  if (inDir(dataRoot, dst)) {
    throw new Error('数据目录不能放在安装目录里面，否则卸载时存档会被一起删掉；换一个位置');
  }
  let dataIgnored = false;
  if (inDir(dataRoot, src)) { dataRoot = defData; dataIgnored = true; }
  fs.mkdirSync(dataRoot, { recursive: true });
  const cfgFile = path.join(dataRoot, 'config.json');
  if (!exists(cfgFile)) {
    fs.writeFileSync(cfgFile, JSON.stringify({ language }, null, 2), 'utf8');
  } else {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {};
      if (language) cfg.language = language;
      fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2), 'utf8');
    } catch {}
  }

  // 早先版本在安装包所在目录里留下过空的 data（相对路径落下来的），顺手清掉
  try {
    const stray = path.join(src, 'data');
    if (exists(stray) && fs.readdirSync(stray).length === 0) fs.rmdirSync(stray);
  } catch {}

  // 装出来的程序一律叫 Anvil Explorer Launcher.exe。
  // 不能拿 process.execPath 的文件名凑合：安装包自己在文件系统里叫
  // AEL-<版本>-Setup.exe，照抄过去的话装好的那份 exe 名字里也带 Setup，
  // 下次启动会被自己的「文件名含 Setup = 进安装向导」判定抓走。
  let targetExe = path.join(dst, APP_EXE);
  const copiedExe = path.join(dst, path.basename(process.execPath));
  if (path.basename(copiedExe).toLowerCase() !== APP_EXE.toLowerCase()) {
    try {
      if (exists(copiedExe)) {
        if (exists(targetExe)) fs.rmSync(targetExe, { force: true });
        fs.renameSync(copiedExe, targetExe);
      }
    } catch { targetExe = copiedExe; }
  }
  const mark = { version, installDir: dst, dataRoot, installedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dst, MARK), JSON.stringify(mark, null, 2), 'utf8');
  try {
    fs.mkdirSync(appDataHome(), { recursive: true });
    fs.writeFileSync(markHome(), JSON.stringify(mark, null, 2), 'utf8');
  } catch {}

  // 便携版转安装版：便携版的数据就摊在 exe 旁边（AnvilExplorerData），直接带过来，
  // 不然玩家装完打开一看存档全没了。只复制不删源，万一中途出错原数据还在。
  let adopted = 0;
  const portableData = path.join(src, 'AnvilExplorerData');
  if (exists(portableData) && !hasGameData(dataRoot)) {
    const names = ['minecraft', 'skins', 'cache', 'java'];
    let k = 0;
    for (const name of names) {
      const from = path.join(portableData, name);
      if (!exists(from)) continue;
      onProgress(0.82 + 0.06 * (k / names.length), `接管旧存档：${name}`);
      try { fs.cpSync(from, path.join(dataRoot, name), { recursive: true, force: false, errorOnExist: false, dereference: true }); adopted++; } catch {}
      k++;
    }
    // config.json 里只有没有账号/设置才用旧的（新装的 config 可能已经带语言了）
    const oldCfg = path.join(portableData, 'config.json');
    if (exists(oldCfg)) {
      try {
        const old = JSON.parse(fs.readFileSync(oldCfg, 'utf8')) || {};
        const now = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {};
        if (!now.language && old.language) now.language = old.language;
        fs.writeFileSync(cfgFile, JSON.stringify({ ...old, ...now, language: now.language || old.language || 'zh-CN' }, null, 2), 'utf8');
      } catch {}
    }
  }

  onProgress(0.86, '创建快捷方式');
  const shortcuts = { desktop: null, startmenu: null };
  if (desktopShortcut) shortcuts.desktop = await makeShortcut(path.join(desktopPath(), 'Anvil Explorer Launcher.lnk'), targetExe);
  if (startMenuShortcut) shortcuts.startmenu = await makeShortcut(path.join(startMenuPath(), 'Anvil Explorer Launcher.lnk'), targetExe);

  onProgress(0.94, '写入卸载信息');
  await writeRegistry(targetExe, version);

  onProgress(1, '安装完成');
  return { target: dst, exe: targetExe, dataRoot, adopted, shortcuts, dataIgnored };
}

/* ---------------- 卸载 ---------------- */

function uninstallPlan(opts = {}) {
  const info = installedInfo();
  // 卸载是在 %TEMP% 里那份副本里跑的，exe 自己的目录已经不是安装目录了，
  // 所以允许从命令行把真正的安装目录 / 数据目录带进来。
  const dir = opts.installDir || (info ? info.installDir || exeDir() : exeDir());
  const dataRoot = opts.dataRoot || (info && info.dataRoot) || path.join(appDataHome(), 'data');
  const items = [
    { key: 'app', label: '程序本体（含内置 Java 运行时）', path: dir, size: dirSize(dir), must: true },
    { key: 'desktop', label: '桌面快捷方式', path: path.join(desktopPath(), 'Anvil Explorer Launcher.lnk'), size: 0, must: true, file: true },
    { key: 'startmenu', label: '开始菜单快捷方式', path: path.join(startMenuPath(), 'Anvil Explorer Launcher.lnk'), size: 0, must: true, file: true },
    { key: 'registry', label: '控制面板里的卸载项（注册表）', path: REG_KEY, size: 0, must: true, reg: true },
    { key: 'data', label: '玩家数据：存档 / 实例 / 皮肤库 / 配置', path: dataRoot, size: dirSize(dataRoot), must: false },
    { key: 'crash', label: '崩溃报告（Crashpad）', path: path.join(appDataHome(), 'Crashpad'), size: dirSize(path.join(appDataHome(), 'Crashpad')), must: true },
  ];
  return { dir, dataRoot, items: items.filter((it) => it.reg || exists(it.path) || it.size > 0) };
}

async function uninstall({ deleteData = false, installDir = null, dataRoot = null, selfPath = null }, onProgress = () => {}) {
  const plan = uninstallPlan({ installDir, dataRoot });
  const steps = plan.items.filter((it) => it.must || (it.key === 'data' && deleteData));
  let i = 0;
  for (const it of steps) {
    onProgress(0.05 + 0.75 * (i / Math.max(1, steps.length)), `清理 ${it.label}`);
    // 程序目录现在不删：里面这份 exe 正被我们自己占用，硬删只会删一半。
    // 交给进程退出后的清理批处理，一次删干净。
    if (it.key === 'app') { pendingCleanupDir = it.path; i++; continue; }
    if (it.reg) removeRegistry();
    else if (it.file) removeShortcut(it.path);
    else rmrf(it.path);
    i++;
  }
  onProgress(0.85, '收尾');
  // 早先版本把快捷方式写在我们自己拼的 %USERPROFILE%\Desktop 上，OneDrive 重定向的机器会留个看不见的残骸
  try {
    const legacy = [
      path.join(os.homedir(), 'Desktop', 'Anvil Explorer Launcher.lnk'),
      path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Anvil Explorer Launcher.lnk'),
    ];
    for (const f of legacy) if (exists(f)) rmrf(f);
  } catch {}
  try { fs.rmSync(markHome(), { force: true }); } catch {}
  // 程序目录不能在自己还在跑的时候删：记下来，等向导窗口关掉、进程退出后
  // 再由 spawnCleanup() 起一段隐藏批处理去删（见下）。
  if (isWin() && !pendingCleanupDir) pendingCleanupDir = dir;
  onProgress(1, '卸载完成');
  return { removed: steps.map((s) => s.key), keptData: !deleteData && exists(plan.dataRoot) };
}

/** 卸载时记下的「退出后再删」目录 */
let pendingCleanupDir = null;

/** 起一段隐藏的批处理：先按镜像名杀一遍残留实例（兜底），再死磕 rmdir，删干净即收工。
 *  必须在进程即将退出时调用——安装目录里的 exe 被自己占着，活着的时候删不掉。 */
function spawnCleanup(dirOverride = null) {
  const dir = dirOverride || pendingCleanupDir;
  pendingCleanupDir = null;
  if (!isWin() || !dir) return false;
  const stamp = Date.now();
  const bat = path.join(os.tmpdir(), `ael-uninstall-${stamp}.cmd`);
  const vbs = path.join(os.tmpdir(), `ael-uninstall-${stamp}.vbs`);
  const lines = [
    '@echo off',
    'setlocal',
    `taskkill /f /fi "IMAGENAME eq ${APP_EXE}" >nul 2>nul`,
    ':kill',
    'for /l %%i in (1,1,90) do (',
    `  rmdir /s /q "${dir}" 2>nul`,
    `  if not exist "${dir}" goto done`,
    '  ping -n 2 127.0.0.1 >nul',
    ')',
    ':done',
    `del /f /q "${vbs}" 2>nul`,
    'del /f /q "%~f0" 2>nul',
  ].join('\r\n');
  const vbsText = 'CreateObject("WScript.Shell").Run "cmd /c ""' + bat + '""", 0, False\r\n';
  try {
    fs.writeFileSync(bat, lines, 'utf8');
    fs.writeFileSync(vbs, vbsText, 'utf8');
    spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return true;
  } catch {
    try { spawn('cmd.exe', ['/c', bat], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return true; } catch { return false; }
  }
}

/** 玩家在设置里迁移了数据目录：把两份标记里的 dataRoot 一起改掉，卸载才不会认错地方 */
function setDataRoot(dir) {
  try {
    const info = installedInfo();
    if (!info) return false;
    const next = { ...info, dataRoot: dir };
    const a = path.join(info.installDir || exeDir(), MARK);
    const b = markHome();
    for (const f of [a, b]) { try { fs.writeFileSync(f, JSON.stringify(next, null, 2), 'utf8'); } catch {} }
    return true;
  } catch { return false; }
}

module.exports = {
  APP_EXE, MARK, setDataRoot, spawnCleanup, freeBytes, exeDir, installedMark, installedInfo, markHome, appDataHome, defaultTarget, desktopPath, startMenuPath,
  install, uninstall, uninstallPlan, dirSize, defaultInstallDir: defaultTarget,
};
