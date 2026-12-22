// 微软正版登录：设备码授权 → Xbox Live → XSTS → Minecraft Services
// 说明：client_id 由用户自己在 Azure 注册（应用注册 → 移动和桌面应用程序 → 允许公共客户端流），
// 启动器不内置任何第三方项目的 client_id。
const crypto = require('crypto');

const AUTH_BASE = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';

async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const err = new Error((json && (json.error_description || json.error || json.Message)) || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = json && json.error;
    err.body = json;
    throw err;
  }
  return json;
}

function form(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

/** 第一步：申请设备码，把这几个信息展示给用户去浏览器里输入 */
async function startDeviceLogin(clientId) {
  if (!clientId) throw new Error('还没有配置微软 client_id，请先在设置里填入');
  const data = await postJson(
    `${AUTH_BASE}/devicecode`,
    form({ client_id: clientId, scope: SCOPE }),
    { 'Content-Type': 'application/x-www-form-urlencoded' },
  );
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresIn: data.expires_in,
    interval: data.interval || 5,
    message: data.message,
  };
}

/** 第二步：轮询拿 token（调用方按 interval 间隔反复调用） */
async function pollDeviceLogin(clientId, deviceCode) {
  const data = await postJson(
    `${AUTH_BASE}/token`,
    form({
      client_id: clientId,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: deviceCode,
    }),
    { 'Content-Type': 'application/x-www-form-urlencoded' },
  );
  return data; // { access_token, refresh_token, expires_in }
}

async function refreshMsToken(clientId, refreshToken) {
  const data = await postJson(
    `${AUTH_BASE}/token`,
    form({ client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken }),
    { 'Content-Type': 'application/x-www-form-urlencoded' },
  );
  return data;
}

/** Xbox Live 认证 */
async function xboxLive(msAccessToken) {
  const data = await postJson('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${msAccessToken}`,
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  });
  const xui = (data.DisplayClaims && data.DisplayClaims.xui && data.DisplayClaims.xui[0]) || {};
  // xuid 是服务器认人的依据：启动了却没带它，进服务器就是 Failed to verify username
  return { token: data.Token, uhs: xui.uhs, xuid: xui.xid || '' };
}

/** XSTS 授权：常见错误是账号没建 Xbox 档案、或未成年账号 */
async function xsts(xblToken) {
  try {
    const data = await postJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    });
    const xui = (data.DisplayClaims && data.DisplayClaims.xui && data.DisplayClaims.xui[0]) || {};
    return { token: data.Token, uhs: xui.uhs, xuid: xui.xid || '' };
  } catch (e) {
    const xerr = e.body && e.body.XErr;
    if (xerr === 2148916233) throw new Error('这个微软账号还没有 Xbox 档案，请先在 xbox.com 创建一次');
    if (xerr === 2148916238) throw new Error('这是未成年账号，需要家长同意后才能登录');
    if (xerr === 2148916235) throw new Error('该地区不支持 Xbox Live');
    throw e;
  }
}

async function loginWithXbox(uhs, xstsToken) {
  return postJson('https://api.minecraftservices.com/authentication/login_with_xbox', {
    identityToken: `XBL3.0 x=${uhs};${xstsToken}`,
  });
}

