// 网络基础：多源回退、带校验的下载、并发池
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const BMCL = 'https://bmclapi2.bangbang93.com';

/** 为 Mojang 官方地址生成 [镜像, 官方] 候选列表 */
function mirrors(url) {
  const m = [];
  const pushMirror = (from, to) => {
    if (url.startsWith(from)) m.push(to + url.slice(from.length));
  };
  pushMirror('https://launchermeta.mojang.com', BMCL);
  pushMirror('https://piston-meta.mojang.com', BMCL);
  pushMirror('https://launcher.mojang.com', BMCL);
  pushMirror('https://libraries.minecraft.net', BMCL + '/maven');
  pushMirror('https://resources.download.minecraft.net', BMCL + '/assets');
  pushMirror('https://files.minecraftforge.net/maven', BMCL + '/maven');
  if (m.length) return [...new Set(m), url];
  return [url];
}

const short = (u) => String(u).replace(/^https?:\/\//, '').replace(/\?.*$/, '');

/** 把多个源的失败拼成一句人话：哪个地址、什么错，一眼能看出来 */
function aggError(errs) {
  const uniq = [...new Set(errs)];
  const e = new Error(uniq.slice(0, 4).join('；') + (uniq.length > 4 ? `；等 ${uniq.length} 个源` : ''));
  e.sources = uniq;
  return e;
}

async function fetchText(urls, { timeout = 20000 } = {}) {
  const list = Array.isArray(urls) ? urls : [urls];
  const errs = [];
  for (const url of list) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      // 报错必须带地址：只甩一个 "HTTP 404" 谁也修不了
      errs.push(`${short(url)} → ${e.message || e}`);
    }
  }
  throw aggError(errs.length ? errs : ['请求失败']);
}

async function fetchJson(urls, opts) {
  return JSON.parse(await fetchText(urls, opts));
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
}

/**
 * 确保目录真的存在。
 *
 * `mkdirSync(recursive)` 在 Windows 上偶发「返回成功但目录没建好」——
 * 尤其是一次性并发创建几十个新目录（assets/objects 有 256 个子目录）时，
 * 紧接着 createWriteStream 就抛 ENOENT open '....part'，用户看到的就是
 * 「resources.download.minecraft.net/... → ENOENT: no such file or directory」。
 * 所以逐级建、建完再 stat 验证；万一某个组件是同名的文件，删掉重建。
 */
