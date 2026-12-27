/*
***************************************************************************  
**  Copyright 2026 Smartstuff
**  Authors  : Martijn Hendriks
**  TERMS OF USE: MIT License.                                      
***************************************************************************      
*/

const SQUARE_M_CUBED 	   = "\u33A5";

"use strict";

//   let ota_url 				= "";
  let activeTab             = "bDashTab";
  let PauseAPI				= false; //pause api call when browser is inactive
  let presentationType      = "TAB";
  let tabTimer              = 0;
//   let actualTimer           = 0;
  let devVersion			= 0;
  let firmwareVersion       = 0;
  let firmwareVersion_dspl  = "-";
  let NRGStatusTimer		= 0;
  
  let ed_tariff1            = 0;
  let ed_tariff2            = 0;
  let er_tariff1            = 0;
  let er_tariff2            = 0;
  let gd_tariff             = 0;
  let electr_netw_costs     = 0;
  let gas_netw_costs        = 0;
  let hostName            	= "-";  
  let data		 			= [];
  let DayEpoch				= 0;
  let monthType        		= "ED";
  let settingFontColor 		= 'white';
  let SolarActive 			= false;
  let AccuActive			= false;
  let Pi_today				= 0;
  let Pd_today				= 0;
  let conf_netswitch 		= false;
  let update_reconnected	= false;
                   
  const spinner 			= document.getElementById("loader");

//---- frontend settings
  let AMPS					= 25 	//waarde hoofdzekering per fase in ampere
  let Injection				= false	//teruglevering energie false = bepaalt door de data uit slimme meter, true = altijd aan
  let Phases				= 0		//aantal fases (0=auto, 1,2,3) voor de berekening van de totale maximale stroom Imax = fases * AMPS
  let HeeftGas				= false	//gasmeter aanwezig, wordt door de slimme meter bepaald
  let HeeftWater			= false	//watermeter aanwezig, wordt door de slimme meter bepaald
  let EnableHist			= true  //weergave historische gegevens
  let Act_Watt				= false  //display actual in Watt instead of kW
  let SettingsRead 			= false 
  let AvoidSpikes			= true 
  let IgnoreInjection		= false 
  let IgnoreGas				= false 
	  let Dongle_Config			= ""
	  let eid_enabled			= false
	  let eid_planner_enabled	= false
	  let pairing_enabled    	= false
	  let Meter_Source          = "DSMR"
	  let MeterEnergyFactor    = 1
	  let esphomeManifestRequested = false;
	  let esphomeMigrationTarget = null;
  
  let locale 				= 'nl';  // standaard
  const LS_ACT_WATT         = "dashboardActWatt";
  const LS_PRESENTATION     = "presentationType";
  const LS_DASH_WIDGETS     = "dashboardWidgets";
  const LS_HIST_GRAPH_ORDER  = "historyGraphOrder";
  const DASHBOARD_WIDGET_IDS = ["dash_eid", "l1", "dash_solar", "dash_accu", "dash_peak", "l3", "l6", "l5", "l4", "l7", "l2", "l8"];
  let dashboardEditMode     = false;
  let dashboardWidgetPrefs  = {};
  let historyGraphOrder      = "NEW_TO_OLD";

// ---- DASH
let TotalAmps=0.0,minKW = 0.0, maxKW = 0.0,minV = 0.0, maxV = 0.0, Pmax,Gmax, Wmax;
let hist_arrW=[4], hist_arrG=[4], hist_arrPa=[4], hist_arrPi=[4], hist_arrP=[4]; //berekening verbruik
let day = 0;
let DailyHistoryReady = false;
let dashboardHistoryFallback = {day: "", data: null, pending: false, retryAfter: 0, json: null};

function getTimestampDayKey(timestampValue) {
  if (typeof timestampValue !== "string" || timestampValue.length < 6) return 0;

  const year = Number(timestampValue.slice(0, 2));
  const month = Number(timestampValue.slice(2, 4));
  const day = Number(timestampValue.slice(4, 6));

  if ([year, month, day].some(Number.isNaN)) return 0;
  return (year * 10000) + (month * 100) + day;
}

function resetDailyHistoryBuffers() {
  hist_arrG = [0, 0, 0, 0];
  hist_arrW = [0, 0, 0, 0];
  hist_arrPa = [0, 0, 0, 0];
  hist_arrPi = [0, 0, 0, 0];
  DailyHistoryReady = false;
}

function resetDashboardDailyValues() {
  updateGaugeTrend(trend_p, [0, 0, 0]);
  updateGaugeTrend(trend_pi, [0, 0, 0]);
  updateGaugeTrend(trend_pa, [0, 0, 0]);
  updateGaugeTrend(trend_g, [0, 0, 0]);
  updateGaugeTrend(trend_q, [0, 0, 0]);
  updateGaugeTrend(trend_w, [0, 0, 0]);

  document.getElementById("P").innerHTML = formatValue(0);
  document.getElementById("Pi").innerHTML = formatValue(0);
  document.getElementById("Pa").innerHTML = formatValue(0);
  document.getElementById("G").innerHTML = formatValue(0);
  document.getElementById("Q").innerHTML = formatValueLocale(0, 0, 0);
  document.getElementById("W").innerHTML = formatValueLocale(0, 0, 0);
}

function refreshSolarSelfUse() {
  const json = objDAL.getSolar();
  const dailyProduction = Number(json?.total?.daily) || 0;

  if (!dailyProduction) {
    document.getElementById('scr').innerHTML = "-";
    document.getElementById('seue').innerHTML = "-";
    return;
  }

  const exportedWh = Math.max(0, Number(Pi_today) * 1000);
  const importedWh = Math.max(0, Number(Pd_today) * 1000);
  if ( exportedWh > dailyProduction) {
    // Feed-in cannot be higher than PV production when both counters describe the
    // same source/day. This can happen with battery export or mismatched day resets,
    // so direct self-use cannot be derived reliably.
    document.getElementById('scr').innerHTML = "-";
    document.getElementById('seue').innerHTML = importedWh > 0
      ? Number((dailyProduction / (dailyProduction + importedWh)) * 100).toFixed(0)
      : "100";
    return;
  }

  const selfUsedWh = Math.max(0, dailyProduction - exportedWh);
  const totalUsageWh = selfUsedWh + importedWh;

  document.getElementById('scr').innerHTML = Number((selfUsedWh / dailyProduction) * 100).toFixed(0);
  document.getElementById('seue').innerHTML = totalUsageWh > 0
    ? Number((selfUsedWh / totalUsageWh) * 100).toFixed(0)
    : "-";
}

//default struct for the gauge element
// ! structuredClone can NOT copy a struct with functions
let cfgDefaultGAUGE = {
  type: 'doughnut',
  data: {
    datasets: [
      {
        label: "l1",
        backgroundColor: ["#314b77", "rgba(0,0,0,0.1)"],
      },
      {
        label: "l2",
        backgroundColor: ["#316b77", "rgba(0,0,0,0.1)"],
      },
      {
        label: "l3",
        backgroundColor: ["#318b77", "rgba(0,0,0,0.1)"],
      }
    ]
  },
  options: {
    events: [],
    title: {
      display: true,
      text: 'Voltage',
      position: "bottom",
      padding: -18,
      fontSize: 17,
      fontColor: "#000",
      fontFamily: "Dosis",
    },
    responsive: true,
    responsiveAnimationDuration: 0,
    animation: {
      duration: 0,
    },
    hover: {
      animationDuration: 0,
    },
    circumference: Math.PI,
    rotation: -Math.PI,
    plugins: {
      labels: {
        render: {},   //structuredClone will fail if there is a function
        arc: true,
        fontColor: ["#fff", "rgba(0,0,0,0)"],
      },//labels      
    }, //plugins
    legend: { display: false },
  }, //options
};

//copy for phases based gauges
let cfgDefaultPHASES = structuredClone(cfgDefaultGAUGE);
cfgDefaultPHASES.data.datasets[0].label = "L1";
cfgDefaultPHASES.data.datasets[1].label = "L2";
cfgDefaultPHASES.data.datasets[2].label = "L3";

//copy for trend based gauges
let cfgDefaultTREND = structuredClone(cfgDefaultGAUGE);
cfgDefaultTREND.data.datasets[0].label = "vandaag";
cfgDefaultTREND.data.datasets[1].label = "gister";
cfgDefaultTREND.data.datasets[2].label = "eergisteren";

//phases based gauges
function renderLabelVoltage(args){return args.value + 207 + " V";}
let cfgGaugeVOLTAGE = structuredClone(cfgDefaultPHASES);
cfgGaugeVOLTAGE.options.title.text = "V";
cfgGaugeVOLTAGE.options.plugins.labels.render = renderLabelVoltage;

function renderLabel3F(args){return args.value + " A";}
let cfgGauge3F = structuredClone(cfgDefaultPHASES);
cfgGauge3F.options.title.text = "Ampere";
cfgGauge3F.options.plugins.labels.render = renderLabel3F;

//trend based gauges
function renderLabelElektra(args){return args.value + " kWh";}
let cfgGaugeELEKTRA = structuredClone(cfgDefaultTREND);
cfgGaugeELEKTRA.options.title.text = "kWh";
cfgGaugeELEKTRA.options.plugins.labels.render = renderLabelElektra;

let cfgGaugeSolar = {
  type: 'doughnut',
  data: {
    datasets: [
      {
        label: "Productie",
        backgroundColor: ["#f7b638", "rgba(0,0,0,0.1)"],
      }
    ]
  },
  options: {
    events: [],
    title: {
      display: true,
      text: 'Watt',
      position: "bottom",
      padding: -18,
      fontSize: 17,
      fontColor: "#000",
      fontFamily: "Dosis",
    },
    responsive: true,
    responsiveAnimationDuration: 0,
    animation: {
      duration: 0,
    },
    hover: {
      animationDuration: 0,
    },
    circumference: Math.PI,
    rotation: -Math.PI,
    plugins: {
      labels: {
        render: {},   //structuredClone will fail if there is a function
        arc: true,
        fontColor: ["#000", "rgba(0,0,0,0)"],
      },//labels      
    }, //plugins
    legend: { display: false },
  }, //options
};

function renderLabelPeak(args){return args.value + "kW";}
let cfgGaugePeak = structuredClone(cfgGaugeSolar);
cfgGaugePeak.options.title.text = "kW";
cfgGaugePeak.options.plugins.labels.render = renderLabelPeak;
cfgGaugePeak.data.datasets[0].backgroundColor = ["#009900", "rgba(0,0,0,0.1)"];

// function renderLabelAccu(args){return args.value + "%";}
function renderLabelAccu(args){return "";}
let cfgGaugeAccu = structuredClone(cfgGaugeSolar);
cfgGaugeAccu.options.title.text = "%";
cfgGaugeAccu.options.plugins.labels.render = renderLabelAccu;
cfgGaugeAccu.data.datasets[0].backgroundColor = ["#007700", "rgba(0,0,0,0.1)"];

cfgGaugeSolar.options.plugins.labels.render = renderLabelSolar;
// function renderLabelSolar(args){return args.value + "W";}
function renderLabelSolar(args){return "";}

let cfgGaugeELEKTRA2 = structuredClone(cfgDefaultTREND);
cfgGaugeELEKTRA2.options.title.text = "kWh";
cfgGaugeELEKTRA2.options.plugins.labels.render = renderLabelElektra;

let cfgGaugeELEKTRA3 = structuredClone(cfgDefaultTREND);
cfgGaugeELEKTRA3.options.title.text = "kWh";
cfgGaugeELEKTRA3.options.plugins.labels.render = renderLabelElektra;

function renderLabelGas(args){return args.value + " " + SQUARE_M_CUBED;}
let cfgGaugeGAS = structuredClone(cfgDefaultTREND);
cfgGaugeGAS.options.title.text = SQUARE_M_CUBED;
cfgGaugeGAS.options.plugins.labels.render = renderLabelGas;

function renderLabelWarmte(args){return args.value;}
let cfgGaugeWARMTE = structuredClone(cfgDefaultTREND);
cfgGaugeWARMTE.options.title.text = "kJ";
cfgGaugeWARMTE.options.plugins.labels.render = renderLabelWarmte;

function renderLabelWater(args){return args.value + " ltr";}
let cfgGaugeWATER = structuredClone(cfgDefaultTREND);
cfgGaugeWATER.options.title.text = "Liter";
cfgGaugeWATER.options.plugins.labels.render = renderLabelWater;

let latestInsightData = null;

const insightUnits = {
    "U1piek": "V",
    "U2piek": "V",
    "U3piek": "V",
    "U1min": "V",
    "U2min": "V",
    "U3min": "V",
    "I1piek": "A",
    "I2piek": "A",
    "I3piek": "A",
    "Psluip": "W",
    "P1max": "W",
    "P2max": "W",
    "P3max": "W",
    "P1min": "W",
    "P2min": "W",
    "P3min": "W",
    "TU1over": "sec",
    "TU2over": "sec",
    "TU3over": "sec",
    "start_time": "uu:mm"
};

const insightRows = [
    { labelKey: "ins-current-peak", keys: ["I1piek", "I2piek", "I3piek"] },
    { labelKey: "ins-power-peak", keys: ["P1max", "P2max", "P3max"] },
    { labelKey: "ins-power-minimum", keys: ["P1min", "P2min", "P3min"] },
    { labelKey: "ins-voltage-peak", keys: ["U1piek", "U2piek", "U3piek"] },
    { labelKey: "ins-voltage-minimum", keys: ["U1min", "U2min", "U3min"] },
    { labelKey: "ins-time-overvoltage", keys: ["TU1over", "TU2over", "TU3over"] },
    { labelKey: "lbl-Psluip", keys: ["Psluip", null, null] },
    { labelKey: "lbl-start_time", keys: ["start_time", null, null] }
];

function formatInsightValue(key, value) {
    if (value === undefined || value === null) return "";

    if (key.startsWith("U")) {
        return formatValueLocale(value / 1000, 1, 1);
    }

    if (key.startsWith("I")) {
        return formatValueLocale(value / 1000, 3, 3);
    }

    if (key === "start_time") {
        const uur = Math.trunc(value / 3600 % 24);
        const minuten = Math.trunc(value / 60 % 60);
        return String(uur).padStart(2, '0') + ":" + String(minuten).padStart(2, '0');
    }

    if (key.startsWith("Psl") && value == 0xFFFFFFFF) {
        return "-";
    }

    return value;
}

function insightRowTitle(keys) {
    return keys
        .filter(key => key)
        .map(key => t("tip-" + key))
        .filter(text => text && !text.startsWith("tip-"))
        .join("\n");
}

