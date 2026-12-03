// 微软 client_id 的取用顺序
//
// 微软 OAuth 必须带 client_id，而且这个 ID 属于「某个 Azure 应用」，
// 不能拿别人启动器注册的 ID 来用（会被吊销，也不合规矩）。所以这里的三层顺序是：
//   1. 设置页里手填的（存 ael.json，优先级最高，方便临时换）
//   2. 环境变量 AEL_CLIENT_ID（CI / 批量打包时用）
//   3. package.json 的 ael.msClientId（打包者固化，打进 EXE 后所有玩家都不用再填）

//
// 第 3 条是重点：启动器是「自己打包 EXE」分发的，只要打包者填一次并写进 package.json，
// 发出去的产物就是开箱即用的，不会再让每个玩家去 Azure 门户绕一圈。
const fs = require('fs');
const path = require('path');

function packageJsonPath() {
  // electron/clientid.js -> ../package.json；打包后在 app.asar 里同样成立
  return path.join(__dirname, '..', 'package.json');
}

function fromPackage() {
  try {
    const pj = JSON.parse(fs.readFileSync(packageJsonPath(), 'utf8'));
    const v = pj && pj.ael && pj.ael.msClientId;
    return typeof v === 'string' ? v.trim() : '';
  } catch { return ''; }
}

// 关于"社区通用 client_id"：确实存在过。HMCL 早期用的是微软官方启动器的
// 00000000402b5328，后来很多工具也抄过它；再往后各启动器改成自己注册一个、
// 把 ID 公开写在源码里，于是又有了"抄开源启动器的 ID"这种用法。
//
// 但 2026-12 实测：拿 00000000402b5328 请求
//   POST login.microsoftonline.com/consumers/oauth2/v2.0/devicecode
// 返回 AADSTS700016（应用不在目录里 / 未被授权）——这条路现在是死的。
// 所以这里不做任何兜底，避免用户点登录直接撞一个看不懂的错误。
// 需要零配置体验就走 package.json 固化：注册一次，之后所有玩家免填。
const COMMUNITY_ID = '';

function normalize(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // 粘贴时常带上「应用程序(客户端) ID：」之类的文字，这里把第一段 GUID 抠出来
  const m = s.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
  if (m) return m[0].toLowerCase();
  return s;
}

function resolve(getConfig) {
  const manual = normalize(getConfig ? getConfig('msClientId') : '');
  if (manual) return { id: manual, source: 'manual' };
  const env = normalize(process.env.AEL_CLIENT_ID || '');
  if (env) return { id: env, source: 'env' };
  const pkg = normalize(fromPackage());
  if (pkg) return { id: pkg, source: 'package' };
  if (COMMUNITY_ID) return { id: COMMUNITY_ID, source: 'community' }; // 目前恒为空
  return { id: '', source: 'none' };
}

/** 把 client_id 写进 package.json 的 ael.msClientId（只有源码目录可写，asar 里会失败） */
function writeToPackage(id) {
  const p = packageJsonPath();
  if (p.includes('.asar')) throw new Error('已经打包成 EXE 了，改不了内置配置；请在源码目录里改 package.json 后重新打包');
  const pj = JSON.parse(fs.readFileSync(p, 'utf8'));
  pj.ael = { ...(pj.ael || {}), msClientId: normalize(id) };
  fs.writeFileSync(p, JSON.stringify(pj, null, 2) + '\n', 'utf8');
  return p;
}

module.exports = { resolve, writeToPackage, normalize, packageJsonPath, fromPackage, COMMUNITY_ID };
