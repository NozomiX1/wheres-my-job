'use strict';
const test = require('node:test'), a = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
const ali = require('../crawler/lib/custom/ali_social_common');
const fixtures = require('./fixtures/ali-social-portals.json');
const copy = value => JSON.parse(JSON.stringify(value));
const sites = ali.PROFILES.map(p => ali.siteFor(p));

function sample(site, idx = 0) {
  const base = copy(fixtures[site.key]?.postings?.[0] ?? fixtures.alibaba_social.postings[0]);
  base.id += idx;
  base.trackId = 'offline-track-' + idx;
  base.positionUrl = '/off-campus/position-detail?positionId=' + base.id + '&track_id=' + base.trackId;
  return base;
}

function pageResponse(jobs, pageIndex, total = jobs.length) {
  return {
    success: true, errorMsg: null, errorCode: null,
    content: {
      datas: copy(jobs), totalCount: total, pageSize: 10, currentPage: pageIndex,
      referrerName: null, shareType: null, myReferralShareCode: null, referralCode: null, viewAll: false, siteKind: 'social'
    }
  };
}

function rows(site, count) {
  return Array.from({ length: count }, (_, i) => sample(site, i));
}

function mock(site, jobs, config = {}) {
  const calls = [], delays = [];
  let posts = 0;
  const headers = (cookies = ['SESSION=offline-session; Path=/; Secure', 'XSRF-TOKEN=offline-xsrf; Path=/; Secure']) => ({
    getSetCookie: () => cookies,
    get: () => null
  });
  const options = {
    sleep: async ms => { delays.push(ms); },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (config.throwAt === calls.length) throw new Error('offline transport unknown');
      if (init.method === 'GET') {
        const status = config.bootstrapStatus ?? 200;
        const html = config.html ?? '<html><script>window.__sysconfig = {__token__: "offline-bootstrap-csrf"};</script></html>';
        return { status, headers: headers(config.cookies), text: async () => html };
      }
      posts++;
      const body = JSON.parse(init.body);
      const data = jobs.slice((body.pageIndex - 1) * 10, body.pageIndex * 10);
      const response = pageResponse(data, body.pageIndex, data.length ? jobs.length : 0);
      config.mutate?.(response, body, posts);
      return { status: config.listStatus ?? 200, headers: headers(), json: async () => response };
    }
  };
  return { options, calls, delays, get posts() { return posts; } };
}

test('Fifteen immutable profiles on unified talent.alibaba.com, each with unique circleCode', () => {
  a.equal(ali.PROFILES.length, 15);
  a.equal(new Set(ali.PROFILES.map(p => p.circleCode)).size, 15);
  for (const site of sites) {
    a.equal(ali.requiresVerification(site), true);
    a.equal(ali.verifiedSource(site), true);
    a.equal(site.apiOrigin, 'https://talent.alibaba.com');
    a.equal(site.api, 'https://talent.alibaba.com/position/search');
    const source = ali.PROFILES.find(p => p.key === site.key);
    a.equal(Object.isFrozen(source), true);
    a.equal(Object.isFrozen(source.body.circleCodes), true);
    a.deepEqual(site.body.circleCodes, [source.circleCode]);
    const body = ali.requestBody(source, 2);
    body.circleCodes.push('untrusted');
    a.deepEqual(ali.requestBody(source, 1).circleCodes, [source.circleCode]);
  }
  a.throws(() => ali.requestBody({ key: 'unknown' }, 1));
});

test('Unified and legacy Ali host spellings always require verification before any ATS dispatch', () => {
  const hosts = ['https://talent.alibaba.com', 'https://talent-holding.alibaba.com', 'https://careers.aliyun.com', 'https://talent.taotian.com'];
  for (const origin of hosts) for (const field of ['api', 'url', 'apiOrigin']) {
    for (const value of [origin + '/unknown?x=1', origin.replace('https:', 'http:') + '/path', origin + ':443/path', origin.replace('https://', 'https://user:secret@') + '/path', origin.toUpperCase() + '/path']) {
      const unknown = { key: 'alias', ats: 'generic', [field]: value };
      a.equal(ali.requiresVerification(unknown), true, value);
      a.equal(ali.verifiedSource(unknown), false);
    }
  }
  a.equal(ali.requiresVerification({ key: 'other', api: 'https://ordinary.invalid/api' }), false);
  a.equal(ali.requiresVerification({ key: 'other', adapter: 'ali-social-portal-v1' }), true);
});

test('Scope/brand notices disclose brand aliases and unified portal circleCodes', () => {
  for (const site of sites) a.match(ali.portalNotice(site), /talent\.alibaba\.com.*circleCodes=/);
  a.match(ali.portalNotice(sites.find(s => s.key === 'ele_social')), /饿了么.*淘宝闪购/);
  a.match(ali.portalNotice(sites.find(s => s.key === 'dingtalk_social')), /千问办公/);
  a.match(ali.portalNotice(sites.find(s => s.key === 'tongyi_social')), /Token Foundry/);
  a.match(ali.portalNotice(sites.find(s => s.key === 'quark_social')), /千问事业部.*夸克/);
  a.match(ali.portalNotice(sites.find(s => s.key === 'amap_social')), /高德地图.*60004/);
  a.equal(ali.portalNotice({}), '');
});