function insightCsvCell(value) {
    return '"' + String(value ?? "").replace(/"/g, '""') + '"';
}

function downloadInsightsCsv() {
    if (!latestInsightData) {
        alert(t("lbl-no-insights-download"));
        return;
    }

    const rows = [[t("lbl-metric"), "L1", "L2", "L3", t("lbl-unit")]];
    for (const rowData of insightRows) {
        const [l1Key, l2Key, l3Key] = rowData.keys;
        rows.push([
            t(rowData.labelKey),
            l1Key ? formatInsightValue(l1Key, latestInsightData[l1Key]) : "",
            l2Key ? formatInsightValue(l2Key, latestInsightData[l2Key]) : "",
            l3Key ? formatInsightValue(l3Key, latestInsightData[l3Key]) : "",
            insightUnits[l1Key] || ""
        ]);
    }

    const csv = rows.map(row => row.map(insightCsvCell).join(";")).join("\r\n") + "\r\n";
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const today = new Date().toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "daily-insights-" + today + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
    a.remove();
}

function InsightData(data){
            latestInsightData = data;
            const downloadButton = document.getElementById("downloadInsightsCsv");
            if (downloadButton) {
                downloadButton.disabled = false;
                downloadButton.title = t("lbl-download-insights");
            }

            const tbody = document.getElementById("InsightsTableBody");
			tbody.innerHTML = '';

            for (const rowData of insightRows) {
                const row = document.createElement("tr");
                const naamCell = document.createElement("td");
                const l1Cell = document.createElement("td");
                const l2Cell = document.createElement("td");
                const l3Cell = document.createElement("td");
                const eenheidCell = document.createElement("td");

                naamCell.textContent = t(rowData.labelKey);
                naamCell.title = insightRowTitle(rowData.keys);

                const [l1Key, l2Key, l3Key] = rowData.keys;
                l1Cell.textContent = l1Key ? formatInsightValue(l1Key, data[l1Key]) : "";
                l2Cell.textContent = l2Key ? formatInsightValue(l2Key, data[l2Key]) : "";
                l3Cell.textContent = l3Key ? formatInsightValue(l3Key, data[l3Key]) : "";
                eenheidCell.textContent = insightUnits[l1Key] || "";
                eenheidCell.style.textAlign = "center";

                row.appendChild(naamCell);
                row.appendChild(l1Cell);
                row.appendChild(l2Cell);
                row.appendChild(l3Cell);
                row.appendChild(eenheidCell);
                tbody.appendChild(row);
            }
}

//entry point 
window.onload=bootsTrapMain;

//============================================================================  
// Handle page visibility change events
function visibilityListener() {
  switch(document.visibilityState) {
    case "hidden":
			clearInterval(tabTimer);  
			PauseAPI=true;
			objDAL?.pauseLiveStreams();
			break;
    case "visible":
			PauseAPI=false;
			objDAL?.resumeLiveStreams();
			openTab();
// 		if ( activeTab == "bEID") getclaim();
		break;
    default:
		console.log("visibilityListener() - unknown visibiltyState");
  }
}

document.addEventListener( "visibilitychange", visibilityListener );

//============================================================================  
// Fragment navigation can reload the document in Safari. Select sections
// directly, and use the History API only to keep bookmarks/back/forward working.
let tabNavigationReady = false;
let selectedTabId = null;

function tabSectionFromHash(hash = location.hash) {
  const id = hash.slice(1).split("?")[0] || "DashTab";
  const section = document.getElementById(id);
  return section?.matches("section.tabName") ? section : document.getElementById("DashTab");
}

function showTabSection(selected) {
  document.querySelectorAll("section.tabName").forEach(section => {
    const display = section === selected ? "block" : "none";
    if (section.style.display !== display) section.style.display = display;
  });
}

function closeTabMenu() {
  document.getElementById("myTopnav").className = "main-navigation";
  document.body.classList.remove("menu-open");
  const menuIcon = document.getElementById("menuid");
  menuIcon.classList.remove("mdi-close");
  menuIcon.classList.add("mdi-menu");
}

function updateTabFromHash() {
  if (!tabNavigationReady) return;
  const section = tabSectionFromHash();
  if (!section || selectedTabId === section.id) return;
  showTabSection(section);
  selectedTabId = section.id;
  activeTab = "b" + section.id;

  document.querySelectorAll("#myTopnav .active").forEach(item => item.classList.remove("active"));
  document.querySelectorAll("#myTopnav a.nav-item").forEach(link => {
    if (link.getAttribute("href") !== "#" + section.id) return;
    link.classList.add("active");
    const parentMenu = link.closest("ul");
    if (parentMenu && parentMenu.id !== "myTopnav") parentMenu.previousElementSibling?.classList.add("active");
  });
  closeTabMenu();
  openTab();
}

function handleTabLinkClick(event) {
  if (!tabNavigationReady || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest?.("a[href]");
  const href = link?.getAttribute("href");
  if (!href?.startsWith("#") || link.hasAttribute("download")
      || (link.target && link.target !== "_self")) return;
  const section = document.getElementById(href.slice(1));
  if (!section?.matches("section.tabName")) return;
  event.preventDefault();
  if (location.hash !== href) window.history.pushState(null, "", href);
  closeTabMenu();
  updateTabFromHash();
}

window.addEventListener('popstate', updateTabFromHash);
window.addEventListener('hashchange', updateTabFromHash);


//============================================================================  
function applyShowCols(condition, tablesAndCols) {
  tablesAndCols.forEach(([table, cols]) => {
    cols.forEach(col => show_hide_column(table, col, condition));
  });
}

function settingsWaterEnabled(settings) {
  const value = settings?.water_enabl;
  if (value && typeof value === "object" && "value" in value) return asBoolean(value.value, false);
  return asBoolean(value, false);
}

function historyHasWater(data) {
  if (!data || !Array.isArray(data.data)) return false;
  return data.data.some(row => {
    const waterValue = row?.water ?? row?.values?.[5];
    const value = Number(waterValue);
    return isFinite(value) && value > 0;
  });
}

function historyHasGas(data) {
  if (!data || !Array.isArray(data.data)) return false;
  return data.data.some(row => {
    const gasValue = row?.p_gd ?? row?.values?.[4];
    const value = Number(gasValue);
    return isFinite(value) && value > 0;
  });
}

function historyShowsWater(data) {
  const waterEnabled = settingsWaterEnabled(objDAL?.getDeviceSettings?.()) || HeeftWater;
  return waterEnabled && (HeeftWater || historyHasWater(data));
}

function historyShowsGas(data) {
  return (Dongle_Config == "p1-q") || (!IgnoreGas && (HeeftGas || historyHasGas(data)));
}

//============================================================================
// Normalize settings values (booleans can arrive as strings)
function asBoolean(value, fallback = false) {
	if (typeof value === "boolean") return value;
	if (typeof value === "number") return value !== 0;
	if (typeof value === "string") {
		const normalized = value.trim().toLowerCase();
		if (["true", "1", "yes", "on"].includes(normalized)) return true;
		if (["false", "0", "no", "off", ""].includes(normalized)) return false;
	}
	return fallback;
}

function asNumber(value) {
	if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
	if (typeof value === "string") {
		const normalized = value.trim().replace(",", ".");
		const parsed = Number(normalized);
		return Number.isFinite(parsed) ? parsed : NaN;
	}
	return NaN;
}

function hasValidMeterValue(field) {
	if (field && typeof field === "object" && Object.prototype.hasOwnProperty.call(field, "value")) {
		return !Number.isNaN(asNumber(field.value));
	}
	return !Number.isNaN(asNumber(field));
}

function meterValue(field, fallback = 0) {
	const rawValue = (field && typeof field === "object" && Object.prototype.hasOwnProperty.call(field, "value"))
		? field.value
		: field;
	const value = asNumber(rawValue);
	return Number.isNaN(value) ? fallback : value;
}

function totalEnergyValue(json, totalKey, tariff1Key, tariff2Key, fallback = 0) {
	const total = meterValue(dashMetric(json, totalKey), NaN);
	if (!Number.isNaN(total)) return total;

	const tariff1 = meterValue(dashMetric(json, tariff1Key), NaN);
	const tariff2 = meterValue(dashMetric(json, tariff2Key), NaN);
	if (Number.isNaN(tariff1) && Number.isNaN(tariff2)) return fallback;
	return (Number.isNaN(tariff1) ? 0 : tariff1) + (Number.isNaN(tariff2) ? 0 : tariff2);
}

function meterString(field, fallback = "") {
	const rawValue = (field && typeof field === "object" && Object.prototype.hasOwnProperty.call(field, "value"))
		? field.value
		: field;
	if (rawValue === undefined || rawValue === null) return fallback;
	return String(rawValue);
}

function dashMetric(json, key) {
	switch (key) {
		case "timestamp": return json?.timestamp;
		case "power_delivered": return json?.power?.delivered;
		case "power_returned": return json?.power?.returned;
		case "power_delivered_l1": return json?.power?.delivered_l1;
		case "power_delivered_l2": return json?.power?.delivered_l2;
		case "power_delivered_l3": return json?.power?.delivered_l3;
		case "power_returned_l1": return json?.power?.returned_l1;
		case "power_returned_l2": return json?.power?.returned_l2;
		case "power_returned_l3": return json?.power?.returned_l3;
		case "current_l1": return json?.current?.l1;
		case "current_l2": return json?.current?.l2;
		case "current_l3": return json?.current?.l3;
		case "voltage_l1": return json?.voltage?.l1;
		case "voltage_l2": return json?.voltage?.l2;
		case "voltage_l3": return json?.voltage?.l3;
		case "energy_delivered_tariff1": return json?.energy?.delivered_t1;
		case "energy_delivered_tariff2": return json?.energy?.delivered_t2;
		case "energy_returned_tariff1": return json?.energy?.returned_t1;
		case "energy_returned_tariff2": return json?.energy?.returned_t2;
		case "energy_delivered_total": return json?.energy?.delivered_total;
		case "energy_returned_total": return json?.energy?.returned_total;
		case "gas_delivered": return json?.gas?.delivered;
		case "gas_delivered_timestamp": return json?.gas?.timestamp;
		case "water": return json?.water?.delivered;
		case "water_delivered_ts": return json?.water?.timestamp;
		case "peak_pwr_last_q": return json?.peak?.last_q;
		case "highest_peak_pwr": return json?.peak?.highest;
		default: return undefined;
	}
}

function hasHistoryData(data) {
	return data && Array.isArray(data.data) && data.data.length > 0;
}

function localStorageBoolean(key) {
	const value = localStorage.getItem(key);
	if (value === null) return null;
	return asBoolean(value, false);
}

function loadDashboardPreferences() {
	const actWatt = localStorageBoolean(LS_ACT_WATT);
	if (actWatt !== null) Act_Watt = actWatt;

	const storedPresentationType = localStorage.getItem(LS_PRESENTATION);
	if (storedPresentationType == "GRAPH" || storedPresentationType == "TAB") {
		presentationType = storedPresentationType;
	}
	const storedHistoryGraphOrder = localStorage.getItem(LS_HIST_GRAPH_ORDER);
	if (storedHistoryGraphOrder == "NEW_TO_OLD" || storedHistoryGraphOrder == "OLD_TO_NEW") {
		historyGraphOrder = storedHistoryGraphOrder;
	}
	try {
		dashboardWidgetPrefs = JSON.parse(localStorage.getItem(LS_DASH_WIDGETS) || "{}");
	} catch (e) {
		dashboardWidgetPrefs = {};
	}
	updateDashboardControls();
	updateBrowserSettingsControls();
}

function updateDashboardControls() {
	const editButton = document.getElementById("dashEditMode");
	const wattButton = document.getElementById("dashActWatt");
	if (editButton) editButton.classList.toggle("active", dashboardEditMode);
	[wattButton].forEach(button => {
		if (!button) return;
		button.classList.toggle("active", Act_Watt);
		button.textContent = Act_Watt ? "Watt" : "kW";
	});
	const dashboardPowerUnit = document.getElementById("dsh-power");
	if (dashboardPowerUnit) dashboardPowerUnit.textContent = powerUnit();
	const accuPowerLabel = document.getElementById("dash-accu-power-label");
	if (accuPowerLabel) {
		accuPowerLabel.textContent = t("lbl-today-kw").replace(/\[[^\]]+\]/, `[${powerUnit()}]`);
	}
	const dashTab = document.getElementById("DashTab");
	if (dashTab) dashTab.classList.toggle("dashboard-editing", dashboardEditMode);
}

function widgetIsEnabled(id) {
	return dashboardWidgetPrefs[id] !== false;
}

function saveDashboardWidgets() {
	localStorage.setItem(LS_DASH_WIDGETS, JSON.stringify(dashboardWidgetPrefs));
}

function setDashboardWidgetAvailable(id, available) {
	const widget = document.getElementById(id);
	if (!widget) return;
	widget.dataset.available = available ? "true" : "false";
	applyDashboardWidgetState(id);
}

function applyDashboardWidgetState(id) {
	const widget = document.getElementById(id);
	if (!widget) return;
	const available = widget.dataset.available === "true";
	const enabled = widgetIsEnabled(id);
	widget.classList.toggle("widget-hidden", available && !enabled);
	const displayType = id == "dash_eid" ? "flex" : "block";
	widget.style.display = available && (enabled || dashboardEditMode) ? displayType : "none";
}

function applyAllDashboardWidgetStates() {
	DASHBOARD_WIDGET_IDS.forEach(applyDashboardWidgetState);
}

function resetDashboardWidgetAvailability() {
	DASHBOARD_WIDGET_IDS.forEach(id => {
		const widget = document.getElementById(id);
		if (widget) widget.dataset.available = "false";
	});
}

function toggleDashboardEditMode() {
	dashboardEditMode = !dashboardEditMode;
	updateDashboardControls();
	applyAllDashboardWidgetStates();
}

function handleDashboardWidgetClick(event) {
	if (!dashboardEditMode) return;
	if (event.target.closest("button, input, select, .dashboard-widget-option")) return;
	const widget = event.target.closest("[data-widget]");
	if (!widget || widget.dataset.available !== "true") return;
	event.preventDefault();
	event.stopPropagation();
	const id = widget.dataset.widget;
	dashboardWidgetPrefs[id] = !widgetIsEnabled(id);
	saveDashboardWidgets();
	applyDashboardWidgetState(id);
}

function formatPowerValue(value) {
	if (Act_Watt) return Number(value * 1000).toFixed(0);
	return Number(value).toLocaleString("nl", {minimumFractionDigits: 3, maximumFractionDigits: 3});
}

function powerUnit() {
	return Act_Watt ? "Watt" : "kW";
}

function actualValueAndUnit(item, field) {
	if (item === "electricity_tariff") {
		return {
			value: formatValueLocale(field?.value, 0, 0),
			unit: field?.unit
		};
	}
	if (field?.unit == "kW") {
		return {
			value: formatPowerValue(asNumber(field.value)),
			unit: powerUnit()
		};
	}
	return {
		value: formatValue(field?.value),
		unit: field?.unit
	};
}

function toggleDashboardWatt() {
	Act_Watt = !Act_Watt;
	localStorage.setItem(LS_ACT_WATT, Act_Watt ? "true" : "false");
	updateDashboardControls();
	if (activeTab == "bDashTab") UpdateDash();
	if (activeTab == "bActualTab") refreshSmActual();
}

function setHistoryGraphOrder(order) {
	if (order != "OLD_TO_NEW") order = "NEW_TO_OLD";
	historyGraphOrder = order;
	localStorage.setItem(LS_HIST_GRAPH_ORDER, historyGraphOrder);
	updateBrowserSettingsControls();
	if (presentationType == "GRAPH") {
		if (activeTab == "bHoursTab") refreshHistData("Hours");
		if (activeTab == "bDaysTab") refreshHistData("Days");
		if (activeTab == "bMonthsTab") refreshHistData("Months");
	}
}

function toggleHistoryGraphOrder() {
	setHistoryGraphOrder(historyGraphOrder == "OLD_TO_NEW" ? "NEW_TO_OLD" : "OLD_TO_NEW");
}

function updateBrowserSettingsControls() {
	document.querySelectorAll(".history-order-toggle").forEach(button => {
		const oldToNew = historyGraphOrder == "OLD_TO_NEW";
		button.style.display = presentationType == "GRAPH" ? "inline-flex" : "none";
		button.classList.toggle("active", oldToNew);
		button.title = oldToNew
			? t("tip-history-graph-old-to-new")
			: t("tip-history-graph-new-to-old");
		const label = button.querySelector(".history-order-label");
		if (label) label.textContent = oldToNew
			? t("lbl-history-order-old-to-new-short")
			: t("lbl-history-order-new-to-old-short");
	});
}

//============================================================================  
  
function SetOnSettings(json) {
	// Initiele detectie: water, gas, teruglevering
	if (!HeeftGas && !IgnoreGas) {
		const hasGasValue = hasValidMeterValue(dashMetric(json, "gas_delivered"));
		const gasTimestamp = meterString(dashMetric(json, "gas_delivered_timestamp"), "");
		const hasGasTimestamp = gasTimestamp.trim() !== "" && gasTimestamp !== "-";
		HeeftGas = hasGasValue || hasGasTimestamp;
	}
	HeeftWater = settingsWaterEnabled(objDAL?.getDeviceSettings?.()) || settingsWaterEnabled(json);

	if (!Injection) {
		const returnedEnergy = totalEnergyValue(json, "energy_returned_total", "energy_returned_tariff1", "energy_returned_tariff2", NaN);
		Injection = Number.isNaN(returnedEnergy) ? false : returnedEnergy;
	}
	Injection = Injection && !IgnoreInjection;

	// Fasebepaling voor slimme meter
	if (Dongle_Config !== "p1-q") {
		Phases = 1;
		if (hasValidMeterValue(dashMetric(json, "current_l2"))) Phases++;
		if (hasValidMeterValue(dashMetric(json, "current_l3"))) Phases++;
	}

	// Verberg historische weergave indien uitgeschakeld
	if (!EnableHist) {
		["bHoursTab", "bDaysTab", "bMonthsTab", "l3"].forEach(id => {
			document.getElementById(id).style.display = "none";
		});
	}

	// Kolommen tonen/verbergen op basis van beschikbaarheid
	const showCols = (table, cols, condition) => cols.forEach(col => show_hide_column(table, col, condition));

	applyShowCols(HeeftWater, [
	  ['lastHoursTable', [4]],
	  ['lastDaysTable', [4]]
	]);

// 	showCols('lastHoursTable',  [4], HeeftWater);
// 	showCols('lastDaysTable',   [4], HeeftWater);
// 	showCols('lastMonthsTable', [13, 14, 15, 16], HeeftWater);

	if (Dongle_Config !== "p1-q") {
		applyShowCols(HeeftGas, [
		  ['lastHoursTable', [3]],
		  ['lastDaysTable', [3]],
		  ['lastMonthsTableCosts', [3,8]]
		]);
// 
// 		showCols('lastHoursTable',  [3], HeeftGas);
// 		showCols('lastDaysTable',   [3], HeeftGas);
// 		showCols('lastMonthsTable', [9, 10, 11, 12], HeeftGas);
// 		showCols('lastMonthsTableCosts', [3, 8], HeeftGas);
	}

	applyShowCols(Injection, [
	  ['lastHoursTable', [2]],
	  ['lastDaysTable', [2]]
	]);

// 	showCols('lastHoursTable',  [2], Injection);
// 	showCols('lastDaysTable',   [2], Injection);
// 	showCols('lastMonthsTable', [5, 6, 7, 8], Injection);

	// Specifieke aanpassing voor p1-q dongle
	if (Dongle_Config === "p1-q") {
// 		showCols('lastHoursTable', [1], false);
// 		showCols('lastDaysTable',  [1], false);
		
		applyShowCols(false, [
		  ['lastHoursTable', [1]],
		  ['lastDaysTable', [1]],
		]);
		
		setDashboardWidgetAvailable("l1", false);
		setDashboardWidgetAvailable("l3", false);
		setDashboardWidgetAvailable("l8", true);

		document.querySelectorAll('.mbus-name').forEach(e => e.innerHTML = "Warmte<br>(GJ)");
		document.querySelectorAll('.mbus-unit').forEach(e => e.innerHTML = "(GJ)");
	}
}

function UpdateAccu(){
	let json = objDAL.getAccu();
	"active" in json ? AccuActive=json.active : AccuActive = false;
	console.log("AccuActive: "+ AccuActive);
	if ( AccuActive ) {		
		console.log("parsed response: "+ JSON.stringify(json));
		console.log("json.status: "+ json.status);
		console.log("json.unit: "+ json.unit);
		console.log("json.currentPower: "+ json.currentPower);
		console.log("json.chargeLevel: "+ json.chargeLevel);				
		trend_accu.data.datasets[0].data=[json.chargeLevel,100-json.chargeLevel];	
		trend_accu.options.title.text = Number(json.chargeLevel).toLocaleString('nl-NL', {minimumFractionDigits: 0, maximumFractionDigits: 0} )+" %";
		trend_accu.update();
		document.getElementById('dash_accu_p').innerHTML = formatPowerValue(json.currentPower);
		const statusKey = `accu-status-${String(json.status || "idle").toLowerCase()}`;
		document.getElementById('accu-status').innerHTML = t(statusKey);
		setDashboardWidgetAvailable("dash_accu", true);
	} else {
		setDashboardWidgetAvailable("dash_accu", false);
	}
 }

//============================================================================  
function UpdateSolar(){

	let json = objDAL.getSolar();
	"active" in json ? SolarActive=json.active : SolarActive = false;
	console.log("SolarActive: "+ SolarActive);
	if ( SolarActive ) {		
		console.log("parsed response: "+ JSON.stringify(json));
		console.log("json.total.daily: "+ json.total.daily);
		console.log("json.total.actual: "+ json.total.actual);
		console.log("json.Wp: "+ json.Wp);
		const actual = json.total.actual;
		const gaugePower = Math.min(Math.max(0, Number(actual) || 0), json.Wp);
		trend_solar.data.datasets[0].data=[gaugePower,Math.max(0,json.Wp-gaugePower)];
		trend_solar.options.title.text = actual == null ? t("solar-unavailable")
			: Number(actual).toLocaleString('nl-NL', {minimumFractionDigits: 0, maximumFractionDigits: 0} )+" W";
		const title = document.getElementById('dash_solar_title');
		if (title) {
			title.dataset.i18nKey = json.hybrid ? "dsh-inverter-power" : "dsh-solar-production";
			title.textContent = t(title.dataset.i18nKey);
		}
		trend_solar.update();
		const daily = document.getElementById('dash_solar_p');
		const dailyUnavailable = json.total.daily == null || json.daily_available === false;
		daily.textContent = dailyUnavailable ? t("solar-unavailable") : formatValue(json.total.daily/1000.0);
		daily.classList.toggle("solar-unavailable", dailyUnavailable);
		refreshSolarSelfUse();
		setDashboardWidgetAvailable("dash_solar", true);
	} else {
		setDashboardWidgetAvailable("dash_solar", false);
	}
 }

//============================================================================  

function nrgm_start_stop(cmd){	
	fetch(APIHOST+"/pair?cmd="+cmd, {"setTimeout": 5000})
      .then(response => response.json())
      .then()
    nrgm_getstatus();
	NRGStatusTimer = setInterval(nrgm_getstatus, 5000); //every 5 sec
}

function nrgm_getstatus(){
	document.getElementById('nrgstatus').innerHTML = "ophalen...";  
	
	fetch(APIHOST+"/pair?cmd=status", {"setTimeout": 5000})
      .then(response => response.json())
      .then(json => {
        console.log("parsed response: "+ JSON.stringify(json));
		let nrgstatus;
        if ( "status" in json ) {
        	switch(json.status) {
			  case 0: //_INACTIVE
				nrgstatus = "INACTIEF";
				break;
			  case 1: //_WAITING
				nrgstatus = "WACHT OP AANMELDEN...";
				break;
			  case 2://_PAIRING
				nrgstatus = "BEZIG MET AANMELDEN";
				break;
			  case 3://_CONFIRMED
				nrgstatus = "<FONT COLOR='#70ac4d'>GEKOPPELD";
				clearInterval(NRGStatusTimer);
				break;
			}
        
        	document.getElementById('nrgstatus').innerHTML = nrgstatus;
        }	
        if ( "client" in json && json.client.length) {
        	document.getElementById('nrghost').innerHTML = json.client;
        }
      })
      .catch(function(error) {
      console.log(error);
      	document.getElementById('nrgstatus').innerHTML = "Fout - Probeer opnieuw!";
      });
}

function ProcessEIDClaim(json){
	if ( "webhookUrl" in json ) {
		document.getElementById('status').innerHTML = "<FONT COLOR='#70ac4d'>" + t('eid-status-coupled');
		document.getElementById('claim').style.display = 'none';
	}	
	if ( "claimUrl" in json ) {
		document.getElementById('status').innerHTML = "<FONT COLOR='RED'>Waiting for Activation";
		document.getElementById('claimurl').innerHTML = "<a href='" + json.claimUrl +"'target='_blank'>Activeer koppeling<i class='iconify' data-icon='mdi-external-link'></i></a>";
		document.getElementById('claim').style.display = 'block';
	}

}

function ProcessEIDPlanner(jsonData){
	console.log("process EID Planner");
// 	jsonData = {"h_start":21,"data":[1,1,1,1,2,2,2,2,2,1]}
	if (!jsonData || !Array.isArray(jsonData.data) || jsonData.data.length == 0) {
		eid_planner_enabled = false;
		setDashboardWidgetAvailable("dash_eid", false);
		return;
	}

	eid_planner_enabled = true;
	setDashboardWidgetAvailable("dash_eid", true);
	
	const kleurMapping = [
	{ kleur: "red", tekst: "ZEER SLECHT MOMENT" },
	{ kleur: "orange", tekst: "SLECHT MOMENT" },
	{ kleur: "grey", tekst: "NEUTRAAL" },
	{ kleur: "lightgreen", tekst: "GOED MOMENT" },
	{ kleur: "green", tekst: "ZEER GOED MOMENT" },
	];
	
	const huidigeUur = new Date().getHours();
	const offset = Math.max(0, huidigeUur - jsonData.h_start);
	const slicedData = jsonData.data.slice(offset, offset + 8);
	
	const container = document.getElementById("stroomplanner-hours");
	const footer = document.getElementById("stroomplanner-footer");
	
	container.innerHTML = "";
	footer.innerHTML = "";
	
	const eersteWaarde = slicedData[0];
	const kleurClass = kleurMapping[eersteWaarde].kleur;
	const tekstOmschrijving = kleurMapping[eersteWaarde].tekst;
	
	let duur = 1;
	for (let i = 1; i < slicedData.length; i++) {
	if (slicedData[i] === eersteWaarde) {
	  duur++;
	} else {
	  break;
	}
	}
	
	const vanUur = jsonData.h_start + offset;
	const totUur = (vanUur + duur) % 24;
	
	footer.innerHTML = `
	<span class="dot ${kleurClass}"></span> 
	Nu tot ${totUur}u: <strong>${tekstOmschrijving}</strong>
	`;
	
	// fill hours 
	slicedData.forEach((value, index) => {
	const kleur = kleurMapping[value].kleur;
	const uur = (jsonData.h_start + offset + index) % 24;
	
	const div = document.createElement("div");
	div.className = `eid-hour ${kleur}`;
	div.textContent = `${uur}u`;
	container.appendChild(div);
	});
	
}

function getclaim(){
	document.getElementById('status').textContent = t('eid-status-loading');
	objDAL.refreshEIDClaim();
}

//============================================================================  

function parseVersionManifest(json)
{	
	console.log("json.version:" + json.version + " firmwareVersion: "+ firmwareVersion);
	if ( json.version != "" && firmwareVersion != "") {
	  if ( firmwareVersion < (json.major*10000 + 100 * json.minor + json.fix) ) 
		document.getElementById('message').innerHTML = "Software versie " + json.version + " beschikbaar";
	  else document.getElementById('message').innerHTML = "";
	}
	if (objDAL?.devinfo && Object.keys(objDAL.devinfo).length) {
	  renderDeviceInformation(objDAL.devinfo, json);
	}
}

function refreshDashboard(json){
	updateDashboardControls();
	
	let Parr=[3],Parra=[3],Parri=[3], Garr=[3],Warr=[3];
	const dash = key => dashMetric(json, key);

		//-------CHECKS

		SetOnSettings(json);
		const timestampValue = meterString(dash("timestamp"), "-");
		if (timestampValue == "-") {
			console.log("timestamp missing : p1 data incorrect!");
			return;
		}

		const dayKey = getTimestampDayKey(timestampValue);
		if (!DayEpoch && dayKey) {
			DayEpoch = dayKey;
			if (EnableHist) objDAL.ensureDashHist();
		} else if (dayKey && DayEpoch !== dayKey) {
			resetDailyHistoryBuffers();
			Pi_today = 0;
			Pd_today = 0;
			if (EnableHist) objDAL.ensureDashHist(true);
			DayEpoch = dayKey;
		}
		
		//-------TOON METERS
		document.getElementById("w8api").style.display = "none"; //hide wait message
		document.getElementById("inner-dash").style.display = "flex"; //unhide dashboard
		resetDashboardWidgetAvailability();
		setDashboardWidgetAvailable("l1", true);
		setDashboardWidgetAvailable("l3", true);
		if (Injection) {		
			setDashboardWidgetAvailable("l5", true);
			setDashboardWidgetAvailable("l6", true);
			document.getElementById("Ph").innerHTML = "<span class='iconify' data-icon='mdi-lightning-bolt'></span>" + t('lbl-net-use');
		}
		if (HeeftGas && EnableHist && (Dongle_Config != "p1-q") && !IgnoreGas) setDashboardWidgetAvailable("l4", true);
		if (HeeftWater && EnableHist) { 
			setDashboardWidgetAvailable("l7", true);
		}
		const peakLast = meterValue(dash("peak_pwr_last_q"), NaN);
		const peakHighest = meterValue(dash("highest_peak_pwr"), NaN);
		const hasPeakData = !Number.isNaN(peakLast) && !Number.isNaN(peakHighest);
		if (hasPeakData) setDashboardWidgetAvailable("dash_peak", true);

		//------- EID Planner
		if ( eid_planner_enabled ) {
			setDashboardWidgetAvailable("dash_eid", true);
		}
		
		//-------Kwartierpiek
		if (hasPeakData) {
			document.getElementById("peak_month").innerHTML = formatValue(peakHighest);
			document.getElementById("dash_peak_delta").innerText = formatValue(peakHighest - peakLast);
			trend_peak.data.datasets[0].data=[peakLast, peakHighest - peakLast];	
			trend_peak.update();
			if (peakLast > 0.75 * peakHighest ) trend_peak.data.datasets[0].backgroundColor = ["#dd0000", "rgba(0,0,0,0.1)"];
			else trend_peak.data.datasets[0].backgroundColor = ["#009900", "rgba(0,0,0,0.1)"];
		}
		
		//-------VOLTAGE
		let v1 = 0, v2 = 0, v3 = 0;
		v1 = meterValue(dash("voltage_l1"), 0); 
		v2 = meterValue(dash("voltage_l2"), 0);
		v3 = meterValue(dash("voltage_l3"), 0);


		// A separate water sensor and the smart-meter voltage can coexist.
		if (v1) {
			setDashboardWidgetAvailable("l2", true);
			document.getElementById("fases").innerHTML = Phases;
			
      let Vmin_now = v1;
      let Vmax_now = v1;
      if( Phases != 1){
			  Vmin_now = math.min(v1, v2, v3);
			  Vmax_now = math.max(v1, v2, v3);
      }
			
			//min - max waarde
			if (minV == 0.0 || Vmin_now < minV) { minV = Vmin_now; }
			if (Vmax_now > maxV) { maxV = Vmax_now; }

			//update gauge
			gaugeV.data.datasets[0].data=[v1-207,253-v1];
			if (v2) gaugeV.data.datasets[1].data=[v2-207,253-v2];
			if (v3) gaugeV.data.datasets[2].data=[v3-207,253-v3];
			gaugeV.update();
		}
		//-------ACTUAL
		//afname of teruglevering bepalen en signaleren
		let TotalKW	= meterValue(dash("power_delivered"), 0) - meterValue(dash("power_returned"), 0);

		if ( TotalKW <= 0 ) { 
// 			TotalKW = -1.0 * json.power_returned.value;
			document.getElementById("power_delivered_l1h").style.backgroundColor = "green";
// 			document.getElementById("Ph").style.backgroundColor = "green";
		} else
		{
// 			TotalKW = json.power_delivered.value;
			if (Injection) {
				document.getElementById("power_delivered_l1h").style.backgroundColor = "red";
// 				document.getElementById("Ph").style.backgroundColor = "red";
			}
			else document.getElementById("power_delivered_l1h").style.backgroundColor = "#314b77";
		}
		
		//update gauge
		const currentL1 = meterValue(dash("current_l1"), NaN);
		const currentL2 = meterValue(dash("current_l2"), 0);
		const currentL3 = meterValue(dash("current_l3"), 0);
		if ( !Number.isNaN(currentL1) ) {
		TotalAmps = currentL1 + currentL2 + currentL3;

		gauge3f.data.datasets[0].data=[currentL1, AMPS - currentL1];
		if (Phases == 2) {
			gauge3f.data.datasets[1].data=[currentL2, AMPS - currentL2];
			document.getElementById("f2").style.display = "inline-block";
			document.getElementById("v2").style.display = "inline-block";
			}
		if (Phases == 3) {
			gauge3f.data.datasets[1].data=[currentL2, AMPS - currentL2];
			document.getElementById("f2").style.display = "inline-block";
			document.getElementById("v2").style.display = "inline-block";
			
			gauge3f.data.datasets[2].data=[currentL3, AMPS - currentL3];
			document.getElementById("f3").style.display = "inline-block";
			document.getElementById("v3").style.display = "inline-block";
			}
		} else {
			// current is missing = calc current based on actual power		
			TotalAmps = Number(Math.abs(TotalKW)*1000/230).toFixed(0);
			gauge3f.data.datasets[0].data=[TotalAmps,AMPS-TotalAmps];
		};	
		
		gauge3f.options.title.text = Number(TotalAmps).toFixed(2) + " A";
		gauge3f.update();

		//update actuele vermogen			
		document.getElementById("power_delivered").innerHTML = formatPowerValue(TotalKW);
		document.getElementById("dsh-power").textContent = powerUnit();

		//vermogen min - max bepalen
		let nvKW= TotalKW; 
		if (minKW == 0.0 || nvKW < minKW) { minKW = nvKW;}
		if (nvKW> maxKW){ maxKW = nvKW; }
				
    // stop here if there is no history enabled
		if (!EnableHist) {
		  Spinner(false);
		  applyAllDashboardWidgetStates();
		  return;
		}

		if (!DailyHistoryReady) {
		  if (dashboardHistoryFallback.json) loadDashboardHistoryFallback();
		  Pi_today = 0;
		  Pd_today = 0;
		  resetDashboardDailyValues();
		  refreshSolarSelfUse();
		  Spinner(false);
		  applyAllDashboardWidgetStates();
		  return;
		}
		
    //-------VERBRUIK METER	
		if (Dongle_Config != "p1-q") {

      //bereken verschillen afname, teruglevering en totaal
      let nPA = totalEnergyValue(json, "energy_delivered_total", "energy_delivered_tariff1", "energy_delivered_tariff2", 0);
      let nPI = totalEnergyValue(json, "energy_returned_total", "energy_returned_tariff1", "energy_returned_tariff2", 0);
      Parra = calculateDifferences( nPA, hist_arrPa, 1);
      Parri = calculateDifferences( nPI, hist_arrPi, 1);
      for(let i=0;i<3;i++){ Parr[i]=Parra[i] - Parri[i]; }

      //dataset berekenen voor Ptotaal      
      updateGaugeTrend(trend_p, Parr);
      document.getElementById("P").innerHTML = formatValue( Parr[0] );
      const netUsageTitle = document.querySelector("#l3 h1");
      if (netUsageTitle) {
        netUsageTitle.style.backgroundColor = (Parr[0] < 0) ? "green" : "red";
      }
      
		  Pi_today = Parri[0];
		  Pd_today = Parra[0];
		  refreshSolarSelfUse();
	        
      if (Injection) 
      {
        //-------INJECTIE METER
        updateGaugeTrend(trend_pi, Parri);
        document.getElementById("Pi").innerHTML = formatValue( Parri[0] );

        //-------AFNAME METER	
        updateGaugeTrend(trend_pa, Parra);
        document.getElementById("Pa").innerHTML = formatValue( Parra[0] );
      }
		} //!= p1-q
		
    //-------GAS	
			if ( HeeftGas && hasValidMeterValue(dash("gas_delivered")) && (Dongle_Config != "p1-q") ) 
		{
      Garr = calculateDifferences(meterValue(dash("gas_delivered"), 0), hist_arrG, 1);
      updateGaugeTrend(trend_g, Garr);
			document.getElementById("G").innerHTML = formatValue(Garr[0]);
		}
		
		//-------WATER	
			if (HeeftWater && hasValidMeterValue(dash("water"))) 
		{
      Warr = calculateDifferences(meterValue(dash("water"), 0), hist_arrW, 1000);
      updateGaugeTrend(trend_w, Warr);
			document.getElementById("W").innerHTML = Number(Warr[0]).toLocaleString();
		}
				
		//-------HEAT
		if (Dongle_Config == "p1-q") 
		{
      Garr = calculateDifferences(meterValue(dash("gas_delivered"), 0), hist_arrG, 1000);
      updateGaugeTrend(trend_q, Garr);
			document.getElementById("Q").innerHTML = Number(Garr[0]).toLocaleString("nl", {minimumFractionDigits: 0, maximumFractionDigits: 0} );
		}
	
	if ( SolarActive ) UpdateSolar();
	// Always check: a Victron battery can become available after the dashboard loaded.
	UpdateAccu();
	applyAllDashboardWidgetStates();

}

//============================================================================   
function UpdateDash()
{	
	console.log("Update dash");
	if (objDAL.getDashLive()?.timestamp) refreshDashboard(objDAL.getDashLive());
}

function dashboardHistoryDayKey(day, offset = 0) {
	if (!/^\d{6}$/.test(day)) return "";
	const date = new Date(Date.UTC(2000 + Number(day.slice(0, 2)), Number(day.slice(2, 4)) - 1, Number(day.slice(4, 6)) + offset));
	return date.toISOString().slice(2, 10).replace(/-/g, "");
}

function validDashboardHistoryRecord(record, day) {
	return /^\d{8}$/.test(record?.date) && record.date !== "20000000"
		&& (!day || record.date.slice(0, 6) === day);
}

function loadDashboardHistoryFallback() {
	const state = dashboardHistoryFallback;
	if (!state.day || state.data || state.pending || Date.now() < state.retryAfter) return;
	state.pending = true;
	// Raw history uses unscaled kWh, unlike the dashboard API. Scale only when
	// applying it, using the same CT/VT factor as the history pages.
	fetch("/RNGdays.json", {cache: "no-store"})
		.then(response => {
			if (!response.ok) throw new Error("HTTP " + response.status);
			return response.json();
		})
		.then(data => {
			if (!Array.isArray(data?.data)) throw new Error("Missing day history");
			const yesterday = dashboardHistoryDayKey(state.day, -1);
			if (!data.data.some(record => validDashboardHistoryRecord(record, yesterday)
				&& Array.isArray(record.values) && record.values.length >= 6
				&& record.values.slice(0, 6).every(Number.isFinite))) {
				throw new Error("Missing dashboard baseline");
			}
			state.data = data.data;
			if (dashboardHistoryFallback === state && state.json) applyDashHistory(state.json);
		})
		.catch(error => {
			state.retryAfter = Date.now() + 30000;
			console.log("Dashboard history fallback: " + error.message);
		})
		.finally(() => { state.pending = false; });
}

function applyDashHistory(json) {
	let days = json?.days || [];
	let ready = json?.ready !== false;
	// Only memory payloads need the compatibility fallback. Disk history already
	// enters here from refreshHistData(), with its energy values scaled.
	if (json?.source !== "file") {
		const timestamp = objDAL.getDashLive()?.timestamp?.value ?? objDAL.getDashLive()?.timestamp;
		const day = typeof timestamp === "string" && /^\d{6}/.test(timestamp) ? timestamp.slice(0, 6)
			: (validDashboardHistoryRecord(days[0]) ? days[0].date.slice(0, 6) : "");
		if (day && !validDashboardHistoryRecord(days[1], dashboardHistoryDayKey(day, -1))) {
			if (dashboardHistoryFallback.day !== day) {
				dashboardHistoryFallback = {day, data: null, pending: false, retryAfter: 0, json: null};
			}
			dashboardHistoryFallback.json = json;
			if (!dashboardHistoryFallback.data) {
				DailyHistoryReady = false;
				loadDashboardHistoryFallback();
				return;
			}
			days = Array.from({length: 4}, (_, i) => {
				const key = dashboardHistoryDayKey(day, -i);
				if (validDashboardHistoryRecord(days[i], key)) return days[i];
				const record = dashboardHistoryFallback.data.find(record => validDashboardHistoryRecord(record, key));
				return record && {...record, values: record.values.map((value, index) => index < 4 ? value * MeterEnergyFactor : value)};
			});
			ready = true;
		} else {
			dashboardHistoryFallback.json = null;
		}
	}
	if (!ready || !days.length) {
		DailyHistoryReady = false;
		return;
	}

	for (let i = 0; i < 4; i++) {
		const record = days[i];
		const values = record?.values || [];
		const valid = /^\d{8}$/.test(record?.date) && record.date !== "20000000";
		const value = index => valid && Number.isFinite(values[index]) ? values[index] : null;
		const total = (a, b) => value(a) !== null && value(b) !== null ? value(a) + value(b) : null;
		hist_arrG[i] = value(4);
		hist_arrW[i] = value(5);
		hist_arrPa[i] = total(0, 1);
		hist_arrPi[i] = total(2, 3);
	}
	DailyHistoryReady = [hist_arrPa, hist_arrPi, hist_arrG, hist_arrW].some(values => values[0] !== null || values[1] !== null);

	if (activeTab === "bDashTab" && objDAL.getDashLive()?.timestamp) {
		refreshDashboard(objDAL.getDashLive());
	}
}

//bereken verschillen gas, afname, teruglevering en totaal
function calculateDifferences(curval, hist_arr, factor)
{
  let out = [];
  for(let i=0; i<3; i++)
  {
    // Missing records are not zero meter readings. Older firmware can publish
    // only today's snapshot after FirstUse; use that as a partial-day baseline.
    const start = i === 0 && !Number.isFinite(hist_arr[1]) ? hist_arr[0] : hist_arr[i+1];
    const end = i === 0 ? curval : hist_arr[i];
    out[i] = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) * factor) : 0;
  }
  return out;
}
//update dataset and update gauge 
function updateGaugeTrend(objGauge, arr)
{
  let nMax = math.max(arr);
  for(let i=0; i<3; i++){
    objGauge.data.datasets[i].data = [ Number(arr[i]).toFixed(1), Number(nMax-arr[i]).toFixed(1) ];
  }
  objGauge.update();
}
	


