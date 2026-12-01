const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../cdn/DSMRindex.js`, 'utf8');
const nodes = new Map();
for (const id of ['dash_solar_title', 'dash_solar_p', 'scr', 'seue']) nodes.set(id, {dataset:{},classList:{toggle(){}}});
let solar = {active:true, hybrid:true, daily_available:false, total:{actual:-1247, daily:null}, Wp:7950};
let available;
const chart = {data:{datasets:[{}]}, options:{title:{}}, update(){}};
const context = vm.createContext({
  console:{log(){}}, SolarActive:false, objDAL:{getSolar:()=>solar},
  document:{getElementById:id=>nodes.get(id)}, trend_solar:chart,
  t:key=>({'solar-unavailable':'Niet beschikbaar','dsh-inverter-power':'Omvormervermogen','dsh-solar-production':'Productie'}[key]),
  formatValue:value=>value.toFixed(3), Pi_today:0, Pa_today:0,
  setDashboardWidgetAvailable:(id,value)=>{available=value;}
});
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  return source.slice(start,source.indexOf('\n}',start)+2);
}
vm.runInContext(extract('refreshSolarSelfUse')+'\n'+extract('UpdateSolar'),context);
context.UpdateSolar();
assert.equal(available,true);
assert.equal(nodes.get('dash_solar_title').textContent,'Omvormervermogen');
assert.equal(nodes.get('dash_solar_p').textContent,'Niet beschikbaar');
assert.equal(nodes.get('scr').innerHTML,'-');
assert.equal(nodes.get('seue').innerHTML,'-');
assert.match(chart.options.title.text,/-1[.,]247 W/);
assert.equal(chart.data.datasets[0].data[0],0);
assert.ok(chart.data.datasets[0].data.every(value=>value>=0));
solar.total.actual=null;
context.UpdateSolar();
assert.equal(chart.options.title.text,'Niet beschikbaar');
solar={active:true,hybrid:false,daily_available:true,total:{actual:0,daily:0},Wp:7950};
context.UpdateSolar();
assert.equal(nodes.get('dash_solar_title').textContent,'Productie');
assert.equal(nodes.get('dash_solar_p').textContent,'0.000');
assert.equal(chart.options.title.text,'0 W');
solar.active=false;
context.UpdateSolar();
assert.equal(available,false);
console.log('Hybrid dashboard: signed power, missing yield, stale power and ordinary PV passed');
