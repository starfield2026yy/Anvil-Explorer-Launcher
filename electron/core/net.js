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

async function fetchText(urls, { timeout = 20000 } = {}) {
  const list = Array.isArray(urls) ? urls : [urls];
  let lastErr = null;
  for (const url of list) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('请求失败');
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
 * 下载到本地，失败自动换源；sha1 不匹配则重下。
 * @returns {Promise<boolean>} 是否真正下载（已存在且校验通过返回 false）
 */
async function download(urls, dest, { sha1 = null, size = null, minSize = 1, onProgress = null, timeout = 120000, signal: outer = null } = {}) {
  const list = Array.isArray(urls) ? urls : [urls];
  fs.mkdirSync(path.dirname(dest), { recursive: true });

  if (fs.existsSync(dest)) {
    if (sha1) {
      if ((await sha1File(dest)) === sha1) return false;
    } else {
      // 没有 sha1 时没法证明旧文件是好的：0 字节或明显偏小的一律当坏包重下，
      // 否则「点重试永远同一个错」
      const st = fs.statSync(dest);
      const min = Number(minSize) || 1;
      if (st.size >= min) return false;
      try { fs.unlinkSync(dest); } catch {}
    }
  }

  let lastErr = null;
  const tmp = `${dest}.part`;

  for (const url of list) {
    // 每个地址最多试两次：Windows 上并发建目录偶发 ENOENT，重建一次再来
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.mkdirSync(path.dirname(dest), { recursive: true });

        // 连接超时 + 空闲超时：只要还在收数据就不掐
        const ac = new AbortController();
        if (outer) {
          if (outer.aborted) throw new Error('已取消');
          outer.addEventListener('abort', () => ac.abort(), { once: true });
        }
        let idle = null;
        const bump = () => {
          clearTimeout(idle);
          idle = setTimeout(() => ac.abort(), Math.max(30000, timeout / 4));
          if (idle.unref) idle.unref();
        };
        const connectTimer = setTimeout(() => ac.abort(), 30000);
        bump();

        const res = await fetch(url, { signal: ac.signal });
        clearTimeout(connectTimer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // 服务端开了 gzip/br 时 content-length 是压缩后长度，不能拿来和落盘字节比
        const encoded = !!res.headers.get('content-encoding');
        const total = encoded ? (size || 0) : (Number(res.headers.get('content-length')) || size || 0);
        let loaded = 0;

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

        await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp));
        clearTimeout(idle);

        if (!encoded && total && loaded !== total) {
          throw new Error(`下载字节数不符（收到 ${loaded} / ${total}），文件不完整`);
        }

        if (sha1) {
          const got = await sha1File(tmp);
          if (got !== sha1) throw new Error(`SHA1 校验失败 ${path.basename(dest)}`);
        }
        fs.renameSync(tmp, dest);
        return true;
      } catch (e) {
        lastErr = e;
        try { fs.unlinkSync(tmp); } catch {}
        if (e && e.code === 'ENOENT' && attempt === 0) continue; // 目录问题，重试
        break;
      }
    }
  }
  throw lastErr || new Error('下载失败：' + dest);
}

/** 并发池，保持顺序无关的批量任务 */
async function pool(items, limit, fn) {
  const list = Array.from(items);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (idx < list.length) {
      const i = idx++;
      await fn(list[i], i);
    }
  });
  await Promise.all(workers);
}

module.exports = { BMCL, mirrors, fetchText, fetchJson, download, pool, sha1File };
