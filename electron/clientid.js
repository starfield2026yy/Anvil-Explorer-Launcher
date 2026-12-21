// 微软 client_id 的取用顺序
//
// 微软 OAuth 必须带 client_id，而且这个 ID 属于「某个 Azure 应用」，
// 不能拿别人启动器注册的 ID 来用（会被吊销，也不合规矩）。所以这里只有两层：
//   1. 设置页里手填的（存 ael.json，优先级最高）
//   2. 环境变量 AEL_CLIENT_ID（自动化 / 自用打包时方便）
//
// 启动器里不预置任何 client_id：这个包是发给别的玩家玩的，谁用谁自己注册一个
// （免费，30 秒），不该把某个人的 Azure 应用绑死在所有人的安装包上。
// 关于"社区通用 client_id"：确实存在过。HMCL 早期用的是微软官方启动器的
// 00000000402b5328，后来很多工具也抄过它；再往后各启动器改成自己注册一个、
// 把 ID 公开写在源码里，于是又有了"抄开源启动器的 ID"这种用法。
//
// 但 2026-12 实测：拿 00000000402b5328 请求
//   POST login.microsoftonline.com/consumers/oauth2/v2.0/devicecode
// 返回 AADSTS700016（应用不在目录里 / 未被授权）——这条路现在是死的。
// 所以这里不做任何兜底，避免用户点登录直接撞一个看不懂的错误。
// 所以这里不做任何兜底，玩家自己注册一个填进设置就行。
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
  if (COMMUNITY_ID) return { id: COMMUNITY_ID, source: 'community' }; // 目前恒为空
  return { id: '', source: 'none' };
}

module.exports = { resolve, normalize, COMMUNITY_ID };
