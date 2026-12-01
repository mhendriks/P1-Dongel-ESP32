"""Exercise exact MQTT command dispatch using the production callback."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class MqttCommandsTest(unittest.TestCase):
    def test_exact_topics_and_single_dispatch(self):
        mqtt = (ROOT / 'MQTT.ino').read_text()
        start = mqtt.index('static void MQTTcallback(')
        callback = mqtt[start:mqtt.index('\n}', start) + 2]
        source = r'''
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
using byte = unsigned char;
struct String {
  const char* value;
  String(const char* s): value(s) {}
  long toInt() { return strtol(value, nullptr, 10); }
};
#define F(x) x
#define DebugTraceTf(...) ((void)0)
#define DebugVerboseTf(...) ((void)0)
#define DebugTraceT(...) ((void)0)
#define DebugTrace(...) ((void)0)
#define DebugTraceLn(...) ((void)0)
#define DebugVerboseT(...) ((void)0)
#define CHANGE_INTERVAL_MS(...) ((void)0)
char MQTopTopic[160], settingMQTTtopTopic[160], BaseOTAurl[160];
int settingMQTTinterval = 0, effects = 0;
std::string action;
void writeSettings() { ++effects; }
void LogFile(const char*, bool) {}
void P1Reboot() { ++effects; action = "reboot"; }
void MqttReconfig(const char*) { ++effects; action = "reconfig"; }
const char* LatestFirmwareVersion() { return "latest"; }
void QueueRemoteUpdate(const char* version, bool) { ++effects; action = version; }
void CreateMacIDTopic() { strcpy(MQTopTopic, settingMQTTtopTopic); }
struct { bool connected() { return false; } void disconnect() {} } MQTTclient;
'''
        source += callback
        source += r'''
void receive(const std::string& topic, const char* payload = "15") {
  std::string input = topic;
  MQTTcallback(&input[0], (byte*)payload, strlen(payload));
}
int main() {
  const char* commands[] = {"update", "update/install", "interval", "reboot",
                            "reconfig", "toptopic", "ota-url"};
  // Command words in the namespace must never trigger extra actions.
  const char* prefix = "reboot/interval/reconfig/toptopic/ota-url/device/";
  for (const char* command : commands) {
    strcpy(MQTopTopic, prefix);
    effects = 0;
    action.clear();
    receive(std::string(prefix) + command,
            !strcmp(command, "update/install") ? "install" : "15");
    assert(effects == 1);
    if (!strcmp(command, "update/install")) assert(action == "latest");
    if (!strcmp(command, "update")) assert(action == "15");
    if (!strcmp(command, "interval")) assert(settingMQTTinterval == 15);
    if (!strcmp(command, "toptopic")) assert(!strcmp(MQTopTopic, "15/"));
    if (!strcmp(command, "ota-url")) assert(!strcmp(BaseOTAurl, "15/"));
    strcpy(MQTopTopic, prefix);
    effects = 0;
    receive(std::string(prefix) + command + "/extra");
    receive(std::string(prefix) + command + "suffix");
    receive(std::string(prefix) + "extra-" + command);
    receive(std::string("other/") + command);
    receive(std::string(prefix) + command + "/");
    assert(effects == 0);
  }
  effects = 0;
  receive(prefix);
  receive("reboot");
  receive(std::string(prefix) + "REBOOT");
  receive(std::string(prefix) + "update/install", "wrong");
  assert(effects == 0);
}
'''
        with tempfile.TemporaryDirectory() as temp:
            cpp = Path(temp) / 'mqtt.cpp'
            binary = Path(temp) / 'mqtt'
            cpp.write_text(source)
            subprocess.run(['c++', '-std=c++11', str(cpp), '-o', str(binary)], check=True)
            subprocess.run([str(binary)], check=True)


if __name__ == '__main__':
    unittest.main()
