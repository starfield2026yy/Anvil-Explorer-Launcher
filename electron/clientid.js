// 微软 client_id 的取用方式
//
// 微软 OAuth 必须带 client_id，这个 ID 代表「某个 Azure 应用」。启动器支持两种模式：
//   1. builtin（默认）：用启动器内置的几个公开微软应用标识依次尝试，
//      某个被微软拒绝 / 限流就换下一个，玩家不用自己注册任何东西。
//   2. custom：玩家自己填的 ID（存 ael.json），只试这一个；环境变量 AEL_CLIENT_ID 作兜底。
//
// 注意：内置标识是一组实际可用的公开应用标识，但不保证永远可用——微软随时可能
// 停用其中任意一个，所以这里是「列表 + 依次重试」，而不是硬绑一个。
// 默认顺序：先用「公共标识 3」（实测最稳），失败再试 1、2。
// 顺序不是死的——真的登录成功过的那个会被记到本地，6 小时内优先它（见 resolve）。
const BUILTIN_IDS = [
  { id: '00000000-0000-0000-0000-0000402b5328', label: '公共标识 3（早期社区通用·默认首选）' },
  { id: '6a3728d6-27a3-4180-99bb-479895b8f88e', label: '公共标识 1' },
  { id: 'd903cc0e-c3b4-4a3c-b347-06c2e6269be0', label: '公共标识 2' },
];

// 「上次可用」的缓存有效期：6 小时。过了就回到默认顺序重新探一遍，
// 免得某个 ID 后来被微软停用了还一直被优先。
const GOOD_TTL = 6 * 60 * 60 * 1000;

function normalize(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // 粘贴时常带上「应用程序(客户端) ID：」之类的文字，这里把第一段 GUID 抠出来
  const m = s.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
  if (m) return m[0].toLowerCase();
  if (/^[0-9a-fA-F]{16}$/.test(s)) return s.toLowerCase(); // 旧式应用 ID 原样保留
  return s;
}

function builtinList() {
  return BUILTIN_IDS.map((v) => ({ ...v }));
}

/** 本地记下的「上次登录成功用的 ID」还新不新鲜；读不懂就当没有 */
function goodId(getConfig) {
  const get = (k) => (getConfig ? getConfig(k) : undefined);
  const raw = get('msIdGood');
  if (!raw || typeof raw !== 'object') return null;
  const id = normalize(raw.id);
  const at = Number(raw.at) || 0;
  if (!id) return null;
  if (!BUILTIN_IDS.some((v) => v.id === id)) return null; // 已经不是内置的了就别用
  if (Date.now() - at > GOOD_TTL) return null;
  return { id, at, leftMs: GOOD_TTL - (Date.now() - at) };
}

/** 返回 { mode, source, id, chain, good }：chain 是本次登录要依次尝试的 ID 列表 */
function resolve(getConfig) {
  const get = (k) => (getConfig ? getConfig(k) : undefined);
  const mode = get('msIdMode') === 'custom' ? 'custom' : 'builtin';
  const manual = normalize(get('msClientId'));
  const env = normalize(process.env.AEL_CLIENT_ID || '');

  if (mode === 'custom') {
    if (manual) return { mode, source: 'manual', id: manual, chain: [manual] };
    if (env) return { mode, source: 'env', id: env, chain: [env] };
    return { mode, source: 'none', id: '', chain: [] };
  }
  // 默认顺序（3 → 1 → 2）；6 小时内成功过的那个提到最前面
  const base = builtinList().map((v) => v.id);
  const good = goodId(get);
  const chain = good ? [good.id, ...base.filter((x) => x !== good.id)] : base;
  return { mode, source: 'builtin', id: chain[0], chain, good };
}

/* ---------------- 失败归类：该换 ID，还是换也没用 ----------------
 * 表（和设置页里那张表一致）：
 *   申请设备码  invalid_client / AADSTS700016 / 429 / 5xx    → 换
 *   申请设备码  invalid_scope（这个 ID 没 XboxLive 权限）     → 换
 *   轮询 token  expired_token / authorization_declined / bad_verification_code → 不换，用户侧
 *   轮询 token  invalid_client                              → 换，但要重新申请设备码
 *   XSTS        2148916233 / 2148916235 / 2148916238        → 绝不换，账号问题
 *   profile     404                                         → 不换，没买游戏
 */
