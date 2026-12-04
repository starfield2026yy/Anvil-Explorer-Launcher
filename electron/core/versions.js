// 版本清单
const net = require('./net');

const MANIFESTS = [
  'https://bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json',
  'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json',
];

const TYPE_LABEL = { release: '正式版', snapshot: '测试版', old_alpha: '远古版', old_beta: '远古版' };

let cached = null;

async function manifest(force = false) {
  if (cached && !force) return cached;
  const data = await net.fetchJson(MANIFESTS);
  cached = {
    latest: data.latest,
    versions: data.versions.map((v) => ({
      id: v.id,
      type: v.type,
      label: labelOf(v),
      releaseTime: v.releaseTime,
      url: v.url,
    })),
  };
  return cached;
}

/** 愚人节快照：官方 type 仍是 snapshot，靠版本号特征识别 */
function isAprilFools(id) {
  return /15w14a|2point0|3D-Shareware|20w14|1\.RV|1\.April/i.test(id);
}

function labelOf(v) {
  const id = v.id;
  if (/^(rd-|rd\d|inf-|in-|c\d|a\d|b\d|0\.|1\.[0-9]\.\d+$)/.test(id) || v.type === 'old_alpha' || v.type === 'old_beta') {
    return '远古版';
  }
  if (v.type === 'snapshot') {
    if (isAprilFools(id)) return '愚人节版本';
    return '测试版';
  }
  return '正式版';
}

async function list({ force = false } = {}) {
  const m = await manifest(force);
  return m.versions.map((v) => ({ ...v, april: isAprilFools(v.id) }));
}

/**
 * 版本 JSON 的地址。
 *
 * 之前这里用 `launchermeta.mojang.com/mc/game/version/<id>/json` 兜底 —— 这个地址
 * 根本不存在（一直是 404）。官方的真实地址只写在 version_manifest_v2.json 里，
 * 形如 piston-meta.mojang.com/v1/packages/<sha>/<id>.json，必须先去清单里查。
 * 整合包导入时没有 officialUrl，就只能靠查清单，所以以前必挂。
 */
let urlCache = new Map();

async function officialUrlOf(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  try {
    const m = await manifest();
    const v = m.versions.find((x) => x.id === id);
    if (v && v.url) {
      urlCache.set(id, v.url);
      return v.url;
    }
  } catch {}
  return null;
}

async function versionJson(id, officialUrl) {
  const url = officialUrl || (await officialUrlOf(id));
  const candidates = [
    `https://bmclapi2.bangbang93.com/version/${id}/json`,
    ...(url ? [url] : []),
    ...(url ? net.mirrors(url) : []),
  ];
  return net.fetchJson([...new Set(candidates)]);
}

module.exports = { list, manifest, versionJson };
