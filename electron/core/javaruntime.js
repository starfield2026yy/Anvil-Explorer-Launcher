// Java 运行时清单：内置包 / 启动器已解压的 / 系统探测到的 / 用户手动导入的
// 全给前端一份统一结构，选择面板照着渲染就行
const fs = require('fs');
const path = require('path');
const javaauto = require('./javaauto');
const javaUtil = require('./java');

/** 内置压缩包里当前平台能用的那几个（扫 vendor/java/jre-*.zip） */
function bundledList() {
  const p = javaauto.platform();
  const os = process.platform === 'win32' ? 'win' : p.os;
  const out = [];
  for (const dir of javaauto.vendorDirs()) {
    const jdir = path.join(dir, 'java');
    let names = [];
    try { names = fs.readdirSync(jdir); } catch { continue; }
    for (const name of names) {
      const m = name.match(/^jre-(\d+)-([a-z0-9]+)-([a-z0-9_]+)\.zip$/i);
      if (!m) continue;
      if (m[2] !== os || m[3] !== p.arch) continue;
      const major = Number(m[1]);
      if (out.some((x) => x.major === major)) continue;
      out.push({ major, archive: path.join(jdir, name) });
    }
  }
  return out.sort((a, b) => a.major - b.major);
}

/** 启动器自己目录里已经解压好的 jre-X */
function launcherInstalled(userRoot) {
  const root = javaauto.jreRoot(userRoot);
  const out = [];
  try {
    for (const name of fs.readdirSync(root)) {
      const m = name.match(/^jre-(\d+)/);
      if (!m) continue;
      const bin = javaauto.binOf(path.join(root, name));
      if (!bin) continue;
      out.push({ major: Number(m[1]), path: bin, dir: path.join(root, name) });
    }
  } catch {}
  return out;
}

async function listAll({ userRoot, imported = [] }) {
  const bundled = bundledList().map((b) => {
    const inst = launcherInstalled(userRoot).find((i) => i.major === b.major);
    return { major: b.major, archive: b.archive, ready: !!inst, path: inst ? inst.path : '' };
  });
  // 内置但已经被删掉包的情况仍保留「已安装」条目
  for (const i of launcherInstalled(userRoot)) {
    if (!bundled.some((b) => b.major === i.major)) bundled.push({ major: i.major, archive: '', ready: true, path: i.path, offlineOnly: true });
  }
  const system = (await javaUtil.detect()).map((j) => ({ major: j.major, path: j.path, version: j.version, vendor: j.vendor }));
  const imp = (imported || []).map((j) => ({ major: j.major, path: j.path, version: j.version, vendor: j.vendor, name: j.name }));
  return { bundled, system, imported: imp };
}

module.exports = { listAll, bundledList, launcherInstalled };
