// 离线皮肤：本地 Yggdrasil 服务 + authlib-injector 注入
//
// 实现参照的是 authlib-injector 的协议本身（以及 FCL 那套可用的组合方式）：
//  - metadata：signaturePublickey / skinDomains / meta
//  - sessionserver：profile（带签名 textures）、hasJoined、join
//  - api.minecraftservices.com 会被注入器重定向到 /minecraftservices/*，
//    新版客户端会来这里要 profile / skins / 证书，缺一个就可能回落到默认皮肤
//  - 纹理走 /textures/<sha256>，带 Etag 与长缓存
// 服务只监听 127.0.0.1，游戏进程退出后由调用方 close。
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const net = require('./net');

function b64(s) { return Buffer.from(s).toString('base64'); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function noDash(u) { return String(u || '').replace(/-/g, '').toLowerCase(); }

function startYggdrasil({ uuid, username, skin, cape, variant = 'classic', onLog = () => {} }) {
  // authlib-injector 用这个公钥替换客户端内置的 Mojang 公钥，用来验 textures 的签名
  const keyPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubPem = keyPair.publicKey.export({ type: 'spki', format: 'pem' });
  const pid = noDash(uuid);

  const blobs = new Map();
  const textures = {};
  if (skin) {
    const hash = sha256(skin);
    blobs.set(hash, { buf: skin, type: 'image/png' });
    textures.SKIN = { hash, url: `/textures/${hash}`, model: variant === 'slim' ? 'slim' : null };
    onLog(`皮肤纹理已就绪：${hash.slice(0, 8)}…（${skin.length} 字节，模型 ${variant}）`);
  }
  if (cape) {
    const hash = sha256(cape);
    blobs.set(hash, { buf: cape, type: 'image/png' });
    textures.CAPE = { hash, url: `/textures/${hash}`, model: null };
  }

  const metadata = {
    signaturePublickey: String(pubPem),
    skinDomains: ['127.0.0.1', 'localhost'],
    meta: { serverName: 'AEL', implementationName: 'AEL', implementationVersion: '0.1.0', 'feature.non_email_login': true },
  };

  let profileHits = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${server.address().port}`);
    onLog(`${req.method} ${url.pathname}${req.method !== 'GET' ? '' : ''}`);
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(obj == null ? '' : JSON.stringify(obj));
    };
    const empty = (code = 204) => { res.writeHead(code, { 'Access-Control-Allow-Origin': '*' }); res.end(); };

    // ---------- 元数据 / 状态 ----------
    if (url.pathname === '/' && req.method === 'GET') return send(200, metadata);
    if (url.pathname === '/status') return send(200, { 'user.count': 1, 'token.count': 0, 'pendingAuthentication.count': 0 });

    // ---------- authserver ----------
    if (url.pathname === '/authserver/authenticate' || url.pathname === '/authserver/refresh') {
      return send(200, {
        accessToken: '0',
        clientToken: 'ael',
        availableProfiles: [{ id: pid, name: username, properties: buildProps() }],
        selectedProfile: { id: pid, name: username, properties: buildProps() },
      });
    }
    if (url.pathname === '/authserver/validate' || url.pathname === '/authserver/invalidate' || url.pathname === '/authserver/signout') {
      return empty(204);
    }

    // ---------- api.profiles ----------
    if (url.pathname === '/api/profiles/minecraft') return send(200, [{ id: pid, name: username }]);

    // ---------- sessionserver ----------
    if (url.pathname === '/sessionserver/session/minecraft/hasJoined') {
      const name = url.searchParams.get('username') || url.searchParams.get('name');
      if (!name) return empty(204);
      if (name.toLowerCase() !== username.toLowerCase()) return empty(204);
      profileHits++;
      return send(200, { id: pid, name: username, properties: buildProps() });
    }
    if (url.pathname === '/sessionserver/session/minecraft/join') return empty(204);

    // profile：不挑 id 的写法（32 位 / 带连字符 / 大小写都认），只有一个角色
    if (url.pathname.startsWith('/sessionserver/session/minecraft/profile/')) {
      profileHits++;
      return send(200, { id: pid, name: username, properties: buildProps() });
    }

    // ---------- minecraftservices（新版客户端被重定向到这里） ----------
    if (url.pathname === '/minecraftservices/minecraft/profile' || url.pathname === '/minecraftservices/minecraft/profile/') {
      return send(200, profileBody());
    }
    if (url.pathname === '/minecraftservices/minecraft/profile/skins') {
      return send(200, profileBody().skins);
    }
    if (url.pathname === '/minecraftservices/minecraft/profile/capes') {
      return send(200, profileBody().capes);
    }
    if (url.pathname === '/minecraftservices/player/attributes') {
      return send(200, {
        privileges: {
          onlineChat: { enabled: false },
          multiplayerServer: { enabled: true },
          multiplayerRealms: { enabled: false },
          telemetry: { enabled: false },
        },
        profanityFilterPreferences: { profanityFilterOn: false },
      });
    }
    if (url.pathname === '/minecraftservices/publickeys') {
      return send(200, { profilePropertyKeys: [], playerCertificateKeys: [], authenticationKeys: [] });
    }
    if (url.pathname === '/minecraftservices/player/certificates') {
      // 聊天签名密钥：不给就让客户端走无签名路径，不影响皮肤
      return empty(204);
    }
    if (url.pathname.startsWith('/minecraftservices/')) return empty(204);

    // ---------- 老式皮肤接口 ----------
    if (/^\/skins\/MinecraftSkins\/.+\/?.png?$/i.test(url.pathname) || /^\/skins\/MinecraftSkins\/.+\.png$/i.test(url.pathname)) {
      if (!skin) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=2592000, public' });
      return res.end(skin);
    }

    // ---------- 纹理 ----------
    const t = url.pathname.match(/^\/textures\/([a-f0-9]{64})/i);
    if (t && blobs.has(t[1].toLowerCase())) {
      const b = blobs.get(t[1].toLowerCase());
      res.writeHead(200, {
        'Content-Type': b.type,
        'Cache-Control': 'max-age=2592000, public',
        Etag: `"${t[1].toLowerCase()}"`,
      });
      return res.end(b.buf);
    }

    onLog(`未处理的请求：${req.method} ${url.pathname}`);
    res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
    res.end();
  });

  function absoluteTexture(key) {
    const t0 = textures[key];
    if (!t0) return null;
    const base = `http://127.0.0.1:${server.address().port}`;
    const obj = { url: base + t0.url };
    if (t0.model === 'slim') obj.metadata = { model: 'slim' };
    return obj;
  }

  function buildProps() {
    const absolute = {};
    for (const k of Object.keys(textures)) absolute[k] = absoluteTexture(k);
    const payload = { timestamp: Date.now(), profileId: pid, profileName: username, textures: absolute };
    const value = b64(JSON.stringify(payload));
    const signature = crypto.createSign('RSA-SHA1').update(value).sign(keyPair.privateKey, 'base64');
    return [{ name: 'textures', value, signature }];
  }

  // minecraftservices 的 profile 结构（skins / capes 数组）
  function profileBody() {
    const base = `http://127.0.0.1:${server.address().port}`;
    const skins = [];
    if (textures.SKIN) {
      skins.push({
        id: textures.SKIN.hash,
        state: 'ACTIVE',
        url: base + textures.SKIN.url,
        variant: variant === 'slim' ? 'SLIM' : 'CLASSIC',
        alias: 'AEL',
      });
    }
    const capes = [];
    if (textures.CAPE) capes.push({ id: textures.CAPE.hash, state: 'ACTIVE', url: base + textures.CAPE.url, alias: 'AEL' });
    return { id: pid, name: username, skins, capes };
  }

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        port,
        url: `http://127.0.0.1:${port}`,
        close: () => server.close(),
        hits: () => profileHits,
      });
    });
  });
}

