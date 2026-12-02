/* 
***************************************************************************  
**  Program  : JsonCalls, part of DSMRloggerAPI
**  Version  : v4.2.1
**
**  Copyright (c) 2026 Smartstuff
**
**  TERMS OF USE: MIT License. See bottom of file.                                                            
***************************************************************************      
*/

int actSlot = 0;

static int16_t rngHeaderActSlot[3] = {-1, -1, -1};

static float currentSolarDailyKwh();

static uint8_t ringValueCount(E_ringfiletype type) {
  return RingFiles[type].valueCount;
}

static uint16_t ringRecordLen(E_ringfiletype type) {
  return RingFiles[type].recordLen;
}

static bool rngShouldWriteHeader(E_ringfiletype ringfiletype, uint8_t actSlotValue) {
  return rngHeaderActSlot[ringfiletype] != actSlotValue;
}

static void rngRememberHeader(E_ringfiletype ringfiletype, uint8_t actSlotValue) {
  rngHeaderActSlot[ringfiletype] = actSlotValue;
}

static void rngInvalidateHeader(E_ringfiletype ringfiletype) {
  rngHeaderActSlot[ringfiletype] = -1;
}

static int8_t ringFileIndexByName(const char* name) {
  if (!name) return -1;

  for (uint8_t i = 0; i < 3; i++) {
    const char* fullName = RingFiles[i].filename;
    const char* bareName = fullName[0] == '/' ? fullName + 1 : fullName;
    if (strcmp(name, fullName) == 0 || strcmp(name, bareName) == 0) return i;
  }

  return -1;
}

void RngInvalidateHeaderCache(const char* filename) {
  int8_t index = ringFileIndexByName(filename);
  if (index >= 0) rngInvalidateHeader((E_ringfiletype)index);
}

// Generic file writers must also respect disabled history storage.
bool RngFileWriteAllowed(const char* filename) {
  if (!filename) return false;
  if (EnableHistory) return true;
  while (filename[0] == '/') filename++;
  if (ringFileIndexByName(filename) >= 0) return false;
  const char* backupName = RNG_DAYS_BACKUP_FILE;
  if (backupName[0] == '/') backupName++;
  return strcmp(filename, backupName) != 0;
}

static void clearRingRecord(RingRecord& record) {
  strlcpy(record.date, "20000000", sizeof(record.date));
  for (int i = 0; i < RNG_DAYS_VALUE_COUNT; i++) {
    record.values[i] = 0.0f;
  }
}

static bool isEmptyRingRecord(const RingRecord& record) {
  return strncmp(record.date, "20000000", 8) == 0 || record.date[0] == '\0';
}

static void copyRingRecord(RingRecord& dest, const RingRecord& src) {
  strlcpy(dest.date, src.date, sizeof(dest.date));
  for (int i = 0; i < RNG_DAYS_VALUE_COUNT; i++) dest.values[i] = src.values[i];
}

static void fillRingRecordFromSnapshot(RingRecord& record, const char* timestamp, const float* values) {
  strlcpy(record.date, timestamp ? timestamp : "", sizeof(record.date));
  record.date[8] = '\0';
  for (int i = 0; i < RNG_DAYS_VALUE_COUNT; i++) record.values[i] = values[i];
}

static void loadDashDayHistoryFromRngDays(time_t now) {
  const uint16_t daySlots = RingFiles[RINGDAYS].slots;
  int currentSlot = (now / RingFiles[RINGDAYS].seconds) % daySlots;

  DashDayHistoryReady = false;
  for (int i = 0; i < 4; i++) {
    int slot = (currentSlot - i + daySlots) % daySlots;
    copyRingRecord(DashDayHistory[i], RNGDayRec[slot]);
    if (!isEmptyRingRecord(DashDayHistory[i])) DashDayHistoryReady = true;
  }
}

void updateDashDayHistoryFromSnapshot(const char* prevTimestamp, const char* currentTimestamp, const float* values) {
  if (!EnableHistory || !values) return;

  RingRecord previousDay;
  RingRecord currentDay;
  fillRingRecordFromSnapshot(previousDay, prevTimestamp, values);
  fillRingRecordFromSnapshot(currentDay, currentTimestamp, values);
  const uint32_t solarWh = totalSolarDailyWhForTimestamp(currentTimestamp);
  currentDay.values[6] = solarWh == UINT32_MAX ? -1.0f : solarWh / 1000.0f;
  if (isEmptyRingRecord(currentDay)) return;

  // FirstUse backfills yesterday on disk. Seed the dashboard cache with the
  // same baseline too, before it can publish a ready history response.
  if (P1Status.FirstUse && isEmptyRingRecord(DashDayHistory[1])) {
    char timestamp[20] = "";
    epochToTimestamp(newT - 86400, timestamp, sizeof(timestamp));
    fillRingRecordFromSnapshot(DashDayHistory[1], timestamp, values);
    if (DashDayHistory[1].values[6] >= 0) DashDayHistory[1].values[6] = 0.0f;
  }

  if (isEmptyRingRecord(DashDayHistory[0])) {
    copyRingRecord(DashDayHistory[0], currentDay);
    DashDayHistoryReady = true;
    return;
  }

  if (strncmp(DashDayHistory[0].date, currentDay.date, 6) == 0) {
    if (currentDay.values[6] >= 0)
      currentDay.values[6] = fmaxf(currentDay.values[6], DashDayHistory[0].values[6]);
    copyRingRecord(DashDayHistory[0], currentDay);
    DashDayHistoryReady = true;
    return;
  }

  if (strncmp(DashDayHistory[0].date, previousDay.date, 6) == 0)
    previousDay.values[6] = fmaxf(previousDay.values[6], DashDayHistory[0].values[6]);
  copyRingRecord(DashDayHistory[3], DashDayHistory[2]);
  copyRingRecord(DashDayHistory[2], DashDayHistory[1]);
  copyRingRecord(DashDayHistory[1], previousDay);
  copyRingRecord(DashDayHistory[0], currentDay);
  DashDayHistoryReady = true;
}

