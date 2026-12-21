#include <HTTPUpdate.h>
bool manifestBootCheckDone = false;
bool manifestCheckPending = false;
uint32_t manifestLastDailyCheckKey = 0;
uint32_t manifestScheduleNextCheckMs = 0;
static bool manifestPendingBootCheck = false;
static uint32_t manifestPendingDailyCheckKey = 0;
static volatile bool manifestMQTTConnectCheckRequested = false;
static bool manifestSuccessfulCheckDone = false;
static uint32_t manifestLastSuccessfulCheckMs = 0;
static const uint32_t MANIFEST_RECENT_CHECK_MS = 5UL * 60UL * 1000UL;
static const uint32_t MANIFEST_RETRY_INTERVAL_MS = 30UL * 60UL * 1000UL;
static char remoteUpdateState[16] = "idle";
static char remoteUpdateDetail[64] = "";
static uint8_t remoteUpdateProgress = 0;
static uint32_t remoteUpdateQueuedAt = 0;
static std::atomic_flag remoteUpdateQueueLock = ATOMIC_FLAG_INIT;
static bool remoteUpdateVerifiedHttps = false;
static uint32_t updateLedLastToggleMs = 0;
static bool updateLedOn = false;
static char latestFirmwareVersion[15] = _VERSION_ONLY;
static const char* const ESPHOME_OTA_ROOT = "http://ota.smart-stuff.nl/esphome/";
static volatile bool remoteUpdateTaskRunning = false;

static void remoteUpdateTask(void* parameter) {
  RemoteUpdate(UpdateVersion, bUpdateSketch, remoteUpdateVerifiedHttps);
  remoteUpdateTaskRunning = false;
  vTaskDelete(nullptr);
}

static void setRemoteUpdateStatus(const char* state, const char* detail = "") {
  strlcpy(remoteUpdateState, state ? state : "idle", sizeof(remoteUpdateState));
  strlcpy(remoteUpdateDetail, detail ? detail : "", sizeof(remoteUpdateDetail));
}

void AppendRemoteUpdateStatus(JsonDocument& doc) {
  JsonObject ota = doc["ota"].to<JsonObject>();
  ota["state"] = remoteUpdateState;
  ota["progress"] = remoteUpdateProgress;
  ota["detail"] = remoteUpdateDetail;
}

const char* LatestFirmwareVersion() {
  return latestFirmwareVersion;
}

void handleRemoteUpdate(){
  if (factoryResetPending) return;
  if (!UpdateRequested) return;
  if (remoteUpdateTaskRunning) return;
  if (UpdateRequested && millis() - remoteUpdateQueuedAt < 1500) return;
  // Downloads must not block the loop (sample scheduling) or the worker
  // (sample POSTs and logs). A slow OTA server may take minutes to return.
  remoteUpdateTaskRunning = true;
  if (xTaskCreate(remoteUpdateTask, "ota-update", 8192, nullptr, 1, nullptr) != pdPASS) {
    remoteUpdateTaskRunning = false;
    setRemoteUpdateStatus("error", "task_create_failed");
    LogFile("OTA ERROR: could not start update task", true);
    MQTTSetHAUpdateState(false);
    UpdateRequested = false;
  }
}

void RemoteUpdate() {
  if (!httpServer.hasArg("version")) {
    LogFile("OTA ERROR: missing version argument", true);
    httpServer.sendHeader("Location", "/#UpdateStart?error=missing_argument", true);
    httpServer.send(303, "text/html", "");
    setRemoteUpdateStatus("error", "missing_argument");
    return;
  }

  const String requestedVersion = httpServer.arg("version");
  const bool isESPHomeMigration = requestedVersion == "esphome";
  String errorDetail;
  if (!RemoteUpdateAvailable(requestedVersion.c_str(), &errorDetail)) {
    httpServer.sendHeader("Location", String("/#UpdateStart?kind=") + (isESPHomeMigration ? "esphome" : "firmware") + "&error=" + errorDetail, true);
    httpServer.send(303, "text/html", "");
    setRemoteUpdateStatus("error", errorDetail.c_str());
    return;
  }

  if (!QueueRemoteUpdate(requestedVersion.c_str(), true)) {
    httpServer.sendHeader("Location", String("/#UpdateStart?kind=") + (isESPHomeMigration ? "esphome" : "firmware") + "&error=failed", true);
    httpServer.send(303, "text/html", "");
    setRemoteUpdateStatus("error", "failed");
    return;
  }

  httpServer.sendHeader("Location", String("/#UpdateStart?kind=") + (isESPHomeMigration ? "esphome" : "firmware"), true);
  httpServer.send(303, "text/html", "");
}