//create all chart-based gauges
function createDashboardGauges()
{
	trend_p 	= new Chart(document.getElementById("container-3"), cfgGaugeELEKTRA);
	trend_pi 	= new Chart(document.getElementById("container-5"), cfgGaugeELEKTRA2);
	trend_pa 	= new Chart(document.getElementById("container-6"), cfgGaugeELEKTRA3);
	trend_g 	= new Chart(document.getElementById("container-4"), cfgGaugeGAS);
	trend_q 	= new Chart(document.getElementById("container-q"), cfgGaugeWARMTE);
	trend_w 	= new Chart(document.getElementById("container-7"), cfgGaugeWATER);
	gauge3f 	= new Chart(document.getElementById("gauge3f"),     cfgGauge3F);
	gaugeV 		= new Chart(document.getElementById("gauge-v"),     cfgGaugeVOLTAGE);
	trend_solar	= new Chart(document.getElementById("container-solar"), cfgGaugeSolar);	
	trend_accu	= new Chart(document.getElementById("container-accu"), cfgGaugeAccu);	
	trend_peak	= new Chart(document.getElementById("container-peak"), cfgGaugePeak);	
}

function RedirectBtn(){

setTimeout(mijnFunctie, 2000);
}

//main entry point from DSMRindex.html or window.onload
function bootsTrapMain() 
{
  console.log("bootsTrapMain()");
  showTabSection(tabSectionFromHash());
//   loadIcons();

	//get and set locale
	locale = localStorage.getItem('locale') || 'nl'; 
	console.log("!-- localstorage: "+ locale);
	loadTranslations(locale); 
	document.getElementById("languageSelector").value = locale;
	loadDashboardPreferences();

	createDashboardGauges();

	handle_menu_click();
	document.getElementById("inner-dash").addEventListener("click", handleDashboardWidgetClick, true);
	//init DAL
	initDAL(updateFromDAL);

	    setMonthTableType();
	    initActualGraph();
	    setPresentationType(presentationType);
		tabNavigationReady = true;
		
	  //goto tab after reload FSExplorer
  	if ( location.hash ) {
		const hashPart = location.hash.substring(1); // strip '#'
		const [cmd, paramString] = hashPart.split("?");
		const params = new URLSearchParams(paramString || "");
	
		console.log("hash command:", cmd);
		console.log("hash params:", paramString);
	
		switch (cmd) {
			case "UpdateStart":
				UpdateStart(paramString);				
				break;
			case "Logout":
				console.log("logout : " + "http://logout:logout@ultra-dongle.local/#Logout" );
				location.href = "http://logout:logout@ultra-dongle.local/";
				break;				
			case "Redirect":
				handleRedirect();
				break;
	
			case "Updating":
				console.log("Updaten bezig...");
				break;
	
				default:
					updateTabFromHash();
			}
		} else {
			updateTabFromHash();
		}
    document.getElementById('dongle_io').addEventListener('input', NTSWupdateVisibility);
 	
 	BurnupBootstrap();
 	
  } // bootsTrapMain()
  
  
  //handles all redirects
  function handleRedirect(){
	console.log("location-handle: " + location.hash.split('msg=')[1]);
	//close all sections
   	let elements = document.getElementsByClassName("tabName");
    for (let i = 0; i < elements.length; i++){
        elements[i].style.display = "none";
    }
    //open only redirect section
	document.getElementById("Redirect").style.display = "block";
   	
   	if (location.hash.split('msg=')[1] == "RebootOnly"){  document.getElementById("RedirectMessage").innerHTML = "Het systeem wordt opnieuw gestart...";}
   	else if (location.hash.split('msg=')[1] == "RebootResetWifi"){  document.getElementById("RedirectMessage").innerHTML = "Het systeem wordt opnieuw gestart... Stel hierna het wifi netwerk opnieuw in. zie handleiding.";}   	
   	else if (location.hash.split('msg=')[1] == "NoUpdateServer"){  document.getElementById("RedirectMessage").innerHTML = "Het systeem wordt opnieuw gestart... Er is geen update mogelijkheid beschikbaar";} 
   	else if (location.hash.split('msg=')[1] == "Update"){  document.getElementById("RedirectMessage").innerHTML = "Het systeem wordt vernieuwd en daarna opnieuw gestart";} 

	setInterval(function() {
		let div = document.querySelector('#counter');
		let count = div.textContent * 1 - 1;
		div.textContent = count;
		if (count <= 0) {
			window.location.replace("/");
		}
	}, 1000);
}

  //============================================================================ 
  //shows or hide spinner   
  function Spinner(show) {
	if (show) {
		document.getElementById("loader").removeAttribute('hidden');
		setTimeout(() => { document.getElementById("loader").setAttribute('hidden', '');}, 5000);
	} else document.getElementById("loader").setAttribute('hidden', '');
  }
  
  //============================================================================  
  // shows or hide table column v1
  function show_hide_column(table, col_no, do_show) {
   let tbl = document.getElementById(table);
   if (!tbl) return;
   let col = tbl.getElementsByTagName('col')[col_no];
   if (col) {
     col.style.visibility = "";
     col.style.display = do_show ? "" : "none";
   }
   tbl.querySelectorAll('tr').forEach(row => {
     const cell = row.children[col_no];
     if (cell) cell.style.display = do_show ? "" : "none";
   });
}

//============================================================================  
// show or hides table column v2
function show_hide_column2(table, col_no, do_show) {

    let tbl  = document.getElementById(table);
    let rows = tbl.getElementsByTagName('tr');
// 	console.log("rows: " + rows.length);
      let cels, header;
    for (let row=0; row<rows.length;row++) {
      if ( document.getElementById('mCOST').checked ) { 
      	header = 0; 
      	if (row == rows.length-1) continue;
      } else {
		  if ( (activeTab == "bMonthsTab") && ( row < 2 )) header = row; else header = 0;
		  if ( (activeTab == "bMonthsTab") && ( row == 0 )) continue;
      }
      if (row == header) cels = rows[row].getElementsByTagName('th')
      else cels = rows[row].getElementsByTagName('td');
      if (cels.length) cels[col_no].style.display=do_show?"block":"none";
    }
  }
  
  
  //============================================================================  
	function NetSwitchUpdateBar() {
		if (!document.getElementById("switch_on")) return;
		let switchOn = document.getElementById("switch_on").value === "true";
		let actionLabel = switchOn ? "ON" : "OFF";
		let oppositeLabel = switchOn ? "OFF" : "ON";
		document.getElementById("netSwitchOffState").innerText = oppositeLabel;
		let thresholdOn = Math.max(0, parseInt(document.getElementById("threshold_on").value) || 0);
		let thresholdOff = Math.max(0, parseInt(document.getElementById("threshold_off").value) || 0);
		let isValid = thresholdOff < thresholdOn;
		document.getElementById("netSwitchValidation").innerText = isValid ? "" : t("net-threshold-error");
		updateNetSwitchScale(thresholdOff, thresholdOn, oppositeLabel, actionLabel);
	}

	function updateNetSwitchScale(thresholdOff, thresholdOn, offStateLabel, onStateLabel) {
		let leftPadding = Math.max(25, Math.round(thresholdOn * 0.08));
		let rightPadding = Math.max(50, Math.round(thresholdOn * 0.2));
		let visualMin = -leftPadding;
		let visualMax = Math.max(1, thresholdOn + rightPadding);
		let visualRange = visualMax - visualMin;
		let offPct = ((thresholdOff - visualMin) / visualRange) * 100;
		let onPct = ((thresholdOn - visualMin) / visualRange) * 100;
		let low = document.getElementById("netSwitchScaleLow");
		let hold = document.getElementById("netSwitchScaleHold");
		let high = document.getElementById("netSwitchScaleHigh");
		let markerOff = document.getElementById("netSwitchMarkerOff");
		let markerOn = document.getElementById("netSwitchMarkerOn");
		low.style.width = offPct + "%";
		hold.style.width = Math.max(0, onPct - offPct) + "%";
		high.style.width = Math.max(0, 100 - onPct) + "%";
		setNetSwitchStateSegment(low, offStateLabel);
		setNetSwitchStateSegment(high, onStateLabel);
		hold.innerText = "";
		markerOff.style.left = offPct + "%";
		markerOn.style.left = onPct + "%";
		let markersClose = (onPct - offPct) < 18;
		let offLabelRight = markersClose && offPct < 12;
		markerOff.classList.toggle("label-right", offLabelRight);
		markerOff.classList.toggle("label-left", markersClose && !offLabelRight);
		markerOn.classList.toggle("label-right", markersClose);
		document.getElementById("netSwitchMarkerOffValue").innerText = thresholdOff + " Watt";
		document.getElementById("netSwitchMarkerOnValue").innerText = thresholdOn + " Watt";
	}

	function setNetSwitchStateSegment(element, stateLabel) {
		element.classList.toggle("on-state", stateLabel === "ON");
		element.classList.toggle("off-state", stateLabel === "OFF");
		element.innerText = stateLabel;
	}

function refreshNetSwitch(data){
	let legacyValueOn = data.value_on ?? data.value ?? 100;
	let legacyValueOff = data.value_off ?? legacyValueOn;
	let direction = data.direction ?? (legacyValueOn < 0 ? "return" : "deliver");
	let thresholdOn = data.threshold_on ?? Math.abs(legacyValueOn);
	let thresholdOff = data.threshold_off ?? Math.abs(legacyValueOff);
	document.getElementById("direction").value = direction;
	document.getElementById("threshold_on").value = thresholdOn;
	document.getElementById("threshold_off").value = thresholdOff;
	document.getElementById("switch_on").value = data.switch_on ? "true" : "false";
	document.getElementById("time_true").value = data.time_true || 60;
	document.getElementById("time_false").value = data.time_false || 120;
	document.getElementById("dongle_io").value = data.device.dongle_io;
	document.getElementById("device").value = data.device.name;
	document.getElementById("relay").value = data.device.relay;
	document.getElementById("default").value = data.device.default;
	NetSwitchUpdateBar();
	NTSWupdateVisibility();
}

  //============================================================================    
function fetchNetSwitchConfig() {
	objDAL.refreshNetSwitch();

//     fetch( RL_NETSWITCH )  // Vraag JSON-bestand op van de ESP32-server
//         .then(response => response.json())  // Converteer het antwoord naar JSON
//         .then(data => {
//             // HTML-elementen ophalen
//         })
//         .catch(error => console.error("Fout bij ophalen van JSON:", error));
}

  //============================================================================   
function NTSWupdateVisibility() {
    const dongleIO = parseInt(document.getElementById('dongle_io').value);
    const displayStyle = (dongleIO === 0) ? 'block' : 'none';

    document.getElementById('shelly_conf').style.display = displayStyle;
}

function SendNetSwitchJson() {
// 	console.log("send data");
		let direction = document.getElementById("direction").value;
		let thresholdOn = Math.max(0, parseInt(document.getElementById("threshold_on").value) || 0);
		let thresholdOff = Math.max(0, parseInt(document.getElementById("threshold_off").value) || 0);
		if (thresholdOff >= thresholdOn) {
			window.alert(t("net-threshold-error"));
			return;
		}
		let valueOn = direction === "return" ? -thresholdOn : thresholdOn;
		let valueOff = direction === "return" ? -thresholdOff : thresholdOff;
		let data = {
			value: valueOn,
			value_on: valueOn,
			value_off: valueOff,
			direction: direction,
			threshold_on: thresholdOn,
			threshold_off: thresholdOff,
			switch_on: document.getElementById("switch_on").value === "true",
			time_true: parseInt(document.getElementById("time_true")?.value || 60),
			time_false: parseInt(document.getElementById("time_false")?.value || 120),
			device: {
				dongle_io: document.getElementById("dongle_io").value,
				name: document.getElementById("device").value,
				relay: document.getElementById("relay").value,
				default: document.getElementById("default").value
			}
		};
// 	console.log("nsw data: " + JSON.stringify(data) );	
	let jsonBlob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    let formData = new FormData();
    formData.append("file", jsonBlob, "netswitch.json");
		
	fetch("/upload", {
        method: "POST",
        body: formData
    })
    .then(response => response.text())
    .then(result => window.alert("NetSwitch config saved"))
    .catch(error => console.error("Error:", error));
  }
  
  //============================================================================  
  // handle opening the current selected tab (from onclick menuitems)
  function openTab() {

    console.log("openTab : " + activeTab );
    document.getElementById("myTopnav").className = "main-navigation"; //close dropdown menu 
    document.body.classList.remove("menu-open");
    clearInterval(tabTimer);  
    clearInterval(NRGStatusTimer);
    stopConnectorDiagnosticsPolling();
	if (objDAL) {
		objDAL.stopDashLivePolling();
		objDAL.stopDashHistPolling();
		objDAL.stopActualPolling();
		objDAL.stopDeviceInformationPolling();
	}
    hideAllCharts();

	switch (activeTab) {
		case "bActualTab" : 
			objDAL.startActualPolling();
      		break;
		case "bInsightsTab"	: objDAL.refreshInsights(); break;
		case "bPlafondTab"	: refreshData(); break;
		case "bPriceCapTab"	:
			if (typeof refreshPriceCapData === "function") refreshPriceCapData();
			break;
		case "bHoursTab"	: refreshHistData("Hours"); objDAL.refreshHistoryHours(); break;
     	case "bDaysTab"		: refreshHistData("Days"); objDAL.refreshHistoryDays(); break;
      	case "bMonthsTab"	: refreshHistData("Months"); objDAL.refreshHistoryMonths(); break;
      	case "bSysInfoTab"	: objDAL.startDeviceInformationPolling(); break;
      	case "bFieldsTab":
      		refreshSmFields();      		
      		clearInterval(tabTimer);
      		tabTimer = setInterval(refreshSmFields, 10 * 1000);
      		break;
      	case "bTelegramTab":
      		refreshSmTelegram();
      		clearInterval(tabTimer); // dont repeat!
      		tabTimer = setInterval(refreshSmTelegram, 5 * 1000);
      		break;
      	case "bInfo_APIdoc": // no action
      		break;
	      	case "bDashTab":
			objDAL.startDashHistPolling();
			objDAL.startDashLivePolling();
			break;
		case "bFSExplorer":
		    FSExplorer();
		    break;
			case "bEditMonths":
				document.getElementById('tabEditMonths').style.display = "block";
				document.getElementById('tabEditSettings').style.display = "none";
				EditMonths();
				objDAL.refreshHistoryMonths();
				break;
		case "bConnectors":
			loadSolarConnectors();
			objDAL.ensureDeviceInformation(true);
			startConnectorDiagnosticsPolling();
			break;
		case "bSettings":
		case "bEditSettings":
			data = {};
			document.getElementById('tabEditSettings').style.display = 'block';
			document.getElementById('tabEditMonths').style.display = "none";
			objDAL.ensureDeviceInformation(true);
			activeTab = "bEditSettings";
			break;
		case "bEID":
			getclaim();
			break;
		case "bNRGM":
			nrgm_getstatus();
			break;			
    }
  } // openTab()
  

//============================================================================  
  let fmFileCount = 0;
  let fmFreeBytes = 0;
  let fmFileNames = new Set();
  let fmFileSizes = new Map();

  function formattedSizeToBytes(value) {
    const match = String(value || "").trim().match(/^([\d.,]+)\s*(B|KB|MB|GB|Byte)?$/i);
    if (!match) return 0;
    const amount = Number(match[1].replace(',', '.'));
    const powers = { B: 0, BYTE: 0, KB: 1, MB: 2, GB: 3 };
    return amount * Math.pow(1024, powers[(match[2] || 'B').toUpperCase()] || 0);
  }

  function formatUploadSize(bytes) {
    if (bytes < 1024) return `${bytes} Byte`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function createFileAction(icon, label, href, extraClass = '') {
    const action = document.createElement('a');
    action.className = `fm-file-action ${extraClass}`.trim();
    action.href = href;
    action.title = label;
    action.setAttribute('aria-label', label);
    action.innerHTML = `<span class="iconify" data-icon="${icon}"></span>`;
    return action;
  }

  function updateFileUploadState() {
    const input = document.getElementById('Ifile');
    const submit = document.getElementById('Iupload');
    const status = document.getElementById('fmFileSize');
    const file = input.files[0];

    status.classList.remove('is-error');
    submit.disabled = true;
    if (!file) {
      status.textContent = '';
      return;
    }

    const size = formatUploadSize(file.size);
    const normalizedName = file.name.replace(/^\/+/, '');
    const replacesExistingFile = fmFileNames.has(normalizedName);
    const availableBytes = fmFreeBytes + (fmFileSizes.get(normalizedName) || 0);
    let error = '';

    if (file.size > availableBytes) error = t('err-fm-no-space');
    if (fmFileCount >= MAX_FILECOUNT && !replacesExistingFile) error = t('err-fm-max-files').replace('{count}', MAX_FILECOUNT);

    if (error) {
      status.classList.add('is-error');
      status.textContent = `${t('lbl-fm-file-size')}: ${size} · ${error}`;
      return;
    }

    status.textContent = `${t('lbl-fm-file-size')}: ${size}`;
    submit.disabled = false;
  }

  function renderFileManager(files, stats) {
    const main = document.getElementById('FSmain');
    const fileUrls = files.map(file => `/${encodeURIComponent(file.name.replace(/^\/+/, ''))}`);
    main.replaceChildren();

    fmFileCount = files.length;
    fmFreeBytes = formattedSizeToBytes(stats.freeBytes);
    fmFileNames = new Set(files.map(file => file.name.replace(/^\/+/, '')));
    fmFileSizes = new Map(files.map(file => [file.name.replace(/^\/+/, ''), formattedSizeToBytes(file.size)]));

    document.getElementById('fmFileCount').textContent = `${fmFileCount} / ${MAX_FILECOUNT}`;
    document.getElementById('fmStorageValue').textContent = `${stats.usedBytes} ${t('lbl-fm-used')}`;
    document.getElementById('fmStorageMeta').textContent = `${stats.freeBytes} ${t('lbl-fm-free')} · ${stats.totalBytes} ${t('lbl-fm-total')}`;

    const usedBytes = formattedSizeToBytes(stats.usedBytes);
    const totalBytes = formattedSizeToBytes(stats.totalBytes);
    const usedPercent = totalBytes ? Math.min(100, Math.max(0, (usedBytes / totalBytes) * 100)) : 0;
    document.getElementById('fmStorageBar').style.width = `${usedPercent.toFixed(1)}%`;

    if (!files.length) {
      const empty = document.createElement('p');
      empty.className = 'fm-empty';
      empty.textContent = t('txt-fm-empty');
      main.appendChild(empty);
    } else {
      const fileList = document.createElement('div');
      fileList.className = 'fm-file-list';

      files.forEach(file => {
        const fileUrl = `/${encodeURIComponent(file.name.replace(/^\/+/, ''))}`;
        const row = document.createElement('div');
        row.className = 'fm-file-row';

        const name = document.createElement('a');
        name.className = 'fm-file-name';
        name.href = fileUrl;
        name.target = '_blank';
        name.rel = 'noopener';
        name.textContent = file.name;

        const size = document.createElement('span');
        size.className = 'fm-file-size';
        size.textContent = file.size;

        const actions = document.createElement('div');
        actions.className = 'fm-file-actions';
        const openAction = createFileAction('mdi-open-in-new', t('btn-fm-open'), fileUrl);
        openAction.target = '_blank';
        openAction.rel = 'noopener';
        const downloadAction = createFileAction('mdi-download', t('btn-fm-download'), fileUrl);
        downloadAction.download = file.name.replace(/^\/+/, '');
        const deleteAction = createFileAction('mdi-delete-outline', t('btn-fm-delete'), `${fileUrl}?delete=/${encodeURIComponent(file.name.replace(/^\/+/, ''))}`, 'fm-file-delete');
        deleteAction.addEventListener('click', event => {
          if (!confirm(t('txt-fm-delete-confirm').replace('{name}', file.name))) event.preventDefault();
        });
        actions.append(openAction, downloadAction, deleteAction);
        row.append(name, size, actions);
        fileList.appendChild(row);
      });
      main.appendChild(fileList);
    }

    const downloadAll = document.getElementById('downloadAllFiles');
    downloadAll.hidden = !files.length;
    downloadAll.onclick = async event => {
      event.preventDefault();
      await downloadFilesSequential(fileUrls);
    };

    updateFileUploadState();
  }

  function FSExplorer() {
    const main = document.getElementById('FSmain');
    document.getElementById('Ifile').onchange = updateFileUploadState;

    Spinner(true);
    fetch('api/listfiles')
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(json => {
        const stats = json[json.length - 1] || {};
        renderFileManager(json.slice(0, -1), stats);
      })
      .catch(error => {
        console.error('Unable to load file list:', error);
        main.innerHTML = `<p class="fm-error">${t('err-fm-load')}</p>`;
      })
      .finally(() => Spinner(false));
  }

function deviceInfoValue(item) {
  if (item && typeof item === "object") {
    return `${item.value}${item.unit ? ` ${item.unit}` : ""}`;
  }
  return item ?? "-";
}

function addDeviceInfoRow(container, label, value, valueClass = "") {
  if (!container || value === undefined || value === null || (value === "" && !valueClass)) return;
  const row = document.createElement("div");
  row.className = "sysinfo-row";
  const labelNode = document.createElement("span");
  labelNode.className = "sysinfo-label";
  labelNode.textContent = label;
  const valueNode = document.createElement("span");
  valueNode.className = `sysinfo-value ${valueClass}`.trim();
  valueNode.textContent = deviceInfoValue(value);
  row.append(labelNode, valueNode);
  container.appendChild(row);
  return valueNode;
}

function addDeviceInfoPartsRow(container, label, parts) {
  const usableParts = parts.filter(part => part !== undefined && part !== null && part !== "");
  if (!container || !usableParts.length) return;
  const valueNode = addDeviceInfoRow(container, label, "", "sysinfo-value-parts");
  if (!valueNode) return;
  usableParts.forEach(part => {
    const partNode = document.createElement("span");
    partNode.className = "sysinfo-value-part";
    partNode.textContent = part;
    valueNode.appendChild(partNode);
  });
}

function addDeviceInfoSummary(container, label, value, meta = "") {
  if (!container || value === undefined || value === null || value === "") return;
  const card = document.createElement("div");
  card.className = "sysinfo-summary";
  const labelNode = document.createElement("span");
  labelNode.className = "sysinfo-summary-label";
  labelNode.textContent = label;
  const valueNode = document.createElement("span");
  valueNode.className = "sysinfo-summary-value";
  valueNode.textContent = deviceInfoValue(value);
  card.append(labelNode, valueNode);
  if (meta) {
    const metaNode = document.createElement("span");
    metaNode.className = "sysinfo-summary-meta";
    metaNode.textContent = meta;
    card.appendChild(metaNode);
  }
  container.appendChild(card);
}

function deviceVersionNumber(version) {
  const match = String(version || "").match(/v?(\d+)\.(\d+)\.(\d+)/i);
  return match ? Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]) : 0;
}

function deviceInfoNumber(value) {
  const number = Number(value ?? 0);
  const numberLocale = locale === "se" ? "sv-SE" : locale;
  return Number.isFinite(number) ? number.toLocaleString(numberLocale) : String(value ?? 0);
}

function isVirtualP1Configured(settings = objDAL?.getDeviceSettings?.()) {
  return meterString(settings?.virtual_p1_ip).trim().length > 0;
}

function p1ProtocolLabel(obj) {
  if (isVirtualP1Configured()) return "Virtual P1";
  if (obj.meter_source === "HAN") return "HAN";
  const mode = String(obj.p1_communication_mode || "");
  if (mode.includes("9600")) return "DSMR 2/3";
  if (mode.includes("115200")) return "DSMR 4/5";
  return obj.meter_source || "P1";
}

function conciseP1Diagnostics(value) {
  const raw = String(value || "");
  const crcMode = raw.match(/CRC\s+(detecteren|actief|niet aanwezig)/i)?.[1]?.toLowerCase();
  const skippedFields = raw.match(/velden overgeslagen\s+(\d+)/i)?.[1];
  if (!crcMode && skippedFields === undefined) return raw.replace(/\s*·\s*fouten\s+\d+/i, "");

  const crcKey = crcMode === "actief"
    ? "sysinfo-crc-active"
    : crcMode === "niet aanwezig"
      ? "sysinfo-crc-absent"
      : "sysinfo-crc-detecting";
  const parts = crcMode ? [t(crcKey)] : [];
  if (skippedFields !== undefined) parts.push(`${t("sysinfo-fields-skipped")} ${skippedFields}`);
  return parts.join(" · ");
}

function mqttStatusLabel(status) {
  switch (String(status || "").toLowerCase()) {
    case "yes": return t("sysinfo-connected");
    case "no": return t("sysinfo-disconnected");
    case "off": return t("sysinfo-disabled");
    default: return status || "-";
  }
}

function addFirmwareUpdateAction(valueNode, channel) {
  if (!valueNode) return;
  const link = document.createElement("a");
  link.className = "sysinfo-update-action";
  link.href = "#";
  link.textContent = t("sysinfo-update-action");
  link.onclick = () => { startUpdateFlow(channel); return false; };
  valueNode.appendChild(link);
}