static uint32_t ringRecordNumber(E_ringfiletype type, time_t t1) {
  if (type == RINGMONTHS) {
    return ((year(t1) - 1) * 12) + month(t1);
  }
  return t1 / RingFiles[type].seconds;
}

static float currentSolarDailyKwh() {
  const uint32_t solarWh = totalSolarDailyWh();
  return solarWh == UINT32_MAX ? -1.0f : solarWh / 1000.0f;
}

static int formatRingRecord(E_ringfiletype type, char* buffer, size_t bufferSize, const char* key, const float* values) {
  if (ringValueCount(type) == RNG_DAYS_VALUE_COUNT) {
    return snprintf(buffer, bufferSize,
                    "{\"date\":\"%-8.8s\",\"values\":[%10.3f,%10.3f,%10.3f,%10.3f,%10.3f,%10.3f,%10.3f]}",
                    key, values[0], values[1], values[2], values[3], values[4], values[5], values[6]);
  }

  return snprintf(buffer, bufferSize,
                  "{\"date\":\"%-8.8s\",\"values\":[%10.3f,%10.3f,%10.3f,%10.3f,%10.3f,%10.3f]}",
                  key, values[0], values[1], values[2], values[3], values[4], values[5]);
}

static size_t finishRingRecord(E_ringfiletype type, uint8_t slot, char* buffer, size_t bufferSize, int formattedLen) {
  const size_t recordLen = ringRecordLen(type);
  if (formattedLen < 0 || (size_t)formattedLen != recordLen - 2) return 0;

  const bool lastSlot = slot == RingFiles[type].slots - 1;
  const size_t writeLen = recordLen - (lastSlot ? 1 : 0);
  if (writeLen > bufferSize) return 0;

  size_t pos = (size_t)formattedLen;
  if (!lastSlot) buffer[pos++] = ',';
  buffer[pos++] = '\n';
  return pos;
}

static bool writeRingfileRecords(const char* filename, E_ringfiletype type, uint8_t actSlotValue, const RingRecord* records, uint16_t recordCount) {
  if (!EnableHistory || !FSmounted) return false;
  File fout = LittleFS.open(filename, "w");
  if (!fout) {
    DebugT(F("writeRingfileRecords: open failed for "));
    Debugln(filename);
    return false;
  }

  fout.printf("{\"actSlot\":%2d,\"data\":[\n", actSlotValue);
  for (uint16_t i = 0; i < recordCount; i++) {
    char buffer[DATA_RECLEN_7];
    formatRingRecord(type, buffer, sizeof(buffer), records[i].date, records[i].values);
    fout.print(buffer);
    fout.print(i < (recordCount - 1) ? ",\n" : "\n");
  }
  fout.print("]}");
  fout.close();
  rngRememberHeader(type, actSlotValue);

  return true;
}

static bool migrateLegacyRNGdaysFile(const char* sourceFile) {
  if (!EnableHistory || !FSmounted) return false;
  File fin = LittleFS.open(sourceFile, "r");
  if (!fin) {
    DebugT(F("RNGdays migration: source open failed for "));
    Debugln(sourceFile);
    return false;
  }

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, fin);
  fin.close();
  if (err) {
    DebugT(F("RNGdays migration: parse error: "));
    Debugln(err.c_str());
    return false;
  }

  RingRecord newRecords[RNG_DAYS_SLOT_COUNT];
  for (uint8_t i = 0; i < RNG_DAYS_SLOT_COUNT; i++) clearRingRecord(newRecords[i]);

  JsonArray oldData = doc["data"];
  bool haveNewest = false;
  uint32_t newestNr = 0;

  for (JsonObject obj : oldData) {
    const char* date = obj["date"] | "";
    if (strcmp(date, "20000000") == 0 || strlen(date) != 8) continue;

    time_t t1 = epoch(date, strlen(date), false);
    if (t1 <= 0) continue;

    uint32_t nr = ringRecordNumber(RINGDAYS, t1);
    uint8_t slot = nr % RNG_DAYS_SLOT_COUNT;

    strlcpy(newRecords[slot].date, date, sizeof(newRecords[slot].date));
    JsonArray values = obj["values"];
    const uint8_t valueCount = min((size_t)RNG_DAYS_VALUE_COUNT, values.size());
    for (uint8_t i = 0; i < valueCount; i++) {
      newRecords[slot].values[i] = values[i] | 0.0f;
    }

    if (!haveNewest || nr > newestNr) {
      newestNr = nr;
      haveNewest = true;
    }
  }

  const uint8_t migratedActSlot = haveNewest ? (newestNr % RNG_DAYS_SLOT_COUNT) : 0;
  if (!writeRingfileRecords(RingFiles[RINGDAYS].filename, RINGDAYS, migratedActSlot, newRecords, RNG_DAYS_SLOT_COUNT)) {
    DebugTln(F("RNGdays migration: writing new file failed"));
    return false;
  }

  DebugTln(F("RNGdays migration completed"));
  return true;
}

