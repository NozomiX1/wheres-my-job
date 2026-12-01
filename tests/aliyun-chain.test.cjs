'use strict';
const test = require('node:test'), a = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const ali = require('../crawler/lib/custom/ali_social_common'), pub = require('../crawler/publish'), { runUpdate } = require('../crawler/update');
const site = pub.loadSites().find(s => s.key === 'aliyun_social'), copy = v => structuredClone(v), T1 = '2026-10-09T00:00:00.000Z', T2 = '2026-10-09T00:00:01.000Z';

function rawJob() {
  const j = copy(require('./fixtures/ali-social-portals.json').alibaba_social.postings[0]);
  j.name = '  官网原标题  ';
  j.positionUrl = '/off-campus/position-detail?positionId=' + j.id + '&track_id=' + j.trackId;
  j.description = ' \r\n<T>&amp;  独立职责\r尾  ';
  j.requirement = ' \r\n独立要求  &lt;\r尾  ';
  return j;
}
function envelope(j = rawJob()) {
  return { total: 1, jobs: [j], issues: [], verification: { key: site.key, api: site.api, circleCode: '60002', pages: 1, issues: [] } };
}
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ande-aliyun-chain-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { outDir: path.join(dir, 'out'), dataFile: path.join(dir, 'data/jobs.js'), sites: [site] };
}
function runner(env) {
  return (_cmd, args) => { fs.writeFileSync(args.at(-1), JSON.stringify(env)); return { status: 0 }; };
}

test('Cloud traverses unified update/crawl/snapshot/publisher/catalog chain', async t => {
  const f = setup(t), env = envelope(); let at = 0;
  const result = await runUpdate([site.key], {
    ...f,
    runner: () => {
      const { runCrawl } = require('../crawler/crawl');
      const r = runCrawl(site, { outDir: f.outDir, runner: runner(env), now: () => at++ ? T2 : T1 });
      return { status: r.code };
    }
  });
  a.equal(result.code, 0);
  const data = pub.readPublished(f.dataFile), s = data.sources[0], j = data.jobs[0];
  a.equal(s.status, 'ready'); a.equal(s.lastSuccess, T2);
  a.equal(j.jdComplete, true);
  a.equal(j.title, '官网原标题');
  a.equal(j.url, 'https://talent.alibaba.com' + env.jobs[0].positionUrl);
  a.match(j.publishedAt ?? j.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  a.deepEqual(j.channels, ['social']); a.equal(j.employment, null); a.equal(j.talentPlan, null);
  a.ok(fs.existsSync(f.dataFile));
  a.ok(fs.existsSync(path.join(path.dirname(f.dataFile), 'parts')));
});

test('Cloud cannot reuse zero or escape its qualified identity', () => {
  const crawl = require('../crawler/crawl');
  for (const patch of [{ key: 'ali_alias' }, { adapter: undefined }]) {
    const bad = { ...site, ...patch };
    a.equal(crawl.adapterCommand(bad, '/tmp/not-written'), null);
    a.throws(() => pub.normalizeJobs([], bad));
  }
  a.throws(() => ali.validateJobs([], site), /zero cannot clear/);
});

test('A new Cloud result replaces the source, and an empty field never erases prior non-empty JD', t => {
  const f = setup(t), crawl = require('../crawler/crawl'), first = rawJob();
  crawl.runCrawl(site, { outDir: f.outDir, runner: runner(envelope(first)), now: () => T1 });
  a.equal(pub.publish({ ...f, keys: [site.key] }).code, 0);
  const old = pub.readPublished(f.dataFile).jobs[0];
  const second = rawJob();
  second.id++; second.trackId += '-next';
  second.positionUrl = '/off-campus/position-detail?positionId=' + second.id + '&track_id=' + second.trackId;
  crawl.runCrawl(site, { outDir: f.outDir, runner: runner(envelope(second)), now: () => T2 });
  a.equal(pub.publish({ ...f, keys: [site.key] }).code, 0);
  const afterSecond = pub.readPublished(f.dataFile).jobs;
  a.equal(afterSecond.length, 1);
  a.ok(!afterSecond.some(j => j.id === old.id), 'jobs missing from the new result are gone');
  const empty = { ...second, description: '', requirement: null };
  crawl.runCrawl(site, { outDir: f.outDir, runner: runner(envelope(empty)), now: () => '2026-10-09T00:00:02.000Z' });
  a.equal(pub.publish({ ...f, keys: [site.key] }).code, 0);
  a.deepEqual(pub.readPublished(f.dataFile).jobs, afterSecond);
});