function ensureDir(dir) {
  const abs = path.resolve(dir);
  const parts = abs.split(path.sep);
  let cur = /^[a-zA-Z]:$/.test(parts[0]) ? parts.shift() + path.sep : (parts[0] === '' ? path.sep : '');
  if (cur === '') cur = path.sep;
  for (const seg of parts) {
    if (!seg) continue;
    cur = cur.endsWith(path.sep) ? cur + seg : cur + path.sep + seg;
    let st = null;
    try { st = fs.statSync(cur); } catch {}
    if (st && !st.isDirectory()) {
      try { fs.unlinkSync(cur); } catch {}
      st = null;
    }
    if (!st) {
      try { fs.mkdirSync(cur); } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
  }
  if (!fs.statSync(abs).isDirectory()) throw new Error(`不是目录：${abs}`);
}

/** 文件系统层面的临时错误：值得原地重试 */
const FS_FLAKY = new Set(['ENOENT', 'EPERM', 'EACCES', 'EBUSY', 'EMFILE', 'ENFILE']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tmpSeq = 0;
function tmpNameFor(dest) {
  // 每次尝试用独立的 .part，避免上一次的残留/被占用的句柄干扰
  tmpSeq += 1;
  return `${dest}.${process.pid.toString(36)}${tmpSeq.toString(36)}.part`;
}

async function sha1Of(file) {
  return sha1File(file);
}

/**
 * 下载到本地，失败自动换源；sha1 不匹配则重下。
 * @returns {Promise<boolean>} 是否真正下载（已存在且校验通过返回 false）
 */
async function download(urls, dest, { sha1 = null, size = null, minSize = 1, onProgress = null, timeout = 120000, signal: outer = null, trustSize = false } = {}) {
  const list = rank(Array.isArray(urls) ? urls : [urls]);
  const dir = path.dirname(dest);
  ensureDir(dir);

  if (fs.existsSync(dest)) {
    if (sha1 && trustSize && size) {
      // 已经存在且字节数完全一致就认了：四千多个资源文件逐个算 sha1 要花一两分钟，
      // 而且每次进设置页/重装都会再算一遍。FCL 也是按大小判断的。
      const st = fs.statSync(dest);
      if (st.size === Number(size)) return false;
    }
    if (sha1) {
      if ((await sha1Of(dest)) === sha1) return false;
    } else {
      // 没有 sha1 时没法证明旧文件是好的：0 字节或明显偏小的一律当坏包重下，
      // 否则「点重试永远同一个错」
      const st = fs.statSync(dest);
      const min = Number(minSize) || 1;
      if (st.size >= min) return false;
      try { fs.unlinkSync(dest); } catch {}
    }
  }

  const errs = [];
  let lastErr = null;

  for (const url of list) {
    // 每个地址最多 3 次：前两次专门留给文件系统抖动（Windows + 杀软扫描新目录很常见）
    for (let attempt = 0; attempt < 3; attempt++) {
      const tmp = tmpNameFor(dest);
      let fd = null;
      try {
        ensureDir(dir);

        // 连接超时 + 空闲超时：只要还在收数据就不掐
        const ac = new AbortController();
        if (outer) {
          if (outer.aborted) throw new Error('已取消');
          outer.addEventListener('abort', () => ac.abort(), { once: true });
        }
        let idle = null;
        const bump = () => {
          clearTimeout(idle);
          idle = setTimeout(() => ac.abort(), Math.max(10000, Math.min(20000, timeout / 8)));
          if (idle.unref) idle.unref();
        };
        // 连接 8 秒足够：真要慢到 8 秒还没响应，换源比死等划算
        const connectTimer = setTimeout(() => ac.abort(), 6000);
        bump();

        const res = await fetch(url, { signal: ac.signal });
        clearTimeout(connectTimer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // 服务端开了 gzip/br 时 content-length 是压缩后长度，不能拿来和落盘字节比
        const encoded = !!res.headers.get('content-encoding');
        const total = encoded ? (size || 0) : (Number(res.headers.get('content-length')) || size || 0);
        let loaded = 0;

        // 先把文件句柄拿到手：open 失败能立刻看到真实原因，
        // 不用等流跑到一半才报一句 ENOENT
        fd = fs.openSync(tmp, 'w');

        // 注意：进度统计必须挂在管道里（Transform），不能对 body 再 .on('data')，
        // 否则同一个流被消费两次，落盘的文件会字节错乱（大文件尤其明显）
        const counter = new Transform({
          transform(chunk, _enc, cb) {
            loaded += chunk.length;
            bump();
            if (onProgress) onProgress(total ? loaded / total : 0, loaded, total);
            cb(null, chunk);
          },
        });

        const out = fs.createWriteStream(null, { fd });
        // 所有权交给流
        fd = null;
        await pipeline(Readable.fromWeb(res.body), counter, out);
        clearTimeout(idle);

        if (!encoded && total && loaded !== total) {
          throw new Error(`下载字节数不符（收到 ${loaded} / ${total}），文件不完整`);
        }

        if (sha1) {
          const got = await sha1Of(tmp);
          if (got !== sha1) throw new Error(`SHA1 校验失败 ${path.basename(dest)}`);
        }

        // 落盘替换：Windows 上目标被占用（杀软/同步盘刚好在扫）会 EBUSY/EPERM，等一下再来
        for (let i = 0; i < 6; i++) {
          try { fs.renameSync(tmp, dest); break; } catch (e) {
            if (i === 5) throw e;
            await sleep(80 * (i + 1));
          }
        }
        hostOk(url);
        return true;
      } catch (e) {
        if (fd != null) { try { fs.closeSync(fd); } catch {} }
        if (outer && outer.aborted) {
          try { fs.unlinkSync(tmp); } catch {}
          throw new Error('已取消');
        }
        lastErr = e;
        try { fs.unlinkSync(tmp); } catch {}
        // 「按字节数不符 / SHA1 失败」是内容问题，换个源更靠谱，不在同一个源上耗
        const flaky = FS_FLAKY.has(e && e.code);
        if (flaky && attempt < 2) {
          await sleep(120 * (attempt + 1));
          continue;
        }
        errs.push(`${short(url)} → ${e.message || e}`);
        hostFail(url);
        break;
      }
    }
  }
  const err = aggError(errs.length ? errs : [`${short(list[0] || dest)} → 下载失败`]);
  if (lastErr && lastErr.code) err.code = lastErr.code;
  throw err;
}

/**
 * 源健康度。
 *
 * 国内网络里 resources.download.minecraft.net 经常是"连得上但很慢"甚至直接黑洞，
 * 每下载一个文件都先在它身上等 8 秒超时，四千多个资源文件就是几十分钟——
 * 这正是「导入 20 分钟才 5%」的真正原因。
 * 所以记住每个 host 的健康状态：连续失败就拉黑一段时间，后续文件直接跳过它；
 * 恢复后再自动放回来。
 */
const hostStat = new Map(); // host -> { fails, until }
const BAD_COOLDOWN = 3 * 60 * 1000;

function hostOf(u) {
  try { return new URL(u).host; } catch { return String(u); }
}
function hostBad(u) {
  const h = hostStat.get(hostOf(u));
  return !!h && h.until > Date.now();
}
function hostFail(u) {
  const k = hostOf(u);
  const h = hostStat.get(k) || { fails: 0, until: 0 };
  h.fails += 1;
  if (h.fails >= 2) { h.until = Date.now() + BAD_COOLDOWN; h.fails = 0; }
  hostStat.set(k, h);
}
function hostOk(u) {
  const k = hostOf(u);
  hostStat.set(k, { fails: 0, until: 0 });
}
/** 已知可用的源排前面，拉黑的排最后（不删，万一它恢复了还能用） */
function rank(urls) {
  return urls
    .map((u, i) => ({ u, i, bad: hostBad(u) ? 1 : 0 }))
    .sort((a, b) => a.bad - b.bad || a.i - b.i)
    .map((x) => x.u);
}
/** 探一次源是否活着（5 秒内拿到任意响应就算活） */
async function probe(urls) {
  const list = Array.isArray(urls) ? urls : [urls];
  await Promise.all(list.map(async (u) => {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3500);
      const res = await fetch(u, { method: 'HEAD', signal: ac.signal });
      clearTimeout(t);
      if (res.ok || res.status === 302 || res.status === 403) hostOk(u);
      else hostFail(u);
    } catch { hostFail(u); }
  }));
}

/** 并发池，保持顺序无关的批量任务；传 signal 就能中途取消 */
async function pool(items, limit, fn, signal) {
  const list = Array.from(items);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (idx < list.length) {
      if (signal && signal.aborted) throw new Error('已取消');
      const i = idx++;
      await fn(list[i], i);
    }
  });
  await Promise.all(workers);
}

module.exports = { BMCL, mirrors, fetchText, fetchJson, download, pool, sha1File, probe, ensureDir };