static bool ensureRNGdaysLayout() {
  if (!EnableHistory) return false;
  if (!FSmounted || !LittleFS.exists(RingFiles[RINGDAYS].filename)) return true;

  File f = LittleFS.open(RingFiles[RINGDAYS].filename, "r");
  if (!f) return false;
  const size_t currentSize = f.size();
  f.close();

  if (currentSize == (size_t)RingFiles[RINGDAYS].f_len) return true;

  if (currentSize != (size_t)RNG_DAYS_LEGACY_FILE_LEN) {
    DebugTf("RNGdays has unexpected size [%d], expected [%d] or [%d]\r\n",
            (int)currentSize, RingFiles[RINGDAYS].f_len, RNG_DAYS_LEGACY_FILE_LEN);
    return false;
  }

  if (LittleFS.exists(RNG_DAYS_BACKUP_FILE)) {
    DebugTln(F("RNGdays migration: legacy backup already present, reusing current file as source"));
    return migrateLegacyRNGdaysFile(RingFiles[RINGDAYS].filename);
  }

  if (!LittleFS.rename(RingFiles[RINGDAYS].filename, RNG_DAYS_BACKUP_FILE)) {
    DebugTln(F("RNGdays migration: rename to backup failed"));
    return false;
  }

  if (migrateLegacyRNGdaysFile(RNG_DAYS_BACKUP_FILE)) return true;

  LittleFS.remove(RingFiles[RINGDAYS].filename);
  LittleFS.rename(RNG_DAYS_BACKUP_FILE, RingFiles[RINGDAYS].filename);
  DebugTln(F("RNGdays migration rolled back"));
  return false;
}


bool loadRingfile(E_ringfiletype type) {
  File f = LittleFS.open(RingFiles[type].filename, "r");
  if (!f) {
    Debugln("Fout bij openen bestand");
    return false;
  }

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, f);
  f.close();

  if (err) {
    Debug("Fout bij JSON parsing: ");
    Debugln(err.c_str());
    return false;
  }

  actSlot = doc["actSlot"] | 0;
  JsonArray data = doc["data"];
  for (uint16_t slot = 0; slot < RingFiles[type].slots; slot++) clearRingRecord(RNGDayRec[slot]);
  uint16_t i = 0;
  for (JsonObject obj : data) {
    if (i >= RingFiles[type].slots) break;
    strlcpy(RNGDayRec[i].date, obj["date"] | "", sizeof(RNGDayRec[i].date));

    JsonArray values = obj["values"];
    for (uint8_t j = 0; j < RingFiles[type].valueCount; j++) {
      RNGDayRec[i].values[j] = values[j] | 0.0;
    }
    i++;
  }

  return true;
}

bool loadRNGDaysHistory() {
  if (!loadRingfile(RINGDAYS)) return false;

  const uint16_t daySlots = RingFiles[RINGDAYS].slots;
  time_t now = time(NULL);
  if (now <= 1000000000) {
    DebugTln(F("No valid system time available for RNGdays restore"));
    return false;
  }
  loadDashDayHistoryFromRngDays(now);

  time_t yesterday = now - 86400;
  struct tm* tmYesterday = localtime(&yesterday);
  if (!tmYesterday) return false;

  char targetDay[7];
  snprintf(targetDay, sizeof(targetDay), "%02u%02u%02u",
           (unsigned)(tmYesterday->tm_year % 100),
           (unsigned)(tmYesterday->tm_mon + 1),
           (unsigned)tmYesterday->tm_mday);

  int currentSlot = (now / RingFiles[RINGDAYS].seconds) % daySlots;
  int firstSlot = (currentSlot - 1 + daySlots) % daySlots;
  int selectedSlot = -1;

  auto matchesYesterday = [&](int slot) -> bool {
    if (slot < 0 || slot >= daySlots) return false;
    if (strncmp(RNGDayRec[slot].date, "20000000", 8) == 0) return false;
    return strncmp(RNGDayRec[slot].date, targetDay, 6) == 0;
  };

  if (matchesYesterday(firstSlot)) selectedSlot = firstSlot;
  if (selectedSlot < 0) {
    for (int offset = 0; offset < daySlots; offset++) {
      int slot = (firstSlot - offset + daySlots) % daySlots;
      if (matchesYesterday(slot)) {
        selectedSlot = slot;
        break;
      }
    }
  }
  if (selectedSlot < 0) {
    dataYesterday.lastUpdDay = 0;
    DebugTln(F("No matching day slot found in RNGdays; start from current meter values"));
    return false;
  }

  time_t ts = date2epoch(RNGDayRec[selectedSlot].date);
  if (ts == 0) return false;

  dataYesterday.t1    = (uint32_t)(RNGDayRec[selectedSlot].values[0] * 1000.0f + 0.5f);
  dataYesterday.t2    = (uint32_t)(RNGDayRec[selectedSlot].values[1] * 1000.0f + 0.5f);
  dataYesterday.t1r   = (uint32_t)(RNGDayRec[selectedSlot].values[2] * 1000.0f + 0.5f);
  dataYesterday.t2r   = (uint32_t)(RNGDayRec[selectedSlot].values[3] * 1000.0f + 0.5f);
  dataYesterday.gas   = (uint32_t)(RNGDayRec[selectedSlot].values[4] * 1000.0f + 0.5f);
  dataYesterday.water = (uint32_t)(RNGDayRec[selectedSlot].values[5] * 1000.0f + 0.5f);
  dataYesterday.lastUpdDay = ts / (3600 * 24);

  DebugT(F("RNGdays restored day: "));
  Debugln(RNGDayRec[selectedSlot].date);
  DebugT(F("Slot used: "));
  Debugln(selectedSlot);
  DebugT(F("Matched yymmdd: "));
  Debugln(targetDay);
  return true;
}