test('Projection only uses native fields, independent TEXT JD and honest unknown dimensions', () => {
  for (const site of sites) {
    const job = {
      ...sample(site),
      description: '  <tag>&amp; >>>正文<<<\r\n  内部   空白\r尾  ',
      requirement: '  独立要求\r\n  两栏不同  ',
      categories: ['技术类', '', '算法'],
      workLocations: ['杭州', '东京'],
      experience: { from: 3, to: 5 },
      degree: 'bachelor',
      title: 'FAKE', duty: 'FAKE', requirements: 'FAKE', url: 'https://evil.invalid', employment: 'full-time', talentPlan: true, jdComplete: false
    };
    const out = ali.normalizeRecord(job, site);
    a.equal(out.id, String(job.id));
    a.equal(out.title, job.name);
    a.equal(out.city, '杭州/东京');
    a.equal(out.category, '技术类//算法');
    a.deepEqual(out.channels, ['social']);
    a.equal(out.employment, null);
    a.equal(out.talentPlan, null);
    a.equal(out.experience, '3-5年');
    a.equal(out.education, 'bachelor');
    a.equal(out.duty, '<tag>&amp; >>>正文<<<\n  内部   空白\n尾');
    a.equal(out.requirements, '独立要求\n  两栏不同');
    a.equal(out.description, '');
    a.equal(out.jdComplete, true);
    a.equal(out.url, 'https://talent.alibaba.com' + job.positionUrl);
  }
});

test('Official detail URLs pin origin, path and matching positionId', () => {
  const site = sites[0], base = sample(site);
  for (const badUrl of ['', null, 'javascript:alert(1)', 'https://evil.invalid/off-campus/position-detail?positionId=' + base.id, 'https://user:pw@talent.alibaba.com/off-campus/position-detail?positionId=' + base.id, '/off-campus/position-detail?positionId=999999999', '/other?positionId=' + base.id]) {
    a.throws(() => ali.normalizeRecord({ ...base, positionUrl: badUrl }, site));
  }
});

test('Single scan sends circleCodes, serial >=200ms, supports XSRF cookie fallback and stops on refusal/HTTP errors', async () => {
  const site = sites.find(s => s.key === 'aliyun_social');
  const list = rows(site, 12);
  const m = mock(site, list);
  const res = await ali.run(site, m.options);
  a.equal(res.total, 12);
  a.equal(m.posts, 2);
  a.equal(m.calls[0].url, ali.BOOTSTRAP_URL);
  a.equal(m.calls[1].init.headers['X-XSRF-TOKEN'], 'offline-bootstrap-csrf');
  a.deepEqual(JSON.parse(m.calls[1].init.body).circleCodes, ['60002']);
  a.ok(m.delays.every(d => d >= 200));

  // XSRF cookie fallback when __token__ is absent from HTML
  const m2 = mock(site, rows(site, 2), { html: '<html>no sysconfig</html>', cookies: ['SESSION=s; Path=/', 'XSRF-TOKEN=cookie%2Ftoken; Path=/'] });
  const res2 = await ali.run(site, m2.options);
  a.equal(res2.total, 2);
  a.equal(m2.calls[1].init.headers['X-XSRF-TOKEN'], 'cookie/token');

  // Bootstrap 302 / 403 / missing CSRF / list 403 stop immediately
  for (const cfg of [{ bootstrapStatus: 302 }, { bootstrapStatus: 403 }, { html: '<html></html>', cookies: [] }, { listStatus: 403 }, { listStatus: 429 }]) {
    const fail = mock(site, list, cfg);
    await a.rejects(ali.run(site, fail.options));
  }
});

test('Total drift, duplicates and bad rows are recorded, not fatal; failing later page fails run', async () => {
  const site = sites[0], list = rows(site, 11);
  const dup = mock(site, list, {
    mutate(res, body) {
      if (body.pageIndex === 1) { res.content.totalCount = 99; res.content.datas[0] = { id: 'bad', name: '' }; }
      if (body.pageIndex === 2) res.content.datas.push(copy(list[1]));
    }
  });
  const out = await ali.run(site, dup.options);
  a.equal(out.total, 10);
  a.ok(out.issues.length > 0);

  const midFail = mock(site, list, { throwAt: 3 });
  await a.rejects(ali.run(site, midFail.options));
});

test('CLI refuses unqualified sites without touching existing raw file', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ande-ali-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const raw = path.join(dir, 'raw.json');
  fs.writeFileSync(raw, 'keep-existing');
  const r = spawnSync(process.execPath, [path.join(__dirname, '../crawler/lib/custom/ali_social_common.js'), JSON.stringify({ key: 'unknown', adapter: 'ali-social-portal-v1' }), raw], { encoding: 'utf8' });
  a.equal(r.status, 1);
  a.equal(fs.readFileSync(raw, 'utf8'), 'keep-existing');
});
