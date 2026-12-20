#pragma once

#include <esp_wifi.h>
#include "connect_protocol.h"

namespace druppelteller_receiver {
using namespace druppelteller;

static portMUX_TYPE inbox_lock = portMUX_INITIALIZER_UNLOCKED;
template<typename Packet>
struct Inbox {
  Packet packet;
  uint8_t source[6]{};
  bool pending = false;
};
static Inbox<Probe> probes;
static Inbox<PairRequest> requests;
static Inbox<Reading> readings;
static PeerAddresses paired_peer;
static uint32_t last_valid = 0;
static uint32_t last_contact = 0;
static bool has_contact = false;
static bool stale = true;
static bool loaded = false;
static bool has_reading = false;
static bool previous_water_enabled = false;

static void load_peer() {
  if (loaded) return;
  loaded = true;
  Preferences storage;
  if (storage.begin("druppelteller", true)) {
    storage.getBytes("peer", &paired_peer, sizeof(paired_peer));
    storage.end();
  }
}

static bool paired() {
  load_peer();
  return unicast(paired_peer.sta) && unicast(paired_peer.ap);
}

static const char* link_status() {
  if (!paired()) return "unconnected";
  if (!has_contact || millis() - last_contact >= STALE_MS) return "paired, disconnected";
  if (mbusWater) return "connected, M-Bus active";
  return stale ? "connected, waiting for a valid meter reading" : "connected";
}

static bool clear_peer() {
  if (!paired()) return true;
  Preferences storage;
  if (!storage.begin("druppelteller")) return false;
  const bool removed = storage.remove("peer");
  storage.end();
  if (!removed) return false;

  paired_peer = {};
  if (has_reading && !mbusWater)
    WtrMtr = previous_water_enabled;
  has_reading = false;
  stale = true;
  has_contact = false;
  portENTER_CRITICAL(&inbox_lock);
  requests.pending = probes.pending = readings.pending = false;
  portEXIT_CRITICAL(&inbox_lock);
  Debugln("Druppelteller: peer removed");
  return true;
}

static bool available_for(const uint8_t *address) {
  if (paired())
    return paired_peer.matches(address);
  return !mbusWater && !WtrMtr;
}

template<typename Packet>
static void enqueue(Inbox<Packet> &inbox, const Packet &packet, const uint8_t *source) {
  portENTER_CRITICAL(&inbox_lock);
  inbox.packet = packet;
  memcpy(inbox.source, source, 6);
  inbox.pending = true;
  portEXIT_CRITICAL(&inbox_lock);
}

static bool receive(const esp_now_recv_info_t *info, const uint8_t *bytes, int len) {
  if (len <= 0 || bytes[0] != MAGIC)
    return false;
  Probe probe;
  PairRequest request;
  Reading reading;
  if (decode(bytes, len, probe) && probe.reconnect <= 1 && unicast(info->src_addr) &&
      (probe.reconnect == 0 || unicast(info->des_addr))) {
    enqueue(probes, probe, info->src_addr);
  } else if (decode(bytes, len, request) && unicast(info->des_addr) && request.sender.matches(info->src_addr) &&
      unicast(request.sender.sta) && unicast(request.sender.ap)) {
    enqueue(requests, request, info->src_addr);
  } else if (decode(bytes, len, reading) && unicast(info->des_addr) && reading.valid <= 1) {
    enqueue(readings, reading, info->src_addr);
  }
  return true;
}

static void handle() {
  load_peer();
  const auto now_ms = millis();
  portENTER_CRITICAL(&inbox_lock);
  const auto probe = probes;
  const auto request = requests;
  const auto reading = readings;
  probes.pending = requests.pending = readings.pending = false;
  portEXIT_CRITICAL(&inbox_lock);

  const bool stored_peer_probed = probe.pending && paired() && paired_peer.matches(probe.source);
  const bool peer_is_searching = stored_peer_probed && !probe.packet.reconnect;
  if (peer_is_searching) {
    // The device forgot its peer. Keep our reservation, but do not count discovery as contact.
    has_contact = false;
    stale = true;
  }

  if (probe.pending && available_for(probe.source) && (!probe.packet.reconnect || stored_peer_probed)) {
    if (stored_peer_probed && probe.packet.reconnect) {
      has_contact = true;
      last_contact = now_ms;
    }
    uint8_t channel = 0;
    wifi_second_chan_t second{};
    if (esp_wifi_get_channel(&channel, &second) == ESP_OK && channel) {
      Offer offer;
      memcpy(offer.nonce, probe.packet.nonce, sizeof(offer.nonce));
      memcpy(offer.target, probe.source, sizeof(offer.target));
      offer.channel = channel;
      esp_now_send(BROADCAST, reinterpret_cast<const uint8_t *>(&offer), sizeof(offer));
    }
  }

  if (request.pending && available_for(request.source)) {
    const auto &sender = request.packet.sender;
    const bool same_peer = paired() && memcmp(&sender, &paired_peer, sizeof(sender)) == 0;
    if (paired() && !same_peer) return;
    bool saved = same_peer;
    if (!same_peer) {
      Preferences storage;
      if (storage.begin("druppelteller")) {
        saved = storage.putBytes("peer", &sender, sizeof(sender)) == sizeof(sender);
        storage.end();
      }
      if (saved) {
        paired_peer = sender;
        Debugln("Druppelteller: peer saved");
      }
    }
    if (saved) {
      PairReply reply;
      memcpy(reply.nonce, request.packet.nonce, sizeof(reply.nonce));
      memcpy(reply.target, request.source, sizeof(reply.target));
      esp_now_send(BROADCAST, reinterpret_cast<const uint8_t *>(&reply), sizeof(reply));
    }
    // A pairing request and a reading from the previous peer can arrive together.
    if (!same_peer) return;
  }

  if (reading.pending && !peer_is_searching && paired() && paired_peer.matches(reading.source)) {
    has_contact = true;
    last_contact = now_ms;
    if (reading.packet.valid) {
      const auto ml = get_number(reading.packet.milliliters);
      if (ml <= MAX_MILLILITERS) {
        const auto liters = static_cast<uint32_t>((ml + 500) / 1000);
        const uint32_t previous = P1Status.wtr_m3 * 1000U + P1Status.wtr_l;
        if (!mbusWater && liters >= previous) {
          if (!has_reading)
            previous_water_enabled = WtrMtr;
          if (!WtrMtr && previous == 0)
            dataYesterday.water = liters;
          P1Status.wtr_m3 = liters / 1000;
          P1Status.wtr_l = liters % 1000;
          waterDelivered = liters / 1000.0;
          if (!has_reading || previous != liters)
            waterDeliveredTimestamp = actTimestamp;
          WtrMtr = true;
          has_reading = true;
          last_valid = now_ms;
          if (stale) Debugln("Druppelteller: receiving valid readings");
          stale = false;
        }
      }
    } else if (!stale) {
      Debugln("Druppelteller: invalid measurement; keeping last stand");
      stale = true;
    }
  }
  if (!stale && now_ms - last_valid >= STALE_MS) {
    Debugln("Druppelteller: no valid reading for 45 s; keeping last stand");
    stale = true;
  }
}
}