bool QueueRemoteUpdate(const char* versie, bool sketch, bool verifiedHttps) {
  if (!versie || !strlen(versie)) {
    LogFile("OTA ERROR: missing version argument", true);
    return false;
  }

  if (remoteUpdateQueueLock.test_and_set()) return false;
  if (UpdateRequested || factoryResetPending) {
    remoteUpdateQueueLock.clear();
    LogFile("OTA ERROR: update or factory reset already pending", true);
    return false;
  }

  strlcpy(UpdateVersion, versie, sizeof(UpdateVersion));
  bUpdateSketch = sketch;
  remoteUpdateVerifiedHttps = verifiedHttps;
  remoteUpdateQueuedAt = millis();
  remoteUpdateProgress = 0;
  setRemoteUpdateStatus("queued", versie);
  MQTTSetHAUpdateState(true, 10);
  UpdateRequested = true;
  remoteUpdateQueueLock.clear();
  return true;
}

static bool ResolveESPHomeTargetFile(String& otaFile, String* errorDetail) {
  switch (HardwareType) {
    case NRGD:
      otaFile = "nrgd-h2o.bin";
      return true;
    case P1EP:
      otaFile = "p1ep.bin";
      return true;
    case P1UX2:
      otaFile = "p1ux2.bin";
      return true;      
    default:
      if (errorDetail) *errorDetail = "unsupported_hardware";
      return false;
  }
}

static bool BuildRemoteUpdatePath(const char* versie, String& path, String& otaFile,
                                  String* errorDetail, bool verifiedHttps) {
  if (!versie || !strlen(versie)) return false;

  if (strcmp(versie, "esphome") == 0) {
    if (verifiedHttps) {
      if (errorDetail) *errorDetail = "unsupported_firmware";
      return false;
    }
    if (!ResolveESPHomeTargetFile(otaFile, errorDetail)) return false;
    path = String(ESPHOME_OTA_ROOT) + otaFile;
    return true;
  }

  const int flashSize = (ESP.getFlashChipSize() / 1024.0 / 1024.0);
  otaFile = strcmp(versie, "4-sketch-latest") == 0 ? "" : "DSMR-API-V";
  otaFile += String(versie) + "_" + flashSize + "Mb.bin";
  path = String(BaseOTAurl) + otaFile;
  if (verifiedHttps && path.startsWith("http://")) path = "https://" + path.substring(7);
  if (verifiedHttps && !path.startsWith("https://")) {
    if (errorDetail) *errorDetail = "https_required";
    return false;
  }
  return true;
}

bool RemoteUpdateAvailable(const char* versie, String* errorDetail, bool verifiedHttps) {
  String path;
  String otaFile;
  if (!BuildRemoteUpdatePath(versie, path, otaFile, errorDetail, verifiedHttps)) {
    if (errorDetail && !errorDetail->length()) *errorDetail = "missing_argument";
    return false;
  }

  WiFiClient client;
  WiFiClientSecure secureClient;
  if (verifiedHttps) {
    secureClient.useBuiltinCACertBundle();
    secureClient.setHandshakeTimeout(5);
  }
  WiFiClient& updateClient = verifiedHttps ? static_cast<WiFiClient&>(secureClient) : client;
  HTTPClient http;
  if (!http.begin(updateClient, path.c_str())) {
    if (errorDetail) *errorDetail = "begin_failed";
    return false;
  }

  http.setConnectTimeout(4000);
  http.setTimeout(5000);
  const int httpResponseCode = http.sendRequest("HEAD");
  http.end();

  if (httpResponseCode == HTTP_CODE_OK) return true;

  if (errorDetail) {
    if (httpResponseCode == HTTP_CODE_NOT_FOUND) *errorDetail = "File Not Found (404)";
    else if (httpResponseCode > 0) *errorDetail = "HTTP " + String(httpResponseCode);
    else *errorDetail = "update_unreachable";
  }
  return false;
}

