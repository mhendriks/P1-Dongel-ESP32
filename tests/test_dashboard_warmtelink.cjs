const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(`${__dirname}/../cdn/DSMRindex.js`, 'utf8');
const html = fs.readFileSync(`${__dirname}/../cdn/DSMRindex_body.html`, 'utf8');
const widgetIds = JSON.parse(source.match(/const DASHBOARD_WIDGET_IDS = (\[.*\]);/)[1]);
const elements = new Map();
function getElementById(id) {
  if (!elements.has(id)) elements.set(id, {style: {}, dataset: {}, classList: {toggle() {}}});
  return elements.get(id);
}
for (const id of ['l1', 'l3', 'l8']) {
  const [, display] = html.match(new RegExp(`id=${id} data-widget="${id}" style="display:([^"]+)"`));
  getElementById(id).style.display = display;
}

function gauge() {
  return {data: {datasets: [{}, {}, {}]}, options: {title: {}}, update() {}};
}

const context = vm.createContext({
  document: {getElementById, querySelectorAll: () => [], querySelector: () => null},
  DASHBOARD_WIDGET_IDS: widgetIds,
  dashboardWidgetPrefs: {},
  dashboardEditMode: false,
  Dongle_Config: 'p1-q',
  EnableHist: true,
  DailyHistoryReady: false,
  dashboardHistoryFallback: {json: null},
  hist_arrG: [73],
  hist_arrPa: [],
  hist_arrPi: [],
  AMPS: 25,
  minKW: 0,
  maxKW: 0,
  HeeftGas: false,
  IgnoreGas: false,
  Injection: false,
  IgnoreInjection: false,
  eid_planner_enabled: false,
  SolarActive: false,
  gauge3f: gauge(),
  trend_q: gauge(),
  trend_p: gauge(),
  math: {max: values => Math.max(...values)},
  updateDashboardControls() {},
  show_hide_column() {},
  Spinner() {},
  resetDashboardDailyValues() {},
  refreshSolarSelfUse() {},
  UpdateAccu() {},
  formatValue: String,
  formatPowerValue: String,
  powerUnit: () => 'kW',
  objDAL: {getDeviceSettings: () => ({})},
});

function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
vm.runInContext([
  'getTimestampDayKey', 'applyShowCols', 'asBoolean', 'asNumber', 'settingsWaterEnabled',
  'hasValidMeterValue', 'meterValue', 'meterString', 'dashMetric', 'totalEnergyValue',
  'widgetIsEnabled', 'setDashboardWidgetAvailable', 'applyDashboardWidgetState',
  'applyAllDashboardWidgetStates', 'resetDashboardWidgetAvailability', 'SetOnSettings',
  'calculateDifferences', 'updateGaugeTrend', 'refreshDashboard',
].map(extract).join('\n'), context);

// /api/v2/dash/live payload for the reported 73.623 GJ telegram.
const timestamp = '270101152433W';
const warmtelink = {timestamp, gas: {delivered: 73.623, timestamp}};
context.DayEpoch = context.getTimestampDayKey(timestamp);
function assertVisibleWidgets(power, energy, heat) {
  assert.deepEqual(['l1', 'l3', 'l8'].map(id => getElementById(id).style.display), [power, energy, heat]);
}

context.refreshDashboard(warmtelink);
assertVisibleWidgets('none', 'none', 'block');

context.DailyHistoryReady = true;
context.refreshDashboard(warmtelink);
assertVisibleWidgets('none', 'none', 'block');
assert.equal(getElementById('Q').innerHTML, '623');

context.dashboardWidgetPrefs.l8 = false;
context.refreshDashboard(warmtelink);
assertVisibleWidgets('none', 'none', 'none');

context.Dongle_Config = 'p1-p';
context.HeeftGas = false;
context.refreshDashboard({timestamp, power: {delivered: 0.21}, energy: {delivered_total: 12.5}});
assertVisibleWidgets('block', 'block', 'none');

console.log('Dashboard Warmtelink: heat visibility on refresh, usage, widget preference and electricity view passed');
