'use strict';
const test = require('node:test'), a = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const api = require('../crawler/publish'), crawl = require('../crawler/crawl');
const ali = require('../crawler/lib/custom/ali_social_common');
const samples = require('./fixtures/ali-social-portals.json');
const T1 = '2026-10-01T00:00:00.000Z', T2 = '2026-10-05T18:00:00.000Z', T3 = '2026-10-05T18:01:00.000Z';
const copy = x => JSON.parse(JSON.stringify(x));
const sites = () => api.loadSites().filter(s => s.adapter === 'ali-social-portal-v1');

function sampleJob(site) {
  const j = copy(samples[site.key]?.postings?.[0] ?? samples.alibaba_social.postings[0]);
  j.positionUrl = '/off-campus/position-detail?positionId=' + j.id + '&track_id=' + j.trackId;
  return j;
}
function native(site, jobs) {
  return { total: jobs.length, jobs: copy(jobs), issues: [], verification: { key: site.key, api: site.api, circleCode: site.body.circleCodes[0], pages: jobs.length ? 1 : 0, issues: [] } };
}
function fixture(t, site) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ande-ali-evidence-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const outDir = path.join(root, 'out'), dataFile = path.join(root, 'jobs.js'); fs.mkdirSync(outDir);
  const record = (key, company, id) => ({ id, sourceKey: key, company, title: '旧完整文字原样保留', city: '', channels: [], employment: null, talentPlan: null, url: 'https://old.invalid/job', duty: '旧职责', requirements: '旧要求', description: '', jdComplete: true });
  const baseline = {
    version: 1, legacy: true, notices: ['旧范围'],
    companies: [{ name: site.company, initial: site.initial || 'A', aliases: site.aliases || '原别名' }, { name: '保护来源', initial: 'B', aliases: ['原名'] }],
    sources: [{ key: site.key, company: site.company, status: 'unverified', lastSuccess: null, lastAttempt: null, message: '旧来源未核', coverage: null }, { key: 'protected', company: '保护来源', status: 'ready', lastSuccess: T1, lastAttempt: T1, message: '原成功不可改', coverage: 'protected-existing-scope' }],
    jobs: [record(site.key, site.company, 'legacy-' + site.key), record('protected', '保护来源', 'protected:posting')]
  };
  fs.writeFileSync(dataFile, 'globalThis.ANDE_DATA = ' + JSON.stringify(baseline) + ';\n');
  return { root, outDir, dataFile, baseline, raw: path.join(outDir, site.key + '_raw.json'), snapshot: path.join(outDir, site.key + '_snapshot.json'), status: path.join(outDir, site.key + '_status.json') };
}
function run(site, f, envelope) {
  let count = 0;
  return crawl.runCrawl(site, { outDir: f.outDir, now: () => count++ ? T3 : T2, runner: (_cmd, args) => { a.match(args[0], /ali_social_common\.js$/); a.deepEqual(JSON.parse(args[1]), site); fs.writeFileSync(args[2], JSON.stringify(envelope)); return { status: 0 }; } });
}
function assertProtected(data, f) {
  a.deepEqual(data.companies, f.baseline.companies);
  a.deepEqual(data.sources.find(s => s.key === 'protected'), f.baseline.sources[1]);
  a.deepEqual(data.jobs.filter(j => j.sourceKey === 'protected'), [f.baseline.jobs[1]]);
}

test('Registry registers all fifteen unified Ali social sources pointing to talent.alibaba.com', () => {
  const registry = api.loadSites();
  a.equal(registry.length, 111);
  for (const profile of ali.PROFILES) {
    const site = registry.find(s => s.key === profile.key);
    a.ok(site, 'missing site ' + profile.key);
    a.equal(site.company, profile.company);
    a.equal(site.ats, 'custom');
    a.equal(site.api, ali.API);
    a.deepEqual(site.body.circleCodes, [profile.circleCode]);
    a.equal(ali.verifiedSource(site), true);
    const command = crawl.adapterCommand(site, '/tmp/not-written');
    a.ok(command);
    a.match(command.script, /ali_social_common\.js$/);
    a.deepEqual(JSON.parse(command.args[0]), site);
  }
});

