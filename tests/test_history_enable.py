"""Exercise the saved history toggle and production missing-file check."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def block(source, marker):
    start = source.index(marker)
    opening = source.index('{', start)
    depth = 1
    end = opening + 1
    while depth:
        depth += (source[end] == '{') - (source[end] == '}')
        end += 1
    return source[start:end]


class HistoryEnableTest(unittest.TestCase):
    def test_enable_without_reboot_and_preserve_existing_files(self):
        settings = (ROOT / 'OtherFiles.ino').read_text()
        rng = (ROOT / 'RNG.ino').read_text()
        source = r'''
#include <cassert>
#include <cstdint>
#include <cstring>
#include <map>
#include <string>
#include <strings.h>
#define stricmp strcasecmp
#define F(x) x
#define DebugTln(...) ((void)0)
using byte = uint8_t;
enum E_ringfiletype { RINGHOURS, RINGDAYS, RINGMONTHS };
struct { const char* filename; } RingFiles[] = {
  {"/RNGhours.json"}, {"/RNGdays.json"}, {"/RNGmonths.json"}
};
bool EnableHistory = false, FSmounted = true, firstUse = false;
int created = 0, restored = 0;
struct {
  std::map<std::string, std::string> files;
  bool exists(const char* name) { return files.count(name); }
} LittleFS;
void ensureRNGdaysLayout() {}
void P1SetDevFirstUse(bool value) { firstUse = value; }
void createRingFile(E_ringfiletype type) {
  assert(EnableHistory && FSmounted);
  LittleFS.files[RingFiles[type].filename] = "new history";
  ++created;
}
bool loadRNGDaysHistory() {
  ++restored;
  if (!FSmounted) return false;
  // Initialization must finish before the day cache is restored.
  for (auto file : RingFiles) assert(LittleFS.exists(file.filename));
  return true;
}
'''
        source += block(rng, 'void CheckRingExists()') + '\n'
        source += 'void saveSetting(const char* field, const char* newValue) {\n'
        source += block(settings, 'if (!stricmp(field, "hist"))') + '\n}\n'
        source += r'''
int main() {
  saveSetting("hist", "false");
  assert(!EnableHistory && created == 0 && restored == 0);
  saveSetting("led", "true");
  assert(!EnableHistory && LittleFS.files.empty());

  saveSetting("hist", "true");
  assert(EnableHistory && created == 3 && restored == 1 && firstUse);
  assert(LittleFS.files.size() == 3);

  LittleFS.files["/RNGdays.json"] = "saved meter readings";
  firstUse = false;
  saveSetting("hist", "true");
  assert(created == 3 && restored == 1 && !firstUse);
  saveSetting("hist", "false");
  assert(!EnableHistory && LittleFS.files.size() == 3);
  saveSetting("hist", "true");
  assert(created == 3 && restored == 2 && !firstUse);
  assert(LittleFS.files["/RNGdays.json"] == "saved meter readings");

  saveSetting("hist", "false");
  LittleFS.files.erase("/RNGhours.json");
  saveSetting("hist", "TRUE");
  assert(created == 4 && restored == 3 && firstUse);
  assert(LittleFS.files["/RNGdays.json"] == "saved meter readings");

  saveSetting("hist", "false");
  LittleFS.files.clear();
  FSmounted = false;
  saveSetting("hist", "true");
  assert(created == 4 && LittleFS.files.empty());
}
'''
        with tempfile.TemporaryDirectory() as directory:
            cpp = Path(directory) / 'history_enable.cpp'
            binary = Path(directory) / 'history_enable'
            cpp.write_text(source)
            subprocess.run(['c++', '-std=c++17', str(cpp), '-o', str(binary)], check=True)
            subprocess.run([str(binary)], check=True)


if __name__ == '__main__':
    unittest.main()
