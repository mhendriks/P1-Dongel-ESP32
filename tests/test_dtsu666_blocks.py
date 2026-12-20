import re
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class Dtsu666BlocksTest(unittest.TestCase):
    def test_growatt_reads_mixed_register_blocks(self):
        firmware = (ROOT / "_mbus.ino").read_text()

        def extract(pattern):
            return re.search(pattern, firmware, re.S).group()

        declarations = [
            extract(r"enum class MbSource : uint8_t \{.*?\n\};"),
            extract(r"enum class ModbusDataType : uint8_t \{[^\n]+"),
            extract(r"struct ActiveRecipe \{.*?\n\};"),
        ]
        functions = [
            extract(r"static inline uint32_t packF\(float f\) \{[^\n]+"),
            extract(r"static uint32_t encodeActiveRecipeValue\([^\n]+\) \{.*?\n\}"),
            extract(r"static const ActiveRecipe\* findActiveRecipe\([^\n]+\) \{.*?\n\}"),
            extract(r"static void addDtsu666Words\([^\n]+\) \{.*?\n\}"),
        ]
        source = """
#include <cassert>
#include <cmath>
#include <cstdint>
#include <vector>
using std::isnan;
""" + "\n".join(declarations) + """
#include "_mbus_mapping.h"
struct ModbusMessage {
  std::vector<uint16_t> words;
  void add(uint16_t word) { words.push_back(word); }
};
const ActiveRecipe* activeRecipes = kDtsu666Recipes;
const size_t activeRecipeCount = sizeof(kDtsu666Recipes) / sizeof(kDtsu666Recipes[0]);
const bool activeRecipeZeroFill = false;
const uint32_t MBUS_VAL_UNAVAILABLE = 0xFFFFFFFF;
bool readMbSourceUInt32(MbSource, int16_t, uint32_t, uint32_t&) { return false; }
float readScaledMbSourceValue(MbSource source, int16_t scale, bool reversePolarity) {
  switch (source) {
    case MbSource::energy_delivered_total_kwh: return 1234.125f * scale;
    case MbSource::energy_returned_total_kwh: return 24.5f * scale;
    case MbSource::line_voltage_l12_v: return 401.25f * scale;
    case MbSource::net_power_total_kw: return (reversePolarity ? -1.25f : 1.25f) * scale;
    case MbSource::apparent_power_total_va: return 1250.0f * scale;
    default: return NAN;
  }
}
""" + "\n".join(functions) + """
std::vector<uint16_t> read(uint16_t address, uint16_t count, bool reverse = false) {
  ModbusMessage response;
  addDtsu666Words(response, address, count, reverse);
  assert(response.words.size() == count);
  return response.words;
}
uint32_t pair(const std::vector<uint16_t>& words, size_t offset) {
  return (uint32_t(words[offset]) << 16) | words[offset + 1];
}
int main() {
  const auto config = read(0x0000, 44);
  assert(config[6] == 1 && config[7] == 10 && config[11] == 0x00A7);
  assert(config[5] == 0 && config[43] == 0);

  const auto energy = read(0x101E, 20, true);
  assert(pair(energy, 0) == packF(24.5f) && pair(energy, 8) == packF(24.5f));
  assert(pair(energy, 10) == packF(1234.125f) && pair(energy, 18) == packF(1234.125f));
  assert(pair(energy, 2) == 0 && pair(energy, 12) == 0);

  const auto voltage = read(0x2000, 18);
  assert(pair(voltage, 0) == packF(4012.5f));
  assert(pair(voltage, 2) == 0 && pair(voltage, 16) == 0);

  const auto power = read(0x2012, 24, true);
  assert(pair(power, 0) == packF(-12500.0f));
  assert(pair(power, 8) == 0 && pair(power, 16) == packF(12500.0f));
  assert(pair(power, 22) == 0);

  const auto factor = read(0x202A, 28);
  assert(pair(factor, 0) == packF(1000.0f));
  assert(pair(factor, 8) == 0 && pair(factor, 26) == packF(5000.0f));

  const auto total = read(0x101E, 2);
  assert(total[1] != 0);
  assert(read(0x101E, 1)[0] == total[0]);
  assert(read(0x101F, 1)[0] == total[1]);
}
"""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dtsu666.cpp"
            binary = Path(directory) / "dtsu666"
            path.write_text(source)
            subprocess.run(
                ["c++", "-std=c++17", "-I", str(ROOT), str(path), "-o", str(binary)],
                check=True,
            )
            subprocess.run([str(binary)], check=True)


if __name__ == "__main__":
    unittest.main()
