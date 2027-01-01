// SolarEdge hybrids share an AC connection between PV and the battery.
// Integrate paired power samples separately from the AC lifetime counter.
struct HybridPvSample {
  double watts = 0;
  uint32_t atMs = 0;
  bool pending = false;
};

struct HybridPvDay {
  uint32_t date = 0;
  uint32_t source = 0;
  uint64_t twiceWattMilliseconds = 0;
};

struct HybridPvReadings {
  uint32_t actualW = UINT32_MAX;
  uint32_t dailyWh = UINT32_MAX;
  uint32_t date = 0;
  uint32_t atMs = 0;
};

static HybridPvSample hybridAcSample, hybridBatterySample;
static HybridPvDay hybridPvDay;
static bool hybridPvDayLoaded = false;
static HybridPvReadings hybridPvReadings;
static portMUX_TYPE hybridPvReadingsMux = portMUX_INITIALIZER_UNLOCKED;
static uint32_t hybridPvSavedMs = 0, hybridPvSavedWh = 0;
static constexpr uint32_t HYBRID_PV_CHECKPOINT_MS = 5 * 60 * 1000;
static constexpr uint32_t HYBRID_PV_TWICE_WATT_MS_PER_WH = 7200000;

static uint32_t hybridPvWholeWh() {
  const uint64_t wh = hybridPvDay.twiceWattMilliseconds / HYBRID_PV_TWICE_WATT_MS_PER_WH;
  return wh < UINT32_MAX ? uint32_t(wh) : UINT32_MAX - 1;
}

bool hybridPvEstimateEnabled() {
  return pvModbusConfig.enabled && connectorSolarEdgeHybrid(pvModbusConfig, victronModbusConfig);
}

static void publishHybridPvReadings(uint32_t actualW, uint32_t dailyWh, uint32_t date, uint32_t nowMs) {
  portENTER_CRITICAL(&hybridPvReadingsMux);
  hybridPvReadings = {actualW, dailyWh, date, nowMs};
  portEXIT_CRITICAL(&hybridPvReadingsMux);
}

void clearHybridPvSamples() {
  hybridAcSample.pending = hybridBatterySample.pending = false;
  publishHybridPvReadings(UINT32_MAX, UINT32_MAX, 0, 0);
  // Reload the checkpoint if the source changes, or after a restart.
  hybridPvDayLoaded = false;
}

static uint32_t hybridPvLocalDate() {
  const time_t local = now();
  return year(local) >= 2024 ? uint32_t(year(local)) * 10000 + month(local) * 100 + day(local) : 0;
}

static uint32_t hybridPvSource() {
  uint32_t hash = 2166136261UL;
  auto add = [&hash](const void* data, size_t size) {
    const uint8_t* bytes = static_cast<const uint8_t*>(data);
    while (size--) { hash ^= *bytes++; hash *= 16777619UL; }
  };
  add(pvModbusConfig.ip, strlen(pvModbusConfig.ip));
  add(&pvModbusConfig.port, sizeof(pvModbusConfig.port));
  add(&pvModbusConfig.id, sizeof(pvModbusConfig.id));
  for (const ConnectorField* field : {&pvModbusConfig.power, &victronModbusConfig.power}) {
    add(&field->scale, sizeof(field->scale));
    add(&field->swap, sizeof(field->swap));
    add(&field->sf, sizeof(field->sf));
  }
  return hash;
}

static uint32_t hybridPvPairTimeoutMs() {
  return uint32_t(max(pvModbusConfig.interval, victronModbusConfig.interval)) * 2000 + 1000;
}

