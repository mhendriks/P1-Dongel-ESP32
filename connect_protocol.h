#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace druppelteller {
constexpr uint8_t MAGIC = 0xD7;
constexpr uint8_t VERSION = 2;
constexpr uint8_t BROADCAST[6] = {255, 255, 255, 255, 255, 255};
constexpr uint32_t PAIR_WINDOW_MS = 60000;
constexpr uint32_t HEARTBEAT_MS = 15000;
constexpr uint32_t STALE_MS = 45000;
constexpr uint64_t MAX_MILLILITERS = 100000000000ULL;

enum Type : uint8_t { PAIR_REQUEST = 1, PAIR_REPLY, READING, PROBE, OFFER };

struct Header {
  uint8_t magic = MAGIC;
  uint8_t version = VERSION;
  uint8_t type;
};

struct PeerAddresses {
  uint8_t sta[6]{};
  uint8_t ap[6]{};

  bool matches(const uint8_t *address) const {
    return std::memcmp(sta, address, 6) == 0 || std::memcmp(ap, address, 6) == 0;
  }
};

inline bool unicast(const uint8_t *address) {
  constexpr uint8_t zero[6]{};
  return (address[0] & 1) == 0 && std::memcmp(address, zero, 6) != 0;
}

struct Probe {
  Header header{MAGIC, VERSION, PROBE};
  uint8_t nonce[4]{};
  uint8_t reconnect = 0;
};

struct Offer {
  Header header{MAGIC, VERSION, OFFER};
  uint8_t nonce[4]{};
  uint8_t target[6]{};
  uint8_t channel = 0;
};

struct PairRequest {
  Header header{MAGIC, VERSION, PAIR_REQUEST};
  uint8_t nonce[4]{};
  PeerAddresses sender;
};

struct PairReply {
  Header header{MAGIC, VERSION, PAIR_REPLY};
  uint8_t nonce[4]{};
  uint8_t target[6]{};
};

struct Reading {
  Header header{MAGIC, VERSION, READING};
  uint8_t milliliters[8]{};
  uint8_t valid = 0;
};

static_assert(sizeof(Probe) == 8 && sizeof(Offer) == 14 && sizeof(PairRequest) == 19 && sizeof(PairReply) == 13 && sizeof(Reading) == 12,
              "Unexpected Druppelteller wire format");

template<typename Packet>
bool decode(const uint8_t *data, size_t size, Packet &packet) {
  if (size != sizeof(Packet) || data[0] != MAGIC || data[1] != VERSION || data[2] != packet.header.type)
    return false;
  std::memcpy(&packet, data, size);
  return true;
}

template<size_t Size>
void put_number(uint8_t (&bytes)[Size], uint64_t value) {
  for (auto &byte : bytes) {
    byte = static_cast<uint8_t>(value);
    value >>= 8;
  }
}

template<size_t Size>
uint64_t get_number(const uint8_t (&bytes)[Size]) {
  uint64_t value = 0;
  for (size_t i = Size; i > 0; --i)
    value = (value << 8) | bytes[i - 1];
  return value;
}
}
