// 联机自检：把"到底是启动器的问题还是内核/系统的问题"拆成三件可验证的事实
// 1) 内核有没有真的起来、版本是多少（启动器只管这一步）
// 2) EasyTier 的虚拟网卡在不在（10.144.144.1 是它默认的网段；WinTun 驱动/权限问题时这里就空）
// 3) 三个公共节点 TCP 通不通（全不通 = 组网没入口，房间有码但网上不会有这个节点）
// 另外把内核自己的日志尾巴抓出来，里面有 peer / scaffolding 的真实记录
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { execFile } = require('child_process');

const NODES = [
  { name: 'public.easytier.top', host: 'public.easytier.top', port: 11010 },
  { name: 'public2.easytier.cn', host: 'public2.easytier.cn', port: 54321 },
  { name: 'etnode.zkitefly.eu.org', host: 'etnode.zkitefly.eu.org', port: 443 },
];

/** 跑个命令拿 stdout（失败就当空） */
function run(cmd, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: `${stdout || ''}${stderr || ''}` });
    });
  });
}

/** TCP 能不能连上（6 秒） */
function tcp(host, port, timeout = 6000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const s = net.connect({ host, port });
    let done = false;
    const finish = (ok, note) => {
      if (done) return;
      done = true;
      try { s.destroy(); } catch {}
      resolve({ host, port, ok, ms: Date.now() - t0, note });
    };
    s.setTimeout(timeout);
    s.once('connect', () => finish(true));
    s.once('timeout', () => finish(false, '超时'));
    s.once('error', (e) => finish(false, e.code || e.message));
  });
}

/**
 * 组网模式。
 * 以前这里只认「本机有没有 10.144.144.x」，没有就判失败——这是错的：
 * 陶瓦内核启动 easytier-core 时带的是 --no-tun，压根不建虚拟网卡，
 * Minecraft 的局域网流量走的是 EasyTier 的端口转发。所以「没有 10.144.144.x」是正常状态，
 * 报红只会让人以为联机坏了。现在改成：认得出是无 TUN 模式就说明白，
 * 只有日志里真的出现 tun / wintun 创建失败，才算问题。
 */
async function checkNetwork(logText = '') {
  const plat = process.platform;
  let text = '';
  if (plat === 'win32') text = (await run('ipconfig', ['/all'])).out;
  else if (plat === 'darwin') text = (await run('ifconfig', [])).out;
  else text = (await run('ip', ['addr'])).out;

  const hit = /10\.144\.144\.\d+/.exec(text);
  const named = /(wintun|easytier|terracotta)/i.test(text);
  const ips = [...new Set((text.match(/\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g) || [])
    .filter((ip) => !ip.startsWith('10.144.144.')))].slice(0, 3);

  // 日志里出现真正的网卡错误才算坏：失败/权限/tun 创建不了
  const tunErr = /(failed|error|denied|permission|cannot|无法)[^\n]{0,60}(tun|wintun|adapter|网卡)/i.test(logText)
    || /(wintun|tun)[^\n]{0,40}(not found|missing|failed|denied)/i.test(logText);

  if (hit) {
    return { mode: 'tun', ok: true, ip: hit[0], ips, named, tunError: false,
      detail: `虚拟网卡已就绪（${hit[0]}），走 TUN 直连` };
  }
  if (tunErr) {
    return { mode: 'error', ok: false, ip: '', ips, named, tunError: true,
      detail: `内核尝试创建虚拟网卡但失败了：日志里有 tun / wintun 相关错误（多半是 WinTun 驱动缺失或被安全软件拦住）` };
  }
  return { mode: 'notun', ok: null, ip: '', ips, named, tunError: false,
    detail: `无 TUN 模式（陶瓦默认用 --no-tun 启动，不建 10.144.144.x 虚拟网卡，Minecraft 的局域网流量走端口转发）。本机地址：${ips.length ? ips.join(' / ') : '没读到'}` };
}

/** 内核日志：默认落在 工作目录/terracotta/<时间戳>/application.log */
function findLogs(userData) {
  const roots = [
    path.join(userData, 'terracotta', 'bin', 'terracotta'),
    path.join(userData, 'terracotta', 'terracotta'),
    path.join(os.tmpdir(), 'terracotta'),
    path.join(os.homedir(), 'terracotta'),
  ];
  const found = [];
  for (const root of roots) {
    let list = [];
    try { list = fs.readdirSync(root); } catch { continue; }
    for (const name of list) {
      const p = path.join(root, name, 'application.log');
      try {
        if (fs.statSync(p).isFile()) found.push(p);
      } catch {}
    }
  }
  found.sort((a, b) => {
    try { return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; } catch { return 0; }
  });
  return found[0] || '';
}

function tail(file, lines = 60) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.split(/\r?\n/).slice(-lines).join('\n');
  } catch { return ''; }
}

/**
 * 完整自检。返回结构化结论，界面直接展示，不用用户去开 cmd。
 * @param {object} o {userData, port, kernel, meta}
 */
async function diag(o = {}) {
  const nodes = await Promise.all(NODES.map((n) => tcp(n.host, n.port)));
  const logFile0 = findLogs(o.userData || '');
  const logText0 = logFile0 ? tail(logFile0) : '';
  const adapter = await checkNetwork(logText0);
  const logFile = logFile0;
  const logText = logText0;

  const peerHit = /peer|EasyTier|scaffolding/i.test(logText);
  const noPeer = !/connected peer|peer_conn|Connected to peer/i.test(logText);

  const aliveNodes = nodes.filter((n) => n.ok).length;

  // 结论：只说能被上面这些事实支撑的话
  const verdict = [];
  let verdictOk = true;
  if (!aliveNodes) {
    verdictOk = false;
    verdict.push('三个公共节点全不通：房间能开、码能出，但你的节点进不了组网，别人永远看不到你。先换个网络（手机热点）或挂代理再试。');
  } else if (!o.port) {
    verdictOk = false;
    verdict.push('内核没起来（端口为空），先点「重试」。');
  } else if (adapter.tunError) {
    verdictOk = false;
    verdict.push('公共节点能连，但内核创建虚拟网卡失败：房客连不到你的局域网端口。装一下 WinTun（或在安全软件里放行），也可以改用无 TUN 模式。');
  } else {
    verdict.push(`内核 ${o.meta && o.meta.version ? o.meta.version : ''} 在跑，公共节点可达；组网方式是${adapter.mode === 'tun' ? ' TUN 直连' : '端口转发（无 TUN，属于正常）'}。房客看不到房主时，把下面日志最后几十行发出来。`);
  }

  return {
    at: Date.now(),
    port: o.port || 0,
    kernel: o.kernel || '',
    meta: o.meta || null,
    nodes,
    adapter,
    verdictOk,
    logFile,
    logTail: logText,
    verdict,
  };
}

module.exports = { diag, NODES };