bool RemoteUpdateNow(const char* versie, bool sketch, String* errorDetail, bool verifiedHttps) {
  if (!versie || !strlen(versie)) {
    LogFile("OTA ERROR: missing version argument", true);
    if (errorDetail) *errorDetail = "missing_argument";
    return false;
  }

  WiFiClient client;
  WiFiClientSecure secureClient;
  if (verifiedHttps) {
    secureClient.useBuiltinCACertBundle();
    secureClient.setHandshakeTimeout(5);
  }
  WiFiClient& updateClient = verifiedHttps ? static_cast<WiFiClient&>(secureClient) : client;
  String path, otaFile, _versie = versie;
  t_httpUpdate_return ret;

  Debugln(F("\n!!! OTA UPDATE !!!"));

  if (!BuildRemoteUpdatePath(versie, path, otaFile, errorDetail, verifiedHttps)) {
    if (errorDetail && !errorDetail->length()) *errorDetail = "missing_argument";
    return false;
  }

  // Keep the reader alive, including on failed/stalled downloads. ESP32
  // flash operations handle synchronization with the other tasks internally.
  
  Debugf("OTA versie: %s | flashsize: %lu Mb\n",
         _versie.c_str(),
         (unsigned long)(ESP.getFlashChipSize() / 1024UL / 1024UL));
  Debugln("OTA path: " + path);
  const String downloadLog = "OTA download: " + otaFile;
  LogFile(downloadLog.c_str(), true);

  httpUpdate.onStart(update_started);
  httpUpdate.onEnd(update_finished);
  httpUpdate.onProgress(update_progress);
  httpUpdate.onError(update_error);
  httpUpdate.rebootOnUpdate(false); 
  
  ret = httpUpdate.update(updateClient, path.c_str());
  bool ok = false;
  switch (ret) {
      case HTTP_UPDATE_FAILED:
        Debugf("OTA ERROR: (%d): %s\n", httpUpdate.getLastError(), httpUpdate.getLastErrorString().c_str());
        if (errorDetail) *errorDetail = httpUpdate.getLastErrorString();
        break;

      case HTTP_UPDATE_NO_UPDATES:
        Debugln("OTA ERROR: HTTP_UPDATE_NO_UPDATES");
        setRemoteUpdateStatus("error", "no_updates");
        LogFile("OTA ERROR: no_updates", true);
        if (errorDetail) *errorDetail = "no_updates";
        break;

      case HTTP_UPDATE_OK:
        ok = true;
        if ( RemoveIndexAfterUpdate ) LittleFS.remove("/DSMRindexEDGE.html");
        LogFile("reboot: after update OK",false);
        P1Reboot();
        break;
    }
  Debugln();
  return ok;
}

bool ReadManifest(JsonDocument &manifest, const char* link) {
  // The MQTT task owns the global wifiClient. HTTP must use its own socket.
  WiFiClient client;
  HTTPClient http;
  String manifestUrl;
  if (link && strlen(link)) {
    manifestUrl = "http://ota.smart-stuff.nl/manifest/" + String(link) + "/manifest.json";
  } else {
    manifestUrl = String(BaseOTAurl) + "version-manifest.json";
  }

  Debugln(manifestUrl);
  if (!http.begin(client, manifestUrl.c_str())) return false;
  http.setConnectTimeout(4000);
  http.setTimeout(5000);

  int httpResponseCode = http.GET();
  if (httpResponseCode != HTTP_CODE_OK) {
    Debugf("Manifest fetch failed: HTTP %d\n\r", httpResponseCode);
    http.end();
    return false;
  }

  String payload = http.getString();
  http.end();

  if (deserializeJson(manifest, payload)) {
    Debugln("Manifest parse failed");
    return false;
  }
  return true;
}

void ReadManifest() {
  JsonDocument manifest;
  if (!ReadManifest(manifest, nullptr)) return;
  Debugln(F("Version Manifest"));
  String out;
  serializeJson(manifest, out);
  Debugln(out);
}