function addPairedDeviceRows(container, info) {
  const [legacyNrgm, legacyWater] = String(info.paired ?? "").split(" | Druppelteller: ", 2);
  const nrgm = info.nrgm_link ?? legacyNrgm.replace(/^\d+\s*-\s*/, "");
  addDeviceInfoRow(container, "NRG Monitor", nrgm);
  const status = info.druppelteller_link ?? legacyWater;
  const legacyStatuses = new Map([
    ["niet gekoppeld", "unconnected"],
    ["gekoppeld, geen verbinding", "paired, disconnected"],
    ["verbonden, M-Bus actief", "connected, M-Bus active"],
    ["verbonden, wacht op geldige meterstand", "connected, waiting for a valid meter reading"],
    ["verbonden", "connected"],
  ]);
  const water = addDeviceInfoRow(container, "Druppelteller", legacyStatuses.get(status) ?? status);
  if (!water || !info.druppelteller_paired) return;

  const unlinkAction = createFileAction("mdi-delete-outline", "Druppelteller ontkoppelen", "#", "sysinfo-update-action");
  unlinkAction.onclick = async (event) => {
    event.preventDefault();
    if (unlinkAction.hasAttribute("aria-disabled") ||
        !window.confirm("Druppelteller ontkoppelen van deze P1-dongle?")) return;
    unlinkAction.setAttribute("aria-disabled", "true");
    try {
      const response = await fetch("/api/v2/dev/druppelteller", { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      objDAL.parseDeviceInfo(await response.json());
    } catch {
      unlinkAction.removeAttribute("aria-disabled");
      window.alert("De Druppelteller kon niet worden ontkoppeld.");
    }
  };
  water.appendChild(unlinkAction);
}

function deviceHardwareRevision(revision) {
  const value = Number(revision);
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

function deviceHardwareLabel(obj) {
  if (["W1MC", "W1MC-HAN", "W1MC-BASE"].includes(obj.hardware) && obj.hardware_revision !== undefined) {
    const revision = Number(obj.hardware_revision) > 0 ? deviceHardwareRevision(obj.hardware_revision) : "1";
    return `${obj.hardware} V${revision}`;
  }
  return obj.hardware;
}

function addDeviceHardwareRows(container, obj) {
  addDeviceInfoRow(container, td("hardware"), deviceHardwareLabel(obj));
  if (!["W1MC", "W1MC-HAN", "W1MC-BASE"].includes(obj.hardware) && Number(obj.hardware_revision) > 0) {
    addDeviceInfoRow(container, t("sysinfo-hardware-revision"), `V${deviceHardwareRevision(obj.hardware_revision)}`);
  }
  if (Array.isArray(obj.hardware_features) && obj.hardware_features.length) {
    addDeviceInfoRow(container, t("sysinfo-fixed-interfaces"), obj.hardware_features.join(", "));
  }
  if (Array.isArray(obj.hardware_slots)) {
    obj.hardware_slots.forEach((module, index) => {
      const value = module === "NONE" ? t("sysinfo-slot-empty")
        : module === "UNKNOWN" ? t("sysinfo-slot-unknown") : module;
      addDeviceInfoRow(container, `${t("sysinfo-slot")} ${index + 1}`, value);
    });
  }
}

function renderDeviceInformation(obj, manifest) {
  const containers = {
    overview: document.getElementById("sysinfo_overview"),
    update: document.getElementById("sysinfo_update_rows"),
    smartMeter: document.getElementById("sysinfo_smart_meter"),
    network: document.getElementById("sysinfo_network"),
    hardware: document.getElementById("sysinfo_hardware"),
    status: document.getElementById("sysinfo_status"),
    connections: document.getElementById("sysinfo_connections"),
    technical: document.getElementById("sysinfo_technical_rows")
  };
  Object.values(containers).forEach(container => { if (container) container.innerHTML = ""; });

  const shortFirmware = String(obj.fwversion || "-").split(" ( ")[0];
  const telegramCount = Number(obj.telegramcount || 0);
  const telegramErrors = Number(obj.telegramerrors || 0);
  const meterDetected = telegramCount > 0;
  const meterStatus = meterDetected ? t("sysinfo-detected") : t("sysinfo-not-detected");
  const meterMeta = meterDetected
    ? `${p1ProtocolLabel(obj)} · ${deviceInfoNumber(telegramCount)} ${t("sysinfo-read")}`
    : p1ProtocolLabel(obj);
  const networkMeta = [obj.ssid, obj.ipaddress].filter(Boolean).join(" · ");
  const installedVersion = deviceVersionNumber(obj.fwversion);
  const latestVersion = deviceVersionNumber(manifest.version);
  const firmwareStatus = !latestVersion
    ? t("sysinfo-checking-update")
    : latestVersion > installedVersion ? t("sysinfo-update-available") : t("sysinfo-current");
  addDeviceInfoSummary(containers.overview, t("setting-smart-meter"), meterStatus, meterMeta);
  addDeviceInfoSummary(containers.overview, t("sysinfo-network"), obj.network, networkMeta);
  addDeviceInfoSummary(containers.overview, t("sysinfo-firmware"), shortFirmware, firmwareStatus);
  addDeviceInfoSummary(containers.overview, t("sysinfo-hardware"), deviceHardwareLabel(obj));
  addDeviceInfoSummary(containers.overview, td("uptime"), obj.uptime);

  addDeviceInfoRow(containers.update, td("fwversion"), obj.fwversion);
  if (manifest.version) {
    const stableValue = addDeviceInfoRow(containers.update, t("lbl-latest-fwversion"), manifest.version);
    addFirmwareUpdateAction(stableValue, "stable");
  }
  if (manifest.beta) {
    const betaValue = addDeviceInfoRow(containers.update, t("lbl-beta-fwversion"), manifest.beta);
    addFirmwareUpdateAction(betaValue, "beta");
  }
  const updateCard = document.getElementById("sysinfo_update");
  updateCard?.classList.toggle("has-update", latestVersion > installedVersion);
  updateCard?.classList.toggle("is-current", latestVersion > 0 && latestVersion <= installedVersion);

  const virtualP1 = isVirtualP1Configured();
  addDeviceInfoRow(containers.smartMeter, td("meter_source"), virtualP1 ? "Virtual P1" : obj.meter_source);
  if (!virtualP1) addDeviceInfoRow(containers.smartMeter, td("p1_communication_mode"), obj.p1_communication_mode);
  addDeviceInfoPartsRow(containers.smartMeter, td("p1_diagnostics"), conciseP1Diagnostics(obj.p1_diagnostics).split("·").map(part => part.trim()));
  if (obj.telegramcount !== undefined || obj.telegramerrors !== undefined) {
    addDeviceInfoRow(
      containers.smartMeter,
      t("sysinfo-telegrams-breakdown"),
      `${deviceInfoNumber(telegramCount)} / ${deviceInfoNumber(telegramErrors)}`,
      "sysinfo-value-part"
    );
  }

  const connection = [obj.network, obj.ssid, obj.wifirssi !== undefined ? `${obj.wifirssi} dBm` : ""].filter(Boolean).join(" · ");
  addDeviceInfoRow(containers.network, td("network"), connection);
  ["hostname", "ipaddress", "macaddress"].forEach(key => addDeviceInfoRow(containers.network, td(key), obj[key]));

  addDeviceHardwareRows(containers.hardware, obj);
  ["chipid", "cpufreq", "freeheap"].forEach(key => addDeviceInfoRow(containers.hardware, td(key), obj[key]));
  const flashSizeKb = obj.flashchipsize?.value !== undefined ? Number(obj.flashchipsize.value) * 1024 : undefined;
  const storageValues = [flashSizeKb, obj.sketchsize?.value, obj.FSsize?.value];
  if (storageValues.every(value => value !== undefined)) {
    addDeviceInfoRow(
      containers.hardware,
      t("sysinfo-storage-breakdown"),
      `${storageValues.join(" / ")} kB`,
      "sysinfo-value-part"
    );
  }

  ["uptime", "reboots", "lastreset"].forEach(key => addDeviceInfoRow(containers.status, td(key), obj[key]));

  if (obj.mqttbroker !== undefined || obj.mqttbroker_connected !== undefined) {
    const mqtt = [
      obj.mqttbroker,
      mqttStatusLabel(obj.mqttbroker_connected),
      obj.mqttinterval !== undefined ? `${obj.mqttinterval} s` : ""
    ].filter(Boolean).join(" | ");
    addDeviceInfoRow(containers.connections, t("sysinfo-mqtt-breakdown"), mqtt, "sysinfo-value-part");
  }
  if (obj.meent_webid_status !== undefined || obj.meent_api_key_status !== undefined || obj.meent_data_status !== undefined) {
    const meentLastSuccess = Number(obj.meent_last_success || 0);
    // DSMR timestamps are local meter time. The firmware's epoch representation
    // deliberately has no timezone offset, so render it as UTC to prevent the
    // browser from applying the local offset a second time.
    const meentLastSuccessText = meentLastSuccess
      ? new Date(meentLastSuccess * 1000).toLocaleString(undefined, { timeZone: "UTC" })
      : "";
    const meentData = obj.meent_data_status === undefined ? "" :
      `${obj.meent_data_status}${meentLastSuccessText ? ` (${meentLastSuccessText})` : ""}`;
    const meent = [
      obj.meent_webid_status !== undefined ? `WebID: ${obj.meent_webid_status}` : "",
      obj.meent_api_key_status !== undefined ? `API-key: ${obj.meent_api_key_status}` : "",
      meentData ? `Data: ${meentData}` : ""
    ].filter(Boolean).join(" | ");
    // Kept literal: language files are fetched from the CDN and older cached
    // files do not know this recently added key.
    addDeviceInfoRow(containers.connections, "MEENT", meent, "sysinfo-value-part");
  }
  if (obj.http_post_enabled) {
    const postLastSuccess = Number(obj.http_post_last_success || 0);
    const postLastSuccessText = postLastSuccess
      ? new Date(postLastSuccess * 1000).toLocaleString(undefined, { timeZone: "UTC" })
      : "";
    const post = [
      "Actief",
      obj.http_post_provider || "generic",
      obj.http_post_interval_s ? `interval: ${obj.http_post_interval_s} s` : "",
      obj.http_post_status || "wacht op verzending"
    ].filter(Boolean).join(" · ");
    const postValue = addDeviceInfoRow(containers.connections, "POST", post);
    if (postValue) {
      postValue.appendChild(document.createElement("br"));
      const lastPost = document.createElement("span");
      lastPost.textContent = postLastSuccessText
        ? `laatst succesvol verzonden: ${postLastSuccessText}`
        : "nog geen succesvolle verzending";
      postValue.appendChild(lastPost);
    }
  }
  addDeviceInfoRow(containers.connections, td("eid_status"), obj.eid_status);
  addPairedDeviceRows(containers.connections, obj);
  document.getElementById("sysinfo_connections_card")?.toggleAttribute("hidden", !containers.connections?.children.length);

  const groupedKeys = new Set([
    "fwversion", "hardware", "hardware_revision", "hardware_features", "hardware_slots", "meter_source", "p1_communication_mode", "smart_meter_version", "p1_diagnostics",
    "telegramcount", "telegramerrors", "network", "ssid", "wifirssi", "hostname", "ipaddress", "macaddress",
    "chipid", "cpufreq", "freeheap", "flashchipsize", "sketchsize", "freesketchspace", "FSsize", "uptime",
    "reboots", "lastreset", "mqttbroker", "mqttbroker_connected", "mqttinterval", "meent_webid_status", "meent_api_key_status", "meent_data_status", "meent_last_success", "http_post_enabled", "http_post_provider", "http_post_interval_s", "http_post_status", "http_post_http_status", "http_post_last_success", "eid_status", "paired", "nrgm_link", "druppelteller_link", "druppelteller_paired"
  ]);
  ["coreversion", "sdkversion", "indexfile"].forEach(key =>
    addDeviceInfoRow(containers.technical, td(key), obj[key]));
  Object.keys(obj).filter(key => !groupedKeys.has(key) && !["coreversion", "sdkversion", "indexfile"].includes(key))
    .forEach(key => addDeviceInfoRow(containers.technical, td(key), obj[key]));
}

function updateNetSwitchAvailability(settings = objDAL?.getDeviceSettings?.()) {
  const button = document.getElementById("bNETSW");
  if (button) button.style.display = settings && "netsw-enabled" in settings ? "block" : "none";
}

function parseDeviceInfo(obj) {
  updateNetSwitchAvailability();
  updateSystemActionMenu(obj);

  const manifest = objDAL.version_manifest;
  Meter_Source = obj.meter_source || Meter_Source;
  devVersion = obj.fwversion || "-";
  renderDeviceInformation(obj, manifest);

  // firmware parsing
  document.getElementById('devVersion').innerHTML = devVersion;
  firmwareVersion_dspl = devVersion;
  let tmpFW = devVersion.replace("+", " ").replace("v", "");
  const tmpX = tmpFW.split(" ")[0];
  const [maj, min, fix] = tmpX.split(".").map(Number);
  const firmwareVersion = maj * 10000 + min * 100 + fix;
  console.log("tmpFW:", tmpFW);

  // check for update
  if (manifest.version) {
    const latest = manifest.major * 10000 + manifest.minor * 100 + manifest.fix;
  }

  if (!esphomeManifestRequested || !Object.keys(objDAL?.getESPHomeManifest?.()?.targets || {}).length) {
    esphomeManifestRequested = true;
    objDAL?.refreshESPHomeManifest?.();
  }
  renderESPHomeMigrationCard();
}
    
function closeUpdate() {
	document.getElementById("updatePopup").style.visibility = "hidden";
	const progressWrap = document.querySelector("#updatePopup .progress");
	if (progressWrap) progressWrap.style.display = "block";
	document.getElementById("updateSpinner")?.setAttribute("hidden", "");
	sessionStorage.removeItem(SESSION_UPDATE_KIND);
	document.location.href="/";
	// location.reload();
}    

function showUpdateOverlay(statusText, progressWidth = 0, useSpinner = false) {
	document.getElementById("updateTitle").innerText = t("lbl_update_title");
	document.getElementById("updateChoices").hidden = true;
	const closeButton = document.getElementById("updateCancel");
	closeButton.hidden = false;
	closeButton.disabled = false;
	closeButton.setAttribute("aria-label", t("btn_update_close"));
	document.getElementById("updatePopup").style.visibility = "visible";
	progressBar = document.getElementById("progressBar");
	const progressWrap = document.querySelector("#updatePopup .progress");
	if (progressWrap) progressWrap.style.display = useSpinner ? "none" : "block";
	const updateSpinner = document.getElementById("updateSpinner");
	if (updateSpinner) {
		if (useSpinner) updateSpinner.removeAttribute("hidden");
		else updateSpinner.setAttribute("hidden", "");
	}
	if (progressBar) progressBar.style.width = progressWidth + "%";
	document.getElementById("updatestatus").innerText = statusText || "";
}

let systemActionUrl = "/";
let systemActionCurrent = null;
let systemActionCheckInterval = null;
let systemActionTimeout = null;
let systemActionStep = 1;

function setSystemActionText(text) {
	const normalized = String(text || "").replace(/\n/g, "<br>");
	document.getElementById("systemActionText").innerHTML = normalized;
}

function buildESPHomeStepOneText(target) {
	return t("txt-esphome-step1")
		.replace("{version}", String(target?.version || "-"));
}

function buildESPHomeStepTwoText(target) {
	const docsUrl = target?.doc_url || target?.help_url || "";
	const docsLink = docsUrl ? `<a target="_blank" href="${docsUrl}" style="color:#0b57d0;text-decoration:underline;word-break:break-all;">${docsUrl}</a>` : "-";
	return t("txt-esphome-step2")
		.replace("{url}", docsLink)
		.replace("{erase_note}", target?.erase_settings === false ? t("txt-esphome-erase-note-soft") : t("txt-esphome-erase-note-hard"));
}

function getESPHomeManifestEntry(hardware) {
	const manifest = objDAL?.getESPHomeManifest?.();
	const targets = manifest?.targets || {};
	const manifestKeyMap = {
		NRGD: "nrgd-h2o",
		P1EP: "P1EP"
	};
	const manifestKey = manifestKeyMap[hardware] || hardware;
	return targets[hardware] || targets[manifestKey] || targets[String(hardware || "").toLowerCase()] || null;
}

function getESPHomeMigrationTarget(info) {
	const hardware = String(info?.hardware || "").toUpperCase();
	const target = getESPHomeManifestEntry(hardware);
	if (!target) return null;
	if ("available" in target && !target.available) return null;
	return { hardware, ...target };
}

function hardwareSupportsESPHomeMigration(info) {
	return !!getESPHomeMigrationTarget(info);
}

function openESPHomeMigrationFromMenu(event) {
	if (event?.preventDefault) event.preventDefault();
	if (!hardwareSupportsESPHomeMigration(objDAL?.getDeviceInfo?.())) return false;
	return showSystemActionDialog("esphome");
}

function deviceSupportsWifi(info) {
	const network = String(info?.network || "").toUpperCase();
	if (network) return !network.startsWith("ETHERNET");

	const hardware = String(info?.hardware || "").toUpperCase();
	return hardware !== "P1E" && hardware !== "P1EP";
}

function updateSystemActionMenu(info) {
	const resetWifi = document.getElementById("bReset");
	if (resetWifi) resetWifi.style.display = deviceSupportsWifi(info) ? "block" : "none";
	renderESPHomeMigrationCard();
}

function showSystemActionDialog(action) {
	if (action === "resetWifi" && !deviceSupportsWifi(objDAL?.getDeviceInfo?.())) return false;
	if (action === "esphome" && !hardwareSupportsESPHomeMigration(objDAL?.getDeviceInfo?.())) return false;

	const actions = {
		resetWifi: {
			url: "/ResetWifi",
			title: t("tle-reset-wifi"),
			text: t("txt-confirm-reset-wifi"),
			waitText: t("txt-reset-wifi-wait"),
			timeoutText: t("txt-reset-wifi-timeout")
		},
		reboot: {
			url: "/ReBoot",
			title: t("tle-reboot"),
			text: t("txt-confirm-reboot"),
			waitText: t("txt-reboot-wait"),
			timeoutText: t("txt-reboot-timeout")
		},
		esphome: {
			url: "/remote-update?version=esphome",
			title: t("tle-esphome-confirm"),
			text: t("txt-esphome-confirm"),
			waitText: t("txt-esphome-wait"),
			timeoutText: t("txt-esphome-timeout"),
			doneText: t("txt-esphome-done")
		}
	};
	const selected = actions[action];
	if (!selected) return false;
	if (action === "esphome") {
		esphomeMigrationTarget = getESPHomeMigrationTarget(objDAL?.getDeviceInfo?.());
		if (!esphomeMigrationTarget) return false;
		selected.step1Text = buildESPHomeStepOneText(esphomeMigrationTarget);
		selected.step2Text = buildESPHomeStepTwoText(esphomeMigrationTarget);
		selected.waitText = t("txt-esphome-wait").replace("{seconds}", String(esphomeMigrationTarget.estimated_seconds || 30));
		selected.timeoutText = t("txt-esphome-timeout");
	}

	systemActionUrl = selected.url;
	systemActionCurrent = selected;
	systemActionStep = 1;
	document.getElementById("systemActionTitle").innerText = selected.title;
	setSystemActionText(action === "esphome" ? selected.step1Text : selected.text);
	document.getElementById("systemActionSpinner").setAttribute("hidden", "");
	document.getElementById("systemActionCancel").innerText = t("btn_cancel");
	document.getElementById("systemActionCancel").onclick = closeSystemActionDialog;
	document.getElementById("systemActionCancel").removeAttribute("hidden");
	document.getElementById("systemActionContinue").innerText = action === "esphome" ? t("btn_next") : t("btn_continue");
	document.getElementById("systemActionContinue").removeAttribute("hidden");
	document.getElementById("systemActionPopup").style.visibility = "visible";
	return false;
}

function closeSystemActionDialog() {
	document.getElementById("systemActionPopup").style.visibility = "hidden";
	clearSystemActionTimers();
	systemActionStep = 1;
}

function confirmSystemActionDialog() {
	if (systemActionCurrent?.url === "/remote-update?version=esphome" && systemActionStep === 1) {
		systemActionStep = 2;
		setSystemActionText(systemActionCurrent?.step2Text || "");
		document.getElementById("systemActionContinue").innerText = t("btn_start_migration");
		return;
	}

	setSystemActionText(systemActionCurrent?.waitText || "");
	document.getElementById("systemActionSpinner").removeAttribute("hidden");
	document.getElementById("systemActionCancel").setAttribute("hidden", "");
	document.getElementById("systemActionContinue").setAttribute("hidden", "");

	if (systemActionUrl.indexOf("/remote-update?") === 0) {
		closeSystemActionDialog();
		const isESPHomeUpdate = systemActionUrl.indexOf("version=esphome") >= 0;
		if (isESPHomeUpdate) sessionStorage.setItem(SESSION_UPDATE_KIND, "esphome");
		showUpdateOverlay(t("txt-esphome-overlay-start"), 0, isESPHomeUpdate);
		document.location.href = systemActionUrl;
		return;
	}

	fetch(systemActionUrl, { cache: "no-store", redirect: "manual" }).catch(() => {});
	systemActionTimeout = setTimeout(startSystemActionOnlineCheck, 8000);
}

function clearSystemActionTimers() {
	if (systemActionCheckInterval) clearInterval(systemActionCheckInterval);
	if (systemActionTimeout) clearTimeout(systemActionTimeout);
	systemActionCheckInterval = null;
	systemActionTimeout = null;
}

function startSystemActionOnlineCheck() {
	clearSystemActionTimers();
	systemActionCheckInterval = setInterval(checkSystemActionOnline, 2000);
	systemActionTimeout = setTimeout(() => {
		clearSystemActionTimers();
		document.getElementById("systemActionSpinner").setAttribute("hidden", "");
		setSystemActionText(systemActionCurrent?.timeoutText || "");
		document.getElementById("systemActionCancel").innerText = t("btn_update_close");
		document.getElementById("systemActionCancel").removeAttribute("hidden");
	}, 90000);
	checkSystemActionOnline();
}

function checkSystemActionOnline() {
	fetch("/api/v2/dev/time?dummy=" + Date.now(), { cache: "no-store" })
		.then(response => {
			if (!response.ok) throw new Error("offline");
			return response.json();
		})
			.then(() => {
				clearSystemActionTimers();
				document.getElementById("systemActionSpinner").setAttribute("hidden", "");
				setSystemActionText(systemActionCurrent?.doneText || t("txt-reboot-done"));
				document.getElementById("systemActionCancel").innerText = t("btn_update_close");
				document.getElementById("systemActionCancel").removeAttribute("hidden");
				document.getElementById("systemActionCancel").onclick = () => { document.location.href = "/"; };
			})
		.catch(() => {});
}

let progress = 0;
let progressBar, checkInterval, update_interval; 
let otaSeenRunning = false;
let otaMonitorActive = false;
let currentUpdateKind = "firmware";
const SESSION_UPDATE_KIND = "pendingUpdateKind";

function UpdateStart( msg ){
// 	console.log("Updatestatus msg: " + msg );
// 	console.log("Updatestatus error: " + msg.split('=')[1] );

	const params = new URLSearchParams(String(msg || ""));
	const pendingKind = sessionStorage.getItem(SESSION_UPDATE_KIND) || "";
	currentUpdateKind = params.get("kind") === "esphome" || pendingKind === "esphome" ? "esphome" : "firmware";
	const detail = params.get("error") || "";

	if (detail) {
		sessionStorage.removeItem(SESSION_UPDATE_KIND);
		const decoded = decodeURIComponent(String(detail || "").replace(/\+/g, " "));
		showUpdateOverlay("Error: " + (decoded || ""), 0, currentUpdateKind === "esphome");
	} else {
		otaSeenRunning = false;
		otaMonitorActive = true;
		if (currentUpdateKind === "esphome") {
			showUpdateOverlay(t("txt-esphome-progress").replace("{seconds}", String(esphomeMigrationTarget?.estimated_seconds || 20)), 0, true);
		} else {
			showUpdateOverlay(t("lbl_update_start"), 0, false);
			progress = 0;
			updateProgress();
		}
	}
}
        
function RemoteUpdate(type) {        
  if (type == "esphome") document.location.href = "/remote-update?version=esphome";
  else if (type == "beta")
    document.location.href = "/remote-update?version=" + objDAL.version_manifest.beta;
  else
    document.location.href = "/remote-update?version=" + objDAL.version_manifest.version;
}

function renderESPHomeMigrationCard() {
	const menuEntry = document.getElementById("bESPHome");
	const targetLabel = document.getElementById("esphomeTargetLabel");
	const helpText = document.getElementById("esphomeManifestHelp");
	const migrateButton = document.getElementById("esphomeMigrateButton");
	const unsupportedText = document.getElementById("esphomeUnsupportedText");
	if (!menuEntry || !targetLabel || !helpText || !migrateButton || !unsupportedText) return;

	const info = objDAL?.getDeviceInfo?.();
	const target = getESPHomeMigrationTarget(info);
	esphomeMigrationTarget = target;

	if (!target) {
		menuEntry.style.display = "none";
		migrateButton.style.display = "none";
		targetLabel.innerText = "";
		helpText.style.display = "none";
		unsupportedText.style.display = "block";
		return;
	}

	menuEntry.style.display = "block";
	migrateButton.style.display = "inline-block";
	unsupportedText.style.display = "none";
	targetLabel.innerHTML = t("lbl-esphome-target")
		.replace("{hardware}", info?.hardware || "-")
		.replace("{target}", target.label || target.hardware)
		.replace(/\n/g, "<br>");

	const helpParts = [];
	if (target.estimated_seconds) helpParts.push(t("txt-esphome-estimate").replace("{seconds}", String(target.estimated_seconds)));
	const docsUrl = target.doc_url || target.help_url;
	if (docsUrl) helpParts.push(`<a target="_blank" href="${docsUrl}">${t("lbl-esphome-docs")}</a>`);
	if (helpParts.length) {
		helpText.innerHTML = helpParts.join("<br>");
		helpText.style.display = "block";
	} else {
		helpText.style.display = "none";
	}
}

// klein hulpfunctietje om even te pauzeren
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// downloads één voor één starten (betrouwbaarder voor popup/download-blockers)
async function downloadFilesSequential(urls) {
  for (const url of urls) {
    const a = document.createElement('a');
    a.href = url;
    a.download = ''; // laat browser bestandsnaam bepalen
    document.body.appendChild(a);
    a.click();
    a.remove();
    // mini-pauze zodat de browser de download kan initialiseren
    await sleep(150);
  }
}

let pendingUpdateType = null;
let updateFlowBusy = false;
let updateTrigger = null;

function startUpdateFlow(type) {
  if (updateFlowBusy) return;
  pendingUpdateType = type;
  updateTrigger = document.activeElement;
  showUpdateOverlay(t("txt-update-confirm"));
  document.getElementById("updateTitle").innerText = t("tle-update-confirm");
  document.querySelector("#updatePopup .progress").style.display = "none";
  const choices = document.getElementById("updateChoices");
  choices.hidden = false;
  const cancel = document.getElementById("updateCancel");
  cancel.hidden = false;
  cancel.setAttribute("aria-label", t("btn_cancel"));
  setUpdateFlowBusy(false);
  choices.querySelector("button").focus();
}

function cancelUpdateFlow() {
  if (pendingUpdateType === null) {
    closeUpdate();
    return;
  }
  if (updateFlowBusy) return;
  pendingUpdateType = null;
  document.getElementById("updatePopup").style.visibility = "hidden";
  updateTrigger?.focus();
}

document.addEventListener("keydown", event => {
  if (document.getElementById("updatePopup").style.visibility !== "visible") return;
  if (event.key === "Tab") {
    const choices = document.getElementById("updateChoices");
    const buttons = [document.getElementById("updateCancel"), ...(choices.hidden ? [] : choices.querySelectorAll("button"))];
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (updateFlowBusy && pendingUpdateType !== null) event.preventDefault();
    else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  if (event.key === "Escape" && (pendingUpdateType === null || !updateFlowBusy)) {
    event.preventDefault();
    cancelUpdateFlow();
  }
});

function setUpdateFlowBusy(busy) {
  updateFlowBusy = busy;
  document.getElementById("updateChoices").querySelectorAll("button").forEach(button => { button.disabled = busy; });
  document.getElementById("updateCancel").disabled = busy;
}

async function downloadUpdateData() {
  if (updateFlowBusy || pendingUpdateType === null) return;
  setUpdateFlowBusy(true);
  document.getElementById("updatestatus").innerText = t("txt-update-download-start");
  try {
    await downloadFilesSequential([
      "/RNGdays.json",
      "/RNGhours.json",
      "/RNGmonths.json"
    ]);
    document.getElementById("updatestatus").innerText = t("txt-update-download-check");
  } catch (error) {
    document.getElementById("updatestatus").innerText = t("txt-update-download-error");
  } finally {
    setUpdateFlowBusy(false);
  }
}

function confirmUpdateFlow() {
  if (updateFlowBusy || pendingUpdateType === null) return;
  setUpdateFlowBusy(true);
  const type = pendingUpdateType;
  const choices = document.getElementById("updateChoices");
  choices.querySelectorAll("button").forEach(button => { button.disabled = true; });
  try {
    pendingUpdateType = null;
    showUpdateOverlay(t("lbl_update_start"));
    RemoteUpdate(type);
  } catch (error) {
    pendingUpdateType = type;
    document.getElementById("updatestatus").innerText = t("txt-update-start-error");
    choices.hidden = false;
    document.getElementById("updateCancel").hidden = false;
    document.querySelector("#updatePopup .progress").style.display = "none";
    setUpdateFlowBusy(false);
  }
}

function updateProgress() {
  if (update_interval) clearInterval(update_interval);
  update_interval = setInterval(() => {
    if (progress < 90) {
      progress += 5;
      progressBar.style.width = progress + "%";
	  document.getElementById("updatestatus").innerText = t("lbl_update_start");
	    } else {
	      clearInterval(update_interval);
	      update_interval = null;
	      if (currentUpdateKind === "esphome") {
	      	document.getElementById("updatestatus").innerText = t("txt-esphome-progress").replace("{seconds}", String(esphomeMigrationTarget?.estimated_seconds || 20));
	      } else {
	      	checkESPOnline();
	      }
	    }
	  }, 1000);
}

function checkESPOnline() {
  document.getElementById("updatestatus").innerText = t("lbl_update_wait");
  update_reconnected = false;
  if (checkInterval) clearInterval(checkInterval);
  checkInterval = setInterval(() => {
    objDAL.refreshTime(); // ergens anders zet je update_reconnected = true
    if (update_reconnected) {
      clearInterval(checkInterval);
      checkInterval = null;
      progressBar.style.width = "100%";
      document.getElementById("updatestatus").innerText = t("lbl_update_done");
    }
  }, 2000);
}
  
  //get new devinfo==============================================================  
  function refreshDevInfo()
  { 
	objDAL.ensureDeviceInformation();
  } // refreshDevInfo()

//============================================================================  
  //============================================================================  
  function refreshTime( json ) {
  
	document.getElementById('theTime').classList.remove("afterglow");
	document.getElementById('theTime').innerHTML = json.time;//formatTimestamp(json.timestamp.value );
		if (otaMonitorActive && document.getElementById("updatePopup").style.visibility === "visible" && json.ota) {
			const state = String(json.ota.state || "");
			const detail = String(json.ota.detail || "");
			const otaProgress = Number(json.ota.progress || 0);

			if (state === "queued" || state === "running") {
				otaSeenRunning = true;
				if (currentUpdateKind === "esphome") {
					document.getElementById("updatestatus").innerText = t("txt-esphome-progress").replace("{seconds}", String(esphomeMigrationTarget?.estimated_seconds || 20));
				} else {
					progress = Math.max(0, Math.min(90, otaProgress));
					progressBar.style.width = progress + "%";
					document.getElementById("updatestatus").innerText = progress < 90 ? t("lbl_update_start") : t("lbl_update_wait");
				}
			} else if (state === "error") {
				if (update_interval) clearInterval(update_interval);
				if (checkInterval) clearInterval(checkInterval);
				update_interval = null;
				checkInterval = null;
				otaMonitorActive = false;
				document.getElementById("updatestatus").innerText = "Error: " + (detail || "update_failed");
			} else if ((state === "idle" || state === "done") && otaSeenRunning && currentUpdateKind !== "esphome") {
				clearInterval(checkInterval);
				checkInterval = null;
				clearInterval(update_interval);
			update_interval = null;
			otaMonitorActive = false;
			progressBar.style.width = "100%";
			document.getElementById("updatestatus").innerText = t("lbl_update_done");
		}
	}
// 	console.log("time parsed .., data is ["+ JSON.stringify(json)+"]");
	//after reboot checks of the server is up and running and redirects to home
	if ((document.querySelector('#counter').textContent < 40) && (document.querySelector('#counter').textContent > 0)) window.location.replace("/");
	document.getElementById('theTime').offsetWidth;
	document.getElementById('theTime').classList.add("afterglow"); 

  } // refreshDevTime()
    
  //============================================================================  
  function refreshSmActual() {
	objDAL.refreshActual();
  }
  
  function ProcesActual(json){
    if (presentationType == "TAB")
      showActualTable(json);
    else{
      let hist = objDAL.getActualHistory();  
      copyActualHistoryToChart(hist);
      showActualGraph();
    }  
  }
  
// format a identifier
// input = "4530303433303036393938313736353137"
// output = "E0043006998176517"
function formatIdentifier(value) {
  let sTotal = "";
  for (let pos = 0; pos < value.length; pos += 2) {
    nVal = parseInt(value.substring(pos, pos + 2), 16);
    sTotal += String.fromCharCode(nVal);
  }
  return sTotal;
}

// format a timestamp 
// input "230125125424W" 
// output "2023-01-25 12:54:24 (dst=off)"
function formatTimestamp(value) {
  	const dst = value[12] == "S" ? "on" : "off";
	const year = "20" + value.slice(0, 2);  // "25" → 2025
	const month = value.slice(2, 4);        // "07"
	const day = value.slice(4, 6);          // "05"
	const hour = value.slice(6, 8);         // "14"
	const minute = value.slice(8, 10);      // "10"
	const second = value.slice(10, 12);     // "09"
	
	// Format and return
	return `${year}-${month}-${day} ${hour}:${minute}:${second}`; //   +(dst=" + dst + ")";
};

//parse the value from electricity_failure_log into json with timestamp and duration
//input= ""
//output = ""
function parseFailureLog(value) {
  let failures = [];
  //remove start '(' and end ')'
  let v = value.slice(1, -1);
  let items = v.split(")(");
  let count = items[0];
  let id = items[1]; //not used for now
  for (let i = 0; i < count; i++) {
    let timestamp = items[2 + (i * 2)];
    let duration = items[3 + (i * 2)];
    let failure = { 'timestamp': timestamp, 'duration': duration };
    failures.push(failure);
  }
  return failures;
};

//format duration (in sec)
//input: 3600
//output: 1 hours
function formatDuration(value) {
  let t = "";
  let sMIN = value / 60;
  let sHRS = value / 3600;
  if (Math.floor(sHRS) == 0) {
    if (Math.floor(sMIN) == 0) {
      t = value + " sec";
    }
    else
      t = sMIN.toFixed(2) + " min";
  }
  else
    t = sHRS.toFixed(2) + " hours";
  return t;
}

//format the complete failure log
//input:   
/*  
  restored on 2017-11-07 01:35:57 (dst=off) after 8.55 min downtime.
  restored on 2018-08-06 15:54:35 (dst=on) after 1.24 hours downtime.
  restored on 2018-11-17 12:55:23 (dst=off) after 23.57 min downtime.
  restored on 2021-06-02 10:03:32 (dst=on) after 50.12 min downtime.
  restored on 2022-12-24 03:36:26 (dst=off) after 4.46 hours downtime.
*/
function formatFailureLog(svalue) {
  let t = "";
  failures = parseFailureLog(svalue);
  for (pos in failures) {
    failure = failures[pos];
    tst = formatTimestamp(failure.timestamp);
    dur = formatDuration(parseInt(failure.duration.slice(0, -2)));
    sLine = "restored on " + tst + " after " + dur + " downtime.<br>";
    t += sLine;
  }
  return t;
}

  //parse the fields of the SM
  function parseSmFields(data)
  {
    //console.log("parsed .., fields is ["+ JSON.stringify(data)+"]");
    const decodeEquipmentIds = Meter_Source !== "HAN";
    for (let item in data) 
    {
      if (item.charAt(0) === "_") continue;

      console.log("fields item: " +item);
      console.log("fields data[item].value: " +data[item].value);

      data[item].humanName = td(item);
      //get tableref
      let tableRef = document.getElementById('fieldsTable').getElementsByTagName('tbody')[0];
      //create row if not exist
      if( ( document.getElementById("fieldsTable_"+item)) == null )
      {
        let newRow   = tableRef.insertRow();
        newRow.setAttribute("id", "fieldsTable_"+item, 0);
        // Insert a cell in the row at index 0
        let newCell  = newRow.insertCell(0);                  // name
        let newText  = document.createTextNode('');
        newCell.appendChild(newText);
        newCell  = newRow.insertCell(1);                      // humanName
        newCell.appendChild(newText);
        newCell  = newRow.insertCell(2);                      // value
        newCell.appendChild(newText);
        newCell  = newRow.insertCell(3);                      // unit
        newCell.appendChild(newText);
      }
      //get ref to tablecells
      tableCells = document.getElementById("fieldsTable_"+item).cells;

      //fill cells
      tableCells[0].innerHTML = item;
      tableCells[1].innerHTML = data[item].humanName;
      switch (item) {
        case 'electricity_failure_log':          
          tableCells[0].setAttribute("style", "vertical-align: top");
          tableCells[1].setAttribute("style", "vertical-align: top");
          tableCells[2].innerHTML = formatFailureLog(data[item].value);
          break;

        case 'timestamp':
        case 'water_delivered_ts':
        case 'gas_delivered_timestamp':
          tableCells[2].innerHTML = formatTimestamp(data[item].value);
          break;

        case 'equipment_id':
        case 'mbus1_equipment_id_tc':
        case 'mbus2_equipment_id_tc':
        case 'mbus3_equipment_id_tc':
        case 'mbus4_equipment_id_tc':
        case 'mbus1_equipment_id_ntc':
        case 'mbus2_equipment_id_ntc':
        case 'mbus3_equipment_id_ntc':
        case 'mbus4_equipment_id_ntc':
          tableCells[2].innerHTML = decodeEquipmentIds ? formatIdentifier(data[item].value) : data[item].value;
          break;

        default:
          tableCells[2].innerHTML = data[item].value;
      }
      if (data[item].hasOwnProperty('unit')) {
        tableCells[2].style.textAlign = "right";              // value
        tableCells[3].style.textAlign = "center";             // unit
        tableCells[3].innerHTML = data[item].unit;
      }
    }
  }
  
  //============================================================================  
  function refreshSmFields(json)
  { 
	objDAL.refreshFields();  

  };  // refreshSmFields()
  
  //============================================================================  
  //calculate the diffs, sums and costs per entry
  function expandData(data)
  {
    let i;
    let slotbefore;
    let hasReturned = false;
    for (let x=data.data.length + data.actSlot; x > data.actSlot; x--)
    {
      i = x % data.data.length;
      slotbefore = math.mod(i-1, data.data.length);
      let costsED = 0;
      let costsER = 0;
      if ( x != data.actSlot 	)
      {
        //avoid gaps and spikes
        if ( AvoidSpikes ) {
        	if ( Dongle_Config == "p1-q" ) { 
        		if ( data.data[slotbefore].values[4] == 0 ) data.data[slotbefore].values = data.data[i].values; 
        	}
        	else  if ( data.data[slotbefore].values[0] == 0 ) data.data[slotbefore].values = data.data[i].values;
        }
        
		data.data[i].EEYY = {};
		data.data[i].MM   = {};
		data.data[i].EEYY = parseInt("20"+data.data[i].date.substring(0,2));
		data.data[i].MM   = parseInt(data.data[i].date.substring(2,4));
        
        //simple differences
        data.data[i].p_edt1= (data.data[i].values[0] - data.data[slotbefore].values[0]) * MeterEnergyFactor;
        data.data[i].p_edt2= (data.data[i].values[1] - data.data[slotbefore].values[1]) * MeterEnergyFactor;
        data.data[i].p_ert1= (data.data[i].values[2] - data.data[slotbefore].values[2]) * MeterEnergyFactor;
        data.data[i].p_ert2= (data.data[i].values[3] - data.data[slotbefore].values[3]) * MeterEnergyFactor;
		data.data[i].p_gd  = (data.data[i].values[4] - data.data[slotbefore].values[4]);
        data.data[i].water = (data.data[i].values[5] - data.data[slotbefore].values[5]);
        data.data[i].solar = (data.data[i].values.length > 6) ? Number(data.data[i].values[6]) : -1;

        //sums of T1 & T2
		data.data[i].p_ed  = (data.data[i].p_edt1 + data.data[i].p_edt2);
        data.data[i].p_er  = (data.data[i].p_ert1 + data.data[i].p_ert2);
        if (data.data[i].p_er > 0) hasReturned = true;
        
        //sums in watts
        data.data[i].p_edw = (data.data[i].p_ed * 1000);
        data.data[i].p_erw = (data.data[i].p_er * 1000);        

        //-- calculate costs
        costsED  = ( data.data[i].p_edt1 * ed_tariff1 ) + ( data.data[i].p_edt2 * ed_tariff2 );
        costsER  = ( data.data[i].p_ert1 * er_tariff1 ) + ( data.data[i].p_ert2 * er_tariff2 );
        data.data[i].costs_e = costsED - costsER;
        
        //-- add Gas Delivered costs
        data.data[i].costs_g = HeeftGas ? ( data.data[i].p_gd  * gd_tariff ) : 0;

        //-- compute network costs
        data.data[i].costs_nw = (electr_netw_costs + (HeeftGas ? gas_netw_costs : 0)) * 1.0;

        //-- compute total costs
        data.data[i].costs_tt = ( (data.data[i].costs_e + data.data[i].costs_g + data.data[i].costs_nw) * 1.0);
      }
      else
      {
        costs = 0;
        data.data[i].p_edt1    = data.data[i].values[0] * MeterEnergyFactor;
        data.data[i].p_edt2    = data.data[i].values[1] * MeterEnergyFactor;
        data.data[i].p_ert1    = data.data[i].values[2] * MeterEnergyFactor;
        data.data[i].p_ert2    = data.data[i].values[3] * MeterEnergyFactor;
        data.data[i].p_gd      = data.data[i].values[4];
		data.data[i].water     = data.data[i].values[5];
        data.data[i].solar     = (data.data[i].values.length > 6) ? Number(data.data[i].values[6]) : -1;
        data.data[i].p_ed      = (data.data[i].p_edt1 + data.data[i].p_edt2);
        data.data[i].p_er      = (data.data[i].p_ert1 + data.data[i].p_ert2);        
        if (data.data[i].p_er > 0) hasReturned = true;
        data.data[i].p_edw     = (data.data[i].p_ed * 1000);
        data.data[i].p_erw     = (data.data[i].p_er * 1000);
        data.data[i].costs_e   = 0.0;
        data.data[i].costs_g   = 0.0;
        data.data[i].costs_nw  = 0.0;
        data.data[i].costs_tt  = 0.0;
      }
    } // for i ..
    if (!IgnoreInjection && hasReturned) Injection = true;
  } // expandData()

  //limit every value in the array to n decimals
  //toFixed() will convert all into strings, so also add  convertion back to Number
  function applyArrayFixedDecimals(data, decimals){
    for( let i=0; i<data.length; i++){
      if( !isNaN(data[i]) ) data[i] = Number(data[i].toFixed(decimals));
    }
  }
  
  //============================================================================  
  //display an alert message at the top
  function alert_message(msg) {
  	if (msg==""){
  		document.getElementById('messages').style="display:none";
	
  	} else {  
	document.getElementById('messages').style="display:block";
	document.getElementById('messages').innerHTML = msg;
	} 
  }
//============================================================================  
function refreshHistData(type) {
	console.log(`refresh${type}`);
	let data = objDAL[`get${type}`]();
	if (!hasHistoryData(data)) {
		console.log(`refresh${type} : NO DATA`);
		return;
	}
	if (historyHasGas(data)) HeeftGas = true;

	switch (type) {
		case "Hours":
			if (activeTab === "bHoursTab") {
				presentationType === "TAB" ? showHistTable(data, "Hours") : showHistGraph(data, "Hours");
			}
			break;

			case "Days":
				if (activeTab === "bDaysTab") {
					presentationType === "TAB" ? showHistTable(data, "Days") : showHistGraph(data, "Days");
				}
			// Use the same missing-record handling for disk and memory history.
			applyDashHistory({source: "file", days: Array.from({length: 4}, (_, i) => {
				const record = data.data[math.mod(data.actSlot - i, data.data.length)];
				return {...record, values: record.values.map((value, index) => index < 4 ? value * MeterEnergyFactor : value)};
			})});
				break;

		case "Months":
			if (activeTab === "bMonthsTab") {
				presentationType === "TAB" ? showMonthsHist(data) : showMonthsGraph(data, "Months");
			}
			break;
	}
}

function CopyTelegram(){
  const element = document.getElementById("TelData");
  if (!element) return;

  const range = document.createRange();
  range.selectNodeContents(element);

  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);

  try {
    const success = document.execCommand("copy");
    if (success) {
      alert("Copied the text: \n" + element.textContent.trim());
    } 
  } catch (err) {console.error("Copy error:", err);}

  selection.removeAllRanges();
}

  //============================================================================  
  function refreshSmTelegram(json)
  { 
  	objDAL.refreshTelegram();
  } // refreshSmTelegram()

  //format a value based on the locale of the client
function formatValue(value)
  {
    let t="";
    if (!isNaN(value) ) 
      t = Number(value).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );
    else 
      t = value;
    return t;
  }

  //============================================================================  
  function showActualTable(data)
  { 
    if (activeTab != "bActualTab") return;

    console.log("showActual()");

    for (let item in data) 
    {
      //skip if dongle=Q
     	if ( (item == "gas_delivered_timestamp") && (Dongle_Config == "p1-q") ) continue;
    	
      //ensure tablerow exists
      data[item].humanName = td(item);
      let tableRef = document.getElementById('actualTable').getElementsByTagName('tbody')[0];
      let itemid = "actualTable_"+item;
      if( ( document.getElementById(itemid)) == null )
      {
        createTableRowWithCells(tableRef, itemid, 3, '');
      }
      //get ref to tablecells
      tableCells = document.getElementById(itemid).cells;
      
      //fill cells
      switch(item)
      {
        case "gas_delivered":
          const gasValue = actualValueAndUnit(item, data[item]);
          tableCells[0].innerHTML = data[item].humanName;
          tableCells[2].innerHTML = gasValue.unit;
          if(Dongle_Config == "p1-q"){
            tableCells[0].innerHTML = "Warmtemeter stand";            
      	    tableCells[2].innerHTML = "GJ";
          }
          tableCells[1].innerHTML = gasValue.value;
          break;
        
        case "gas_delivered_timestamp":
        case "timestamp":
          tableCells[0].innerHTML = data[item].humanName;
          tableCells[1].innerHTML = formatTimestamp(data[item].value);
          //timestamps have no units
          break;

        default:
          const actualValue = actualValueAndUnit(item, data[item]);
          tableCells[0].innerHTML = data[item].humanName;
          tableCells[1].innerHTML = actualValue.value;
          if (actualValue.unit !== undefined) tableCells[2].innerHTML = actualValue.unit;
      }//endswitch
    }

    //--- hide canvas
    hideAllCharts();
    //--- show table
    document.getElementById("actual").style.display    = "block";

  } // showActualTable()

  function hasSolarHistory(data)
  {
    if (!data || !Array.isArray(data.data)) return false;
    return data.data.some(entry =>
      Array.isArray(entry.values) &&
      entry.values.length > 6 &&
      !isNaN(Number(entry.values[6])) &&
      Number(entry.values[6]) > 0
    );
  }
    
      
  //============================================================================  
  function showHistTable(data, type)
  { 
    console.log("showHistTable("+type+")");
    if (!hasHistoryData(data)) return;
    const solarVisible = (type == "Days") && hasSolarHistory(data);
    const hasGas = historyShowsGas(data);
    const hasWater = historyShowsWater(data);
    // the last element has the metervalue, so skip it
    let stop = data.actSlot + 1;
    let start = data.data.length + data.actSlot ;
    let index;
    	//console.log("showHistTable start: "+start);
    	//console.log("showHistTable stop: "+stop);
    let tableRef = document.getElementById('last'+type+'Table');
	tableRef.getElementsByTagName('tbody')[0].innerHTML = ''; //clear tbody content

    
    for (let i=start; i>stop; i--)
    {  
      index = i % data.data.length;
      let tref = tableRef.getElementsByTagName('tbody')[0];
      let itemid = type+"Table_"+type+"_R"+index;
      let nCells = 5;
      if (type == "Days") nCells += 2;
      createTableRowWithCells( tref, itemid, nCells, '-');

        /*
        newRow.setAttribute("id", itemid, 0);
        let newCell  = newRow.insertCell(0);
        let newText  = document.createTextNode('-');
        newCell.appendChild(newText);
        newCell  = newRow.insertCell(1);
        newCell.appendChild(newText);
        newCell  = newRow.insertCell(2);
        newCell.appendChild(newText);
        newCell  = newRow.insertCell(3);
        newCell.appendChild(newText);
		newCell  = newRow.insertCell(4);
        newCell.appendChild(newText);        if (type == "Days")
        {
          newCell  = newRow.insertCell(5);
          newCell.appendChild(newText);
        }
        }
      	*/
      tableCells = document.getElementById(itemid).cells;
      tableCells[0].innerHTML = formatDate(type, data.data[index].date);
      
      if (data.data[index].p_edw >= 0) tableCells[1].innerHTML = Number(data.data[index].p_edw).toLocaleString( 'nl-NL' );
      
      
      else tableCells[1].innerHTML = "-";

      if (data.data[index].p_erw >= 0) tableCells[2].innerHTML = Number(data.data[index].p_erw).toLocaleString( 'nl-NL' );
      else tableCells[2].innerHTML = "-";

      if (data.data[index].p_gd >= 0) tableCells[3].innerHTML = Number(data.data[index].p_gd).toLocaleString( 'nl-NL' );
      if (data.data[index].water >= 0) tableCells[4].innerHTML = Number(data.data[index].water).toLocaleString( 'nl-NL' );

      if (type == "Days") tableCells[5].innerHTML = Number( (data.data[index].costs_e + data.data[index].costs_g) * 1.0 ).toLocaleString('nl-NL', {minimumFractionDigits: 2, maximumFractionDigits: 2} );
      if (type == "Days") {
        const solarValue = data.data[index].solar;
        tableCells[6].innerHTML = solarValue >= 0
          ? Number(solarValue).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3})
          : "-";
      }
      
    };

    //--- hide canvas
    hideAllCharts();
	
    //--- show table
    document.getElementById("lastHours").style.display = "block";
    document.getElementById("lastDays").style.display  = "block";
    if (type == "Hours") {
      if (Dongle_Config == "p1-q") show_hide_column('lastHoursTable', 1, false);
      show_hide_column('lastHoursTable', 2, Injection);
      show_hide_column('lastHoursTable', 3, hasGas && (Dongle_Config != "p1-q"));
      show_hide_column('lastHoursTable', 4, hasWater);
    }
    if (type == "Days") {
      if (Dongle_Config == "p1-q") show_hide_column('lastDaysTable', 1, false);
      show_hide_column('lastDaysTable', 2, Injection);
      show_hide_column('lastDaysTable', 3, hasGas && (Dongle_Config != "p1-q"));
      show_hide_column('lastDaysTable', 4, hasWater);
      show_hide_column2('lastDaysTable', 6, solarVisible);
    }

  } // showHistTable()