time_t date2epoch(const char* date){
  struct tm tNew = {};
  if (strlen(date) != 8) return 0;

  sscanf(date, "%2d%2d%2d%2d", &tNew.tm_year, &tNew.tm_mon, &tNew.tm_mday, &tNew.tm_hour);
  tNew.tm_hour = 23;
  tNew.tm_year += 100;
  tNew.tm_mon -= 1;

  time_t ts = mktime(&tNew);
  return ts > 0 ? ts : 0;
}

void CheckRingExists(){
  if (!EnableHistory || !FSmounted) return;
  ensureRNGdaysLayout();

  for (byte i = 0; i< 3; i++){
    if ( !LittleFS.exists(RingFiles[i].filename) ) {
      createRingFile( (E_ringfiletype)i );
      P1SetDevFirstUse( true );
      DebugTln(F("First Use mode"));
    }
  }
}
void createRingFile(E_ringfiletype ringfiletype) 
{
  if (!EnableHistory || !FSmounted) return;
  File RingFile = LittleFS.open(RingFiles[ringfiletype].filename, "w");
  if (!RingFile) {
    DebugT(F("open ring file FAILED!!! --> Bailout\r\n"));Debugln(RingFiles[ringfiletype].filename);
    return;
  }
  DebugT(F("createFile: ")); Debugln(RingFiles[ringfiletype].filename);
    
  RingFile.print("{\"actSlot\": 0,\"data\":[\n");
  for (uint8_t slot=0; slot < RingFiles[ringfiletype].slots; slot++ ) 
  { 
    RingRecord emptyRecord;
    clearRingRecord(emptyRecord);
    char buffer[DATA_RECLEN_7];
    formatRingRecord(ringfiletype, buffer, sizeof(buffer), emptyRecord.date, emptyRecord.values);
    RingFile.print(buffer);
    if (slot < (RingFiles[ringfiletype].slots - 1) ) RingFile.print(",\n");

  }
  if (RingFile.size() != RingFiles[ringfiletype].f_len) {
    DebugTln(F("ringfile size incorrect"));
    // TODO: log this to the logfile.
  }
  RingFile.print("\n]}");
  RingFile.close();
  rngRememberHeader(ringfiletype, 0);
}

void createRingFile(String filename) 
{
  if (filename==RingFiles[0].filename) createRingFile(RINGHOURS);
  else if (filename==RingFiles[1].filename) createRingFile(RINGDAYS);
  else if (filename==RingFiles[2].filename) createRingFile(RINGMONTHS);
}

enum RngWorkerMode : uint8_t {
  RNG_WORKER_CURRENT_HOURS,
  RNG_WORKER_CURRENT_DAYS,
  RNG_WORKER_CURRENT_MONTHS,
  RNG_WORKER_PREV_HOURS,
  RNG_WORKER_PREV_DAYS,
  RNG_WORKER_PREV_MONTHS,
  RNG_WORKER_DST_GAP_HOURS
};

static volatile uint8_t rngWriteJobsPending = 0;

static const char* rngModeName(uint8_t mode) {
  switch ((RngWorkerMode)mode) {
    case RNG_WORKER_CURRENT_HOURS:  return "hours";
    case RNG_WORKER_CURRENT_DAYS:   return "days";
    case RNG_WORKER_CURRENT_MONTHS: return "months";
    case RNG_WORKER_PREV_HOURS:     return "prev-hours";
    case RNG_WORKER_PREV_DAYS:      return "prev-days";
    case RNG_WORKER_PREV_MONTHS:    return "prev-months";
    case RNG_WORKER_DST_GAP_HOURS:  return "dst-hours";
  }
  return "unknown";
}