bool CheckNewVersion(bool* checkSucceeded) {
  bool bNewVersionAvailable = false;
  char manifestVersion[15] = "";

  if (checkSucceeded) *checkSucceeded = false;

  JsonDocument manifest;
  if (!ReadManifest(manifest, nullptr)) return false;

  int maj = manifest["major"] | -1;
  int min = manifest["minor"] | -1;
  int fix = manifest["fix"] | -1;
  if (maj < 0 || min < 0 || fix < 0) return false;

  if (checkSucceeded) *checkSucceeded = true;

  snprintf(manifestVersion, sizeof(manifestVersion), "%d.%d.%d", maj, min, fix);
  strlcpy(latestFirmwareVersion, manifestVersion, sizeof(latestFirmwareVersion));
  MQTTSetHAUpdateState(false);
  Debugf("Manifest version : %s\n\r", manifestVersion);
  Debugf("Current version: %d.%d.%d\n\r", _VERSION_MAJOR, _VERSION_MINOR, _VERSION_PATCH);

  if (maj > _VERSION_MAJOR) bNewVersionAvailable = true;
  else if ((maj == _VERSION_MAJOR) && (min > _VERSION_MINOR)) bNewVersionAvailable = true;
  else if ((maj == _VERSION_MAJOR) && (min == _VERSION_MINOR) && (fix > _VERSION_PATCH)) bNewVersionAvailable = true;

  if (bNewVersionAvailable) {
    LogFile("AutoUpdate: NEW stable version available", true);
  } else {
    LogFile("AutoUpdate: NO new stable version available", true);
  }
  return bNewVersionAvailable;
}

void ManifestCheckFromWorker() {
  if (skipNetwork || netw_state == NW_NONE || UpdateRequested) {
    manifestCheckPending = false;
    return;
  }

  bool checkSucceeded = false;
  const bool newVersionAvailable = CheckNewVersion(&checkSucceeded);
  if (!checkSucceeded) {
    // Do not consume the boot, MQTT-connect or daily trigger. A failed fetch
    // is retried at a bounded interval instead of waiting until the next day.
    manifestScheduleNextCheckMs = millis() + MANIFEST_RETRY_INTERVAL_MS;
    manifestCheckPending = false;
    return;
  }

  manifestSuccessfulCheckDone = true;
  manifestLastSuccessfulCheckMs = millis();
  if (manifestPendingBootCheck) manifestBootCheckDone = true;
  if (manifestPendingDailyCheckKey) manifestLastDailyCheckKey = manifestPendingDailyCheckKey;
  manifestMQTTConnectCheckRequested = false;
  manifestPendingBootCheck = false;
  manifestPendingDailyCheckKey = 0;

  if (!newVersionAvailable) {
    manifestCheckPending = false;
    return;
  }

  if (!bAutoUpdate) {
    LogFile("AutoUpdate: update available (auto mode disabled)", true);
    manifestCheckPending = false;
    return;
  }

  LogFile("AutoUpdate: starting OTA install", true);
  QueueRemoteUpdate(LatestFirmwareVersion(), true);
  manifestCheckPending = false;
}

void RequestManifestCheckOnMQTTConnect() {
  manifestMQTTConnectCheckRequested = true;
  manifestScheduleNextCheckMs = 0;
}

