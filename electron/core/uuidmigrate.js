// 老账号 UUID 迁移：修好 offlineUuid 之后，旧账号库里存的还是错误值
const fs = require('fs');
const path = require('path');

/**
 * 离线 UUID 完全由名字决定，所以可以就地重算：
 * 换了算法之后，库里那个旧值不会自己变，存档照样对不上。
 * 顺手把旧 UUID 名下的 playerdata / stats / advancements 改名过去，
 * 升级后第一次进存档，背包和成就还在。
 * @returns {number} 改名了多少个文件
 */
function run({ accounts, saveAccounts, offlineUuid, gameDir }) {
  const list = accounts();
  const jobs = [];
  let changed = 0;
  for (const a of list) {
    if (a.type === 'microsoft' || !a.name) continue;
    const want = offlineUuid(a.name);
    if (a.uuid === want) continue;
    jobs.push({ from: String(a.uuid || '').toLowerCase(), to: want });
    a.uuid = want;
    delete a._locked;
    changed++;
  }
  if (!changed) return 0;
  saveAccounts(list);

  const root = gameDir();
  const roots = new Set([root]);
  try {
    for (const name of fs.readdirSync(path.join(root, 'versions'))) {
      const d = path.join(root, 'versions', name);
      try { if (fs.statSync(d).isDirectory()) roots.add(d); } catch {}
    }
  } catch {}

  let moved = 0;
  for (const r of roots) {
    const saves = path.join(r, 'saves');
    let worlds = [];
    try { worlds = fs.readdirSync(saves); } catch { continue; }
    for (const w of worlds) {
      const wd = path.join(saves, w);
      for (const sub of ['playerdata', 'stats', 'advancements']) {
        for (const j of jobs) {
          if (!j.from) continue;
          for (const ext of ['.dat', '.dat_old', '.json']) {
            const src = path.join(wd, sub, j.from + ext);
            const dst = path.join(wd, sub, j.to + ext);
            try {
              if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
              fs.renameSync(src, dst);
              moved++;
            } catch {}
          }
        }
      }
    }
  }
  return moved;
}

module.exports = { run };