async function fetchProfile(mcToken) {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${mcToken}` },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    if (res.status === 404) {
      const e = new Error('这个账号没有购买 Minecraft: Java Edition');
      e.kind = 'no-game';
      throw e;
    }
    if (res.status === 401) {
      const e = new Error('登录令牌已失效（401）');
      e.kind = 'stale';
      throw e;
    }
    throw new Error(`读取游戏档案失败（HTTP ${res.status}）`);
  }
  return res.json();
}

/** 全套换票：微软 token → Xbox → XSTS → Minecraft */
async function exchange(msAccessToken, { clientId = '', refreshToken = '' } = {}) {
  const xbl = await xboxLive(msAccessToken);
  const x = await xsts(xbl.token);
  const xuid = x.xuid || xbl.xuid || '';
  const mc = await loginWithXbox(x.uhs, x.token);
  const profile = await fetchProfile(mc.access_token);
  return {
    mcToken: mc.access_token,
    mcExpiresIn: mc.expires_in,
    refreshToken,
    clientId,
    xuid,
    profile: {
      uuid: profile.id,
      name: profile.name,
      skins: profile.skins || [],
      capes: profile.capes || [],
    },
  };
}

/** 通过设备码走完整套流程，返回可落库的账号对象 */
async function finishLogin({ clientId, deviceCode, tokens }) {
  const out = await exchange(tokens.access_token, { clientId, refreshToken: tokens.refresh_token });
  const skin = out.profile.skins.find((s) => s.state === 'ACTIVE') || out.profile.skins[0];
  const cape = out.profile.capes.find((c) => c.state === 'ACTIVE');
  return {
    id: crypto.randomUUID(),
    type: 'microsoft',
    name: out.profile.name,
    uuid: out.profile.uuid,
    accessToken: out.mcToken,
    refreshToken: tokens.refresh_token,
    clientId,
    xuid: out.xuid || '',
    skinUrl: skin ? skin.url : '',
    capeUrl: cape ? cape.url : '',
    variant: skin && skin.variant === 'SLIM' ? 'slim' : 'classic',
    tokenExpireAt: Date.now() + (out.mcExpiresIn || 86400) * 1000,
    createdAt: Date.now(),
  };
}

/** 每次启动前刷新，避免 token 过期 */
async function ensureFresh(acc) {
  const stale = !acc.accessToken || !acc.tokenExpireAt || Date.now() > acc.tokenExpireAt - 5 * 60 * 1000;
  if (!stale) return acc;
  if (!acc.refreshToken) throw new Error('登录凭据已过期，请重新用微软账号登录');
  const ms = await refreshMsToken(acc.clientId, acc.refreshToken);
  const out = await exchange(ms.access_token, { clientId: acc.clientId, refreshToken: ms.refresh_token || acc.refreshToken });
  return {
    ...acc,
    accessToken: out.mcToken,
    refreshToken: ms.refresh_token || acc.refreshToken,
    xuid: out.xuid || acc.xuid || '',
    tokenExpireAt: Date.now() + (out.mcExpiresIn || 86400) * 1000,
    skinUrl: (out.profile.skins.find((s) => s.state === 'ACTIVE') || {}).url || acc.skinUrl,
    variant: (out.profile.skins.find((s) => s.state === 'ACTIVE') || {}).variant === 'SLIM' ? 'slim' : acc.variant,
  };
}

/**
 * 启动前的「能不能进游戏」检查。
 * 只有 ensureFresh 不够：令牌可能刚过期、可能被撤销（改密码 / 超过 90 天没登录），
 * 也可能这个账号根本没买游戏。这三种情况下游戏都能启动、单机也能玩，
 * 一进服务器就 Failed to verify username —— 玩家只会觉得「你这启动器联机坏了」。
 * 所以启动前真去问一次 /minecraft/profile，把话说在前面。
 */
async function verifySession(acc) {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${acc.accessToken}` },
    signal: AbortSignal.timeout(20000),
  });
  if (res.ok) return res.json();
  if (res.status === 401) {
    const e = new Error('登录令牌已失效（401）');
    e.kind = 'stale';
    e.status = 401;
    throw e;
  }
  if (res.status === 404) {
    const e = new Error('这个账号没有 Minecraft: Java Edition 的拥有权（profile 404）');
    e.kind = 'no-game';
    e.status = 404;
    throw e;
  }
  const e = new Error(`读取游戏档案失败（HTTP ${res.status}）`);
  e.kind = 'other';
  e.status = res.status;
  throw e;
}

/**
 * 启动前调用：刷新 + 校验，返可直接启动的账号对象。
 * 失败时抛出的错误带 kind：
 *   relogin  → refresh token 也没用了，必须重新登录（改过密码、90 天没用、被撤销）
 *   no-game  → 账号没有游戏拥有权，正版启动没意义
 *   network  → 连不上微软，跟账号无关
 */
async function ensurePlayable(acc) {
  let fresh;
  try {
    fresh = await ensureFresh(acc);
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (e && e.kind === 'no-game') throw e;
    if (e && e.kind === 'stale') {
      const err = new Error('登录凭据被微软拒绝了，需要重新登录');
      err.kind = 'relogin';
      throw err;
    }
    const kind = /invalid_grant|AADSTS70008|AADSTS50173|AADSTS70000|refresh token/i.test(msg) ? 'relogin'
      : /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|fetch failed/i.test(msg) ? 'network' : 'other';
    const err = new Error(msg);
    err.kind = kind;
    throw err;
  }
  try {
    await verifySession(fresh);
    return fresh;
  } catch (e) {
    if (e.kind === 'no-game') throw e;
    if (e.kind === 'stale') {
      // 刷新一次再试；还不行就说明得重新登录了
      try {
        const again = await ensureFresh({ ...fresh, accessToken: '', tokenExpireAt: 0 });
        await verifySession(again);
        return again;
      } catch (e2) {
        if (e2.kind === 'no-game') throw e2;
        const err = new Error('登录凭据被微软拒绝了，需要重新登录');
        err.kind = 'relogin';
        throw err;
      }
    }
    const err = new Error(e.message);
    err.kind = e.kind === 'network' ? 'network' : 'other';
    throw err;
  }
}

/** 正版上传皮肤：variant 为 classic / slim */
async function uploadSkin(acc, pngPath, variant = 'classic') {
  const fs = require('fs');
  const buf = fs.readFileSync(pngPath);
  const form = new FormData();
  form.append('variant', variant);
  form.append('file', new Blob([buf], { type: 'image/png' }), 'skin.png');
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
    method: 'POST',
    headers: { Authorization: `Bearer ${acc.accessToken}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 401) throw new Error('登录状态失效了（401）：到「用户」里重新登录微软账号，再换一次皮肤');
    if (res.status === 403) throw new Error('微软拒绝了这个皮肤（403）：常见原因是这个账号没买 Minecraft，或者皮肤内容被判定不合规');
    if (res.status === 400) throw new Error(`皮肤格式不对（400）：要用 64×64 的 PNG，手臂模型选对（${variant}）${text ? '，服务器原话：' + text.slice(0, 160) : ''}`);
    throw new Error(`上传皮肤失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 160) : ''}`);
  }
  return true;
}

module.exports = {
  startDeviceLogin, pollDeviceLogin, finishLogin, ensureFresh, ensurePlayable, verifySession,
  uploadSkin, exchange, AUTH_BASE,
};