void handleManifestCheckSchedule(bool runBootCheckNow) {
  if (skipNetwork || netw_state == NW_NONE || UpdateRequested || manifestCheckPending) return;

  // The remote manifest is only used for automatic installation and the
  // MQTT update entity. Avoid the network request when both features are off.
  if (!bAutoUpdate && !bMQTTenabled) return;

  const uint32_t nowMs = millis();
  if (!runBootCheckNow && nowMs < manifestScheduleNextCheckMs) return;
  manifestScheduleNextCheckMs = nowMs + (5UL * 60UL * 1000UL); // check planning every 5 minutes

  const bool doBootCheck = bAutoUpdate && !manifestBootCheckDone;
  bool doMQTTConnectCheck = bMQTTenabled && manifestMQTTConnectCheckRequested;

  // A boot check may have completed immediately before MQTT connected. Its
  // value is already current, so only republish it instead of fetching twice.
  if (doMQTTConnectCheck && manifestSuccessfulCheckDone &&
      (uint32_t)(nowMs - manifestLastSuccessfulCheckMs) < MANIFEST_RECENT_CHECK_MS) {
    manifestMQTTConnectCheckRequested = false;
    MQTTSetHAUpdateState(false);
    doMQTTConnectCheck = false;
  }

  bool doDailyCheck = false;
  uint32_t dayKey = 0;
  if (now() > 1700000000) { // only if clock is sane
    const int h = hour();
    dayKey = (uint32_t)year() * 10000UL + (uint32_t)month() * 100UL + (uint32_t)day();
    if ((h >= 1 && h < 6) && (manifestLastDailyCheckKey != dayKey)) {
      doDailyCheck = true;
    }
  }

  if (!doBootCheck && !doMQTTConnectCheck && !doDailyCheck) return;

  manifestCheckPending = true;
  manifestPendingBootCheck = doBootCheck;
  manifestPendingDailyCheckKey = doDailyCheck ? dayKey : 0;
  if (!WorkerEnqueueSimple(WORKER_JOB_MANIFEST_CHECK, WORKER_PRIO_NORMAL)) {
    manifestCheckPending = false;
    manifestPendingBootCheck = false;
    manifestPendingDailyCheckKey = 0;
    return;
  }
}

void update_finished() {
  LogFile("OTA UPDATE succesfull", true);
  if (UseRGB) OverrideLED(false, LED_BLACK);
  remoteUpdateProgress = 100;
  setRemoteUpdateStatus("done", "success");
}

void update_started() {
  LogFile("OTA UPDATE started", true);
  if (UseRGB) {
    updateLedLastToggleMs = millis();
    updateLedOn = true;
    OverrideLED(true, LED_WHITE);
  }
  if (remoteUpdateProgress < 1) remoteUpdateProgress = 1;
  setRemoteUpdateStatus("running", UpdateVersion);
}

void update_progress(int cur, int total) {
  if (total > 0) {
    Debugf("HTTP update process at %d of %d bytes = %d%%\r", cur, total, (cur * 100) / total);
    uint8_t actualProgress = (uint8_t)((cur * 90) / total);
    remoteUpdateProgress = actualProgress > 90 ? 90 : actualProgress;
  }
  setRemoteUpdateStatus("running", UpdateVersion);
  if (UseRGB && (uint32_t)(millis() - updateLedLastToggleMs) >= 250) {
    updateLedLastToggleMs = millis();
    updateLedOn = !updateLedOn;
    OverrideLED(true, updateLedOn ? LED_WHITE : LED_BLACK);
  }
  // The OTA task is intentionally not subscribed: network waits are allowed
  // while the reader, worker and main loop continue independently.
}

void update_error(int err) {
  Debugf("HTTP update fatal error code %d | %s\n", err, httpUpdate.getLastErrorString().c_str());
  String message = "OTA ERROR: (" + String(err) + "): " + httpUpdate.getLastErrorString();
  LogFile(message.c_str(), true);
  if (UseRGB) OverrideLED(false, LED_BLACK);
  setRemoteUpdateStatus("error", httpUpdate.getLastErrorString().c_str());
}

//---------------
void RemoteUpdate(const char* versie, bool sketch, bool verifiedHttps){
  (void)sketch;
  String ignored;
  if (!RemoteUpdateNow(versie, sketch, &ignored, verifiedHttps)) MQTTSetHAUpdateState(false);
  UpdateRequested = false;
} //RemoteUpdate

/***************************************************************************
*
* Permission is hereby granted, free of charge, to any person obtaining a
* copy of this software and associated documentation files (the
* "Software"), to deal in the Software without restriction, including
* without limitation the rights to use, copy, modify, merge, publish,
* distribute, sublicense, and/or sell copies of the Software, and to permit
* persons to whom the Software is furnished to do so, subject to the
* following conditions:
*
* The above copyright notice and this permission notice shall be included
* in all copies or substantial portions of the Software.
*
* THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
* OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
* MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
* IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
* CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT
* OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR
* THE USE OR OTHER DEALINGS IN THE SOFTWARE.
* 
***************************************************************************/