test('All fifteen Ali social sources traverse crawl snapshot and sole publisher cleanly', t => {
  for (const site of sites()) {
    const f = fixture(t, site), jobs = [sampleJob(site)], env = native(site, jobs);
    a.equal(run(site, f, env).code, 0);
    const snapshot = JSON.parse(fs.readFileSync(f.snapshot, 'utf8'));
    a.deepEqual(snapshot.verification, env.verification);
    a.deepEqual(snapshot.jobs, jobs);
    const result = api.publish({ outDir: f.outDir, dataFile: f.dataFile, sites: [site], keys: [site.key] });
    a.equal(result.code, 0); a.deepEqual(result.updated, [site.key]);
    const data = api.readPublished(f.dataFile), published = data.jobs.find(j => j.sourceKey === site.key);
    assertProtected(data, f);
    a.equal(published.id, site.key + ':' + jobs[0].id);
    a.equal(published.url, 'https://talent.alibaba.com' + jobs[0].positionUrl);
    a.deepEqual(published.channels, ['social']);
    a.equal(published.jdComplete, true);
    a.equal(data.sources.find(s => s.key === site.key).lastSuccess, T3);
    a.ok(data.notices.includes(ali.portalNotice(site)));
  }
});

test('Zero jobs cannot promote in crawl or clear baseline in publisher', t => {
  for (const site of sites().slice(0, 3)) {
    const f = fixture(t, site), env = native(site, []), bytes = fs.readFileSync(f.dataFile);
    a.equal(run(site, f, env).code, 1); a.equal(fs.existsSync(f.snapshot), false);
    const coverage = api.coverageFor(site);
    fs.writeFileSync(f.snapshot, JSON.stringify({ version: 1, key: site.key, complete: true, completedAt: T3, coverage, jobs: [] }));
    fs.writeFileSync(f.status, JSON.stringify({ version: 1, key: site.key, status: 'ready', lastAttempt: T2, lastSuccess: T3, message: 'zero', coverage }));
    const result = api.publish({ outDir: f.outDir, dataFile: f.dataFile, sites: [site], keys: [site.key] });
    a.equal(result.written, false); a.deepEqual(fs.readFileSync(f.dataFile), bytes);
  }
});

test('Publisher rejects snapshots with emptied or invalid jobs', t => {
  const site = sites()[0];
  for (const mutate of [e => { e.jobs = []; }, e => { e.jobs[0].name = ' '; }, e => { e.jobs[0].positionUrl = 'https://evil.invalid' + e.jobs[0].positionUrl; }]) {
    const f = fixture(t, site), env = native(site, [sampleJob(site)]);
    a.equal(run(site, f, env).code, 0);
    const snapshot = JSON.parse(fs.readFileSync(f.snapshot, 'utf8'));
    mutate(snapshot);
    fs.writeFileSync(f.snapshot, JSON.stringify(snapshot));
    const bytes = fs.readFileSync(f.dataFile);
    const result = api.publish({ outDir: f.outDir, dataFile: f.dataFile, sites: [site], keys: [site.key] });
    a.equal(result.written, false); a.deepEqual(fs.readFileSync(f.dataFile), bytes);
  }
});

test('A failed later crawl restores raw and snapshot and retains real success clock', t => {
  const site = sites()[0], f = fixture(t, site), env = native(site, [sampleJob(site)]);
  a.equal(run(site, f, env).code, 0);
  const raw = fs.readFileSync(f.raw), snapshot = fs.readFileSync(f.snapshot), published = fs.readFileSync(f.dataFile);
  const bad = copy(env); bad.total = 99;
  const result = crawl.runCrawl(site, { outDir: f.outDir, now: () => '2026-10-05T19:00:00.000Z', runner: (_cmd, args) => { fs.writeFileSync(args[2], JSON.stringify(bad)); return { status: 0 }; } });
  a.equal(result.code, 1); a.equal(result.lastSuccess, T3);
  a.deepEqual(fs.readFileSync(f.raw), raw); a.deepEqual(fs.readFileSync(f.snapshot), snapshot);
  a.equal(api.publish({ outDir: f.outDir, dataFile: f.dataFile, sites: [site], keys: [site.key] }).written, false);
  a.deepEqual(fs.readFileSync(f.dataFile), published);
});

test('Known Ali portal scope/ATS downgrade or malformed URI cannot dispatch another adapter', t => {
  const original = sites()[0];
  for (const patch of [{ adapter: undefined }, { key: 'ali_alias', adapter: undefined, ats: 'moka', orgId: 'fake', siteId: 1, site: 'social' }, { key: 'ali_alias', adapter: undefined, ats: 'moka', api: 'https://talent.alibaba.com:bad/position/search' }]) {
    const bad = { ...copy(original), ...patch };
    a.equal(crawl.adapterCommand(bad, '/tmp/not-written'), null);
    a.throws(() => api.normalizeJobs([], bad));
  }
});
