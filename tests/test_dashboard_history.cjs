const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../cdn/DSMRindex.js`, 'utf8');
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
const context = vm.createContext({
  hist_arrG: [], hist_arrW: [], hist_arrPa: [], hist_arrPi: [],
  DailyHistoryReady: false, activeTab: 'bDashTab', MeterEnergyFactor: 0.001,
  dashboardHistoryFallback: {day: '', data: null, pending: false, retryAfter: 0, json: null},
  fetch: () => new Promise(() => {}),
  objDAL: {getDashLive: () => ({timestamp: '261202223000W'})},
  refreshDashboard() {}, console: {log() {}},
  hasHistoryData: () => true, historyHasGas: () => false,
  math: {mod: (a, b) => ((a % b) + b) % b}
});
vm.runInContext(['dashboardHistoryDayKey', 'validDashboardHistoryRecord', 'loadDashboardHistoryFallback', 'applyDashHistory', 'calculateDifferences', 'refreshHistData'].map(extract).join('\n'), context);
const values = [14139.288, 14695.959, 3848.057, 8866.560, 9555.428, 0, 0];
const record = (date, readings = values) => ({date, values: readings.slice()});
const empty = () => record('20000000', Array(7).fill(0));
const diff = (current, history, factor = 1) => Array.from(context.calculateDifferences(current, history, factor));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

// Exact gateway response: a ready cache with today's snapshot and empty yesterday.
context.applyDashHistory({source: 'file', ready: true, days: [record('26120222'), empty(), empty(), empty()]});
assert.equal(context.DailyHistoryReady, true);
close(diff(28835.350, context.hist_arrPa)[0], 0.103);
close(diff(12714.620, context.hist_arrPi)[0], 0.003);
close(diff(9555.428, context.hist_arrG)[0], 0);
assert.deepEqual(diff(28835.350, context.hist_arrPa).slice(1), [0, 0]);

// Loading disk history and returning to the dashboard must give the same usage.
const disk = [record('26120222'), record('26120122'), empty(), empty()].reverse();
context.objDAL.getDays = () => ({actSlot: 3, data: disk.map(r => ({...r, values: r.values.map((v, i) => i < 4 ? v * 1000 : v)}))});
context.refreshHistData('Days');
close(diff(28835.350, context.hist_arrPa)[0], 0.103);
close(diff(12714.620, context.hist_arrPi)[0], 0.003);

// Missing/unfinished history never counts lifetime totals as daily use.
context.applyDashHistory({source: 'file', ready: false, days: [record('26120222')]});
assert.equal(context.DailyHistoryReady, false);
context.applyDashHistory({source: 'file', ready: true, days: [empty(), empty(), empty(), empty()]});
assert.equal(context.DailyHistoryReady, false);
assert.deepEqual(diff(28835, context.hist_arrPa), [0, 0, 0]);
context.applyDashHistory({days: []});
assert.equal(context.DailyHistoryReady, false);

// Genuine zero readings remain valid; complete history retains all three deltas.
context.applyDashHistory({ready: true, days: [record('26120222', Array(7).fill(0)), record('26120122', Array(7).fill(0))]});
close(diff(1.25, context.hist_arrPa)[0], 1.25);
assert.deepEqual(diff(12, [11, 10, 7, 3]), [2, 3, 4]);
assert.deepEqual(diff(8, [11, 10, 7, 3]), [0, 3, 4]);
assert.deepEqual(diff(1.5, [1.4, 1.2, 1, 0.8], 1000).map(Math.round), [300, 200, 200]);
console.log('Dashboard history: fresh start, disk navigation, missing records and valid zero baselines passed');
