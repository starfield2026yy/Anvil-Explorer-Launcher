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

/** 本机网卡里有没有 10.144.144.x（EasyTier 的默认网段） */
async function checkAdapter() {
  const plat = process.platform;
  let text = '';
  if (plat === 'win32') {
    const r = await run('ipconfig', ['/all']);
    text = r.out;
  } else if (plat === 'darwin') {
    text = (await run('ifconfig', [])).out;
  } else {
    text = (await run('ip', ['addr'])).out;
  }
  const hit = /10\.144\.144\.\d+/g.exec(text);
  // 顺便看有没有 wintun / easytier 命名的接口
  const named = /(wintun|easytier|terracotta)/i.test(text);
  return {
    ok: !!hit,
    ip: hit ? hit[0] : '',
    named,
    detail: hit
      ? `找到 EasyTier 虚拟网卡地址 ${hit[0]}`
      : named
        ? '有 easytier/wintun 相关接口但没有 10.144.144.x 地址（可能是刚启动还没配好，或驱动装上了但没启用）'
        : '没找到 10.144.144.x：虚拟网卡没建起来（WinTun 驱动或权限问题）',
  };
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
  const adapter = await checkAdapter();
  const logFile = findLogs(o.userData || '');
  const logText = logFile ? tail(logFile) : '';

  const peerHit = /peer|EasyTier|scaffolding/i.test(logText);
  const noPeer = !/connected peer|peer_conn|Connected to peer/i.test(logText);

  const aliveNodes = nodes.filter((n) => n.ok).length;

  // 结论：只说能被上面这些事实支撑的话
  const verdict = [];
  if (!aliveNodes) {
    verdict.push('三个公共节点全不通：房间能开、码能出，但你的节点进不了组网，别人永远看不到你。先换个网络（手机热点）或挂代理再试。');
  } else if (!adapter.ok) {
    verdict.push('公共节点能连，但本机没有 10.144.144.x 的虚拟网卡：EasyTier 没把隧道建起来，房客连不到你的 LAN 端口。多半是 WinTun 驱动没装好或被安全软件拦住。');
  } else if (!o.port) {
    verdict.push('内核没起来（端口为空），先点「重试」。');
  } else {
    verdict.push(`内核 ${o.meta && o.meta.version ? o.meta.version : ''} 在跑，虚拟网卡与节点都正常；如果房客仍看不到房主，把下面日志的最后几十行发出来。`);
  }

  return {
    at: Date.now(),
    port: o.port || 0,
    kernel: o.kernel || '',
    meta: o.meta || null,
    nodes,
    adapter,
    logFile,
    logTail: logText,
    verdict,
  };
}

module.exports = { diag, NODES };