//============================================================================  
  function showMonthsHist(data)
  { 
    //console.log("now in showMonthsHist() ..");
    if (document.getElementById('mCOST').checked) {
	    showMonthsCosts(data);
    	return;
    }
    
    let start = data.data.length + data.actSlot ; //  maar 1 jaar ivm berekening jaar verschil
    let stop = start - 12;
    let i;
    let slotyearbefore = 0;
    const monthHasReturned = Dongle_Config != "p1-q";
    const monthHasGas = (Dongle_Config != "p1-q") && historyShowsGas(data);
    const monthHasWater = historyShowsWater(data);
  
    for (let index=start; index>stop; index--)
    {  i = index % data.data.length;
      	slotyearbefore = math.mod(i-12,data.data.length);
      let tableRef = document.getElementById('lastMonthsTable').getElementsByTagName('tbody')[0];
      if( ( document.getElementById("lastMonthsTable_R"+i)) == null )
      {
        createTableRowWithCells(tableRef, "lastMonthsTable_R"+i, 17, '-' );
      }
      let mmNr = parseInt(data.data[i].date.substring(2,4), 10);

      tableCells = document.getElementById("lastMonthsTable_R"+i).cells;
      //fill with default values
      for (y=2; y <= 12; y=y+2){ tableCells[y].innerHTML = "-"; }
      
      tableCells[0].innerHTML = t("mth-"+mmNr);//monthNames[mmNr];                           // maand
      
      tableCells[1].innerHTML = "20"+data.data[i].date.substring(0,2);          // jaar
	  if (data.data[i].p_ed >= 0) tableCells[2].innerHTML = Number(data.data[i].p_ed).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );
      
      tableCells[3].innerHTML = "20"+data.data[slotyearbefore].date.substring(0,2);       // jaar
      if (data.data[slotyearbefore].p_ed >= 0) tableCells[4].innerHTML = Number(data.data[slotyearbefore].p_ed).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );                      // verbruik
      
      tableCells[5].innerHTML = "20"+data.data[i].date.substring(0,2);          // jaar
      if (data.data[i].p_er >= 0) tableCells[6].innerHTML = Number(data.data[i].p_er).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );                         // opgewekt
      
      tableCells[7].innerHTML = "20"+data.data[slotyearbefore].date.substring(0,2);       // jaar
      if (data.data[slotyearbefore].p_er >= 0) tableCells[8].innerHTML = Number(data.data[slotyearbefore].p_er).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );                      // opgewekt
      
      tableCells[9].innerHTML = "20"+data.data[i].date.substring(0,2);          // jaar
      if (data.data[i].p_gd >= 0) tableCells[10].innerHTML = Number(data.data[i].p_gd).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );                        // gas
      
      tableCells[11].innerHTML = "20"+data.data[slotyearbefore].date.substring(0,2);      // jaar
      if (data.data[slotyearbefore].p_gd >= 0) tableCells[12].innerHTML = Number(data.data[slotyearbefore].p_gd).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );                       // gas
      
		tableCells[13].innerHTML = "20"+data.data[i].date.substring(0,2);          // jaar
      if (data.data[i].water >= 0) tableCells[14].innerHTML = Number(data.data[i].water).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} );  
      else tableCells[14].innerHTML = "-";
      
      tableCells[15].innerHTML = "20"+data.data[slotyearbefore].date.substring(0,2);      // jaar
      if (data.data[slotyearbefore].water >= 0) tableCells[16].innerHTML = Number(data.data[slotyearbefore].water).toLocaleString('nl-NL', {minimumFractionDigits: 3, maximumFractionDigits: 3} ); 
      else tableCells[16].innerHTML = "-";
      
    };
    
    //--- hide canvas
    hideAllCharts();
    //--- show table
    if (Dongle_Config == "p1-q") {
  		show_hide_column2('lastMonthsTable', 1,false);
		show_hide_column2('lastMonthsTable', 2,false);
		show_hide_column2('lastMonthsTable', 3,false);
		show_hide_column2('lastMonthsTable', 4,false);
		show_hide_column2('lastMonthsTable', 5,false);
		show_hide_column2('lastMonthsTable', 6,false);
		show_hide_column2('lastMonthsTable', 7,false);
		show_hide_column2('lastMonthsTable', 8,false);
		show_hide_column2('lastMonthsTable', 13,false);
		show_hide_column2('lastMonthsTable', 14,false);
		show_hide_column2('lastMonthsTable', 15,false);
		show_hide_column2('lastMonthsTable', 16,false);
		
		let tbl  = document.getElementById('lastMonthsTable');
    	let rows = tbl.getElementsByTagName('tr');
		rows[0].style.display = "none";
	}	
    const returnedHeader = document.querySelector('#lastMonthsTable thead tr:first-child th[data-i18n-key="lbl-p-returned"]');
    if (returnedHeader) returnedHeader.style.display = monthHasReturned ? "" : "none";
    const gasHeader = document.querySelector('#lastMonthsTable thead tr:first-child th[data-i18n-key="lbl-gas-used"]');
    if (gasHeader) gasHeader.style.display = monthHasGas ? "" : "none";
    const waterHeader = document.querySelector('#lastMonthsTable thead tr:first-child th[data-i18n-key="lbl-water-used"]');
    if (waterHeader) waterHeader.style.display = monthHasWater ? "" : "none";
    [5, 6, 7, 8].forEach(col => show_hide_column('lastMonthsTable', col, monthHasReturned));
    [9, 10, 11, 12].forEach(col => show_hide_column('lastMonthsTable', col, monthHasGas));
    [13, 14, 15, 16].forEach(col => show_hide_column('lastMonthsTable', col, monthHasWater));
    document.getElementById("lastMonths").style.display = "block";

  } // showMonthsHist()

  function createTableRowWithCells(tableRef, itemid, cellcount, content)
  {
    let newText  = document.createTextNode(content);
    let newRow   = tableRef.insertRow();
    newRow.setAttribute("id", itemid, 0);
    for( let i=0; i<cellcount; i++)
    {
      let newCell  = newRow.insertCell(i);
      newCell.appendChild(newText);
    }
  }
  
  function formatValueLocale(val, minf, maxf)
  {
    return Number(val).toLocaleString('nl-NL', {minimumFractionDigits: minf, maximumFractionDigits: maxf} );
  }
  
  //============================================================================  
  function showMonthsCosts(data)
  { 
    console.log("now in showMonthsCosts() ..");
    let totalCost   = 0;
    let totalCost_1 = 0;
    let start = data.data.length + data.actSlot ; //  maar 1 jaar ivm berekening jaar verschil
    let stop = start - 12;
    let i;
    let slotyearbefore = 0;
  
    for (let index=start; index>stop; index--)
    {  i = index % data.data.length;
      	slotyearbefore = math.mod(i-12,data.data.length);
      //console.log("showMonthsHist(): data["+i+"] => data["+i+"].name["+data[i].recid+"]");
      let tableRef = document.getElementById('lastMonthsTableCosts').getElementsByTagName('tbody')[0];

      //ensure tablerow exists
      let itemid = "lastMonthsTableCosts_R"+i;
      if( ( document.getElementById(itemid)) == null )
      {
        createTableRowWithCells(tableRef, itemid, 11, '-');       
      }
      let mmNr = parseInt(data.data[i].date.substring(2,4), 10);

      //get ref to cells
      tableCells = document.getElementById(itemid).cells;

      //fill table
      tableCells[0].style.textAlign = "right";
      tableCells[0].innerHTML = t("mth-"+mmNr);//monthNames[mmNr];                           // maand
      
      tableCells[1].style.textAlign = "center";
      tableCells[1].innerHTML = "20"+data.data[i].date.substring(0,2);          // jaar
      tableCells[2].style.textAlign = "right";
      tableCells[2].innerHTML = formatValueLocale(data.data[i].costs_e, 2, 2);            // kosten electra
      tableCells[3].style.textAlign = "right";
      tableCells[3].innerHTML = formatValueLocale(data.data[i].costs_g, 2, 2);            // kosten gas
      tableCells[4].style.textAlign = "right";
      tableCells[4].innerHTML = formatValueLocale(data.data[i].costs_nw, 2, 2);           // netw kosten
      tableCells[5].style.textAlign = "right";
      tableCells[5].style.fontWeight = 'bold';
      tableCells[5].innerHTML = "€ " + formatValueLocale(data.data[i].costs_tt, 2, 2);    // kosten totaal
      //--- omdat de actuele maand net begonnen kan zijn tellen we deze
      //--- niet mee, maar tellen we de laatste maand van de voorgaand periode
      if (i > 0)
            totalCost += data.data[i].costs_tt;
      else  totalCost += data.data[slotyearbefore].costs_tt;

      tableCells[6].style.textAlign = "center";
      tableCells[6].innerHTML = "20"+data.data[slotyearbefore].date.substring(0,2);         // jaar
      tableCells[7].style.textAlign = "right";
      tableCells[7].innerHTML = formatValueLocale(data.data[slotyearbefore].costs_e, 2, 2);           // kosten electra
      tableCells[8].style.textAlign = "right";
      tableCells[8].innerHTML = formatValueLocale(data.data[slotyearbefore].costs_g, 2, 2);           // kosten gas
      tableCells[9].style.textAlign = "right";
      tableCells[9].innerHTML = formatValueLocale(data.data[slotyearbefore].costs_nw, 2, 2);          // netw kosten
      tableCells[10].style.textAlign = "right";
      tableCells[10].style.fontWeight = 'bold';
      tableCells[10].innerHTML = "€ " + formatValueLocale(data.data[slotyearbefore].costs_tt, 2, 2);  // kosten totaal
      totalCost_1 += data.data[slotyearbefore].costs_tt;

    };

    if( ( document.getElementById("periodicCosts")) == null )
    {
      let newRow   = tableRef.insertRow();                                // voorschot regel
      newRow.setAttribute("id", "periodicCosts", 0);
      // Insert a cell in the row at index 0
      let newCell  = newRow.insertCell(0);                                // maand
      let newText  = document.createTextNode('-');
      newCell.appendChild(newText);
      newCell  = newRow.insertCell(1);              // description
      if ( Dongle_Config == "p1-q" ) newCell.setAttribute("colSpan", "3");
      else newCell.setAttribute("colSpan", "4");
      newCell.appendChild(newText);
      newCell  = newRow.insertCell(2);              // voorschot
      newCell.appendChild(newText);
      newCell  = newRow.insertCell(3);              // description
      if ( Dongle_Config == "p1-q" ) newCell.setAttribute("colSpan", "3");
      else newCell.setAttribute("colSpan", "4");
      newCell.appendChild(newText);
      newCell  = newRow.insertCell(4);              // voorschot
      newCell.appendChild(newText);
    }
    tableCells = document.getElementById("periodicCosts").cells;
    tableCells[1].style.textAlign = "right";
    tableCells[1].innerHTML = t("lbl-advance");
    tableCells[2].style.textAlign = "right";
    tableCells[2].innerHTML = "€ " + formatValueLocale(totalCost / 12, 2, 2);
    tableCells[3].style.textAlign = "right";
    tableCells[3].innerHTML = t("lbl-advance");
    tableCells[4].style.textAlign = "right";
    tableCells[4].innerHTML = "€ " + formatValueLocale(totalCost_1 / 12, 2, 2);

    
    //--- hide canvas
    hideAllCharts();
    //--- show table
    if ( Dongle_Config == "p1-q" ){
		show_hide_column2('lastMonthsTableCosts', 2,false);
		show_hide_column2('lastMonthsTableCosts', 7,false);	
    }
		
    if (document.getElementById('mCOST').checked)
    {
      document.getElementById("lastMonthsTableCosts").style.display = "block";
      document.getElementById("lastMonthsTable").style.display = "none";
    }
    else
    {
      document.getElementById("lastMonthsTable").style.display = "block";
      document.getElementById("lastMonthsTableCosts").style.display = "none";
    }
    document.getElementById("lastMonths").style.display = "block";

  } // showMonthsCosts()

  
  //============================================================================  
  function ParseDevSettings()
  { 
		let json = objDAL.getDeviceSettings();
		if ( json == "" ) return;
        console.log("ParseDevSettings: parsed .., data is ["+ JSON.stringify(json)+"]");
        "ed_tariff1" in json ? ed_tariff1 = json.ed_tariff1.value : ed_tariff1 = 0;
        "ed_tariff2" in json ? ed_tariff2 = json.ed_tariff2.value : ed_tariff2 = 0;
        "er_tariff1" in json ? er_tariff1 = json.er_tariff1.value : er_tariff1 = 0;
        "er_tariff2" in json ? er_tariff2 = json.er_tariff2.value : er_tariff2 = 0;
        "gd_tariff" in json ? gd_tariff = json.gd_tariff.value : gd_tariff = 0;
		const ctFactor = Number(json.ct_factor?.value ?? 1);
		const vtFactor = Number(json.vt_factor?.value ?? 1);
		MeterEnergyFactor = Number.isInteger(ctFactor) && ctFactor > 0 && Number.isInteger(vtFactor) && vtFactor > 0
			? ctFactor * vtFactor
			: 1;
	  	"conf" in json ? Dongle_Config = json.conf : Dongle_Config = "";
        "electr_netw_costs" in json ? electr_netw_costs = json.electr_netw_costs.value : electr_netw_costs = 0;
        "eid-enabled" in json ? eid_enabled = json["eid-enabled"]: eid_enabled = false;
        "dev-pairing" in json ? pairing_enabled = json["dev-pairing"]: pairing_enabled = false;
        "eid-planner" in json ? eid_planner_enabled = json["eid-planner"]: eid_planner_enabled = false;
        "ota_url" in json ? ota_url = json.ota_url.value: ota_url = "ota.smart-stuff.nl/v5/";
        HeeftWater = settingsWaterEnabled(json);
        AMPS = asNumber(json.fuse?.value);
        if (Number.isNaN(AMPS)) AMPS = 25;
        Phases = asNumber(json.phases?.value);
        if (Number.isNaN(Phases)) Phases = 0;

        if ( eid_enabled ) document.getElementById("bEid").style.display = "block"; else document.getElementById("bEid").style.display = "none";
        if ( eid_planner_enabled ) setDashboardWidgetAvailable("dash_eid", true); else setDashboardWidgetAvailable("dash_eid", false);
        if ( pairing_enabled ) document.getElementById("bNRGM").style.display = "block"; else document.getElementById("bNRGM").style.display = "none";
                
        gas_netw_costs = json.gas_netw_costs.value;
        hostName = json.hostname.value;
        EnableHist =  "hist" in json ? json.hist : true;
        applyShowCols(HeeftWater, [
          ['lastHoursTable', [4]],
          ['lastDaysTable', [4]]
        ]);
        updateDashboardControls();
        updateBrowserSettingsControls();
        if (activeTab == "bHoursTab") refreshHistData("Hours");
        if (activeTab == "bDaysTab") refreshHistData("Days");
        if (activeTab == "bMonthsTab") refreshHistData("Months");

  } // ParseDevSettings()
  
    
  //============================================================================  
  function setPresentationType(pType) {
    if (pType == "GRAPH") {
      console.log("Set presentationType to GRAPHICS mode!");
      presentationType = pType;
      localStorage.setItem(LS_PRESENTATION, presentationType);
      document.getElementById('aGRAPH').checked = true;
      document.getElementById('aTAB').checked   = false;
      initActualGraph();
      document.getElementById('hGRAPH').checked = true;
      document.getElementById('hTAB').checked   = false;
      document.getElementById('dGRAPH').checked = true;
      document.getElementById('dTAB').checked   = false;
      document.getElementById('mGRAPH').checked = true;
      document.getElementById('mTAB').checked   = false;
      document.getElementById('mCOST').checked  = false;
      document.getElementById("lastMonthsTable").style.display      = "block";
      document.getElementById("lastMonthsTableCosts").style.display = "none";

    } else if (pType == "TAB") {
      console.log("Set presentationType to Tabular mode!");
      presentationType = pType;
      localStorage.setItem(LS_PRESENTATION, presentationType);
      document.getElementById('aTAB').checked   = true;
      document.getElementById('aGRAPH').checked = false;
      document.getElementById('hTAB').checked   = true;
      document.getElementById('hGRAPH').checked = false;
      document.getElementById('dTAB').checked   = true;
      document.getElementById('dGRAPH').checked = false;
      document.getElementById('mTAB').checked   = true;
      document.getElementById('mGRAPH').checked = false;
      document.getElementById('mCOST').checked  = false;

    } else {
      console.log("setPresentationType to ["+pType+"] is quite shitty! Set to TAB");
      presentationType = "TAB";
      localStorage.setItem(LS_PRESENTATION, presentationType);
    }
    updateBrowserSettingsControls();

//    document.getElementById("APIdocTab").style.display = "none";

    if (activeTab == "bActualTab")  refreshSmActual();
    if (activeTab == "bHoursTab")   refreshHistData("Hours");
    if (activeTab == "bDaysTab")    refreshHistData("Days");
    if (activeTab == "bMonthsTab")  refreshHistData("Months");

  } // setPresenationType()
  
    
  //============================================================================  
  function setMonthTableType() {
    console.log("Set Month Table Type");
    if (presentationType == 'GRAPH') 
    {
      //reset checkbox when you select a graph
      document.getElementById('mCOST').checked = false;
      return;
    }
    if (document.getElementById('mCOST').checked)
    {
      document.getElementById("lastMonthsTableCosts").style.display = "block";
      document.getElementById("lastMonthsTable").style.display      = "none";
      refreshHistData("Months");

    }
    else
    {
      document.getElementById("lastMonthsTable").style.display      = "block";
      document.getElementById("lastMonthsTableCosts").style.display = "none";
    }
    document.getElementById('lastMonthsTableCosts').getElementsByTagName('tbody').innerHTML = "";
      
  } // setMonthTableType()


