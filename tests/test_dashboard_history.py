"""Exercise the dashboard memory cache with the production ring-history functions."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class DashboardHistoryTest(unittest.TestCase):
    def test_first_use_baseline_and_day_rollover(self):
        rng = (ROOT / 'RNG.ino').read_text()
        source = r'''
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <ctime>
constexpr int RNG_DAYS_VALUE_COUNT = 7;
struct RingRecord { char date[9]; float values[7]; };
RingRecord DashDayHistory[4] = {};
bool DashDayHistoryReady = false, EnableHistory = true;
struct { bool FirstUse = true; } P1Status;
time_t newT = 1796248800; // 2026-12-02 22:00 UTC
uint32_t solarWh = 1500;
uint32_t totalSolarDailyWhForTimestamp(const char*) { return solarWh; }
size_t strlcpy(char* dst, const char* src, size_t n) {
  snprintf(dst, n, "%s", src); return strlen(src);
}
void epochToTimestamp(time_t t, char* timestamp, int8_t size) {
  strftime(timestamp, size, "%y%m%d%H%M%S", gmtime(&t));
}
'''
        for signature in ('static void clearRingRecord(', 'static bool isEmptyRingRecord(',
                          'static void copyRingRecord(', 'static void fillRingRecordFromSnapshot(',
                          'void updateDashDayHistoryFromSnapshot('):
            start = rng.index(signature)
            source += rng[start:rng.index('\n}', start) + 2] + '\n'
        source += r'''
int main() {
  float values[7] = {14139.288f, 14695.959f, 3848.057f, 8866.560f, 9555.428f, 0, 1.5f};
  updateDashDayHistoryFromSnapshot("26120222", "26120222", values);
  assert(DashDayHistoryReady);
  assert(strcmp(DashDayHistory[0].date, "26120222") == 0);
  assert(strcmp(DashDayHistory[1].date, "26120122") == 0);
  for (int i = 0; i < 6; ++i) assert(DashDayHistory[1].values[i] == values[i]);
  assert(DashDayHistory[1].values[6] == 0);
  assert(DashDayHistory[0].values[6] == 1.5f);
  // Queued first-use writes may still be pending: do not move the baseline.
  values[0] += 1;
  updateDashDayHistoryFromSnapshot("26120222", "26120222", values);
  assert(DashDayHistory[0].values[0] - DashDayHistory[1].values[0] == 1);
  P1Status.FirstUse = false;
  updateDashDayHistoryFromSnapshot("26120223", "26120300", values);
  assert(strcmp(DashDayHistory[0].date, "26120300") == 0);
  assert(strcmp(DashDayHistory[1].date, "26120223") == 0);
  assert(strcmp(DashDayHistory[2].date, "26120122") == 0);
  // Loading existing history must preserve yesterday, even in FirstUse mode.
  P1Status.FirstUse = true;
  values[0] += 2;
  updateDashDayHistoryFromSnapshot("26120300", "26120301", values);
  assert(DashDayHistory[0].values[0] - DashDayHistory[1].values[0] == 2);
  EnableHistory = false;
  values[0] += 2;
  updateDashDayHistoryFromSnapshot("26120301", "26120302", values);
  assert(DashDayHistory[0].values[0] - DashDayHistory[1].values[0] == 2);
  // Missing hybrid PV yield stays unavailable in the synthetic previous day.
  EnableHistory = true;
  for (auto& record : DashDayHistory) clearRingRecord(record);
  values[6] = -1; solarWh = UINT32_MAX;
  updateDashDayHistoryFromSnapshot("26120222", "26120222", values);
  assert(DashDayHistory[1].values[6] == -1);
  assert(DashDayHistory[0].values[6] == -1);
}
'''
        with tempfile.TemporaryDirectory() as directory:
            cpp = Path(directory) / 'dashboard.cpp'
            binary = Path(directory) / 'dashboard'
            cpp.write_text(source)
            subprocess.run(['c++', '-std=c++17', str(cpp), '-o', str(binary)], check=True)
            subprocess.run([str(binary)], check=True)


if __name__ == '__main__':
    unittest.main()