/** 校验是不是一个完整的 jar（ZIP 头 + 能读出 META-INF/MANIFEST.MF） */
function jarLooksValid(file) {
  try {
    if (!fs.existsSync(file)) return false;
    const st = fs.statSync(file);
    if (st.size < 100000) return false;
    const head = fs.readFileSync(file).subarray(0, 2);
    if (head[0] !== 0x50 || head[1] !== 0x4b) return false;
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(file);
    return zip.getEntries().some((e) => /META-INF[/\\]MANIFEST\.MF$/.test(e.entryName));
  } catch { return false; }
}

/** 下载并缓存 authlib-injector */
async function ensureAuthlibInjector(pluginsDir, onLog = () => {}) {
  fs.mkdirSync(pluginsDir, { recursive: true });
  const dest = path.join(pluginsDir, 'authlib-injector.jar');
  try {
    const meta = await net.fetchJson(['https://authlib-injector.yushi.moe/artifact/latest.json']);
    const stored = path.join(pluginsDir, 'authlib-injector.version');
    if (jarLooksValid(dest) && fs.existsSync(stored) && fs.readFileSync(stored, 'utf8').trim() === meta.version) return dest;

    if (fs.existsSync(dest)) { try { fs.unlinkSync(dest); } catch {} }
    onLog('正在下载 authlib-injector');
    const urls = [meta.download_url, String(meta.download_url).replace('https://authlib-injector.yushi.moe/', 'https://download.mcbbs.net/authlib-injector/')];
    await net.download(urls.filter(Boolean), dest, { timeout: 180000, minSize: 100000 });
    if (!jarLooksValid(dest)) {
      try { fs.unlinkSync(dest); } catch {}
      throw new Error('下载到的 authlib-injector 不是有效的 jar');
    }
    fs.writeFileSync(stored, meta.version, 'utf8');
    return dest;
  } catch (e) {
    if (jarLooksValid(dest)) return dest;
    onLog('离线皮肤注入不可用（不影响启动）：' + e.message);
    return null;
  }
}

module.exports = { startYggdrasil, ensureAuthlibInjector };