let _settingsSubTabsInited = false;

function initSettingsSubTabsOnce() {
  if (_settingsSubTabsInited) return;
  _settingsSubTabsInited = true;

  const root = document.getElementById("Settings");
  if (!root) return;

  const btns = root.querySelectorAll("#settings_subtabs .subtab-btn");
  const panes = root.querySelectorAll(".settings-pane");

  btns.forEach(btn => {
    btn.addEventListener("click", () => {
      btns.forEach(b => b.classList.remove("active"));
      panes.forEach(p => p.classList.remove("active"));

      btn.classList.add("active");
      const targetId = btn.getAttribute("data-target");
      const pane = document.getElementById(targetId);
      if (pane) pane.classList.add("active");
      if (targetId === "settings_modbus") refreshModbusMonitorView();
    });
  });
}

function splitSettingsUI() {
  const table   = document.getElementById("settings_table");
  const general = document.getElementById("settings_general");
  const smartMeter = document.getElementById("settings_smart_meter");
  const tariff  = document.getElementById("settings_tariff");
  const mqtt    = document.getElementById("settings_mqtt");
  const meent   = document.getElementById("settings_meent");
  const modbus  = document.getElementById("settings_modbus");

  if ( !table || !general || !smartMeter || !mqtt || !meent || !modbus || !tariff ) return;

  // velden op basis van "i" (dus zonder "settingR_")
  const MQTT_KEYS = new Set([
    "mqtt_enabled",
    "mqtt_tls",
    "mqtt_broker",
    "mqtt_broker_port",
    "mqtt_user",
    "mqtt_passwd",
    "mqtt_toptopic",
    "mqtt_interval",
    "act-json-mqtt",
    "ha_disc_enabl",
    "ha_unique_ids",
    "macid-topic"
  ]);

  const TARIFF_KEYS = new Set([
	"ed_tariff1",
	"ed_tariff2",
	"er_tariff1",
	"er_tariff2",
	"w_tariff",
	"gd_tariff",
	"electr_netw_costs",
	"water_netw_costs",
	"gas_netw_costs"
  ]);

  const SMART_METER_KEYS = [
    "phases",
    "fuse",
    "ct_factor",
    "vt_factor",
    "overvoltage_threshold",
    "try_calc_i"
  ];
  const SMART_METER_KEY_SET = new Set(SMART_METER_KEYS);
  
  const MODBUS_KEYS = new Set([
    "mb_map",
    "mb_reverse_polarity",
    "mb_id",
    "mb_port",
    "mb_parity",
    "mb_baud",
    "mb_bits",
    "mb_stop",
    "modbus_mapping",
    "modbus_dev_id",
    "modbus_baud",
    "modbus_parity",
    "modbus_bits",
    "modbus_stop"
  ]);
  const MEENT_KEYS = new Set(["meent_enabled", "meent_webid", "meent_api_key", "meent_interval"]);

  // alle bestaande rows (waar ze ook al staan) opnieuw indelen
  const rows = Array.from(document.querySelectorAll("#Settings .settingDiv"));

  rows.forEach(row => {
    const id = row.id || "";
    // id is "settingR_<key>"
    const key = id.startsWith("settingR_") ? id.substring("settingR_".length) : "";

    if (connectorSettingPane(key)) document.getElementById(connectorSettingPane(key))?.appendChild(row);
    else if (MQTT_KEYS.has(key)) mqtt.appendChild(row);
    else if (MEENT_KEYS.has(key)) meent.appendChild(row);
    else if (SMART_METER_KEY_SET.has(key)) smartMeter.appendChild(row);
    else if (TARIFF_KEYS.has(key)) tariff.appendChild(row);
    else if (MODBUS_KEYS.has(key)) modbus.appendChild(row);
    else general.appendChild(row);
  });

  SMART_METER_KEYS.forEach(key => {
    const row = document.getElementById(`settingR_${key}`);
    if (row) smartMeter.appendChild(row);
  });

  // MEENT settings exist only when `post.json` selects the MEENT provider.
  const hasMeentSettings = Array.from(MEENT_KEYS).some(key => document.getElementById(`settingR_${key}`));
  const meentTabButton = document.querySelector('#settings_subtabs [data-target="settings_meent"]');
  if (meentTabButton) meentTabButton.style.display = hasMeentSettings ? "" : "none";
  if (!hasMeentSettings) {
    meent.classList.remove("active");
    const generalTabButton = document.querySelector('#settings_subtabs [data-target="settings_general"]');
    const generalPane = document.getElementById("settings_general");
    if (generalTabButton && generalTabButton.classList.contains("active")) generalPane?.classList.add("active");
  }

  const mqttToggleRow = document.getElementById("settingR_mqtt_enabled");
  if (mqttToggleRow) mqtt.prepend(mqttToggleRow);
  const modbusMonitorCard = document.getElementById("modbus_monitor_card");
  if (modbusMonitorCard) modbus.appendChild(modbusMonitorCard);
  updateMQTTSettingsVisibility();
  initConnectorUI();
}

function updateMQTTSettingsVisibility() {
  const mqttEnabled = document.getElementById("setFld_mqtt_enabled");
  const mqttPane = document.getElementById("settings_mqtt");
  if (!mqttEnabled || !mqttPane) return;

  const showMQTTFields = mqttEnabled.checked;
  mqttPane.querySelectorAll(".settingDiv").forEach(row => {
    if (row.id === "settingR_mqtt_enabled") return;
    row.style.display = showMQTTFields ? "" : "none";
  });
}

let connectorDiagnosticsTimer = null;
let connectorDiagnosticsGeneration = 0;
let connectorDiagnosticsData = null;

function stopConnectorDiagnosticsPolling() {
  clearTimeout(connectorDiagnosticsTimer);
  connectorDiagnosticsTimer = null;
  ++connectorDiagnosticsGeneration;
}

function startConnectorDiagnosticsPolling() {
  stopConnectorDiagnosticsPolling();
  refreshConnectorDiagnostics(connectorDiagnosticsGeneration);
}

async function requestConnectorDiagnostics(enabled) {
  const options = {cache: "no-store"};
  if (typeof enabled === "boolean") {
    options.method = "POST";
    options.headers = {"Content-Type": "application/json"};
    options.body = JSON.stringify({enabled});
  }
  const response = await fetch("/api/v2/connectors/diagnostics", options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function scheduleConnectorDiagnostics(generation) {
  if (generation === connectorDiagnosticsGeneration && activeTab === "bConnectors" && connectorDiagnosticsData?.enabled) {
    connectorDiagnosticsTimer = setTimeout(() => refreshConnectorDiagnostics(generation), 2000);
  }
}

async function refreshConnectorDiagnostics(generation) {
  try {
    const data = await requestConnectorDiagnostics();
    if (generation !== connectorDiagnosticsGeneration || activeTab !== "bConnectors") return;
    renderConnectorDiagnostics(data);
  } catch (error) {
    if (generation !== connectorDiagnosticsGeneration || activeTab !== "bConnectors") return;
    document.getElementById("connector_diagnostics_status").textContent = `${t("connector-diag-unavailable")}: ${error.message}`;
    document.getElementById("connector_diagnostics_copy").disabled = true;
  }
  scheduleConnectorDiagnostics(generation);
}

async function setConnectorDiagnostics(enabled) {
  stopConnectorDiagnosticsPolling();
  const generation = connectorDiagnosticsGeneration;
  const toggle = document.getElementById("connector_diagnostics_enabled");
  toggle.disabled = true;
  document.getElementById("connector_diagnostics_copy").disabled = true;
  try {
    const data = await requestConnectorDiagnostics(enabled);
    if (generation !== connectorDiagnosticsGeneration || activeTab !== "bConnectors") return;
    renderConnectorDiagnostics(data);
  } catch (error) {
    if (generation !== connectorDiagnosticsGeneration || activeTab !== "bConnectors") return;
    toggle.checked = Boolean(connectorDiagnosticsData?.enabled);
    document.getElementById("connector_diagnostics_status").textContent = `${t("connector-diag-unavailable")}: ${error.message}`;
  } finally {
    toggle.disabled = false;
    scheduleConnectorDiagnostics(generation);
  }
}

function connectorDiagnosticAge(milliseconds) {
  return milliseconds === null || milliseconds === undefined ? "—" : `${Math.floor(milliseconds / 1000)} s`;
}

function connectorDiagnosticField(kind, field) {
  const keys = kind === "battery"
    ? ["connector-active-power", "connector-state-of-charge", "connector-operating-state"]
    : ["connector-active-power", "connector-lifetime-energy"];
  return t(keys[field] || "connector-measurement");
}

function renderConnectorDiagnostics(data) {
  connectorDiagnosticsData = {...data, captured_at: new Date().toISOString()};
  const toggle = document.getElementById("connector_diagnostics_enabled");
  toggle.checked = Boolean(data.enabled);
  toggle.disabled = false;
  document.getElementById("connector_diagnostics_copy").disabled = !data.enabled;
  const manualCopy = document.getElementById("connector_diagnostics_copy_text");
  if (!data.enabled) manualCopy.hidden = true;
  if (manualCopy.hidden) document.getElementById("connector_diagnostics_status").textContent = t(data.enabled ? "connector-diag-active" : "connector-diag-off");
  const results = document.getElementById("connector_diagnostics_results");
  results.hidden = !data.enabled;
  results.replaceChildren();
  if (!data.enabled) return;
  for (const kind of ["battery", "pv"]) {
    const diagnostic = data[kind];
    if (!diagnostic) continue;
    const title = document.createElement("h4");
    title.textContent = t(`connector-${kind}`);
    const summary = document.createElement("dl");
    summary.className = "connector-diag-summary";
    const add = (label, value) => {
      const term = document.createElement("dt"), description = document.createElement("dd");
      term.textContent = t(label); description.textContent = value;
      summary.append(term, description);
    };
    add("connector-diag-status", t(`connector-diag-state-${diagnostic.status}`));
    if (diagnostic.connection) {
      const connection = diagnostic.connection;
      add("connector-connection", `${connection.ip || "—"}:${connection.port} · ID ${connection.unit_id} · ${connection.interval_s} s`);
    }
    add("connector-diag-last-success", connectorDiagnosticAge(diagnostic.last_success_age_ms));
    const error = diagnostic.last_error;
    add("connector-diag-last-error", error ? `${error.message} (0x${error.code.toString(16).toUpperCase()}, ${t("connector-register")} ${error.register}, ${connectorDiagnosticAge(error.age_ms)})` : "—");
    add("connector-diag-counts", `${diagnostic.requests || 0} / ${diagnostic.successful_cycles || 0} / ${diagnostic.failures || 0}`);
    results.append(title, summary);
    if (!diagnostic.recent?.length) continue;
    const scroll = document.createElement("div");
    scroll.className = "connector-diag-scroll";
    const table = document.createElement("table");
    table.className = "connector-diag-table";
    const head = document.createElement("thead"), header = document.createElement("tr");
    for (const key of ["connector-diag-age", "connector-measurement", "connector-register", "connector-diag-raw", "connector-diag-exponent", "connector-diag-value", "connector-diag-error"]) {
      const cell = document.createElement("th"); cell.scope = "col"; cell.textContent = t(key); header.appendChild(cell);
    }
    head.appendChild(header); table.appendChild(head);
    const body = document.createElement("tbody");
    for (const entry of diagnostic.recent || []) {
      const row = document.createElement("tr");
      const raw = entry.raw?.map(value => `0x${value.toString(16).toUpperCase().padStart(4, "0")}`).join(" ") || "—";
      const values = [connectorDiagnosticAge(entry.age_ms), connectorDiagnosticField(kind, entry.field), entry.register, raw, entry.exponent ?? "—", entry.value ?? "—", entry.error ? `0x${entry.error_code.toString(16).toUpperCase()}: ${entry.error}` : "—"];
      for (const value of values) {
        const cell = document.createElement("td"); cell.textContent = value; row.appendChild(cell);
      }
      body.appendChild(row);
    }
    table.appendChild(body); scroll.appendChild(table); results.appendChild(scroll);
  }
}

async function copyConnectorDiagnostics() {
  if (!connectorDiagnosticsData?.enabled) return;
  const report = JSON.stringify(connectorDiagnosticsData, null, 2);
  const status = document.getElementById("connector_diagnostics_status");
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(report);
    document.getElementById("connector_diagnostics_copy_text").hidden = true;
    status.textContent = t("connector-diag-copied");
  } catch (error) {
    // Local dongles normally use HTTP, where the Clipboard API is unavailable.
    const text = document.getElementById("connector_diagnostics_copy_text");
    text.value = report; text.hidden = false; text.focus(); text.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (ignored) {}
    text.hidden = copied;
    status.textContent = t(copied ? "connector-diag-copied" : "connector-diag-copy-manually");
  }
}

function connectorSettingPane(key) {
  if (key.startsWith("victron_accu_")) return "connector_battery_connection";
  if (key.startsWith("battery_")) return "connector_battery_mapping";
  if (key.startsWith("pv_modbus_")) return "connector_pv_connection";
  if (key.startsWith("pv_power_") || key.startsWith("pv_energy_")) return "connector_pv_mapping";
  return null;
}

function buildConnectorMapper(containerId, fields, extraKeys) {
  const container = document.getElementById(containerId);
  if (!container || container.querySelector(".mapper-matrix")) return;
  // Wait until settings have arrived. Move complete rows, keeping their IDs
  // and input listeners intact for refreshes, Undo and dirty tracking.
  if (fields.some(field => !document.getElementById(`settingR_${field.key}_register`))) return;
  const scroll = document.createElement("div");
  scroll.className = "mapper-scroll";
  const table = document.createElement("table");
  table.className = "mapper-matrix";
  const head = document.createElement("thead");
  const headings = document.createElement("tr");
  ["connector-measurement", "connector-source", "connector-register", "connector-datatype", "connector-factor", "connector-word-swap"].forEach(key => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.dataset.i18nKey = key;
    cell.textContent = t(key);
    headings.appendChild(cell);
  });
  head.appendChild(headings);
  table.appendChild(head);
  const body = document.createElement("tbody");
  fields.forEach(field => {
    const row = document.createElement("tr");
    const label = document.createElement("th");
    label.scope = "row";
    label.dataset.i18nKey = field.label;
    label.textContent = t(field.label);
    row.appendChild(label);
    const source = document.createElement("td");
    source.className = "mapper-source";
    source.dataset.i18nKey = "connector-holding-register";
    source.textContent = t("connector-holding-register");
    row.appendChild(source);
    ["register", "type", "scale", "swap"].forEach(suffix => {
      const cell = document.createElement("td");
      const setting = document.getElementById(`settingR_${field.key}_${suffix}`);
      if (setting) cell.appendChild(setting);
      row.appendChild(cell);
    });
    body.appendChild(row);
  });
  table.appendChild(body);
  scroll.appendChild(table);
  container.appendChild(scroll);
  if (extraKeys.length) {
    const extra = document.createElement("div");
    extra.className = containerId.includes("battery") ? "mapper-state-codes" : "mapper-scale-factors";
    extraKeys.forEach(key => {
      const row = document.getElementById(`settingR_${key}`);
      if (row) extra.appendChild(row);
    });
    container.appendChild(extra);
  }
}

function connectorPreset(kind, id) {
  if (kind === "battery" && id === "solaredge-battery") return {
    id: "solaredge-battery",
    values: {
      victron_accu_port: 1502, victron_accu_id: 1,
      battery_power_register: 57716, battery_power_type: 4, battery_power_scale: 1, battery_power_swap: true,
      battery_soc_register: 57732, battery_soc_type: 4, battery_soc_scale: 1, battery_soc_swap: true,
      battery_state_register: 57734, battery_state_type: 2, battery_state_scale: 1, battery_state_swap: true,
      battery_idle_code: 7, battery_charging_code: 3, battery_discharging_code: 4,
      battery_state_from_power: false
    }
  };
  if (kind === "battery") return {
    id: "victron-gx",
    values: {
      victron_accu_port: 502, victron_accu_id: 100,
      battery_power_register: 842, battery_power_type: 1, battery_power_scale: 1, battery_power_swap: false,
      battery_soc_register: 843, battery_soc_type: 0, battery_soc_scale: 1, battery_soc_swap: false,
      battery_state_register: 844, battery_state_type: 0, battery_state_scale: 1, battery_state_swap: false,
      battery_idle_code: 0, battery_charging_code: 1, battery_discharging_code: 2,
      battery_state_from_power: false
    }
  };
  if (kind === "pv" && id === "sma-pv") return {
    id: "sma-pv",
    values: {
      pv_modbus_port: 502, pv_modbus_id: 3,
      pv_power_register: 30775, pv_power_type: 2, pv_power_scale: 1, pv_power_swap: false,
      pv_energy_register: 30529, pv_energy_type: 2, pv_energy_scale: 1, pv_energy_swap: false,
      pv_power_sf: 0, pv_energy_sf: 0
    }
  };
  if (kind === "pv") return {
    id: "solaredge-sunspec",
    values: {
      pv_modbus_port: 1502, pv_modbus_id: 1,
      pv_power_register: 40083, pv_power_type: 1, pv_power_scale: 1, pv_power_swap: false,
      pv_energy_register: 40093, pv_energy_type: 2, pv_energy_scale: 1, pv_energy_swap: false,
      pv_power_sf: 40084, pv_energy_sf: 40095
    }
  };
  return null;
}

