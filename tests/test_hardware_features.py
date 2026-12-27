"""Check physical interface reporting across hardware types and revisions."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class HardwareFeaturesTest(unittest.TestCase):
    def test_board_profile_selection(self):
        source = """
#define _VERSION_MAJOR 5
#include "profile.h"
"""
        c3_and_esp32_cases = [
            ([], "NRGD", "nrgd", ["NRG_DONGLE", "MB_RTU"]),
            (["_P1P"], "P1P", "p1p", []),
            (["ETHERNET"], "ETH", "p1e", ["ETHERNET"]),
            (["ETH_P1EP"], "P1EP", "p1ep", ["ETHERNET", "VIRTUAL_P1"]),
        ]
        cases = [
            (target, *case)
            for target in ["ESP32", "ESP32C3"]
            for case in c3_and_esp32_cases
        ]
        cases += [
            ("ESP32S3", overrides, "ULTRA", "p1u",
             ["ULTRA", "ETHERNET", "VIRTUAL_P1", "MB_RTU"])
            for overrides in [[], ["_P1P"], ["ETHERNET"], ["ETH_P1EP"], ["NRG_DONGLE"]]
        ]
        for target, overrides, profile, ota, features in cases:
            with self.subTest(target=target, overrides=overrides):
                result = subprocess.run(
                    ["c++", "-x", "c++", "-E", "-dM", "-I", str(ROOT),
                     f"-DCONFIG_IDF_TARGET_{target}=1", *[f"-D{flag}" for flag in overrides], "-"],
                    input=source, text=True, capture_output=True, check=True,
                )
                macros = {line.strip() for line in result.stdout.splitlines()}
                self.assertIn(f'#define PROFILE "[{profile}]"', macros)
                self.assertIn(f'#define OTA_HW_ID "{ota}/"', macros)
                macro_names = {line.split()[1] for line in macros}
                for flag in ["ULTRA", "NRG_DONGLE", "ETHERNET", "VIRTUAL_P1", "MB_RTU"]:
                    self.assertEqual(flag in macro_names, flag in features, flag)

    def test_firmware_capabilities(self):
        helper = (ROOT / 'Helper.ino').read_text()
        config = (ROOT / 'Config.h').read_text()
        source = '#include <cstdint>\n#include <cassert>\n#include <cstring>\n#define _DEFAULT_HOSTNAME "test"\n'
        source += helper.split('// ------------------ ENUMS & CONSTANTS ------------------ //')[1].split('// ------------------ GLOBAL VARIABLES')[0]
        source += config.split('// config MODULES')[1].split('//FETAURES')[0]
        source += 'HWtype HardwareType; uint16_t HardwareVersion;\n'
        source += helper[helper.index('static inline const dev_conf& DEVCONF()'):helper.index('#define _getChipId')]
        source += r"""
#define ULTRA
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define LOW 0
#define RXPIN 18
#define TXPIN 19
#define RTSPIN 20
int IOWater = -1, mb_rx = -1, mb_tx = -1, mb_rts = -1;
bool WtrMtr = false;
int senseReads = 0;
int readValues[49] = {};
int pinModes[49] = {};
void delay(int) {}
void pinMode(int pin, int mode) { assert(pin >= 0 && pin < 49); pinModes[pin] = mode; }
int digitalRead(int pin) { ++senseReads; return readValues[pin]; }
void digitalWrite(int, int) {}
void MBSetTermination(int) {}
"""
        source += helper[helper.index('enum ModuleType : int8_t'):helper.index('// old device mapping')]
        source += r"""
int main() {
  static_assert(W1MC == 12 && W1MC_HAN == 14 && W1MC_BASE == 15, "eFuse IDs");
  for (int type = UNDETECTED; type <= W1MC_BASE; ++type) {
    if (type == RESERVED_13) continue;
    HardwareType = static_cast<HWtype>(type);
    for (uint16_t rev : {0, 102, 200, 300}) {
      HardwareVersion = rev;
      assert(hardwareHasFixedRS485() == (type == NRGDH || type == D1MC || type == W1MC_HAN));
      assert(hardwareHasHanNve() == (type == NRGDH || type == D1MC || type == W1MC || type == W1MC_HAN));
      const int slots = type == NRGD || type == W1MC || type == W1MC_BASE ? 1 : type == P1U || type == P1UX2 ? 2 : 0;
      assert(hardwareSlotCount() == slots);
    }
  }
  for (auto type : {W1MC, W1MC_HAN, W1MC_BASE}) {
    HardwareType = type;
    HardwareVersion = 102;
    senseReads = 0;
    readValues[21] = 1; readValues[20] = 1;
    DetectModule();
    assert(senseReads == 2);
    assert(modType[0] == MOD_RS485);
    assert(mb_rx == 7 && mb_tx == 5 && mb_rts == 6);
    assert(DEVCONF().p1_in_rx == 1 && DEVCONF().p1_out_tx == 4);
    assert(DEVCONF().rgb == 8 && DEVCONF().p1_out_dtr == 10);
    readValues[21] = 0; readValues[20] = 0;
  }
  HardwareType = P1UX2;
  senseReads = 0;
  DetectModule();
  assert(senseReads == 4);
  assert(modType[0] == MOD_NONE && modType[1] == MOD_NONE);
  // Each actual slot uses connector pin 4 (mb_tx), not the water/RX pin.
  for (int configIndex : {0, 1, 2, 4}) {
    active_mod_conf = &module_config[configIndex];
    for (int slot = 0; slot < active_mod_conf->mod_ports; ++slot) {
      const mod_io& pins = active_mod_conf->io_conf[slot];
      readValues[pins.sense1] = 1;
      readValues[pins.sense2] = 0;
      readValues[pins.mb_tx] = 1;
      DetectModule(slot);
      assert(modType[slot] == MOD_H20 && h2oVersion[slot] == 1);
      assert(pinModes[pins.mb_tx] == INPUT_PULLUP);
      assert(!strcmp(moduleSlotName(slot), "H2O V1"));
      IOWater = -1; WtrMtr = false;
      ActivateModule(slot);
      assert(IOWater == pins.wtr_s0 && WtrMtr);
      readValues[pins.mb_tx] = 0;
      DetectModule(slot);
      assert(modType[slot] == MOD_H20 && h2oVersion[slot] == 2);
      assert(!strcmp(moduleSlotName(slot), "H2O V2 (H2O-LED)"));
      IOWater = -1; WtrMtr = false;
      ActivateModule(slot);
      assert(IOWater == -1 && !WtrMtr);
      // Other sense codes retain their meaning and never probe pin 4.
      for (int code : {0, 1, 3}) {
        readValues[pins.sense1] = code >> 1;
        readValues[pins.sense2] = code & 1;
        int before = senseReads;
        DetectModule(slot);
        assert(senseReads == before + 2);
        assert(modType[slot] == code && h2oVersion[slot] == 0);
      }
    }
  }
  assert(!strcmp(modName(MOD_UNKNOWN), "UNKNOWN"));
  assert(!strcmp(modName(MOD_NONE), "NONE"));
  assert(!strcmp(modName(MOD_IOP), "IO+"));
  assert(!strcmp(modName(MOD_H20), "H2O"));
  assert(!strcmp(modName(MOD_RS485), "RS485"));
}
"""
        source = '#include <initializer_list>\n' + source
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'test.cpp'
            path.write_text(source)
            binary = Path(tmp) / 'test'
            subprocess.run(['c++', '-std=c++11', str(path), '-o', str(binary)], check=True)
            subprocess.run([str(binary)], check=True)


if __name__ == '__main__':
    unittest.main()
