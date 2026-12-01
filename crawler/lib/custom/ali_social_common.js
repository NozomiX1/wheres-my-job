// 阿里统一社会招聘官网（talent.alibaba.com）各业务单位适配器，按 circleCodes 区分范围。
'use strict';
const { optionalFields, yearsRange } = require('../optional-fields');
const { paginate } = require('../paginate');
const fs = require('node:fs');

const ORIGIN = 'https://talent.alibaba.com';
const API = ORIGIN + '/position/search';
const BOOTSTRAP_URL = ORIGIN + '/off-campus/position-list';
const PAGE_SIZE = 10, LIST_PAGES = 400, ADAPTER = 'ali-social-portal-v1';
const LEGACY_HOSTS = new Set([
  'talent.alibaba.com', 'talent-holding.alibaba.com', 'talent.taotian.com', 'talent.ele.me',
  'aidc-jobs.alibaba.com', 'careers.aliyun.com', 'careers-tongyi.alibaba.com', 'talent.dingtalk.com', 'talent.quark.cn'
]);

const PROFILES = Object.freeze([
  ['alibaba_social', '阿里巴巴', '60000'],
  ['taotian_social', '淘天集团', '60001'],
  ['aliyun_social', '阿里云', '60002'],
  ['ele_social', '饿了么', '60003'],
  ['aidc_social', '阿里国际', '60005'],
  ['quark_social', '夸克', '80256'],
  ['tongyi_social', '通义', '80278'],
  ['dingtalk_social', '钉钉', '80279'],
  ['amap_social', '高德地图', '60004'],
  ['hema_social', '盒马', '80266'],
  ['pingtouge_social', '平头哥', '80263'],
  ['fliggy_social', '飞猪', '80264'],
  ['hujing_social', '虎鲸文娱集团', '60007'],
  ['cainiao_yizhan_social', '菜鸟驿站', '80280'],
  ['alihealth_social', '阿里健康', '80259']
].map(([key, company, circleCode]) => {
  const body = Object.freeze({
    channel: 'group_official_site', language: 'zh', batchId: '', categories: '',
    deptCodes: Object.freeze([]), key: '', pageIndex: 1, pageSize: PAGE_SIZE,
    regions: '', subCategories: '', shareType: '', shareId: '', myReferralShareCode: '',
    circleCodes: Object.freeze([circleCode])
  });
  return Object.freeze({
    key, company, circleCode, origin: ORIGIN,
    url: BOOTSTRAP_URL + '?circleCodes=' + circleCode,
    api: API, body, qualified: true
  });
}));

const QUALIFIED_KEYS = new Set(PROFILES.map(p => p.key));
const PORTAL_NOTICE = '阿里来源仅覆盖阿里统一社会招聘官网（talent.alibaba.com）各登记业务单位的中文社会招聘公开列表，不代表公司所有渠道；社会入口不证明逐岗全职或无人才计划，性质、计划及状态未知分别保留。';

function requiresVerification(site) {
  return PROFILES.some(p => p.key === site?.key) || site?.adapter === ADAPTER || ['api', 'url', 'apiOrigin'].some(field => {
    try {
      const value = site?.[field];
      if (value === undefined) return false;
      if (typeof value !== 'string') return true;
      const hostname = new URL(field === 'api' && value.startsWith('POST ') ? value.slice(5) : value).hostname.toLowerCase().replace(/\.$/, '');
      return LEGACY_HOSTS.has(hostname);
    } catch { return true; }
  });
}

function requestBody(profile, pageIndex) {
  const p = PROFILES.find(p => p.key === profile?.key);
  if (!p || !Number.isSafeInteger(pageIndex) || pageIndex < 1) throw new Error('Invalid Ali portal/page');
  return { ...p.body, deptCodes: [], circleCodes: [p.circleCode], pageIndex };
}

function siteFor(p) {
  return {
    key: p.key, company: p.company, ats: 'custom', track: 'social', batch: '社招', exclude: '(无)',
    adapter: ADAPTER, listJD: true, apiOrigin: p.origin, url: p.url, api: p.api, body: requestBody(p, 1)
  };
}

function verifiedSource(site) {
  return QUALIFIED_KEYS.has(site?.key) && site.adapter === ADAPTER;
}

function availableSource() {
  return false;
}