function connectorPresets(kind) {
  return kind === "battery" ? [connectorPreset(kind), connectorPreset(kind, "solaredge-battery")]
    : [connectorPreset(kind), connectorPreset(kind, "sma-pv")].filter(Boolean);
}

function connectorPresetFieldMatches(input, value) {
  if (!input) return false;
  return typeof value === "boolean" ? input.checked === value
    : input.value !== "" && Number(input.value) === value;
}

function updateConnectorPresetSelection(kind) {
  const select = document.getElementById(`connector_${kind}_preset`);
  if (!select) return;
  const preset = connectorPresets(kind).find(candidate =>
    Object.entries(candidate.values).every(([key, value]) => {
      const input = document.getElementById(`setFld_${key}`);
      // Older firmware only supports a state register.
      if (!input && key === "battery_state_from_power") return !value;
      return connectorPresetFieldMatches(input, value);
    }));
  select.value = preset ? preset.id : "custom";
  document.getElementById(`connector_${kind}_apply_preset`).disabled = !preset;
}

function updateBatteryStateFields() {
  const fromPower = Boolean(document.getElementById("setFld_battery_state_from_power")?.checked);
  const stateMapping = document.getElementById("settingR_battery_state_register")?.closest("tr");
  if (stateMapping) stateMapping.hidden = fromPower;
  for (const suffix of ["register", "type", "scale", "swap"]) {
    const input = document.getElementById(`setFld_battery_state_${suffix}`);
    if (input) input.disabled = fromPower;
  }
  for (const key of ["battery_idle_code", "battery_charging_code", "battery_discharging_code", "battery_idle_threshold_w"]) {
    const hidden = key === "battery_idle_threshold_w" ? !fromPower : fromPower;
    const row = document.getElementById(`settingR_${key}`);
    const input = document.getElementById(`setFld_${key}`);
    if (row) row.hidden = hidden;
    if (input) input.disabled = hidden;
  }
}

function applyConnectorPreset(kind) {
  const selected = document.getElementById(`connector_${kind}_preset`)?.value;
  const preset = connectorPresets(kind).find(candidate => candidate.id === selected);
  if (!preset) return;
  // Only edit the form. The ordinary Save button persists these values later.
  // Keep IP, enabled state, poll interval and installed PV power untouched.
  for (const [key, value] of Object.entries(preset.values)) {
    const input = document.getElementById(`setFld_${key}`);
    if (!input || connectorPresetFieldMatches(input, value)) continue;
    if (typeof value === "boolean") input.checked = value;
    else input.value = String(value);
    markDirty(input);
  }
  if (kind === "battery") updateBatteryStateFields();
  updateConnectorPresetSelection(kind);
  const status = document.getElementById("connector_save_status");
  if (status) status.textContent = t("connector-preset-applied");
}

function initConnectorPresets() {
  updateBatteryStateFields();
  ["battery", "pv"].forEach(kind => {
    const select = document.getElementById(`connector_${kind}_preset`);
    const button = document.getElementById(`connector_${kind}_apply_preset`);
    if (!select || !button) return;
    if (!select.dataset.bound) {
      select.dataset.bound = "1";
      select.addEventListener("change", () => { button.disabled = select.value === "custom"; });
      button.addEventListener("click", () => applyConnectorPreset(kind));
    }
    updateConnectorPresetSelection(kind);
  });
  const root = document.getElementById("Connectors");
  if (root && !root.dataset.presetBound) {
    root.dataset.presetBound = "1";
    const onEdit = event => {
      const key = event.target.id?.replace(/^setFld_/, "");
      if (key === "battery_state_from_power") updateBatteryStateFields();
      ["battery", "pv"].forEach(kind => {
        if (Object.hasOwn(connectorPreset(kind).values, key)) updateConnectorPresetSelection(kind);
      });
    };
    root.addEventListener("input", onEdit);
    root.addEventListener("change", onEdit);
  }
}

function solarConnectorConfig(form) {
  const fields = form.elements;
  return {
    enabled: fields.namedItem("enabled").checked,
    "gateway-url": fields.namedItem("gateway-url").value.trim(),
    token: fields.namedItem("token").value,
    wp: Number(fields.namedItem("wp").value),
    "refresh-interval": Number(fields.namedItem("refresh-interval").value)
  };
}

function fillSolarConnector(form, config) {
  for (const [key, value] of Object.entries(config)) {
    const input = form.elements.namedItem(key);
    if (!input) continue;
    if (input.type === "checkbox") input.checked = value;
    else input.value = value;
  }
  form.dataset.saved = JSON.stringify(config);
  form.classList.remove("is-dirty");
  form.querySelector("fieldset").disabled = false;
}

async function loadSolarConnectors() {
  for (const form of document.querySelectorAll("[data-solar-source]")) {
    if (!form.dataset.bound) {
      form.addEventListener("input", () => form.classList.add("is-dirty"));
      form.addEventListener("change", () => form.classList.add("is-dirty"));
      form.addEventListener("submit", event => event.preventDefault());
      form.dataset.bound = "1";
    }
    try {
      const response = await fetch(`/api/v2/connectors/solar/${form.dataset.solarSource}`, {cache: "no-store"});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const config = await response.json();
      // A slow response must never replace edits made after the request began.
      if (!form.classList.contains("is-dirty")) fillSolarConnector(form, config);
    } catch (error) {
      document.getElementById("connector_save_status").textContent = `${form.dataset.solarSource}: ${error.message}`;
    }
  }
}

async function saveSolarConnectors() {
  for (const form of document.querySelectorAll("[data-solar-source]")) {
    if (!form.classList.contains("is-dirty")) continue;
    const config = solarConnectorConfig(form);
    const response = await fetch(`/api/v2/connectors/solar/${form.dataset.solarSource}`, {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(config)
    });
    if (!response.ok) throw new Error(`${form.dataset.solarSource}: HTTP ${response.status}`);
    // Keep changes typed while the save was in flight for the next save.
    const saved = await response.json();
    form.dataset.saved = JSON.stringify(saved);
    if (JSON.stringify(solarConnectorConfig(form)) === JSON.stringify(config)) fillSolarConnector(form, saved);
  }
}

function initConnectorUI() {
  buildConnectorMapper("connector_battery_mapping", [
    {key: "battery_power", label: "connector-active-power"},
    {key: "battery_soc", label: "connector-state-of-charge"},
    {key: "battery_state", label: "connector-operating-state"}
  ], ["battery_state_from_power", "battery_idle_threshold_w",
      "battery_idle_code", "battery_charging_code", "battery_discharging_code"]);
  buildConnectorMapper("connector_pv_mapping", [
    {key: "pv_power", label: "connector-active-power"},
    {key: "pv_energy", label: "connector-lifetime-energy"}
  ], ["pv_power_sf", "pv_energy_sf"]);
  // Keep the legacy battery connection keys in a predictable order alongside
  // the newly exposed settings, irrespective of JSON property order.
  ["victron_accu_enabled", "victron_accu_ip", "victron_accu_port", "victron_accu_id", "victron_accu_interval"].forEach(key => {
    const row = document.getElementById(`settingR_${key}`);
    if (row) document.getElementById("connector_battery_connection")?.appendChild(row);
  });
  initConnectorPresets();
  const tabs = document.getElementById("connector_subtabs");
  if (!tabs || tabs.dataset.bound) return;
  tabs.dataset.bound = "1";
  tabs.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
    tabs.querySelectorAll("button").forEach(b => b.classList.toggle("active", b === button));
    document.querySelectorAll("#Connectors .connector-pane").forEach(pane =>
      pane.classList.toggle("active", pane.id === button.dataset.target));
    const modbus = ["connector_battery", "connector_pv"].includes(button.dataset.target);
    document.querySelectorAll("#Connectors .connector-modbus-only").forEach(element => { element.hidden = !modbus; });
  }));
}

function undoConnectorSettings() {
  for (const form of document.querySelectorAll("[data-solar-source]")) {
    if (form.dataset.saved) fillSolarConnector(form, JSON.parse(form.dataset.saved));
  }
  document.querySelectorAll("#Connectors .is-dirty").forEach(row => row.classList.remove("is-dirty"));
  objDAL.ensureDeviceInformation(true);
}

async function saveConnectorSettings() {
  const status = document.getElementById("connector_save_status");
  const button = document.getElementById("connector_save");
  const controls = Array.from(document.querySelectorAll('#Connectors [id^="setFld_"]'))
    .filter(input => !input.disabled);
  if (controls.some(input => !input.reportValidity())) return;
  for (const form of document.querySelectorAll("[data-solar-source]")) {
    if (!form.classList.contains("is-dirty")) continue;
    form.elements.namedItem("gateway-url").required = form.elements.namedItem("enabled").checked;
    if (!form.reportValidity()) return;
  }
  const settings = objDAL.getDeviceSettings();
  const changes = controls.map(input => {
    const key = input.id.substring("setFld_".length);
    const value = input.type === "checkbox" ? input.checked : input.value;
    const original = settings[key]?.value ?? settings[key];
    return {key, value, original};
  }).filter(change => String(change.value) !== String(change.original));
  // Save connection/mapping fields first, enable only after the complete mapping.
  changes.sort((a, b) => Number(a.key.endsWith("_enabled")) - Number(b.key.endsWith("_enabled")));
  button.disabled = true;
  status.textContent = t("connector-saving");
  try {
    for (const {key, value} of changes) {
      const response = await fetch(URL_DEVICE_SETTINGS, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({name: key, value})
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await response.json();
      const row = document.getElementById(`settingR_${key}`);
      row?.classList.remove("is-dirty");
    }
    await saveSolarConnectors();
    // A preset can restore the already saved values. Clear those dirty rows
    // too, otherwise an empty save keeps blocking the settings refresh.
    document.querySelectorAll('#Connectors .settingDiv.is-dirty').forEach(row => row.classList.remove("is-dirty"));
    objDAL.ensureDeviceInformation(true);
    status.textContent = t("connector-saved");
  } catch (error) {
    status.textContent = `${t("connector-save-error")}: ${error.message}`;
  } finally {
    button.disabled = false;
  }
}

function markDirty(el) {
  // Zet 'dirty' op de hele rij, dan kan CSS het type input bepalen
  const row = el.closest('.settingDiv');
  if (row) row.classList.add('is-dirty');
}

function clearDirtySettings(){
  document
    .querySelectorAll('#Settings .settingDiv.is-dirty')
    .forEach(row => row.classList.remove('is-dirty'));
}

function hasDirtySettings() {
  return !!document.querySelector('#Settings .settingDiv.is-dirty, #Connectors .is-dirty');
}

function getModbusMonitorSetting() {
  return objDAL?.dev_settings?.mb_monitor;
}

function getModbusMonitorEnabled() {
  const setting = getModbusMonitorSetting();
  if (typeof setting === "boolean") return setting;
  if (setting && typeof setting === "object" && "value" in setting) return !!setting.value;
  return null;
}

function renderModbusMonitorData(json) {
  const body = document.getElementById("modbus_monitor_body");
  const empty = document.getElementById("modbus_monitor_empty");
  const wrap = document.getElementById("modbus_monitor_table_wrap");
  const tbody = document.querySelector("#modbus_monitor_table tbody");
  if (!body || !empty || !wrap || !tbody) return;

  if (!json?.enabled) {
    body.style.display = "none";
    wrap.style.display = "none";
    empty.style.display = "";
    tbody.innerHTML = "";
    return;
  }

  body.style.display = "";
  tbody.innerHTML = "";

  const rows = Array.isArray(json.data) ? json.data : [];
  if (rows.length === 0) {
    wrap.style.display = "none";
    empty.style.display = "";
    return;
  }

  empty.style.display = "none";
  wrap.style.display = "";

  rows.forEach(row => {
    const tr = document.createElement("tr");
    [
      row.timestamp ? formatTimestamp(row.timestamp) : "-",
      row.mode ?? "-",
      row.id ?? "-",
      row.fc ?? "-",
      row.address ?? "-",
      row.words ?? "-",
      row.result ?? "-"
    ].forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      tr.appendChild(cell);
    });
    tbody.appendChild(tr);
  });
}

function refreshModbusMonitorData() {
  const enabled = getModbusMonitorEnabled();
  if (!enabled) {
    renderModbusMonitorData({ enabled: false, data: [] });
    return;
  }

  fetch("/api/v2/modbus/monitor")
    .then(response => response.json())
    .then(json => renderModbusMonitorData(json))
    .catch(error => console.error("refreshModbusMonitorData()", error));
}

function refreshModbusMonitorView() {
  const card = document.getElementById("modbus_monitor_card");
  const toggle = document.getElementById("modbus_monitor_toggle");
  const enabled = getModbusMonitorEnabled();
  if (!card || !toggle) return;

  if (enabled === null) {
    card.style.display = "none";
    return;
  }

  card.style.display = "";
  toggle.checked = enabled;
  renderModbusMonitorData({ enabled, data: [] });
  if (enabled) refreshModbusMonitorData();
}