static bool rngWritePending() {
  return rngWriteJobsPending > 0;
}

bool RngWritePending() {
  return rngWritePending();
}

uint8_t CalcSlotAt(E_ringfiletype ringfiletype, time_t slotTime, bool prev_slot)
{
  uint32_t nr = 0;
  if (ringfiletype == RINGMONTHS) nr = ((year(slotTime) - 1) * 12) + month(slotTime);
  else nr = slotTime / RingFiles[ringfiletype].seconds;
  if (prev_slot) nr--;
  uint8_t slot = nr % RingFiles[ringfiletype].slots;
#ifdef XTRA_LOG
  DebugTf("slot: Slot is [%d] nr is [%d]\r\n", slot, nr);
#endif

  return slot;
}

uint8_t CalcSlot(E_ringfiletype ringfiletype, bool prev_slot) 
{
  return CalcSlotAt(ringfiletype, actT, prev_slot);
}

uint8_t CalcSlot(E_ringfiletype ringfiletype, const char* Timestamp) 
{
  uint32_t  nr = 0;
  time_t    t1 = epoch(Timestamp, strlen(Timestamp), false);
  if (ringfiletype == RINGMONTHS ) nr = ( (year(t1) -1) * 12) + month(t1);    // eg: year(2023) * 12 = 24276 + month(9) = 202309
  else nr = t1 / RingFiles[ringfiletype].seconds;
  uint8_t slot = nr % RingFiles[ringfiletype].slots;
#ifdef XTRA_LOG
  DebugTf("slot: Slot is [%d] nr is [%d]\r\n", slot, nr);
#endif

  return slot;
}

// Ring files are fixed-width JSON arrays. Keep formatRingRecord(), DATA_RECLEN_*,
// and JSON_HEADER_LEN in sync before changing record formatting or seek offsets.
bool writeRingFileAtSlot(E_ringfiletype ringfiletype, uint8_t slot, const char *JsonRec, bool bWinterSummer, bool bPrevRecord) {
  if (!EnableHistory || !FSmounted) return false;
  if (slot >= RingFiles[ringfiletype].slots) return false;

  char key[9] = "";
  JsonDocument rec;
  char buffer[DATA_RECLEN_7];
  float values[RNG_DAYS_VALUE_COUNT] = {0.0f};
  int formattedLen = -1;

  // Parse an optional API record when supplied.
  bool hasJsonRec = (JsonRec && strlen(JsonRec) > 1);
  if (hasJsonRec) {
    DebugTraceTln(JsonRec);
    DeserializationError error = deserializeJson(rec, JsonRec);
    if (error) {
      DebugT(F("convert:Failed to deserialize RECORD: ")); Debugln(error.c_str());
      #ifdef XTRA_LOG
      LogFile("RNG: convert:Failed to deserialize RECORD", true);
      #endif
      return false;
    }
  }

#ifdef XTRA_LOG
  DebugT(F("read(): Ring file ")); Debugln(RingFiles[ringfiletype].filename);
#endif

  File RingFile = LittleFS.open(RingFiles[ringfiletype].filename, "r+");
  if (!RingFile || (RingFile.size() != RingFiles[ringfiletype].f_len)) {
    rngInvalidateHeader(ringfiletype);
    DebugT(F("open ring file FAILED!!! --> Bailout\r\n"));
    Debugln(RingFiles[ringfiletype].filename);
    #ifdef XTRA_LOG
    LogFile("RNG: open ring file FAILED!!! --> Bailout", true);
    #endif
    RingFile.close();
    return false;
  }

  // Keep actSlot in the header so the UI knows which slot represents "now".
  uint8_t actSlot = CalcSlot(ringfiletype, /*bPrev*/ false);
  if (rngShouldWriteHeader(ringfiletype, actSlot)) {
    snprintf(buffer, sizeof(buffer), "{\"actSlot\":%2d,\"data\":[\n", actSlot);
    RingFile.print(buffer);
    rngRememberHeader(ringfiletype, actSlot);
  }

  if (hasJsonRec) {
    strncpy(key, rec["recid"] | "", 8);
    key[8] = '\0';

    values[0] = (float)(rec["edt1"] | 0.0f);
    values[1] = (float)(rec["edt2"] | 0.0f);
    values[2] = (float)(rec["ert1"] | 0.0f);
    values[3] = (float)(rec["ert2"] | 0.0f);
    values[4] = (float)(rec["gdt"]  | 0.0f);
    values[5] = (float)(rec["wtr"]  | 0.0f);
    if (ringValueCount(ringfiletype) > RING_DEFAULT_VALUE_COUNT) {
      values[6] = (float)(rec["solar"] | 0.0f);
    }

    formattedLen = formatRingRecord(ringfiletype, buffer, sizeof(buffer), key, values);
  } else {
    // Current meter snapshot.
    strncpy(key, actTimestamp, 8);
    key[8] = '\0';
    if (bWinterSummer) { key[6] = '0'; key[7] = '2'; }
    values[0] = (float)DSMRdata.energy_delivered_tariff1;
    values[1] = (float)DSMRdata.energy_delivered_tariff2;
    values[2] = (float)DSMRdata.energy_returned_tariff1;
    values[3] = (float)DSMRdata.energy_returned_tariff2;
    values[4] = (float)gasDelivered;
    values[5] = mbusWater ? (float)waterDelivered
                          : (float)P1Status.wtr_m3 + (float)P1Status.wtr_l / 1000.0f;
    if (ringValueCount(ringfiletype) > RING_DEFAULT_VALUE_COUNT) {
      values[6] = bPrevRecord && solarDailyAvailable() ? 0.0f : currentSolarDailyKwh();
    }

    formattedLen = formatRingRecord(ringfiletype, buffer, sizeof(buffer), key, values);
  }

  uint16_t offset = (slot * ringRecordLen(ringfiletype)) + JSON_HEADER_LEN;
  RingFile.seek(offset, SeekSet);

  size_t writeLen = finishRingRecord(ringfiletype, slot, buffer, sizeof(buffer), formattedLen);
  size_t bytesWritten = writeLen ? RingFile.write((const uint8_t*)buffer, writeLen) : 0;
  if (bytesWritten != writeLen || writeLen == 0) {
    DebugTf("ERROR! slot[%02u]: written [%ld] bytes but should have been [%u]\r\n",
            (unsigned)slot, (long)bytesWritten, (unsigned)writeLen);
  }

  RingFile.close();
  return writeLen > 0 && bytesWritten == writeLen;
}