const XSTS_TEXT = {
  2148916233: '这个微软账号还没建 Xbox 档案，换多少个 ID 都登不进来。先去 xbox.com 用同一个账号登录建一次。',
  2148916235: '这个地区不支持 Xbox Live，换 ID 也解决不了。换个网络环境（手机热点也行）再试。',
  2148916238: '这是未成年账号，需要家长在微软家庭里同意之后才能登录。换 ID 没用。',
};

function classify(err, stage = 'start') {
  const body = (err && err.body) || {};
  const code = String((body.error || body.XErr || (err && err.code) || '')).trim();
  const desc = String(body.error_description || body.Message || (err && err.message) || '');
  const status = Number((err && err.status) || 0);
  const blob = `${code} ${desc} ${status}`;

  for (const k of Object.keys(XSTS_TEXT)) {
    if (blob.includes(k)) return { switchable: false, code: k, text: XSTS_TEXT[k] };
  }
  if (stage === 'profile' && (status === 404 || /\b404\b/.test(blob))) {
    return { switchable: false, code: '404', text: '这个微软账号没有购买 Minecraft: Java Edition，换多少个 ID 都进不来。换一个有游戏的账号，或者先用离线账号玩。' };
  }
  // 验证码被重复兑换：典型原因是连点了两次登录、或者同时开了两个登录窗口。
  // 换 ID 没用（是新验证码能解决的事），所以归到「不换」。
  if (/AADSTS70000|has already been used|already redeemed/i.test(blob)) {
    return { switchable: false, code: 'AADSTS70000', text: '这个验证码已经被用掉了（常见于连点了两次登录，或者同时开着两个登录窗口）。重新点一次登录，拿一个新的验证码；这次只点一次，等它自己跳完。' };
  }
  if (/authorization_declined/.test(blob)) {
    return { switchable: false, code: 'authorization_declined', text: '你在浏览器里点了「拒绝」。重新登录一次，在页面上点「继续」就好。' };
  }
  if (/expired_token|expired/i.test(blob) && stage === 'poll') {
    return { switchable: false, code: 'expired_token', text: '验证码超时了（一般 15 分钟）。重新开始登录，换一个新的验证码。' };
  }
  if (/bad_verification_code/.test(blob)) {
    return { switchable: false, code: 'bad_verification_code', text: '验证码输错了。重新登录一次，照着屏幕上的字符输。' };
  }
  if (/invalid_scope/.test(blob)) {
    return { switchable: true, code: 'invalid_scope', text: '这个应用标识没有 XboxLive 登录权限（invalid_scope），换下一个标识。' };
  }
  if (/invalid_client|AADSTS700016|unauthorized_client|AADSTS7000218|AADSTS500011/.test(blob)) {
    return { switchable: true, code: 'invalid_client', text: '这个应用标识被微软停用了（invalid_client / AADSTS700016），换下一个标识。' };
  }
  if (status === 429 || /\b429\b|too many requests|temporarily blocked/i.test(blob)) {
    return { switchable: true, code: '429', text: '这个标识被微软限流了（429），换下一个标识继续。' };
  }
  if (status >= 500 || /\b5\d\d\b/.test(String(status))) {
    return { switchable: true, code: '5xx', text: '微软登录服务器自己出错了（5xx），换下一个标识再试。' };
  }
  // 网络类错误：换一个标识等于再发一次请求，成本很低，值得试
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|fetch failed/i.test(blob)) {
    return { switchable: stage === 'start', code: 'network', text: '连不上微软登录服务器：检查一下网络（或代理），再重试。' };
  }
  return { switchable: stage === 'start', code: code || 'unknown', text: desc || '登录失败，具体原因没拿到。' };
}

function allFailedText(tried, mode) {
  const codes = [...new Set((tried || []).map((t) => t.code).filter(Boolean))].join(' / ') || '原因未知';
  if (mode === 'custom') {
    return `你自己的应用 ID 被微软拒绝了（${codes}）。多半是 ID 复制错了，或者那个 Azure 应用没勾「启用公共客户端流」。到「设置 → 账号与登录」核对一下；急着玩的话，把来源切回「内置标识」就行。离线登录不受影响。`;
  }
  return `内置的几个应用标识都被微软拒绝了（${codes}）。这不是你的账号问题——说明这些公开标识被停用或限流了，再换也没用。两个办法：① 过几小时再试；② 到「设置 → 账号与登录」把来源切成「用自己的 ID」，免费注册一个（30 秒，那一页有教程）。离线登录不受影响。`;
}

module.exports = { resolve, normalize, builtinList, classify, allFailedText, goodId, GOOD_TTL, BUILTIN_IDS };