static void pairHybridPvSamples(uint32_t nowMs) {
  if (!hybridAcSample.pending || !hybridBatterySample.pending) return;
  const uint32_t acAge = nowMs - hybridAcSample.atMs;
  const uint32_t batteryAge = nowMs - hybridBatterySample.atMs;
  const uint32_t skewLimit = min(10000UL,
      uint32_t(min(pvModbusConfig.interval, victronModbusConfig.interval)) * 1000UL + 1000UL);
  if (acAge > skewLimit || batteryAge > skewLimit) return;
  hybridAcSample.pending = hybridBatterySample.pending = false;

  uint32_t watts = uint32_t(round(fmax(0.0, hybridAcSample.watts + hybridBatterySample.watts)));
  // AC/DC measurement noise can leave a small positive remainder during discharge.
  if (hybridBatterySample.watts < 0 && watts <= 25) watts = 0;

  const uint32_t date = hybridPvLocalDate();
  uint32_t dailyWh = UINT32_MAX;
  if (date) {
    if (!hybridPvDayLoaded) {
      Preferences nvs;
      HybridPvDay saved;
      if (nvs.begin("pv-energy", true)) {
        nvs.getBytes("estimate-v1", &saved, sizeof(saved));
        nvs.end();
      }
      const uint32_t source = hybridPvSource();
      if (hybridPvDay.source != source || !hybridPvDay.date) {
        hybridPvDay = {date, source, 0};
        if (saved.date == date && saved.source == source &&
            saved.twiceWattMilliseconds / HYBRID_PV_TWICE_WATT_MS_PER_WH < UINT32_MAX) {
          hybridPvDay = saved;
        }
        hybridPvSavedWh = hybridPvWholeWh();
        hybridPvSavedMs = nowMs;
      }
      hybridPvDayLoaded = true;
    }

    const uint32_t elapsedMs = nowMs - hybridPvReadings.atMs;
    if (hybridPvDay.date != date) {
      hybridPvDay.date = date;
      hybridPvDay.twiceWattMilliseconds = 0;
      hybridPvSavedWh = 0;
      hybridPvSavedMs = nowMs;
    } else if (hybridPvReadings.date == date && elapsedMs <= hybridPvPairTimeoutMs()) {
      hybridPvDay.twiceWattMilliseconds += (uint64_t(hybridPvReadings.actualW) + watts) * elapsedMs;
    }
    dailyWh = hybridPvWholeWh();
    if (dailyWh != hybridPvSavedWh && nowMs - hybridPvSavedMs >= HYBRID_PV_CHECKPOINT_MS) {
      Preferences nvs;
      if (nvs.begin("pv-energy", false)) {
        if (nvs.putBytes("estimate-v1", &hybridPvDay, sizeof(hybridPvDay)) == sizeof(hybridPvDay))
          hybridPvSavedWh = dailyWh;
        nvs.end();
      }
      hybridPvSavedMs = nowMs;
    }
  }
  publishHybridPvReadings(watts, dailyWh, date, nowMs);
}

void sampleHybridAcPower(double powerW) {
  if (!hybridPvEstimateEnabled()) return;
  const uint32_t nowMs = millis();
  hybridAcSample = {powerW, nowMs, true};
  pairHybridPvSamples(nowMs);
}

void sampleHybridBatteryPower(double powerW, uint16_t state) {
  if (!hybridPvEstimateEnabled()) return;
  const auto& battery = victronModbusConfig;
  if (!battery.stateFromPower) {
    // The SolarEdge status gives the direction even if the register polarity
    // or the configured multiplier differs between installations.
    if (state == uint16_t(battery.charging)) powerW = fabs(powerW);
    else if (state == uint16_t(battery.discharging)) powerW = -fabs(powerW);
    else if (state == uint16_t(battery.idle) || fabs(powerW) <= 10) powerW = 0;
    else {
      hybridBatterySample.pending = false;
      publishHybridPvReadings(UINT32_MAX, UINT32_MAX, 0, 0);
      return;
    }
  }
  const uint32_t nowMs = millis();
  hybridBatterySample = {powerW, nowMs, true};
  pairHybridPvSamples(nowMs);
}

void readHybridPvEstimate(uint32_t& actualW, uint32_t& dailyWh) {
  // The web server and the P1 task read the same completed pair.
  portENTER_CRITICAL(&hybridPvReadingsMux);
  const HybridPvReadings readings = hybridPvReadings;
  portEXIT_CRITICAL(&hybridPvReadingsMux);
  if (readings.dailyWh == UINT32_MAX || readings.date != hybridPvLocalDate() ||
      uint32_t(millis() - readings.atMs) > hybridPvPairTimeoutMs()) {
    actualW = dailyWh = UINT32_MAX;
    return;
  }
  actualW = readings.actualW;
  dailyWh = readings.dailyWh;
}