bool writeRingFile(E_ringfiletype ringfiletype, const char *JsonRec, bool bPrev) {
  if (!EnableHistory || !FSmounted) return false;
  if (JsonRec && strlen(JsonRec) > 1) {
    JsonDocument rec;
    if (deserializeJson(rec, JsonRec)) return false;

    char key[9] = "";
    strncpy(key, rec["recid"] | "", 8);
    key[8] = '\0';

    uint8_t slot = CalcSlot(ringfiletype, key);
    return writeRingFileAtSlot(ringfiletype, slot, JsonRec, false, false);
  }

  uint8_t slot = CalcSlot(ringfiletype, bPrev);
  return writeRingFileAtSlot(ringfiletype, slot, nullptr, false, bPrev);
}

ApiResponse historyMonthsApiResponse(const String& body) {
  if (writeRingFile(RINGMONTHS, body.c_str(), false)) {
    return {200, "application/json", body};
  }
  return {500, "application/json", body};
}

static bool writeRingValuesAtSlot(E_ringfiletype ringfiletype,
                                  uint8_t slot,
                                  time_t actSlotTime,
                                  const char* keyIn,
                                  const float* valuesIn) {
  if (!EnableHistory || !FSmounted) return false;
  if (slot >= RingFiles[ringfiletype].slots) return false;

  char key[9] = "";
  char buffer[DATA_RECLEN_7];
  float values[RNG_DAYS_VALUE_COUNT] = {0.0f};

  strlcpy(key, keyIn ? keyIn : "", sizeof(key));
  for (uint8_t i = 0; i < ringValueCount(ringfiletype); i++) values[i] = valuesIn[i];

#ifdef XTRA_LOG
  DebugT(F("read(): Ring file ")); Debugln(RingFiles[ringfiletype].filename);
#endif

  File RingFile = LittleFS.open(RingFiles[ringfiletype].filename, "r+");
  if (!RingFile || (RingFile.size() != RingFiles[ringfiletype].f_len)) {
    rngInvalidateHeader(ringfiletype);
    DebugT(F("open ring file FAILED!!! --> Bailout\r\n"));
    Debugln(RingFiles[ringfiletype].filename);
#ifdef XTRA_LOG
    LogFile("RNG: open ring file FAILED!!! --> Bailout", true);
#endif
    RingFile.close();
    return false;
  }

  // Automatic history updates must never lower an already saved daily yield.
  // Read the actual slot: this also works after reboot and for FirstUse backfill.
  // Explicit API edits use writeRingFileAtSlot() and remain editable.
  if (ringfiletype == RINGDAYS) {
    const uint16_t offset = slot * ringRecordLen(ringfiletype) + JSON_HEADER_LEN;
    char stored[DATA_RECLEN_7] = {};
    const size_t objectLen = ringRecordLen(ringfiletype) - 2;
    JsonDocument oldRecord;
    if (!RingFile.seek(offset, SeekSet) ||
        RingFile.readBytes(stored, objectLen) != objectLen ||
        deserializeJson(oldRecord, stored)) {
      RingFile.close();
      DebugTln(F("RNG: cannot read day slot; preserving existing history"));
      return false;
    }
    const char* oldDate = oldRecord["date"] | "";
    if (strlen(oldDate) == 8 && strncmp(key, oldDate, 6) == 0) {
      if (values[6] >= 0) values[6] = fmaxf(values[6], oldRecord["values"][6] | 0.0f);
    }
    RingFile.seek(0, SeekSet);
  }

  uint8_t actSlot = CalcSlotAt(ringfiletype, actSlotTime, false);
  if (rngShouldWriteHeader(ringfiletype, actSlot)) {
    snprintf(buffer, sizeof(buffer), "{\"actSlot\":%2d,\"data\":[\n", actSlot);
    RingFile.print(buffer);
    rngRememberHeader(ringfiletype, actSlot);
  }

  int formattedLen = formatRingRecord(ringfiletype, buffer, sizeof(buffer), key, values);

  uint16_t offset = (slot * ringRecordLen(ringfiletype)) + JSON_HEADER_LEN;
  RingFile.seek(offset, SeekSet);

  size_t writeLen = finishRingRecord(ringfiletype, slot, buffer, sizeof(buffer), formattedLen);
  size_t bytesWritten = writeLen ? RingFile.write((const uint8_t*)buffer, writeLen) : 0;
  if (bytesWritten != writeLen || writeLen == 0) {
    DebugTf("ERROR! slot[%02u]: written [%ld] bytes but should have been [%u]\r\n",
            (unsigned)slot, (long)bytesWritten, (unsigned)writeLen);
  }

  RingFile.close();
  return writeLen > 0 && bytesWritten == writeLen;
}

