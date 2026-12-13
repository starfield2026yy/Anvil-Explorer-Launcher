// 判断某个图片路径是不是「启动器自带的」资源
const path = require('path');

/**
 * 是不是启动器自带资源（内置 steve / alex 皮肤）。
 * 注意不能用「路径里包含 assets/skins/」这种包含匹配：
 * 失效的外部路径 /tmp/ael_src/assets/skins/steve.png 也包含这段，
 * 一旦被判成内置，界面就不再提示「皮肤文件缺失」，皮肤静默变回默认。
 * 只认两种：渲染层用的 /assets/... 相对路径，或者文件确实在启动器 assets 目录里。
 */
function isBundled(src, assetsRoot) {
  const t = String(src || '');
  if (!t) return true;
  if (/^\/assets\//.test(t)) return true;
  try {
    const f = path.resolve(t).toLowerCase();
    const root = path.resolve(assetsRoot).toLowerCase();
    return f === root || f.startsWith(root + path.sep);
  } catch {
    return false;
  }
}

module.exports = { isBundled };
