const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../cdn/DSMRindex.js`, 'utf8');
const names = ['dashboardHistoryDayKey', 'validDashboardHistoryRecord', 'loadDashboardHistoryFallback', 'applyDashHistory', 'calculateDifferences'];
const code = names.map(name => {
  const start = source.indexOf(`function ${name}(`);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');
const values = [14139.288, 14695.959, 3848.057, 8866.560, 9555.428, 1, 0];
const record = (date, readings = values) => ({date, values: readings.slice()});
const empty = () => record('20000000', Array(7).fill(0));
const memory = (date = '26120222') => ({ready: true, source: 'memory', days: [record(date), empty(), empty(), empty()]});
const disk = (day = '26120122') => ({data: [record(day, values.map((value, i) => value - (i < 6 ? 1 : 0)))]});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup() {
  const requests = [];
  let timestamp = '261202223000W', clock = 0, renders = 0;
  const context = vm.createContext({
    hist_arrG: [], hist_arrW: [], hist_arrPa: [], hist_arrPi: [],
    DailyHistoryReady: false, activeTab: 'bDashTab', MeterEnergyFactor: 1,
    dashboardHistoryFallback: {day: '', data: null, pending: false, retryAfter: 0, json: null},
    objDAL: {getDashLive: () => ({timestamp})},
    refreshDashboard() { ++renders; }, console: {log() {}},
    Date: class extends Date { static now() { return clock; } },
    fetch(url, options) {
      assert.equal(url, '/RNGdays.json'); assert.equal(options.cache, 'no-store');
      return new Promise((resolve, reject) => requests.push({
        resolve: data => resolve({ok: true, json: async () => data}),
        fail: () => resolve({ok: false, status: 503}), reject
      }));
    }
  });
  vm.runInContext(code, context);
  return {context, requests, timestamp: value => { timestamp = value; }, tick: ms => { clock += ms; }, renders: () => renders};
}
(async () => {
  let app = setup(), c = app.context;
  c.applyDashHistory(memory());
  assert.equal(app.requests.length, 1);
  assert.equal(c.DailyHistoryReady, false, 'do not display a partial-day total while loading the baseline');
  c.applyDashHistory(memory());
  c.loadDashboardHistoryFallback();
  assert.equal(app.requests.length, 1, 'deduplicate concurrent updates');
  app.requests[0].resolve(disk()); await flush();
  assert.equal(c.DailyHistoryReady, true);
  close(c.calculateDifferences(28835.35, c.hist_arrPa, 1)[0], 2.103);
  close(c.calculateDifferences(9555.5, c.hist_arrG, 1)[0], 1.072);
  close(c.calculateDifferences(1.25, c.hist_arrW, 1000)[0], 1250);
  assert.equal(app.renders(), 1, 'refresh the dashboard immediately after the file arrives');
  c.applyDashHistory(memory());
  close(c.calculateDifferences(28835.35, c.hist_arrPa, 1)[0], 2.103);
  assert.equal(app.requests.length, 1, 'reuse the correct baseline across memory updates');

  // Apply CT/VT scaling to file electricity, without scaling gas or water.
  c.MeterEnergyFactor = 2;
  const scaled = memory();
  scaled.days[0].values = values.map((value, i) => i < 4 ? value * 2 : value);
  c.applyDashHistory(scaled);
  close(c.calculateDifferences(28835.35 * 2, c.hist_arrPa, 1)[0], 4.206);
  close(c.calculateDifferences(9555.5, c.hist_arrG, 1)[0], 1.072);

  // New firmware has a complete cache, so it never needs the file request.
  app = setup(); c = app.context;
  c.applyDashHistory({ready: true, days: [record('26120222'), record('26120122')]});
  assert.equal(app.requests.length, 0);
  assert.equal(c.DailyHistoryReady, true);

  // A slow compatibility response must not overwrite a newer complete cache.
  c.applyDashHistory(memory());
  c.applyDashHistory({ready: true, days: [record('26120222'), record('26120122')]});
  app.requests[0].resolve(disk()); await flush();
  close(c.hist_arrPa[1], values[0] + values[1]);

  // Late responses from yesterday must not affect today's baseline.
  app = setup(); c = app.context;
  c.applyDashHistory(memory());
  app.timestamp('261203000100W');
  c.applyDashHistory(memory('26120300'));
  app.requests[0].resolve(disk()); await flush();
  assert.equal(c.DailyHistoryReady, false);
  app.requests[1].resolve(disk('26120223')); await flush();
  assert.equal(c.DailyHistoryReady, true);
  close(c.hist_arrPa[1], values[0] + values[1] - 2);

  // Failed reads and files not yet initialized can be retried without a flood.
  for (const response of ['http', 'missing', 'malformed', 'corrupt']) {
    app = setup(); c = app.context;
    c.applyDashHistory(memory());
    if (response === 'http') app.requests[0].fail();
    else app.requests[0].resolve(response === 'missing' ? {data: [empty()]}
      : response === 'corrupt' ? {data: [{date: '26120122', values: [null]}]} : {});
    await flush();
    assert.equal(c.DailyHistoryReady, false);
    c.loadDashboardHistoryFallback();
    assert.equal(app.requests.length, 1);
    app.tick(30000);
    c.loadDashboardHistoryFallback();
    assert.equal(app.requests.length, 2);
    app.requests[1].resolve(disk()); await flush();
    assert.equal(c.DailyHistoryReady, true);
  }
  // Disk history also repairs a not-yet-ready or stale memory cache at midnight.
  app = setup(); c = app.context;
  app.timestamp('261203000100W');
  c.applyDashHistory({ready: false, days: [record('26120223'), empty()]});
  app.requests[0].resolve(disk('26120223')); await flush();
  assert.equal(c.DailyHistoryReady, true);
  close(c.calculateDifferences(28835.35, c.hist_arrPa, 1)[0], 2.103);
  assert.equal(c.dashboardHistoryDayKey('270101', -1), '261231');
  assert.equal(c.dashboardHistoryDayKey('260301', -1), '260228');
  console.log('Dashboard CDN fallback: exact baseline, automatic rendering, scaling, deduplication, races, midnight and retries passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