static bool writeRingSnapshotAtSlot(const WorkerRngPayload& snapshot,
                                    E_ringfiletype ringfiletype,
                                    uint8_t slot,
                                    const char* keyIn,
                                    bool bWinterSummer,
                                    bool bPrevRecord) {
  char key[9] = "";
  float values[RNG_DAYS_VALUE_COUNT] = {0.0f};

  strlcpy(key, keyIn ? keyIn : "", sizeof(key));
  if (bWinterSummer) { key[6] = '0'; key[7] = '2'; }

  for (uint8_t i = 0; i < ringValueCount(ringfiletype); i++) values[i] = snapshot.values[i];
  if (ringValueCount(ringfiletype) > RING_DEFAULT_VALUE_COUNT && bPrevRecord && values[6] >= 0)
    values[6] = 0.0f;

  return writeRingValuesAtSlot(ringfiletype, slot, snapshot.actT, key, values);
}


static void rngKeyFromTimestamp(char* key, size_t keySize, const char* timestamp) {
  strlcpy(key, timestamp ? timestamp : "", keySize);
  if (keySize > 8) key[8] = '\0';
}

static void rngPrevMonthKey(char* key, size_t keySize, const char* dsmrTimestamp) {
  int yr = YearFromTimestamp(String(dsmrTimestamp ? dsmrTimestamp : "").c_str());
  int mth = MonthFromTimestamp(String(dsmrTimestamp ? dsmrTimestamp : "").c_str());
  if (mth == 1) {
    mth = 12;
    yr--;
  } else {
    mth--;
  }
  snprintf(key, keySize, "%02u%02u2823",
           (unsigned)(yr % 100),
           (unsigned)constrain(mth, 1, 12));
}

static bool rngWritePrevSnapshotRecord(const WorkerRngPayload& snapshot, E_ringfiletype ringfiletype) {
  char key[9] = "";
  switch (ringfiletype) {
    case RINGHOURS:
      {
        char ts[20] = "";
        epochToTimestamp(snapshot.newT - 3600, ts, sizeof(ts));
        rngKeyFromTimestamp(key, sizeof(key), ts);
      }
      break;
    case RINGDAYS:
      {
        char ts[20] = "";
        epochToTimestamp(snapshot.newT - 86400, ts, sizeof(ts));
        rngKeyFromTimestamp(key, sizeof(key), ts);
      }
      break;
    case RINGMONTHS:
      rngPrevMonthKey(key, sizeof(key), snapshot.dsmrTimestamp);
      break;
  }

  uint8_t slot = CalcSlotAt(ringfiletype, snapshot.actT, true);
  return writeRingSnapshotAtSlot(snapshot, ringfiletype, slot, key, false, true);
}

static bool rngWriteCurrentSnapshotRecord(const WorkerRngPayload& snapshot, E_ringfiletype ringfiletype) {
  char key[9] = "";
  rngKeyFromTimestamp(key, sizeof(key), snapshot.actTimestamp);
  uint8_t slot = CalcSlotAt(ringfiletype, snapshot.actT, false);
  return writeRingSnapshotAtSlot(snapshot, ringfiletype, slot, key, false, false);
}