function initModbusMonitorControls() {
  const toggle = document.getElementById("modbus_monitor_toggle");
  const refreshBtn = document.getElementById("modbus_monitor_refresh");
  const clearBtn = document.getElementById("modbus_monitor_clear");

  if (toggle && !toggle.dataset.bound) {
    toggle.dataset.bound = "1";
    toggle.addEventListener("change", () => {
      sendPostSetting("mb_monitor", toggle.checked);
      if (objDAL?.dev_settings) objDAL.dev_settings.mb_monitor = toggle.checked;
      refreshModbusMonitorView();
    });
  }

  if (refreshBtn && !refreshBtn.dataset.bound) {
    refreshBtn.dataset.bound = "1";
    refreshBtn.addEventListener("click", event => {
      event.preventDefault();
      refreshModbusMonitorData();
    });
  }

  if (clearBtn && !clearBtn.dataset.bound) {
    clearBtn.dataset.bound = "1";
    clearBtn.addEventListener("click", event => {
      event.preventDefault();
      fetch("/api/v2/modbus/monitor", { method: "POST" })
        .then(() => refreshModbusMonitorData())
        .catch(error => console.error("clear modbus monitor", error));
    });
  }
}
  
  //============================================================================  
  function setModbusBaudOptions(select, currentValue)
  {
    const baudRates = [300, 600, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
    const currentBaud = Number(currentValue);
    if (!baudRates.includes(currentBaud)) baudRates.push(currentBaud);

    select.replaceChildren(...baudRates.map(baud => {
      const option = document.createElement("option");
      option.value = String(baud);
      option.textContent = option.value;
      return option;
    }));
    select.value = String(currentBaud);
  }

  function refreshSettings()
  {
    console.log("refreshSettings() ..");

	data = objDAL.getDeviceSettings();
	for( let i in data )
	{
	  if ( i == "conf") continue;
	  if ( i == "mb_monitor") continue;
	  console.log("["+i+"]=>["+data[i].value+"]");
	  let settings = document.getElementById('settings_table');
	  if( ( document.getElementById("settingR_"+i)) == null )
	  {
	   
		let rowDiv = document.createElement("div");
		rowDiv.setAttribute("class", "settingDiv");
		rowDiv.setAttribute("id", "settingR_"+i);
		//--- field Name ---
		  let fldDiv = document.createElement("div");
			  if ( (i == "gd_tariff") && (Dongle_Config == "p1-q") ) fldDiv.textContent = "Warmte tarief (GJ)";
			  else if ( i == "gas_netw_costs") fldDiv.textContent = "Netwerkkosten Gas/maand";
			  else fldDiv.textContent = td(i);
			  rowDiv.appendChild(fldDiv);
		//--- input ---
		  let inputDiv = document.createElement("div");
			inputDiv.setAttribute("class", "settings-right");
			
			let sInput; // kan INPUT of SELECT worden
			const fldId = "setFld_" + i;
			
			// --- mb_map als dropdown ---
			if (connectorSettingPane(i) && i.endsWith("_type")) {
              sInput = document.createElement("select");
              sInput.id = fldId;
              ["uint16", "int16", "uint32", "int32", "float32"].forEach((name, value) => {
                const option = document.createElement("option");
                option.value = String(value); option.textContent = name;
                option.selected = Number(data[i].value) === value;
                sInput.appendChild(option);
              });
            }
            else if (i === "mb_map") {
			  const MAPS = [
				{ v: 0, t: "Default - uint32" },
				{ v: 1, t: "SDM630" },
				{ v: 2, t: "DTSU666" },
				{ v: 3, t: "Alfen / Socomec" },
				{ v: 4, t: "EM330" },
				{ v: 5, t: "ABB B21" },
				{ v: 6, t: "Phoenix Contact EEM-MA/MB3xx" },
				{ v: 7, t: "Default 2 - floats" },
				{ v: 8, t: "KLEFR / INEPRO / Webasto Unite" },
				{ v: 9, t: "Phoenix Contact EEM-XM3xx" },
				{ v: 15, t: "Fronius SunSpec 203" },
				{ v: 16, t: "EM24-TCP" },
				{ v: 17, t: "EM24-TCP (L1-L3-L2)" },
			  ];
			
			  const sel = document.createElement("select");
			  sel.setAttribute("id", fldId);
			
			  // huidige waarde uit settings
			  const cur = parseInt(data[i].value ?? "0", 10);
			
			  MAPS.forEach(o => {
				const opt = document.createElement("option");
				opt.value = String(o.v);
				opt.textContent = `${o.v} – ${o.t}`;
				if (o.v === cur) opt.selected = true;
				sel.appendChild(opt);
			  });
			
			  sInput = sel;
			}
			else if (i === "mimic") {
			  const MIMICS = [
				{ v: 0, t: t("mimic-disabled") },
				{ v: 1, t: "HW P1" },
				{ v: 2, t: "Shelly Pro 3EM" }
			  ];

			  const sel = document.createElement("select");
			  sel.setAttribute("id", fldId);

			  const cur = parseInt(data[i].value ?? "0", 10);

			  MIMICS.forEach(o => {
				const opt = document.createElement("option");
				opt.value = String(o.v);
				opt.textContent = o.t;
				if (o.v === cur) opt.selected = true;
				sel.appendChild(opt);
			  });

			  sInput = sel;
			}
			else if (i === "fuse") {
			  const FUSES = [
				{ v: 16, t: "16A" },
				{ v: 20, t: "20A" },
				{ v: 25, t: "25A" },
				{ v: 32, t: "32A" },
				{ v: 35, t: "35A" },
				{ v: 40, t: "40A" },
				{ v: 50, t: "50A" },
				{ v: 63, t: "63A" },
				{ v: 80, t: "80A" }
			  ];

			  const sel = document.createElement("select");
			  sel.setAttribute("id", fldId);

			  const cur = parseInt(data[i].value ?? "25", 10);

			  FUSES.forEach(o => {
				const opt = document.createElement("option");
				opt.value = String(o.v);
				opt.textContent = o.t;
				if (o.v === cur) opt.selected = true;
				sel.appendChild(opt);
			  });

			  sInput = sel;
			}
			else if (i === "phases") {
			  const PHASES = [
				{ v: 0, t: "Auto" },
				{ v: 1, t: "1" },
				{ v: 2, t: "2" },
				{ v: 3, t: "3" }
			  ];

			  const sel = document.createElement("select");
			  sel.setAttribute("id", fldId);

			  const cur = parseInt(data[i].value ?? "0", 10);

			  PHASES.forEach(o => {
				const opt = document.createElement("option");
				opt.value = String(o.v);
				opt.textContent = o.t;
				if (o.v === cur) opt.selected = true;
				sel.appendChild(opt);
			  });

			  sInput = sel;
			}
			else if (i === "mb_baud") {
			  sInput = document.createElement("select");
			  sInput.id = fldId;
			  sInput.setAttribute("aria-label", fldDiv.textContent);
			  setModbusBaudOptions(sInput, data[i].value);
			}
			else if (i === "mb_parity") {
			  const SERIAL_CONFIGS = [
				{ v: 134217744, t: "5N1" },
				{ v: 134217748, t: "6N1" },
				{ v: 134217752, t: "7N1" },
				{ v: 134217756, t: "8N1" },
				{ v: 134217776, t: "5N2" },
				{ v: 134217780, t: "6N2" },
				{ v: 134217784, t: "7N2" },
				{ v: 134217788, t: "8N2" },
				{ v: 134217746, t: "5E1" },
				{ v: 134217750, t: "6E1" },
				{ v: 134217754, t: "7E1" },
				{ v: 134217758, t: "8E1" },
				{ v: 134217778, t: "5E2" },
				{ v: 134217782, t: "6E2" },
				{ v: 134217786, t: "7E2" },
				{ v: 134217790, t: "8E2" },
				{ v: 134217747, t: "5O1" },
				{ v: 134217751, t: "6O1" },
				{ v: 134217755, t: "7O1" },
				{ v: 134217759, t: "8O1" },
				{ v: 134217779, t: "5O2" },
				{ v: 134217783, t: "6O2" },
				{ v: 134217787, t: "7O2" },
				{ v: 134217791, t: "8O2" }
			  ];

			  const sel = document.createElement("select");
			  sel.setAttribute("id", fldId);

			  const cur = parseInt(data[i].value ?? "0", 10);

			  SERIAL_CONFIGS.forEach(o => {
				const opt = document.createElement("option");
				opt.value = String(o.v);
				opt.textContent = o.t;
				if (o.v === cur) opt.selected = true;
				sel.appendChild(opt);
			  });

			  if (!SERIAL_CONFIGS.some(o => o.v === cur)) {
				const opt = document.createElement("option");
				opt.value = String(cur);
				opt.textContent = `Unknown (${cur})`;
				opt.selected = true;
				sel.appendChild(opt);
			  }

			  sInput = sel;
			}
			else {
			  // --- standaard INPUT gedrag ---
			  sInput = document.createElement("input");
			  sInput.setAttribute("id", fldId);
			
			  if (data[i].type === undefined) {
				sInput.setAttribute("type", "checkbox");
				sInput.checked = data[i];
				if (i === "mb_reverse_polarity") sInput.setAttribute("aria-label", fldDiv.textContent);
				if (i === "dev-pairing") sInput.disabled = true;
				if (i === "eid-planner") sInput.disabled = true;
			  }
			  else {
				switch (data[i].type) {
				  case "s":
				sInput.setAttribute("type", i === "meent_api_key" ? "password" : "text");
					sInput.setAttribute("maxlength", data[i].max);
					sInput.setAttribute("placeholder", "<max " + data[i].max + ">");
					break;
				  case "f":
					sInput.setAttribute("type", "number");
					sInput.max = data[i].max;
					sInput.min = data[i].min;
					sInput.step = connectorSettingPane(i) ? "any" : (data[i].min + data[i].max) / 1000;
					break;
				  case "i":
					sInput.setAttribute("type", "number");
					sInput.max = data[i].max;
					sInput.min = data[i].min;
					sInput.step = 1;
					break;
				}
				sInput.setAttribute("value", data[i].value);
			  }
			}
			
			if (connectorSettingPane(i)) {
              sInput.setAttribute("aria-label", fldDiv.textContent);
              if (sInput.type === "number") sInput.required = true;
            }
            // bestaande dirty-detectie behouden
			sInput.addEventListener("change", () => markDirty(sInput));
			sInput.addEventListener("input",  () => markDirty(sInput));
			if (i === "mqtt_enabled") {
			  sInput.addEventListener("change", updateMQTTSettingsVisibility);
			}
			
			inputDiv.appendChild(sInput);

			  
	  if( EnableHist || !( ["ed_tariff1","ed_tariff2", "er_tariff1","er_tariff2" ,"gd_tariff","electr_netw_costs","gas_netw_costs"].includes(i) ) ) {
			rowDiv.appendChild(inputDiv);
			settings.appendChild(rowDiv);
		};
	  }
	  else
	  {
// 		document.getElementById("setFld_"+i).style.background = "white";
		const existingField = document.getElementById("setFld_"+i);
		if (i === "mb_baud") setModbusBaudOptions(existingField, data[i].value);
		else if (data[i].value === undefined) existingField.checked = data[i];
		else existingField.value = data[i].value;
	  }
	}

  updateNetSwitchAvailability(data);
  initSettingsSubTabsOnce();
  splitSettingsUI();
  updateBrowserSettingsControls();
  initModbusMonitorControls();
  refreshModbusMonitorView();

      
  } // refreshSettings()
  
  
  //============================================================================  
  function EditMonths() {	
  console.log("EditMonths()");
  
  const data = objDAL.getMonths();

  if (!data || !Array.isArray(data.data) || data.data.length === 0) {
    console.warn("EditMonths(): Data error");
    return;
  }

  if (typeof monthType === "undefined") {
    console.warn("EditMonths(): monthType undefined");
    return;
  }

  showMonthsV2(data, monthType);
  } // EditMonths()

  
  //============================================================================  
  function showMonthsV2(data, type)
  { 
    console.log("showMonthsV2("+type+")");

	const em = document.getElementById("editMonths");
	
	if (!em) {
		console.error("element not found");
		return;
	}
	if (!data || !Array.isArray(data.data)) {
		console.error("showMonthsV2(): data error");
		return;
	}

	em.innerHTML = "";
	
    let dlength = data.data.length;
    console.log("Now fill the DOM!");    
    console.log("data.data.length: " + dlength);
  
    for (let index=data.actSlot + dlength; index>data.actSlot; index--)
    {  let i = index % dlength;

      console.log("["+i+"] >>>["+data.data[i].EEYY+"-"+data.data[i].MM+"]");
      
      if( ( document.getElementById("em_R"+i)) == null )
      {
		console.log("==null");
        let div1 = document.createElement("div");
            div1.setAttribute("class", "settingDiv");
            div1.setAttribute("id", "em_R"+i);
            if (i == (data.data.length -1))  // last row
            {
            }
            let span2 = document.createElement("span");
              //--- create input for EEYY
              let sInput = document.createElement("INPUT");
              sInput.setAttribute("id", "em_YY_"+i);
              sInput.setAttribute("class", "tab_editMonth");
              sInput.setAttribute("type", "number");
              sInput.setAttribute("min", 2000);
              sInput.setAttribute("max", 2099);
              sInput.size              = 5;
              sInput.addEventListener('change',
                      function() { setNewValue(data, i, "EEYY", "em_YY_"+i); }, false);
              span2.appendChild(sInput);
              //--- create input for months
              sInput = document.createElement("INPUT");
              sInput.setAttribute("id", "em_MM_"+i);
              sInput.setAttribute("class", "tab_editMonth");
              sInput.setAttribute("type", "number");
              sInput.setAttribute("min", 1);
              sInput.setAttribute("max", 12);
              sInput.size              = 3;
              sInput.addEventListener('change',
                      function() { setNewValue(data, i, "MM", "em_MM_"+i); }, false);
              span2.appendChild(sInput);
              //--- create input for data column 1
              sInput = document.createElement("INPUT");
              sInput.setAttribute("id", "em_in1_"+i);
              sInput.setAttribute("class", "tab_editMonth");
              sInput.setAttribute("type", "number");
              sInput.setAttribute("step", 0.001);
              
              if (type == "ED")
              {
                sInput.addEventListener('change',
                    function() { setNewValue(data, i, "edt1", "em_in1_"+i); }, false );
              }
              else if (type == "ER")
              {
                sInput.addEventListener('change',
                    function() { setNewValue(data, i, "ert1", "em_in1_"+i); }, false);
              }
              else if (type == "GD")
              {
                sInput.addEventListener('change',
                    function() { setNewValue(data, i, "gdt", "em_in1_"+i); }, false);
              }
              
              span2.appendChild(sInput);
              //--- if not GD create input for data column 2
              if (type == "ED")
              {
                //console.log("add input for edt2..");
                let sInput = document.createElement("INPUT");
                sInput.setAttribute("id", "em_in2_"+i);
                sInput.setAttribute("class", "tab_editMonth");        
                sInput.setAttribute("type", "number");
                sInput.setAttribute("step", 0.001);
                sInput.addEventListener('change',
                      function() { setNewValue(data, i, "edt2", "em_in2_"+i); }, false);
                span2.appendChild(sInput);
              }
              else if (type == "ER")
              {
                //console.log("add input for ert2..");
                let sInput = document.createElement("INPUT");
                sInput.setAttribute("id", "em_in2_"+i);
              sInput.setAttribute("class", "tab_editMonth");
                sInput.setAttribute("type", "number");
                sInput.setAttribute("step", 0.001);
                sInput.addEventListener('change',
                      function() { setNewValue(data, i, "ert2", "em_in2_"+i); }, false);
                span2.appendChild(sInput);
              }
              div1.appendChild(span2);
              em.appendChild(div1);
      } // document.getElementById("em_R"+i)) == null 

      //--- year
      document.getElementById("em_YY_"+i).value = data.data[i].EEYY;
      document.getElementById("em_YY_"+i).style.background = "white";
      //--- month
      document.getElementById("em_MM_"+i).value = data.data[i].MM;
      document.getElementById("em_MM_"+i).style.background = "white";
      
      if (type == "ED")
      {
        document.getElementById("em_in1_"+i).style.background = "white";
        document.getElementById("em_in1_"+i).value = (data.data[i].values[0] *1).toFixed(3);
        document.getElementById("em_in2_"+i).style.background = "white";
        document.getElementById("em_in2_"+i).value = (data.data[i].values[1] *1).toFixed(3);
      }
      else if (type == "ER")
      {
        document.getElementById("em_in1_"+i).style.background = "white";
        document.getElementById("em_in1_"+i).value = (data.data[i].values[2] *1).toFixed(3);
        document.getElementById("em_in2_"+i).style.background = "white";
        document.getElementById("em_in2_"+i).value = (data.data[i].values[3] *1).toFixed(3);
      }
      else if (type == "GD")
      {
        document.getElementById("em_in1_"+i).style.background = "white";
        document.getElementById("em_in1_"+i).value = (data.data[i].values[4] *1).toFixed(3);
      }
      
    } // for all elements in data
    
    console.log("Now sequence EEYY/MM values ..");
    //--- sequence EEYY and MM data
// 	console.log("actslot: " + data.actSlot);

    let changed = false;
    for (let index=data.actSlot+dlength; index>data.actSlot; index--)
    {  let i = index % dlength;
       let next = math.mod(i-1,dlength);
    	console.log("index: "+index+" i: "+i+" next: "+next);
      //--- month
      if (data.data[next].MM == 0)
      {
        data.data[next].MM    = data.data[i].MM -1;
        changed = true;
        if (data.data[next].MM < 1) {
          data.data[next].MM   = 12;
		 data.data[next].EEYY = data.data[i].EEYY -1;
		 document.getElementById("em_YY_"+(next)).value = data.data[next].EEYY;
        } else {data.data[next].EEYY = data.data[i].EEYY}
        document.getElementById("em_MM_"+(next)).value = data.data[next].MM;        
  	 	document.getElementById("em_YY_"+(next)).value = data.data[next].EEYY;
      }
      if (changed) sendPostReading(next, data.data);

    } // sequence EEYY and MM

  } // showMonthsV2()

      
  //============================================================================  
  function undoReload()
  {
    if (activeTab == "bEditMonths") {
      console.log("EditMonths");
      EditMonths();
    } else if (activeTab == "bEditSettings") {
      console.log("undoReload(): reload Settings..");
//       data = {};
//       refreshSettings();
			document.getElementById('settings_table').innerHTML = '';
			objDAL.ensureDeviceInformation(true);
			clearDirtySettings();

    } else {
      console.log("undoReload(): I don't knwo what to do ..");
    }

  } // undoReload()
  
  
  //============================================================================  
  function saveData() 
  {
    document.getElementById('message').innerHTML = "Gegevens worden opgeslagen ..";
    switch(activeTab){
      case "bEditSettings":
        saveSettings();
        clearDirtySettings();
        break;
      case "bEditMonths":
        saveMeterReadings();
        break;
    }
    
  } // saveData()
  
  
  //============================================================================  
  function saveSettings() 
  {
    let basicAuthSaveDone = Promise.resolve();
    let skipBasicAuthFields = false;

    if (document.getElementById("setFld_b_auth_user") && document.getElementById("setFld_b_auth_pw")) {
      const oldAuthUser = objDAL.dev_settings.b_auth_user?.value ?? "";
      const oldAuthPw = objDAL.dev_settings.b_auth_pw?.value ?? "";
      const newAuthUser = document.getElementById("setFld_b_auth_user").value;
      const newAuthPw = document.getElementById("setFld_b_auth_pw").value;

      if (oldAuthUser && oldAuthUser != newAuthUser && oldAuthPw != newAuthPw) {
        console.log("save data [basic_auth] => clear user, save pw, save user");
        skipBasicAuthFields = true;
        basicAuthSaveDone = sendPostSetting("b_auth_user", "")
          .then(() => sendPostSetting("b_auth_pw", newAuthPw))
          .then(() => {
            if (newAuthUser) return sendPostSetting("b_auth_user", newAuthUser);
          });
      }
    }

    const settingKeys = Object.keys(objDAL.dev_settings).sort((a, b) => {
      if (a === "b_auth_pw") return -1;
      if (b === "b_auth_pw") return 1;
      if (a === "b_auth_user") return 1;
      if (b === "b_auth_user") return -1;
      return 0;
    });

    for( let i of settingKeys )
    {
	  if ( i == "conf" || document.getElementById("setFld_"+i ) == undefined ) continue;
	  if ( skipBasicAuthFields && (i == "b_auth_user" || i == "b_auth_pw") ) continue;
	  
	  let fldId  = i;
      let newVal = document.getElementById("setFld_"+fldId).value;
	  if ( objDAL.dev_settings[i].value === undefined ) {
	     newVal = document.getElementById("setFld_"+fldId).checked;
	     if (objDAL.dev_settings[i] != newVal) {
	     console.log("save data ["+i+"] => from["+objDAL.dev_settings[i]+"] to["+newVal+"]");
	     sendPostSetting(fldId, newVal);
	    }
	  }
	  else if (objDAL.dev_settings[i].value != newVal)
      {
        console.log("save data ["+i+"] => from["+objDAL.dev_settings[i].value+"] to["+newVal+"]");
        sendPostSetting(fldId, newVal);
      }
    }    
    // delay refresh as all fetch functions are async!!
    basicAuthSaveDone.then(() => setTimeout(function() {
//       refreshSettings();
			document.getElementById('settings_table').innerHTML = '';
			objDAL.ensureDeviceInformation(true);
	    }, 1000));
//     ParseDevSettings();
  } // saveSettings()


  //============================================================================  
  function saveMeterReadings() 
  {
    console.log("Saving months-data ..");
    let changes = false;
    
    /** skip this for now **
    if (!validateReadings(monthType))
    {
      return;
    }
    **/
    let data = objDAL.getMonths();
//     console.log(data.data);
    //--- has anything changed?
    for (i in data.data)
    {
      console.log("saveMeterReadings["+i+"] ..");
      changes = false;

      if (getBackGround("em_YY_"+i) == "lightgray")
      {
        setBackGround("em_YY_"+i, "white");
        changes = true;
      }
      if (getBackGround("em_MM_"+i) == "lightgray")
      {
        setBackGround("em_MM_"+i, "white");
        changes = true;
      }

      if (document.getElementById("em_in1_"+i).style.background == 'lightgray')
      {
        changes = true;
        document.getElementById("em_in1_"+i).style.background = 'white';
      }
      if (monthType != "GD")
      {
        if (document.getElementById("em_in2_"+i).style.background == 'lightgray')
        {
          changes = true;
          document.getElementById("em_in2_"+i).style.background = 'white';
        }
      }
      if (changes) {
        console.log("Changes where made in ["+i+"]["+data.data[i].EEYY+"-"+data.data[i].MM+"]");
        //processWithTimeout([(data.length -1), 0], 2, data, sendPostReading);
        sendPostReading(i, data.data);
      }
    } 

  } // saveMeterReadings()

    
  //============================================================================  
  function sendPostSetting(field, value) 
  {
    const jsonString = {"name" : field, "value" : value };
    const other_params = {
        headers : { "content-type" : "application/json; charset=UTF-8"},
        body : JSON.stringify(jsonString),
        method : "POST",
        //aangepast cors -> no-cors
        mode : "no-cors"
    };
	Spinner(true);
    return fetch( URL_DEVICE_SETTINGS, other_params )
      .then(function(response) {
            //console.log(response.status );    //=> number 100–599
            //console.log(response.statusText); //=> String
            //console.log(response.headers);    //=> Headers
            //console.log(response.url);        //=> String
            //console.log(response.text());
            //return response.text()
            Spinner(false);
      }, function(error) {
        console.log("Error["+error.message+"]"); //=> String
      });      
  } // sendPostSetting()

    
  //============================================================================  
  function validateReadings(type) 
  {
    let withErrors = false;
    let prevMM     = 0;
    let lastBG     = "white";
        
    console.log("validate("+type+")");
    
    for (let i=0; i<(data.length -1); i++)
    {
      //--- reset background for the years
      if (getBackGround("em_YY_"+i) == "red")
      {
        setBackGround("em_YY_"+i, "lightgray");
      }
      //--- zelfde jaar, dan prevMM := (MM -1)
      if ( data[i].EEYY == data[i+1].EEYY )
      {
        prevMM = data[i].MM -1;
        //console.log("["+i+"].EEYY == ["+(i+1)+"].EEYY => ["+data[i].EEYY+"] prevMM["+prevMM+"]");
      }
      //--- jaar == volgend jaar + 1
      else if ( data[i].EEYY == (data[i+1].EEYY +1) )
      {
        prevMM = 12;
        //console.log("["+i+"].EEYY == ["+(i+1)+"].EEYY +1 => ["+data[i].EEYY+"]/["+data[i+1].EEYY+"] ("+prevMM+")");
      }
      else
      {
        setBackGround("em_YY_"+(i+1), "red");
        withErrors = true;
        prevMM = data[i].MM -1;
        //console.log("["+i+"].EEYY == ["+(i+1)+"].EEYY +1 => ["+data[i].EEYY+"]/["+data[i+1].EEYY+"] (error)");
      }
      
      //--- reset background for the months
      if (getBackGround("em_MM_"+(i+1)) == "red")
      {
        setBackGround("em_MM_"+(i+1), "lightgray");
      }
      //--- if next month != prevMM and this MM != next MM
      if (data[i+1].MM != prevMM && data[i].MM != data[i+1].MM)
      {
        setBackGround("em_MM_"+(i+1), "red");
        withErrors = true;
        //console.log("(["+(i+1)+"].MM != ["+prevMM+"].prevMM) && => ["+data[i].MM+"]/["+data[i+1].MM+"] (error)");
      }
      else
      {
        //setBackGround("em_MM_"+i, "lightgreen");
      }
      if (type == "ED")
      {
        if (getBackGround("em_in1_"+(i+1)) == "red")
        {
          setBackGround("em_in1_"+(i+1), "lightgray");
        }
        if (data[i].edt1 < data[i+1].edt1)
        {
          setBackGround("em_in1_"+(i+1), "red");
          withErrors = true;
        }
        if (getBackGround("em_in2_"+(i+1)) == "red")
        {
          setBackGround("em_in2_"+(i+1), "lightgray");
        }
        if (data[i].edt2 < data[i+1].edt2)
        {
          setBackGround("em_in2_"+(i+1), "red");
          withErrors = true;
        }
      }
      else if (type == "ER")
      {
        if (getBackGround("em_in1_"+(i+1)) == "red")
        {
          setBackGround("em_in1_"+(i+1), "lightgray");
        }
        if (data[i].ert1 < data[i+1].ert1)
        {
          setBackGround("em_in1_"+(i+1), "red");
          withErrors = true;
        }
        if (getBackGround("em_in2_"+(i+1)) == "red")
        {
          setBackGround("em_in2_"+(i+1), "lightgray");
        }
        if (data[i].ert2 < data[i+1].ert2)
        {
          setBackGround("em_in2_"+(i+1), "red");
          withErrors = true;
        }
      }
      else if (type == "GD")
      {
        if (getBackGround("em_in1_"+(i+1)) == "red")
        {
          setBackGround("em_in1_"+(i+1), "lightgray");
        }
        if (data[i].gdt < data[i+1].gdt)
        {
          setBackGround("em_in1_"+(i+1), "red");
          withErrors = true;
        }
      }
      
    }
    if (withErrors)  return false;

    return true;
    
  } // validateReadings()
  
    
  //============================================================================  
  function sendPostReading(i, row) 
  {
    console.log("sendPostReadings["+i+"]..");
    let sYY = (row[i].EEYY - 2000).toString();
    let sMM = "00";
    if ((row[i].MM *1) < 1 || (row[i].MM *1) > 24)
    {
      console.log("send: ERROR MM["+row[i].MM+"]");
      return;
    }
    if (row[i].MM < 10)
          sMM = "0"+(row[i].MM).toString();
    else  sMM = ((row[i].MM * 1)).toString();
    let sDDHH = "0101";
    let recId = sYY + sMM + sDDHH;
    console.log("send["+i+"] => ["+recId+"]");
    
    const jsonString = {"recid": recId, "edt1": 1 * row[i].values[0], "edt2": 1 * row[i].values[1],
                         "ert1": 1 * row[i].values[2],  "ert2": 1 * row[i].values[3], "gdt":  1 * row[i].values[4] };
	console.log ("JsonString: "+JSON.stringify(jsonString));
    const other_params = {
        headers : { "content-type" : "application/json; charset=UTF-8"},
        body : JSON.stringify(jsonString),
        method : "POST",
        mode : "cors"
    };
    fetch(APIGW+"v2/hist/months", other_params)
      .then(function(response) {
      }, function(error) {
        console.log("Error["+error.message+"]"); //=> String
      });
  } // sendPostReading()
  /*
  ****************************** UTILS *******************************************
  */

  function hideAllCharts(){//--- hide canvas -------
    document.getElementById("dataChart" ).style.display = "none";
    document.getElementById("gasChart"  ).style.display = "none";
    document.getElementById("waterChart").style.display = "none";
    document.getElementById("solarChart").style.display = "none";
  }
    
  //============================================================================  
  function setEditType(eType) {
    if (eType == "ED") {
      console.log("Edit Energy Delivered!");
      monthType = eType;
      EditMonths()
      showMonthsV2(data, monthType);
    } else if (eType == "ER") {
      console.log("Edit Energy Returned!");
      monthType = eType;
      EditMonths()
      showMonthsV2(data, monthType);
    } else if (eType == "GD") {
      console.log("Edit Gas Delivered!");
      monthType = eType;
      EditMonths()
      showMonthsV2(data, monthType);
    } else {
      console.log("setEditType to ["+eType+"] is quit shitty!");
      monthType = "";
    }

  } // setEditType()

   
  //============================================================================  
  function setNewValue(data, i, dField, field) {
    document.getElementById(field).style.background = "lightgray";
    if (dField == "EEYY")       data.data[i].EEYY = document.getElementById(field).value;
    else if (dField == "MM")    data.data[i].MM   = document.getElementById(field).value;
    else if (dField == "edt1")  data.data[i].values[0] = document.getElementById(field).value;
    else if (dField == "edt2")  data.data[i].values[1] = document.getElementById(field).value;
    else if (dField == "ert1")  data.data[i].values[2] = document.getElementById(field).value;
    else if (dField == "ert2")  data.data[i].values[3] = document.getElementById(field).value;
    else if (dField == "gdt")   data.data[i].values[4]  = document.getElementById(field).value;
    
  } // setNewValue()

   
  //============================================================================  
  function setBackGround(field, newColor) {
    document.getElementById(field).style.background = newColor;
    
  } // setBackGround()

   
  //============================================================================  
  function getBackGround(field) {
    return document.getElementById(field).style.background;
    
  } // getBackGround()

  
  //============================================================================  
  function validateNumber(field) {
    console.log("validateNumber(): ["+field+"]");
    if (field == "EDT1" || field == "EDT2" || field == "ERT1" || field == "ERT2" || field == "GAS") {
      let pattern = /^\d{1,1}(\.\d{1,5})?$/;
      let max = 1.99999;
    } else {
      let pattern = /^\d{1,2}(\.\d{1,2})?$/;
      let max = 99.99;
    }
    let newVal = document.getElementById(field).value;
    newVal = newVal.replace( /[^0-9.]/g, '' );
    if (!pattern.test(newVal)) {
      document.getElementById(field).style.color = 'orange';
      console.log("wrong format");
    } else {
      document.getElementById(field).style.color = settingFontColor;
      console.log("valid number!");
    }
    if (newVal > max) {
      console.log("Number to big!");
      document.getElementById(field).style.color = 'orange';
      newVal = max;
    }
    document.getElementById(field).value = newVal * 1;
    
  } // validateNumber()

  
  //============================================================================  
  function formatDate(type, dateIn) 
  {
    let dateOut = "";
    if (type == "Hours")
    {
      //date = "20"+dateIn.substring(0,2)+"-"+dateIn.substring(2,4)+"-"+dateIn.substring(4,6)+" ["+dateIn.substring(6,8)+"]";
      dateOut = "("+dateIn.substring(4,6)+") ["+dateIn.substring(6,8)+":00 - "+dateIn.substring(6,8)+":59]";
    }
    else if (type == "Days")
      dateOut = recidToWeekday(dateIn)+" "+dateIn.substring(4,6)+"-"+dateIn.substring(2,4)+"-20"+dateIn.substring(0,2);
    else if (type == "Months")
      dateOut = "20"+dateIn.substring(0,2)+"-["+dateIn.substring(2,4)+"]-"+dateIn.substring(4,6)+":"+dateIn.substring(6,8);
    else
      dateOut = "20"+dateIn.substring(0,2)+"-"+dateIn.substring(2,4)+"-"+dateIn.substring(4,6)+":"+dateIn.substring(6,8);
    return dateOut;
  }

  
  //============================================================================  
  function recidToEpoch(dateIn) 
  {
    let YY = "20"+dateIn.substring(0,2);
    console.log("["+YY+"]["+(dateIn.substring(2,4)-1)+"]["+dateIn.substring(4,6)+"]");
    //-------------------YY-------------------(MM-1)----------------------DD---------------------HH--MM--SS
    let epoch = Date.UTC(YY, (dateIn.substring(2,4)-1), dateIn.substring(4,6), dateIn.substring(6,8), 1, 1);
    //console.log("epoch is ["+epoch+"]");

    return epoch;
    
  } // recidToEpoch()
  
  
  //============================================================================  
  function recidToWeekday(dateIn)
  {
    let YY = "20"+dateIn.substring(0,2);
    //-------------------YY-------------------(MM-1)----------------------DD---------------------HH--MM--SS
    let dt = new Date(Date.UTC(YY, (dateIn.substring(2,4)-1), dateIn.substring(4,6), 1, 1, 1));

    return dt.toLocaleDateString(locale, {weekday: 'long'});
    
  } // epochToWeekday()
  
    
  //============================================================================  
  function round(value, precision) 
  {
    let multiplier = Math.pow(10, precision || 0);
    return Math.round(value * multiplier) / multiplier;
  }

//================ NAV.json

function menu() {
  let x = document.getElementById("myTopnav");
  if (x.className === "main-navigation") {
    x.className += " responsive";
    document.body.classList.add("menu-open");
  } else {
    x.className = "main-navigation";
    document.body.classList.remove("menu-open");
  }
//change menu icon
    let menu = document.getElementById("menuid");
	menu.classList.toggle("mdi-close");
	menu.classList.toggle("mdi-menu");
}
   
//============================================================================         
// attach an onclick handler for all menuitems
function handle_menu_click()
{
  document.addEventListener("click", handleTabLinkClick);
}

//====== I18N.JS ====

let translations = {};
const FALLBACK_TRANSLATIONS = {
  nl: {
    "sysinfo-hardware-revision": "Hardwarerevisie",
    "sysinfo-fixed-interfaces": "Vaste aansluitingen",
    "sysinfo-slot": "Slot",
    "sysinfo-slot-empty": "Leeg",
    "sysinfo-slot-unknown": "Onbekend",
    "accu-status-idle": "Inactief",
    "accu-status-charging": "Laden",
    "accu-status-discharging": "Ontladen",
    "net-action-on": "Schakelactie",
    "net-action-off": "Terugschakelactie",
    "net-direction": "Reageer op",
    "net-direction-return": "Teruglevering",
    "net-direction-deliver": "Afname",
    "net-value-on": "Vanaf",
    "net-value-off": "Onder",
    "net-intro-2": "Shelly/IO wordt",
    "net-off-state": "Shelly/IO wordt",
    "net-threshold-error": "De terugschakeldrempel moet lager zijn dan de schakeldrempel.",
    "net-unit-watt": "Watt",
    "net-unit-seconds": "seconden",
    "net-on-delay": "Vertraging",
    "net-off-delay": "Vertraging",
    "lbl-history-order-new-to-old-short": "nieuw→oud",
    "lbl-history-order-old-to-new-short": "oud→nieuw",
    "tip-history-graph-new-to-old": "X-as: nieuw naar oud. Klik voor oud naar nieuw.",
    "tip-history-graph-old-to-new": "X-as: oud naar nieuw. Klik voor nieuw naar oud."
  },
  en: {
    "sysinfo-hardware-revision": "Hardware revision",
    "sysinfo-fixed-interfaces": "Built-in interfaces",
    "sysinfo-slot": "Slot",
    "sysinfo-slot-empty": "Empty",
    "sysinfo-slot-unknown": "Unknown",
    "accu-status-idle": "Idle",
    "accu-status-charging": "Charging",
    "accu-status-discharging": "Discharging",
    "net-action-on": "Switch action",
    "net-action-off": "Switch-back action",
    "net-direction": "Respond to",
    "net-direction-return": "Export",
    "net-direction-deliver": "Import",
    "net-value-on": "From",
    "net-value-off": "Below",
    "net-intro-2": "Shelly/IO becomes",
    "net-off-state": "Shelly/IO becomes",
    "net-threshold-error": "The switch-back threshold must be lower than the switch threshold.",
    "net-unit-watt": "Watt",
    "net-unit-seconds": "seconds",
    "net-on-delay": "Delay",
    "net-off-delay": "Delay",
    "lbl-history-order-new-to-old-short": "new→old",
    "lbl-history-order-old-to-new-short": "old→new",
    "tip-history-graph-new-to-old": "X-axis: newest to oldest. Click for oldest to newest.",
    "tip-history-graph-old-to-new": "X-axis: oldest to newest. Click for newest to oldest."
  },
  de: {
    "sysinfo-hardware-revision": "Hardware-Revision",
    "sysinfo-fixed-interfaces": "Integrierte Schnittstellen",
    "sysinfo-slot": "Steckplatz",
    "sysinfo-slot-empty": "Leer",
    "sysinfo-slot-unknown": "Unbekannt",
    "accu-status-idle": "Inaktiv",
    "accu-status-charging": "Laden",
    "accu-status-discharging": "Entladen",
    "net-action-on": "Schaltaktion",
    "net-action-off": "Zurückschaltaktion",
    "net-direction": "Reagieren auf",
    "net-direction-return": "Einspeisung",
    "net-direction-deliver": "Bezug",
    "net-value-on": "Ab",
    "net-value-off": "Unter",
    "net-intro-2": "Shelly/IO wird",
    "net-off-state": "Shelly/IO wird",
    "net-threshold-error": "Die Zurückschaltschwelle muss niedriger als die Schaltschwelle sein.",
    "net-unit-watt": "Watt",
    "net-unit-seconds": "Sekunden",
    "net-on-delay": "Verzögerung",
    "net-off-delay": "Verzögerung",
    "lbl-history-order-new-to-old-short": "neu→alt",
    "lbl-history-order-old-to-new-short": "alt→neu",
    "tip-history-graph-new-to-old": "X-Achse: neu nach alt. Klicken fur alt nach neu.",
    "tip-history-graph-old-to-new": "X-Achse: alt nach neu. Klicken fur neu nach alt."
  },
  se: {
    "sysinfo-hardware-revision": "Hårdvarurevision",
    "sysinfo-fixed-interfaces": "Inbyggda gränssnitt",
    "sysinfo-slot": "Kortplats",
    "sysinfo-slot-empty": "Tom",
    "sysinfo-slot-unknown": "Okänd",
    "accu-status-idle": "Inaktiv",
    "accu-status-charging": "Laddar",
    "accu-status-discharging": "Urladdning",
    "net-action-on": "Växlingsåtgärd",
    "net-action-off": "Återgångsåtgärd",
    "net-direction": "Reagera på",
    "net-direction-return": "Export",
    "net-direction-deliver": "Import",
    "net-value-on": "Från",
    "net-value-off": "Under",
    "net-intro-2": "Shelly/IO blir",
    "net-off-state": "Shelly/IO blir",
    "net-threshold-error": "Återgångsgränsen måste vara lägre än växlingsgränsen.",
    "net-unit-watt": "Watt",
    "net-unit-seconds": "sekunder",
    "net-on-delay": "Fördröjning",
    "net-off-delay": "Fördröjning",
    "lbl-history-order-new-to-old-short": "ny→gammal",
    "lbl-history-order-old-to-new-short": "gammal→ny",
    "tip-history-graph-new-to-old": "X-axel: nyast till aldst. Klicka for aldst till nyast.",
    "tip-history-graph-old-to-new": "X-axel: aldst till nyast. Klicka for nyast till aldst."
  },
  fr: {
    "sysinfo-hardware-revision": "Révision matérielle",
    "sysinfo-fixed-interfaces": "Interfaces intégrées",
    "sysinfo-slot": "Emplacement",
    "sysinfo-slot-empty": "Vide",
    "sysinfo-slot-unknown": "Inconnu",
    "accu-status-idle": "Inactif",
    "accu-status-charging": "En charge",
    "accu-status-discharging": "En décharge",
    "net-action-on": "Action de commutation",
    "net-action-off": "Action de retour",
    "net-direction": "Réagir à",
    "net-direction-return": "Injection",
    "net-direction-deliver": "Consommation",
    "net-value-on": "À partir de",
    "net-value-off": "En dessous de",
    "net-intro-2": "Shelly/IO devient",
    "net-off-state": "Shelly/IO devient",
    "net-threshold-error": "Le seuil de retour doit être inférieur au seuil de commutation.",
    "net-unit-watt": "Watt",
    "net-unit-seconds": "secondes",
    "net-on-delay": "Délai",
    "net-off-delay": "Délai",
    "lbl-history-order-new-to-old-short": "récent→ancien",
    "lbl-history-order-old-to-new-short": "ancien→récent",
    "tip-history-graph-new-to-old": "Axe X : du plus récent au plus ancien. Cliquez pour inverser l'ordre.",
    "tip-history-graph-old-to-new": "Axe X : du plus ancien au plus récent. Cliquez pour inverser l'ordre."
  }
};
// Resolve while this script executes: translations follow DSMRindex[.min].js,
// both on the versioned CDN and when loading the script from localhost.
const URL_I18N = new URL("lang", document.currentScript.src).href;
const I18N_ASSET_QUERY = new URL(document.currentScript.src).search;

function t(key) {
  return translations[key] || FALLBACK_TRANSLATIONS[locale]?.[key] || FALLBACK_TRANSLATIONS.en[key] || key;
}

function td(key) {
  return t("dict_" + key);
}

function applyTranslations() {
  document.querySelectorAll('[data-i18n-key]').forEach(el => {
    const key = el.getAttribute('data-i18n-key');
    const translation = t(key);
    if (translation !== key) el.innerHTML = translation;
  });
  document.querySelectorAll('[data-i18n-value]').forEach(el => {
    const key = el.getAttribute('data-i18n-value');
    const translation = t(key);
    if (translation !== key) el.value = translation;
  });
  updateBrowserSettingsControls();
  updateDashboardControls();
  NetSwitchUpdateBar();
}

function changeLanguage(lang) {
  locale = lang;
  localStorage.setItem('locale', lang);
  loadTranslations(lang);
  document.location.href="/";
}

function loadTranslations(lang) {
  const languages = lang === 'en' ? ['en'] : ['en', lang];
  Promise.all(languages.map(language => {
    const url = URL_I18N + `/${language}.json` + I18N_ASSET_QUERY;
    console.log(url);
    return fetch(url).then(response => {
      if (!response.ok) throw new Error(`Could not load ${language} translations`);
      return response.json();
    });
  }))
    .then(jsons => {
      translations = Object.assign({}, ...jsons);
      applyTranslations();
    })
    .catch(err => console.error("Error fetching lang file:", err));
}
