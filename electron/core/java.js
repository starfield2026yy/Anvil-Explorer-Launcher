// Java 运行时探测
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

function probe(exe) {
  return new Promise((resolve) => {
    let out = '';
    let p;
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      resolve(val);
    };
    try {
      // spawn 在路径不存在 / 无执行权限时会同步抛出（ENOENT/EACCES），必须接住，
      // 否则整个 Promise 连同 detect() 一起挂掉，最终导致前端白屏
      p = spawn(exe, ['-version'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      return finish(null);
    }
    if (!p || !p.stderr || !p.stdout) return finish(null);

    // 兜底：坏掉的 JDK 可能永远不退出
    const timer = setTimeout(() => {
      try { p.kill(); } catch {}
      finish(null);
    }, 5000);
    if (timer.unref) timer.unref();

    p.stderr.on('data', (d) => (out += d.toString()));
    p.stdout.on('data', (d) => (out += d.toString()));
    p.on('error', () => { clearTimeout(timer); finish(null); });
    p.on('close', () => {
      clearTimeout(timer);
      const m = out.match(/version "([^"]+)"/);
      if (!m) return finish(null);
      const raw = m[1];
      const major = raw.startsWith('1.') ? raw.split('.')[1] : raw.split('.')[0];
      finish({
        path: exe,
        version: raw,
        major: Number(major),
        arch: /64-Bit/.test(out) ? 'x64' : /32-Bit/.test(out) ? 'x86' : 'unknown',
        vendor: (out.match(/^(.*?) version/s) || [, ''])[1].trim(),
      });
    });
  });
}

// 启动器自己的运行时目录（<userRoot>/java/jre-*）由主进程注入，避免这里硬编码路径
let rootProvider = null;
function setRuntimeRoots(fn) { rootProvider = fn; }

function candidates() {
  const list = [];
  const add = (p) => { if (p && !list.includes(p)) list.push(p); };
  const javaName = process.platform === 'win32' ? 'java.exe' : 'java';

  // 先扫启动器自己的：自动安装 / 内置解压出来的 jre-X 都在这里，
  // 不扫的话「内置 Java」等于没装，永远落到系统那份旧的
  const roots = [];
  try { for (const r of (rootProvider && rootProvider()) || []) if (r) roots.push(r); } catch {}
  if (process.resourcesPath) roots.push(path.join(process.resourcesPath, 'vendor', 'java'));
  roots.push(path.join(__dirname, '..', '..', 'vendor', 'java'));

  for (const root of roots) {
    try {
      for (const name of fs.readdirSync(root)) {
        if (!/^jre-|^jdk-/i.test(name)) continue;
        add(path.join(root, name, 'bin', javaName));
      }
    } catch {}
  }

  if (process.env.JAVA_HOME) add(path.join(process.env.JAVA_HOME, 'bin', javaName));
  add(javaName);

  const globDir = (dir, pattern) => {
    try {
      for (const name of fs.readdirSync(dir)) {
        if (pattern.test(name)) add(path.join(dir, name, 'bin', javaName));
      }
    } catch {}
  };

  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    for (const base of [pf, pf86]) {
      for (const vendor of ['Java', 'Eclipse Adoptium', 'Eclipse Foundation', 'Zulu', 'Microsoft', 'BellSoft', 'Amazon Corretto', 'Semeru']) {
        globDir(path.join(base, vendor), /jdk|jre|java/i);
      }
    }
    try {
      for (const root of [pf, pf86]) {
        for (const name of fs.readdirSync(root)) {
          if (/^jdk|^jre/i.test(name)) add(path.join(root, name, 'bin', javaName));
        }
      }
    } catch {}
  } else if (process.platform === 'darwin') {
    globDir('/Library/Java/JavaVirtualMachines', /.*/);
    try {
      for (const name of fs.readdirSync('/Library/Java/JavaVirtualMachines')) {
        add(`/Library/Java/JavaVirtualMachines/${name}/Contents/Home/bin/java`);
      }
    } catch {}
  } else {
    globDir('/usr/lib/jvm', /.*/);
    add('/usr/bin/java');
  }
  return list;
}

async function detect(extra = []) {
  let all = [];
  try {
    all = [...extra, ...candidates()].filter((p) => typeof p === 'string' && p);
  } catch {
    all = (extra || []).filter((p) => typeof p === 'string' && p);
  }

  const seen = new Map();
  // 串行探测，单个 Java 坏掉不能影响其余候选
  for (const exe of all) {
    try {
      const r = await probe(exe);
      if (!r) continue;
      // 同一个 java 会从 JAVA_HOME、PATH、Program Files、启动器目录等多个候选里反复出现，
      // 用 realpath 归一化后再去重，否则设置页会列出 5 行一模一样的“本机 Java 11”
      let real = r.path;
      // 裸命令名（PATH 里的 java）先自己查一遍 PATH，否则它和 /usr/bin/java 会被当成两个
      if (!String(real).includes(path.sep) && !String(real).includes('/')) {
        for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
          const cand = path.join(dir, String(real));
          try { if (fs.existsSync(cand)) { real = cand; break; } } catch {}
        }
      }
      try { real = fs.realpathSync(real); } catch {}
      r.path = real;
      const key = String(real).toLowerCase();
      if (!seen.has(key)) {
        // 标记来源，设置页能看出是启动器自己装的还是系统里的
        r.source = /[\\/]java[\\/]jre-\d+[\\/]/i.test(r.path) ? 'launcher' : 'system';
        seen.set(key, r);
      }
    } catch {
      // 忽略这一个候选，继续往下试
    }
  }
  return [...seen.values()].sort((a, b) => b.major - a.major);
}

module.exports = { detect, probe, setRuntimeRoots };
