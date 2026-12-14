// 版本信息：对外用三段式语义化版本（1.0.0），对内保留构建号（第几轮交付）
const fs = require('fs');
const path = require('path');

/**
 * @param {string} root 程序根目录（有 package.json 和 CHANGELOG.md 的那层）
 * @returns {{version: string, build: number, label: string}}
 */
function read(root = path.join(__dirname, '..', '..')) {
  let version = '0.0.0';
  try {
    version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || version;
  } catch {}

  // 构建号 = CHANGELOG 里最大的 vN。打包后 CHANGELOG.md 随程序一起带，
  // 所以不需要额外维护一份常量
  let build = 0;
  try {
    const md = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
    for (const m of md.matchAll(/^##\s+v(\d+)/gm)) build = Math.max(build, Number(m[1]));
  } catch {}

  return { version, build, label: build ? `${version}（构建 ${build}）` : version };
}

module.exports = { read };
