"""Exercise production PV handlers, API and baseline with hybrid AC readings."""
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
using std::max;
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
uint32_t millis() { return clockMs; }
int year() { return 2026; }
int month() { return 11; }
int day() { return 25; }
time_t now() { return 1795600000; }
time_t epoch(const char*, size_t, bool) { return now(); }
void apiWsMarkLiveDirty() {}
struct Preferences {
 bool begin(const char*, bool) { return true; }
 size_t getBytesLength(const char*) { return 0; }
 void getBytes(const char*, void*, size_t) {}
 void putBytes(const char*, const void*, size_t) { ++writes; }
 void end() {}
};
PvConnectorConfig pvModbusConfig;
BatteryConnectorConfig victronModbusConfig;
'''
        code += solar[:solar.index('static uint16_t LastSolarFetchDurationMs')]
        for signature in ('uint32_t totalSolarDailyWh(', 'uint32_t totalSolarDailyWhForTimestamp(',
                          'uint32_t totalSolarInstalledWp(', 'ApiResponse solarApiResponse(',
                          'bool fillDashSolarJson('):
            code += function(solar, signature)
        code += r'''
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
        code += function((ROOT / '_mbus.ino').read_text(), 'void handleModbusPv(')
        code += r'''
int main() {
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
 assert(solarPanelActualW() == UINT32_MAX);
 assert(pvModbusClient.accepted == 1 && pvModbusClient.rejected == 0);
 pvModbusClient.updated = 2; handleModbusPv();
 assert(writes == 0 && !solarDailyAvailable());
 JsonDocument api, dash;
 assert(!deserializeJson(api, solarApiResponse().body));
 assert(api["active"] == true && api["hybrid"] == true);
 assert(api["total"]["actual"] == -1246 && api["total"]["daily"].isNull());
 assert(api["daily_available"] == false);
 assert(fillDashSolarJson(dash));
 assert(dash["solar"]["total"]["actual"] == -1246);
 assert(dash["solar"]["total"]["daily"].isNull());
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
 assert(api["hybrid"] == false && api["daily_available"] == true);
 assert(api["total"]["daily"] == 500);
 dash.clear(); assert(fillDashSolarJson(dash));
 assert(dash["solar"]["daily_available"] == true);
 assert(dash["solar"]["total"]["daily"] == 500);
 pvModbusClient.power = 1234; pvModbusClient.updated = 1; handleModbusPv();
 assert(solarPanelActualW() == 1234);
 clockMs += 21000;
 api.clear(); deserializeJson(api, solarApiResponse().body);
 assert(api["total"]["daily"] == 500 && api["total"]["actual"].isNull());
 // Hybrid totals must not accidentally become a partial sum of other PV sources.
 pvModbusConfig.hybrid = true; Omniksol.Available = true; Omniksol.Daily = 2000;
 assert(totalSolarDailyWh() == UINT32_MAX);
 assert(totalSolarDailyWhForTimestamp("261125120000W") == UINT32_MAX);
 assert(solarPanelActualW() == UINT32_MAX);
 pvModbusConfig.enabled = false;
 assert(totalSolarDailyWh() == 2000);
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
