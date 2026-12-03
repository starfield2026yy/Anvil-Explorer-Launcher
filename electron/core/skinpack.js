// 本地皮肤兜底：把自定义皮肤打成一个资源包，替换默认 Steve/Alex 纹理。
// 皮肤注入（authlib-injector）在某些很新的版本上没生效时，玩家自己看到的至少还是自己的皮肤。
//
// 这里的原则：写不进去就报错，绝不吞异常。上一版"日志说写成功、目录里没有"就是 catch 静默造成的。
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const PACK = 'AEL-Skin.zip';

const TARGETS = [
  // 1.19.3+ 的分路径
  'assets/minecraft/textures/entity/player/wide/steve.png',
  'assets/minecraft/textures/entity/player/wide/alex.png',
  'assets/minecraft/textures/entity/player/slim/alex.png',
  'assets/minecraft/textures/entity/player/slim/steve.png',
  'assets/minecraft/textures/entity/player/wide/ari.png',
  'assets/minecraft/textures/entity/player/slim/ari.png',
  // 1.19.3 之前的路径（老版本/某些整合包仍会读）
  'assets/minecraft/textures/entity/steve.png',
  'assets/minecraft/textures/entity/alex.png',
];

function meta() {
  // 26.x 的包格式又变了，干脆把区间开到最大，让游戏自己挑
  return JSON.stringify({
    pack: {
      description: 'AEL 本地皮肤',
      pack_format: 15,
      supported_formats: { min_inclusive: 1, max_inclusive: 999 },
    },
  });
}

/** 生成资源包（每次启动覆盖写，保证跟当前皮肤一致），返回实际落盘信息 */
function build(gameDir, png) {
  if (!gameDir) throw new Error('游戏目录是空的');
  if (!png || !png.length) throw new Error('皮肤图片读不到内容');
  const dir = path.join(gameDir, 'resourcepacks');
  fs.mkdirSync(dir, { recursive: true });
  const zip = new AdmZip();
  zip.addFile('pack.mcmeta', Buffer.from(meta(), 'utf8'));
  for (const p of TARGETS) zip.addFile(p, png);
  const file = path.join(dir, PACK);
  zip.writeZip(file);
  if (!fs.existsSync(file)) throw new Error('zip 写完但文件不存在：' + file);
  const size = fs.statSync(file).size;
  if (size < png.length) throw new Error(`zip 只有 ${size} 字节，比皮肤还小，写坏了`);
  return { path: file, size, entries: TARGETS.length + 1 };
}

/** 把资源包加进 options.txt 的已启用列表（保留原有内容） */
function enable(gameDir) {
  const file = path.join(gameDir, 'options.txt');
  const want = `file/${PACK}`;
  let lines = null;
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { lines = null; }
  const existedBefore = lines !== null;
  if (!existedBefore) lines = [];

  let found = false;
  lines = lines.map((line) => {
    if (!line.startsWith('resourcePacks:')) return line;
    found = true;
    let list = [];
    try { list = JSON.parse(line.slice('resourcePacks:'.length)); } catch {}
    if (!Array.isArray(list)) list = [];
    if (!list.includes(want)) list.push(want);
    return 'resourcePacks:' + JSON.stringify(list);
  });
  if (!found) lines.push('resourcePacks:' + JSON.stringify(['vanilla', want]));

  fs.writeFileSync(file, lines.join('\n'), 'utf8');
  const back = fs.readFileSync(file, 'utf8');
  const ok = back.split(/\r?\n/).some((l) => l.startsWith('resourcePacks:') && l.includes(want));
  if (!ok) throw new Error('options.txt 写进去了，但读回来没有 ' + want);
  return { path: file, created: !existedBefore };
}

function ensure(gameDir, png) {
  const r = build(gameDir, png);
  const e = enable(gameDir);
  return { ...r, options: e.path, optionsCreated: e.created };
}

module.exports = { ensure, build, enable, PACK, TARGETS };