void RngWriteFromWorker(const WorkerRngPayload& snapshot) {
  CrashLogMark("rng-write", __LINE__);
  // Ring writes can touch flash and parse/format JSON, so they run from the worker
  // queue instead of the P1 reader path.
  if (!EnableHistory) {
    if (rngWriteJobsPending > 0) rngWriteJobsPending = rngWriteJobsPending - 1;
    return;
  }

  bool written = false;
  switch ((RngWorkerMode)snapshot.mode) {
    case RNG_WORKER_CURRENT_HOURS:
      written = rngWriteCurrentSnapshotRecord(snapshot, RINGHOURS);
      break;
    case RNG_WORKER_CURRENT_DAYS:
      written = rngWriteCurrentSnapshotRecord(snapshot, RINGDAYS);
      break;
    case RNG_WORKER_CURRENT_MONTHS:
      written = rngWriteCurrentSnapshotRecord(snapshot, RINGMONTHS);
      break;
    case RNG_WORKER_PREV_HOURS:
      written = rngWritePrevSnapshotRecord(snapshot, RINGHOURS);
      break;
    case RNG_WORKER_PREV_DAYS:
      written = rngWritePrevSnapshotRecord(snapshot, RINGDAYS);
      break;
    case RNG_WORKER_PREV_MONTHS:
      written = rngWritePrevSnapshotRecord(snapshot, RINGMONTHS);
      break;
    case RNG_WORKER_DST_GAP_HOURS:
      {
        char key[9] = "";
        rngKeyFromTimestamp(key, sizeof(key), snapshot.actTimestamp);
        uint8_t slot = CalcSlotAt(RINGHOURS, snapshot.actT, false);
        slot = (slot + 1) % RingFiles[RINGHOURS].slots;
        written = writeRingSnapshotAtSlot(snapshot, RINGHOURS, slot, key, true, false);
        DebugTln(F("DST gap fix"));
      }
      break;
  }

  if (snapshot.lastInBatch) P1SetDevFirstUse(false);
  if (rngWriteJobsPending > 0) rngWriteJobsPending = rngWriteJobsPending - 1;
  DebugTf("RNG write %s: %s key=%-8.8s pending=%u\r\n",
          rngModeName(snapshot.mode), written ? "ok" : "FAILED",
          snapshot.actTimestamp, rngWriteJobsPending);

#ifdef XTRA_LOG
  if (!rngWritePending()) LogFile("RNG: all files written", true);
#endif
}

void writeRingFiles() {
  if (!EnableHistory || ((telegramCount - telegramErrors ) < 2) ) {
#ifdef XTRA_LOG  
    LogFile("RNG: exit before writing",true);
#endif    
    return;
  }

  if (rngWritePending()) {
    DebugTf("RNG hour write skipped: previous batch pending=%u old=%s new=%s\r\n",
            rngWriteJobsPending, actTimestamp, DSMRdata.timestamp.c_str());
    return;
  }

  WorkerRngPayload snapshot = {};
  snapshot.actT = actT;
  snapshot.newT = newT;
  strlcpy(snapshot.actTimestamp, actTimestamp, sizeof(snapshot.actTimestamp));
  strlcpy(snapshot.dsmrTimestamp, DSMRdata.timestamp.c_str(), sizeof(snapshot.dsmrTimestamp));
  snapshot.values[0] = (float)DSMRdata.energy_delivered_tariff1;
  snapshot.values[1] = (float)DSMRdata.energy_delivered_tariff2;
  snapshot.values[2] = (float)DSMRdata.energy_returned_tariff1;
  snapshot.values[3] = (float)DSMRdata.energy_returned_tariff2;
  snapshot.values[4] = (float)gasDelivered;
  snapshot.values[5] = mbusWater ? (float)waterDelivered
                                 : (float)P1Status.wtr_m3 + (float)P1Status.wtr_l / 1000.0f;
  const uint32_t solarWh = totalSolarDailyWhForTimestamp(snapshot.actTimestamp);
  snapshot.values[6] = solarWh == UINT32_MAX ? -1.0f : solarWh / 1000.0f;
  updateDashDayHistoryFromSnapshot(snapshot.actTimestamp, snapshot.dsmrTimestamp, snapshot.values);

  RngWorkerMode modes[7];
  uint8_t jobCount = 0;
  if (P1Status.FirstUse) {
    modes[jobCount++] = RNG_WORKER_PREV_HOURS;
    modes[jobCount++] = RNG_WORKER_PREV_DAYS;
    modes[jobCount++] = RNG_WORKER_PREV_MONTHS;
  }
  modes[jobCount++] = RNG_WORKER_CURRENT_HOURS;
  modes[jobCount++] = RNG_WORKER_CURRENT_DAYS;
  modes[jobCount++] = RNG_WORKER_CURRENT_MONTHS;
  if (hour(actT) == 1 && hour(newT) == 3) modes[jobCount++] = RNG_WORKER_DST_GAP_HOURS;

  if (!WorkerHasCapacity(WORKER_PRIO_LOW, jobCount)) {
    DebugTf("RNG hour write skipped: queue capacity jobs=%u old=%s new=%s\r\n",
            jobCount, actTimestamp, DSMRdata.timestamp.c_str());
    LogFile("RNG: queue full, write skipped", true);
    return;
  }

  DebugTf("RNG hour transition: old=%s new=%s jobs=%u\r\n",
          snapshot.actTimestamp, snapshot.dsmrTimestamp, jobCount);
  rngWriteJobsPending = jobCount;
  for (uint8_t i = 0; i < jobCount; i++) {
    WorkerRngPayload jobPayload = snapshot;
    jobPayload.mode = modes[i];
    jobPayload.lastInBatch = (i == jobCount - 1);
    if (!WorkerEnqueueRngWrite(jobPayload)) {
      rngWriteJobsPending = 0;
      LogFile("RNG: queue full, write skipped", true);
      return;
    }
  }
  
}
 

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
