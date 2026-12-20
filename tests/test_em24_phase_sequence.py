"""Compile the firmware EM24 register reader and check both phase profiles."""
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Em24PhaseSequenceTest(unittest.TestCase):
    def test_registers(self):
        firmware = (ROOT / '_mbus.ino').read_text()
        sources = re.search(r'enum class MbSource : uint8_t \{.*?\n\};', firmware, re.S).group()
        constants = '\n'.join(re.findall(r'static constexpr int kModbusMappingEm24Tcp\w* = \d+;', firmware))
        reader = firmware.split('static bool em24IsThreePhase() {')[1].split('static bool em24DataAvailable()')[0]
        reader = 'static bool em24IsThreePhase() {' + reader
        scaler = firmware.split('static float readScaledMbSourceValue(MbSource source, int16_t scale, bool reversePolarity) {')[1]
        scaler = scaler.split('  if (settingCTFactor', 1)[0]
        presence = ('voltage_l2', 'voltage_l3', 'current_l2', 'current_l3',
                    'power_delivered_l2', 'power_delivered_l3',
                    'power_returned_l2', 'power_returned_l3')
        source = '''#include <cstdint>
#include <cstdio>
#include <cmath>
#include <cassert>
using std::isnan;
''' + sources + '\n' + constants + '\nstruct {\n' + ''.join(
            f'bool {field}_present = false;\n' for field in presence
        ) + '''} DSMRdata;
int settingPhases = 3;
int SelMap = 16;
uint64_t _getChipId() { return 0x123456789ABCULL; }
float readScaledMbSourceValue(MbSource source, int16_t scale, bool reversePolarity) {
''' + scaler + '''
  // Distinct readings expose accidental phase swaps as well as scaling changes.
  return (static_cast<int>(source) + 1) * 0.125f * scale;
}
''' + reader + '''
int main() {
  for (int phases : {0, 1, 3}) {
    settingPhases = phases;
    for (bool detected : {false, true}) {
      DSMRdata.voltage_l2_present = detected;
      for (uint32_t address = 0; address <= 0xA100; ++address) {
        SelMap = kModbusMappingEm24Tcp;
        const uint16_t normal = readEm24Register(address, false);
        SelMap = kModbusMappingEm24TcpL1L3L2;
        const uint16_t reversed = readEm24Register(address, false);
        if (address == 0x0032) {
          assert(normal == 0);
          assert(reversed == (em24IsThreePhase() ? 0xFFFFu : 0));
        } else {
          assert(normal == reversed);
        }
      }
    }
  }
  settingPhases = 3;
  for (uint16_t address : {0x0000, 0x000C, 0x000E, 0x0010, 0x0012, 0x0014,
                           0x0016, 0x0028, 0x0034, 0x0046}) {
    const uint32_t normal = readEm24Register(address, false) |
                            (uint32_t(readEm24Register(address + 1, false)) << 16);
    const uint32_t reversed = readEm24Register(address, true) |
                              (uint32_t(readEm24Register(address + 1, true)) << 16);
    assert(reversed == (address >= 0x000C && address <= 0x0028 ? 0u - normal : normal));
  }
}
'''
        source = '#include <initializer_list>\n' + source
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'em24.cpp'
            path.write_text(source)
            binary = Path(tmp) / 'em24'
            subprocess.run(['c++', '-std=c++11', str(path), '-o', str(binary)], check=True)
            subprocess.run([str(binary)], check=True)

    def test_profile_is_selectable_and_uses_em24_handler(self):
        firmware = (ROOT / '_mbus.ino').read_text()
        self.assertRegex(firmware, r'case kModbusMappingEm24Tcp:\s*case kModbusMappingEm24TcpL1L3L2:')
        self.assertRegex(firmware, r'if \(SelMap == kModbusMappingEm24Tcp \|\| SelMap == kModbusMappingEm24TcpL1L3L2\) \{\s*return handleEm24Read')
        self.assertIn('ADD_SETTING("mb_map", "i", 0, 17, SelMap)', (ROOT / 'Json.ino').read_text())
        self.assertIn('{ v: 17, t: "EM24-TCP (L1-L3-L2)" }', (ROOT / 'cdn/DSMRindex.js').read_text())


if __name__ == '__main__':
    unittest.main()
