"""Exercise production PV handlers, the monitor estimate, and the hybrid AC API."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def function(source, signature):
    start = source.index(signature)
    return source[start:source.index('\n}', start) + 2] + '\n'


class HybridSolarTest(unittest.TestCase):
    def test_unavailable_history_does_not_resurrect_a_saved_yield(self):
        rng = (ROOT / 'RNG.ino').read_text()
        code = r'''
#include <cstdint>
#include <cstring>
#include <cmath>
#include <cassert>
#include <ctime>
constexpr int RNG_DAYS_VALUE_COUNT = 7;
struct RingRecord { char date[9] = {}; float values[7] = {}; };
bool EnableHistory = true, DashDayHistoryReady = false;
struct { bool FirstUse = false; } P1Status;
time_t newT = 0;
void epochToTimestamp(time_t, char*, int8_t) { assert(false); }
RingRecord DashDayHistory[4];
uint32_t dailyWh = UINT32_MAX;
uint32_t totalSolarDailyWhForTimestamp(const char*) { return dailyWh; }
uint32_t totalSolarDailyWh() { return dailyWh; }
size_t strlcpy(char* dest, const char* src, size_t size) {
  const size_t n = strlen(src); if (size) { strncpy(dest,src,size-1); dest[size-1]=0; } return n;
}
'''
        for signature in ('static bool isEmptyRingRecord(', 'static void copyRingRecord(',
                          'static void fillRingRecordFromSnapshot(',
                          'void updateDashDayHistoryFromSnapshot(', 'static float currentSolarDailyKwh() {'):
            code += function(rng, signature)
        code += r'''
int main() {
 float snapshot[7] = {1,2,3,4,5,6,-1};
 strcpy(DashDayHistory[0].date,"26112512");
 DashDayHistory[0].values[6] = 10980;
 updateDashDayHistoryFromSnapshot("261125120000W","261125130000W",snapshot);
 assert(DashDayHistory[0].values[6] == -1);
 assert(currentSolarDailyKwh() == -1);
 updateDashDayHistoryFromSnapshot("261125230000W","261126000000W",snapshot);
 assert(DashDayHistory[0].values[6] == -1 && DashDayHistory[1].values[6] == -1);
 dailyWh = 500;
 updateDashDayHistoryFromSnapshot("261126000000W","261126010000W",snapshot);
 assert(DashDayHistory[0].values[6] == 0.5f);
 dailyWh = 400;
 updateDashDayHistoryFromSnapshot("261126010000W","261126020000W",snapshot);
 assert(DashDayHistory[0].values[6] == 0.5f); // Preserve ordinary PV behavior.
}
'''
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / 'test.cpp').write_text(code)
            subprocess.run(['c++', '-std=c++17', str(path / 'test.cpp'), '-o',
                            str(path / 'test')], check=True)
            subprocess.run([str(path / 'test')], check=True)

    def test_independent_signed_measurements_and_unavailable_yield(self):
        solar = (ROOT / 'Solar.ino').read_text()
        code = r'''
#include <ArduinoJson.h>
#include <string>
#include <algorithm>
#include <cassert>
#include <ctime>
#include "ConnectorModel.h"
#include "espnow.h"
using std::max;
using std::min;
class String : public std::string {
 public:
  using std::string::string;
  int indexOf(const char* s) const { auto p = find(s); return p == npos ? -1 : int(p); }
  size_t write(uint8_t c) { push_back(c); return 1; }
  size_t write(const uint8_t* s, size_t n) { append((const char*)s,n); return n; }
};
struct ApiResponse { int status; const char* contentType; String body; };
constexpr uint32_t SECS_PER_DAY = 86400;
uint32_t clockMs = 100, writes = 0;
int localDay = 25;
uint32_t millis() { return clockMs; }
int year(time_t = 0) { return 2026; }
int month(time_t = 0) { return 11; }
int day(time_t = 0) { return localDay; }
time_t now() { return 1795600000; }
time_t epoch(const char*, size_t, bool) { return now(); }
void apiWsMarkLiveDirty() {}
using portMUX_TYPE = int;
constexpr int portMUX_INITIALIZER_UNLOCKED = 0;
void portENTER_CRITICAL(portMUX_TYPE*) {}
void portEXIT_CRITICAL(portMUX_TYPE*) {}
struct Preferences {
 static inline std::string savedEstimate;
 bool begin(const char*, bool) { return true; }
 size_t getBytesLength(const char* key) { return strcmp(key, "estimate-v1") ? 0 : savedEstimate.size(); }
 size_t getBytes(const char* key, void* dest, size_t size) {
   if (getBytesLength(key) != size) return 0;
   memcpy(dest, savedEstimate.data(), size);
   return size;
 }
 size_t putBytes(const char* key, const void* value, size_t size) {
   if (!strcmp(key, "estimate-v1")) savedEstimate.assign(static_cast<const char*>(value), size);
   ++writes;
   return size;
 }
 void end() {}
};
PvConnectorConfig pvModbusConfig;
BatteryConnectorConfig victronModbusConfig;
uint32_t totalSolarDailyWh();
'''
        code += (ROOT / 'SolarEstimate.ino').read_text()
        code += solar[:solar.index('static uint16_t LastSolarFetchDurationMs')]
        for signature in ('uint32_t totalSolarDailyWh(', 'uint32_t totalSolarDailyWhForTimestamp(',
                          'uint32_t totalSolarInstalledWp(', 'static void fillSolarReadings(',
                          'ApiResponse solarApiResponse(',
                          'bool fillDashSolarJson('):
            code += function(solar, signature)
        code += r'''
ActualData_t ActualData, receivedActuals;
bool espNowReadyForPeerData() { return true; }
bool bNRGMenabled = true, en_connected = true;
time_t actT = now();
struct MeterValue { uint32_t int_val() const { return 100; } };
struct {
 MeterValue power_delivered, power_returned;
 MeterValue energy_delivered_tariff1, energy_delivered_tariff2;
 MeterValue energy_returned_tariff1, energy_returned_tariff2;
} DSMRdata;
struct { uint32_t t1, t2, t1r, t2r, gas, water; } dataYesterday{};
bool mbusGas = false, WtrMtr = false;
uint32_t gasDelivered = 0, waterDelivered = 0;
uint32_t outputPowerInt(uint32_t value) { return value; }
uint32_t outputEnergyUint32(uint32_t value) { return value; }
using esp_err_t = int;
constexpr esp_err_t ESP_OK = 0;
void Debugf(const char*, ...) {}
esp_err_t esp_now_send(const uint8_t*, const uint8_t* bytes, size_t size) {
 assert(size == sizeof(receivedActuals));
 memcpy(&receivedActuals, bytes, size);
 assert(receivedActuals.type == NRGACTUALS);
 return ESP_OK;
}

enum { NW_ETH, NW_WIFI };
int netw_state = NW_WIFI;
struct ReplayClient {
 double power = -1246.7, energy = 50167200;
 uint8_t updated = 0;
 int accepted = 0, rejected = 0;
 bool poll(bool, double* out, uint8_t* mask) {
   *mask = updated; out[0] = power; out[1] = energy;
   updated = 0; return *mask != 0;
 }
 void sampleAccepted() { ++accepted; }
 void sampleRejected(uint8_t) { ++rejected; }
} pvModbusClient;
'''
        code += function((ROOT / 'espnow.ino').read_text(), 'void P2PSendActualData(')
        code += function((ROOT / '_mbus.ino').read_text(), 'void handleModbusPv(')
        code += r'''
int main() {
 uint32_t panelW = UINT32_MAX, panelWh = UINT32_MAX;
 auto readPanelPacket = [&]() {
   P2PSendActualData();
   panelW = receivedActuals.Psolar;
   panelWh = receivedActuals.Esolar;
 };
 pvModbusConfig.enabled = true;
 strcpy(pvModbusConfig.ip, "192.168.2.186");
 pvModbusConfig.wp = 7950;
 victronModbusConfig.enabled = true;
 strcpy(victronModbusConfig.ip, pvModbusConfig.ip);
 victronModbusConfig.port = 1502; victronModbusConfig.id = 1;
 victronModbusConfig.power = {57716, CONNECTOR_F32, 1, true};
 assert(modbusPvHybrid()); // Upgrade detects the customer's existing mapping.
 victronModbusConfig.enabled = false;
 assert(!modbusPvHybrid()); // Saved settings on a disabled battery do not imply hybrid PV.
 pvModbusConfig.hybrid = true;
 assert(modbusPvHybrid()); // Explicit hybrid mode remains available without battery polling.
 pvModbusConfig.hybrid = false;
 victronModbusConfig.enabled = true;
 assert(totalSolarDailyWh() == UINT32_MAX);
 pvModbusClient.updated = 1; handleModbusPv();
 assert(modbusPvAvailable() && modbusPvActualW() == -1246);
 readPanelPacket();
 assert(panelW == UINT32_MAX && panelWh == UINT32_MAX);
 assert(pvModbusClient.accepted == 1 && pvModbusClient.rejected == 0);
 pvModbusClient.updated = 2; handleModbusPv();
 assert(writes == 0 && !solarDailyAvailable());
 JsonDocument api, dash;
 auto compareEstimatedOutputs = [&]() {
   readPanelPacket();
   api.clear();
   dash.clear();
   assert(!deserializeJson(api, solarApiResponse().body));
   assert(fillDashSolarJson(dash));
   for (JsonObjectConst solar : {api.as<JsonObjectConst>(), dash["solar"].as<JsonObjectConst>()}) {
     assert(solar["active"] == true && solar["hybrid"] == true && solar["estimated"] == true);
     assert(solar["daily_available"] == (panelWh != UINT32_MAX));
     if (panelW == UINT32_MAX) assert(solar["total"]["actual"].isNull());
     else assert(solar["total"]["actual"] == panelW);
     if (panelWh == UINT32_MAX) assert(solar["total"]["daily"].isNull());
     else assert(solar["total"]["daily"] == panelWh);
   }
 };
 compareEstimatedOutputs();
 // Unsupported hybrid mappings retain the signed inverter-power fallback.
 pvModbusConfig.hybrid = true;
 victronModbusConfig.enabled = false;
 api.clear();
 dash.clear();
 assert(!deserializeJson(api, solarApiResponse().body));
 assert(api["active"] == true && api["hybrid"] == true);
 assert(api["estimated"] == false);
 assert(api["total"]["actual"] == -1246 && api["total"]["daily"].isNull());
 assert(api["daily_available"] == false);
 assert(fillDashSolarJson(dash));
 assert(dash["solar"]["total"]["actual"] == -1246);
 assert(dash["solar"]["total"]["daily"].isNull());
 pvModbusConfig.hybrid = false;
 victronModbusConfig.enabled = true;
 // Energy updates must never refresh stale power.
 clockMs += 21000;
 pvModbusClient.updated = 2; handleModbusPv();
 assert(!modbusPvAvailable());
 api.clear(); deserializeJson(api, solarApiResponse().body);
 assert(api["active"] == true && api["total"]["actual"].isNull());
 // Bad energy cannot suppress a good power update, or vice versa.
 pvModbusClient.power = -93; pvModbusClient.energy = -1;
 pvModbusClient.updated = 3; handleModbusPv();
 assert(modbusPvActualW() == -93 && pvModbusClient.rejected == 1);
 // Unrelated battery endpoints must not turn ordinary PV into hybrid mode.
 strcpy(victronModbusConfig.ip, "192.168.2.187");
 assert(!modbusPvHybrid());
 pvModbusConfig.hybrid = true;
 assert(modbusPvHybrid());
 pvModbusConfig.hybrid = false;
 // A disabled SolarEdge battery at the same endpoint must allow PV daily yield.
 strcpy(victronModbusConfig.ip, pvModbusConfig.ip);
 victronModbusConfig.enabled = false;
 assert(!modbusPvHybrid());
 invalidateModbusPv();
 pvModbusClient.power = NAN; pvModbusClient.energy = 100000;
 pvModbusClient.updated = 3; handleModbusPv();
 assert(!modbusPvAvailable() && solarDailyAvailable() && writes == 1);
 pvModbusClient.energy = 100500; pvModbusClient.updated = 2; handleModbusPv();
 assert(totalSolarDailyWh() == 500);
 api.clear(); deserializeJson(api, solarApiResponse().body);
 assert(api["hybrid"] == false && api["estimated"] == false && api["daily_available"] == true);
 assert(api["total"]["daily"] == 500);
 dash.clear(); assert(fillDashSolarJson(dash));
 assert(dash["solar"]["daily_available"] == true);
 assert(dash["solar"]["total"]["daily"] == 500);
 pvModbusClient.power = 1234; pvModbusClient.updated = 1; handleModbusPv();
 readPanelPacket();
 assert(panelW == 1234 && panelWh == 500);
 clockMs += 21000;
 api.clear(); deserializeJson(api, solarApiResponse().body);
 assert(api["total"]["daily"] == 500 && api["total"]["actual"].isNull());
 // Hybrid totals must not accidentally become a partial sum of other PV sources.
 pvModbusConfig.hybrid = true; Omniksol.Available = true; Omniksol.Daily = 2000;
 assert(totalSolarDailyWh() == UINT32_MAX);
 assert(totalSolarDailyWhForTimestamp("261125120000W") == UINT32_MAX);
 readPanelPacket();
 assert(panelW == UINT32_MAX && panelWh == UINT32_MAX);
 pvModbusConfig.enabled = false;
 assert(totalSolarDailyWh() == 2000);

 // Exercise the data used by the monitor, with the simulator's night discharge
 // and a second case where measurement noise leaves a 15 W positive remainder.
 pvModbusConfig.enabled = true;
 victronModbusConfig.enabled = true;
 victronModbusConfig.idle = 7;
 victronModbusConfig.charging = 3;
 victronModbusConfig.discharging = 4;
 Omniksol.Available = false; Omniksol.Daily = 0;
 ++localDay;
 invalidateModbusPv();
 auto replay = [](int acW, int batteryW, uint16_t state) {
   clockMs += 5000;
   sampleHybridBatteryPower(batteryW, state);
   pvModbusClient.power = acW;
   pvModbusClient.updated = 1;
   handleModbusPv();
 };
 for (int i = 0; i < 4320; ++i) {
   replay(i % 2 ? 1200 : 1215, -1200, 4);
   pvModbusClient.energy += 2; // The inverter's AC lifetime counter rises.
   pvModbusClient.updated = 2; handleModbusPv();
   readPanelPacket();
   assert(panelW == 0 && panelWh == 0);
 }
 compareEstimatedOutputs();
 // A polarity reversal in the raw battery register still follows SolarEdge status.
 replay(1200, 1250, 4);
 readPanelPacket();
 assert(panelW == 0 && panelWh == 0);
 replay(-1000, 1000, 3); // Grid charging after dark.
 readPanelPacket();
 assert(panelW == 0 && panelWh == 0);
 assert(totalSolarDailyWh() == UINT32_MAX); // Hybrid history still uses the measured-yield path.

 ++localDay;
 replay(1500, 1000, 3);
 compareEstimatedOutputs();
 assert(panelW == 2500 && panelWh == 0);
 for (int i = 0; i < 720; ++i) replay(1500, 1000, 3);
 compareEstimatedOutputs();
 assert(panelW == 2500 && panelWh == 2500);
 Omniksol.Available = true;
 Omniksol.Actual = 71;
 Omniksol.Daily = 42;
 compareEstimatedOutputs();
 assert(panelW == 2571 && panelWh == 2542);
 Omniksol.Available = false;
 Omniksol.Actual = Omniksol.Daily = 0;
 const uint64_t energyBeforeGap = hybridPvDay.twiceWattMilliseconds;
 clockMs += 30000;
 pvModbusClient.updated = 1; handleModbusPv(); // An AC update alone is insufficient.
 compareEstimatedOutputs();
 assert(panelW == UINT32_MAX && panelWh == UINT32_MAX);
 replay(1500, 1000, 3);
 assert(hybridPvDay.twiceWattMilliseconds == energyBeforeGap);
 compareEstimatedOutputs();
 assert(panelW == 2500 && panelWh == 2500);

 // Restore the latest checkpoint without filling the off-time or carrying it past midnight.
 hybridPvDay = {};
 clearHybridPvSamples();
 replay(1500, 1000, 3);
 readPanelPacket();
 assert(panelW == 2500 && panelWh == 2500);
 ++localDay;
 compareEstimatedOutputs();
 assert(panelW == UINT32_MAX && panelWh == UINT32_MAX);
 replay(1200, -1200, 4);
 compareEstimatedOutputs();
 assert(panelW == 0 && panelWh == 0);
}
'''
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / 'test.cpp').write_text(code)
            subprocess.run(['c++', '-std=c++17', '-I', str(ROOT), '-I',
                            str(ROOT.parent / 'libraries/ArduinoJson/src'),
                            str(path / 'test.cpp'), '-o', str(path / 'test')], check=True)
            subprocess.run([str(path / 'test')], check=True)


if __name__ == '__main__':
    unittest.main()