function portalNotice(site) {
  if (!verifiedSource(site)) return '';
  const extra = {
    alibaba_social: '当前阿里巴巴控股集团（circleCodes=60000）列表，不合并其它阿里入口。',
    aidc_social: '当前阿里国际数字商业集团（circleCodes=60005）社会招聘列表。',
    aliyun_social: '当前阿里云（circleCodes=60002）社会招聘列表。',
    tongyi_social: '通义在官网当前名称 Token Foundry（circleCodes=80278）；保留原公司目录与 key。',
    ele_social: '饿了么在官网当前名称淘宝闪购（circleCodes=60003）；保留原公司目录与 key。',
    dingtalk_social: '钉钉在官网当前名称千问办公（circleCodes=80279）；保留原公司目录与 key。',
    quark_social: '夸克在官网当前名称千问事业部（circleCodes=80256），包含千问 APP、夸克、AI 硬件、UC、书旗、汇川等业务；保留原公司目录与 key。',
    taotian_social: '当前淘天集团（circleCodes=60001）社会招聘列表。',
    amap_social: '当前高德地图（circleCodes=60004）社会招聘列表。',
    hema_social: '当前盒马（circleCodes=80266）社会招聘列表。',
    pingtouge_social: '当前平头哥（circleCodes=80263）社会招聘列表。',
    fliggy_social: '当前飞猪（circleCodes=80264）社会招聘列表。',
    hujing_social: '当前虎鲸文娱集团（circleCodes=60007）社会招聘列表。',
    cainiao_yizhan_social: '当前菜鸟驿站（circleCodes=80280）社会招聘列表。',
    alihealth_social: '当前阿里健康（circleCodes=80259）社会招聘列表。'
  };
  return PORTAL_NOTICE + (extra[site.key] || '');
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function officialURL(job, profile) {
  if (typeof job.positionUrl !== 'string' || !job.positionUrl || /[\u0000-\u0020\\#]/.test(job.positionUrl)) throw new Error('Invalid Ali native URL');
  let url;
  try { url = new URL(job.positionUrl, profile.origin); } catch { throw new Error('Invalid Ali native URL'); }
  if (url.origin !== profile.origin || url.username || url.password || url.hash || url.pathname !== '/off-campus/position-detail' || url.searchParams.get('positionId') !== String(job.id)) {
    throw new Error('Ali official URL/identity mismatch');
  }
  return url.href;
}

function usableJob(job, p) {
  if (!object(job) || !Number.isSafeInteger(job.id) || job.id <= 0 || typeof job.name !== 'string' || !job.name.trim()) return false;
  try { officialURL(job, p); return true; } catch { return false; }
}

function validateJobs(jobs, site) {
  if (!verifiedSource(site)) throw new Error('Unverified Ali portal identity/scope/mode');
  if (!Array.isArray(jobs)) throw new Error('Ali jobs must be an array');
  if (!jobs.length) throw new Error('Ali: no usable jobs; zero cannot clear existing data');
}

function validateEvidence(evidence, jobs, site) {
  if (!verifiedSource(site)) throw new Error('Unverified Ali portal identity/scope/mode');
  return { issues: Array.isArray(evidence?.issues) ? evidence.issues : [] };
}

function normalizeRecord(job, site) {
  if (!verifiedSource(site)) throw new Error('Unverified Ali portal identity/scope/mode');
  const p = PROFILES.find(p => p.key === site.key);
  if (!usableJob(job, p)) throw new Error('Ali: missing official id/title/url');
  const text = value => (typeof value === 'string' ? value : '').replace(/\r\n?/g, '\n').trim();
  return {
    id: String(job.id),
    title: job.name,
    city: (Array.isArray(job.workLocations) ? job.workLocations : []).join('/'),
    category: (Array.isArray(job.categories) ? job.categories : []).join('/'),
    channels: ['social'],
    employment: null,
    talentPlan: null,
    publishedAt: job.publishTime ?? null,
    updatedAt: job.modifyTime ?? null,
    ...optionalFields({ experience: yearsRange(job.experience), education: job.degree }),
    sourceStatus: null,
    url: officialURL(job, p),
    duty: text(job.description),
    requirements: text(job.requirement),
    description: '',
    jdComplete: true
  };
}

async function run(site, options = {}) {
  if (!verifiedSource(site)) throw new Error('Unverified Ali portal identity/scope/mode');
  const p = PROFILES.find(p => p.key === site.key);
  const { fetchImpl = globalThis.fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), delayMs = 200, timeoutMs = 15000, maxPages = LIST_PAGES } = options;
  if (typeof fetchImpl !== 'function' || typeof sleep !== 'function' || !Number.isFinite(delayMs) || delayMs < 0 || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || !Number.isSafeInteger(maxPages) || maxPages < 2 || maxPages > LIST_PAGES) {
    throw new Error('Invalid Ali request limits');
  }
  const cookies = new Map();
  let requested = false;
  function cookieHeader(url) {
    const u = new URL(url);
    return [...cookies.values()].filter(c => c.expires > Date.now() && (!c.secure || u.protocol === 'https:') && (u.pathname === c.path || u.pathname.startsWith(c.path.endsWith('/') ? c.path : c.path + '/'))).map(c => c.name + '=' + c.value).join('; ');
  }
  function acceptCookies(response, url) {
    const u = new URL(url);
    for (const raw of response.headers?.getSetCookie?.() ?? []) {
      const [pair, ...attributes] = raw.split(';'), at = pair.indexOf('=');
      if (at < 1) continue;
      const name = pair.slice(0, at).trim(), value = pair.slice(at + 1).trim();
      const attrs = Object.fromEntries(attributes.map(a => { const [k, ...v] = a.trim().split('='); return [k.toLowerCase(), v.join('=')]; }));
      const domain = attrs.domain?.toLowerCase().replace(/^\./, '');
      if (domain && u.hostname !== domain && !u.hostname.endsWith('.' + domain)) continue;
      const path = attrs.path?.startsWith('/') ? attrs.path : u.pathname.slice(0, u.pathname.lastIndexOf('/')) || '/';
      const expires = attrs['max-age'] !== undefined ? Date.now() + Number(attrs['max-age']) * 1000 : attrs.expires ? Date.parse(attrs.expires) : Infinity;
      cookies.set(name + ':' + path, { name, value, path, expires, secure: Object.hasOwn(attrs, 'secure') });
    }
  }
  async function request(url, body, csrf) {
    if (requested) await sleep(Math.max(200, delayMs));
    requested = true;
    const headers = body ? { 'Content-Type': 'application/json', Origin: p.origin, Referer: p.url, 'X-XSRF-TOKEN': csrf } : {};
    const cookie = cookieHeader(url);
    if (cookie) headers.Cookie = cookie;
    const r = await fetchImpl(url, {
      method: body ? 'POST' : 'GET',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'manual',
      signal: AbortSignal.timeout(Math.min(15000, timeoutMs))
    });
    acceptCookies(r, url);
    return r;
  }
  const bootstrap = await request(BOOTSTRAP_URL);
  if (bootstrap.status !== 200) throw new Error('Ali bootstrap HTTP ' + bootstrap.status);
  const html = await bootstrap.text();
  const sysToken = html.match(/window\.__sysconfig\s*=\s*\{[\s\S]*?["']?__token__["']?\s*:\s*["']([^"']+)["']/)?.[1];
  const xsrfCookie = cookieHeader(p.api).split('; ').find(pair => pair.startsWith('XSRF-TOKEN='))?.slice('XSRF-TOKEN='.length);
  const csrf = sysToken || (xsrfCookie ? decodeURIComponent(xsrfCookie) : '');
  if (!csrf || csrf === '[REDACTED]') throw new Error('Ali normal anonymous CSRF absent');
  const api = new URL(p.api);
  api.searchParams.set('_csrf', csrf);
  const issues = [];
  const { rows: byId, pages } = await paginate(async pageIndex => {
    const response = await request(api.href, requestBody(p, pageIndex), csrf);
    if (response.status !== 200) throw new Error('Ali list HTTP ' + response.status);
    const json = await response.json(), content = json?.content;
    if (json?.success !== true || !Array.isArray(content?.datas)) throw new Error('Ali native business refusal on page ' + pageIndex);
    return { rows: content.datas, total: content.totalCount };
  }, { maxPages, idOf: job => job.id, usable: job => usableJob(job, p), issues });
  const jobs = [...byId.values()];
  if (!jobs.length) throw new Error('Ali: no usable records; zero cannot clear existing data');
  return { total: jobs.length, jobs, issues, verification: { key: p.key, api: p.api, circleCode: p.circleCode, pages, issues } };
}

module.exports = {
  ORIGIN, API, BOOTSTRAP_URL, PROFILES, PORTAL_NOTICE,
  requiresVerification, verifiedSource, availableSource, portalNotice,
  requestBody, siteFor, validateJobs, normalizeRecord, validateEvidence, run
};

if (require.main === module) {
  (async () => {
    const [siteJSON, rawFile] = process.argv.slice(2);
    if (!siteJSON || !rawFile) throw new Error('Usage: node ali_social_common.js <siteJSON> <rawFile>');
    const result = await run(JSON.parse(siteJSON)), temp = rawFile + '.tmp-' + process.pid;
    try { fs.writeFileSync(temp, JSON.stringify(result, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' }); fs.renameSync(temp, rawFile); }
    finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    console.log('DONE fetched=' + result.total);
  })().catch(error => { console.error('ERR ' + error.message); process.exitCode = 1; });
}
