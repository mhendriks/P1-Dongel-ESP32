#!/usr/bin/env python3
"""Read-only Modbus TCP fixture for the dongle's SolarEdge PV/battery presets.

Uses only Python's standard library. See docs/SOLAREDGE_SIMULATOR.md.
This emulates the mapped registers, not a complete SunSpec inverter.
"""

import argparse
import json
import logging
import math
from pathlib import Path
import socketserver
import struct
import threading
import time


# Battery sign matches the dongle convention: positive charging, negative discharging.
# AC is an explicit test value, not derived from DC power or battery power.
SCENARIOS = {
    "pv": {"ac_w": 2500, "battery_w": 0, "soc": 60, "state": 7},
    "charging": {"ac_w": 1500, "battery_w": 1000, "soc": 65, "state": 3},
    "discharging": {"ac_w": 1200, "battery_w": -1200, "soc": 55, "state": 4},
    "night": {"ac_w": 0, "battery_w": 0, "soc": 50, "state": 7},
    "grid-charging": {"ac_w": -1000, "battery_w": 1000, "soc": 45, "state": 3},
}


def words32(value, floating=False):
    high, low = struct.unpack(">HH", struct.pack(">f" if floating else ">I", value))
    return [low, high]  # SolarEdge battery registers: little word first.


class Model:
    def __init__(self, scenario="pv", cycle_seconds=0, state_file=None, clock=time.monotonic):
        self.scenario = scenario
        self.cycle_seconds = cycle_seconds
        self.state_file = Path(state_file) if state_file else None
        self.clock = clock
        self.started = self.last_update = clock()
        self.energy_wh = 22268460.0
        self.previous_ac_w = 0
        self.lock = threading.Lock()

    def registers(self):
        with self.lock:
            now = self.clock()
            # Integrate the previous sample; never decrease lifetime AC energy.
            self.energy_wh += max(0, self.previous_ac_w) * (now - self.last_update) / 3600
            self.last_update = now
            name = self.scenario
            if self.cycle_seconds:
                names = list(SCENARIOS)
                name = names[int((now - self.started) / self.cycle_seconds) % len(names)]
            state = dict(SCENARIOS[name])
            if self.state_file:
                # Read on every request so a test can change values without reconnecting.
                overrides = json.loads(self.state_file.read_text())
                if not isinstance(overrides, dict) or set(overrides) - set(state):
                    raise ValueError("state file expects ac_w, battery_w, soc and/or state")
                state.update(overrides)
            ac = state["ac_w"]
            if not isinstance(ac, int) or not -32767 <= ac <= 32767:
                raise ValueError("ac_w must be an integer from -32767 to 32767")
            if not isinstance(state["state"], int) or not 0 <= state["state"] <= 0xFFFFFFFF:
                raise ValueError("state must be a uint32")
            if not math.isfinite(state["soc"]) or not 0 <= state["soc"] <= 100:
                raise ValueError("soc must be from 0 to 100")
            if not math.isfinite(state["battery_w"]):
                raise ValueError("battery_w must be finite")
            self.previous_ac_w = ac
            energy = int(self.energy_wh) & 0xFFFFFFFF
            result = {40083: ac & 0xFFFF, 40084: 0,
                      40093: energy >> 16, 40094: energy & 0xFFFF, 40095: 0}
            for address, values in (
                (57716, words32(state["battery_w"], True)),
                (57732, words32(state["soc"], True)),
                (57734, words32(state["state"])),
            ):
                result.update({address + i: value for i, value in enumerate(values)})
            return result, name, state


def receive_exact(sock, count):
    data = bytearray()
    while len(data) < count:
        chunk = sock.recv(count - len(data))
        if not chunk:
            return None
        data.extend(chunk)
    return bytes(data)


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.settimeout(30)
        try:
            while True:
                header = receive_exact(self.request, 7)
                if header is None:
                    return
                transaction, protocol, length, unit = struct.unpack(">HHHB", header)
                if protocol != 0 or not 2 <= length <= 254:
                    return
                pdu = receive_exact(self.request, length - 1)
                if pdu is None:
                    return
                # A nonmatching unit ID receives no answer, like an absent device.
                if unit != self.server.unit_id:
                    logging.warning("Ignored unit=%s (expected %s)", unit, self.server.unit_id)
                    continue
                response = self.reply(pdu)
                self.request.sendall(struct.pack(">HHHB", transaction, 0, len(response) + 1, unit)
                                     + response)
        except (OSError, TimeoutError):
            return

    def reply(self, pdu):
        function = pdu[0]
        if function != 3:
            return bytes([function | 0x80, 1])  # Illegal function; no writes supported.
        if len(pdu) != 5:
            return bytes([0x83, 3])
        address, count = struct.unpack(">HH", pdu[1:])
        if not 1 <= count <= 125:
            return bytes([0x83, 3])
        try:
            registers, scenario, state = self.server.model.registers()
        except (OSError, ValueError, TypeError, OverflowError) as error:
            logging.error("Invalid simulation state: %s", error)
            return bytes([0x83, 4])
        if any(address + i not in registers for i in range(count)):
            logging.warning("Unknown register range %s + %s", address, count)
            return bytes([0x83, 2])
        words = [registers[address + i] for i in range(count)]
        logging.info("%s FC03 reg=%s count=%s raw=%s scenario=%s AC=%sW battery=%sW SOC=%s%% state=%s",
                     self.client_address[0], address, count,
                     " ".join(f"{word:04X}" for word in words), scenario,
                     state["ac_w"], state["battery_w"], state["soc"], state["state"])
        return bytes([3, count * 2]) + struct.pack(f">{count}H", *words)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, address, model, unit_id=1):
        self.model = model
        self.unit_id = unit_id
        super().__init__(address, Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=1502)
    parser.add_argument("--unit-id", type=int, default=1)
    parser.add_argument("--scenario", choices=SCENARIOS, default="pv")
    parser.add_argument("--cycle-seconds", type=float, default=0,
                        help="Cycle through all scenarios; 0 keeps the selected scenario")
    parser.add_argument("--state-file", help="JSON overrides, reloaded for every request")
    args = parser.parse_args()
    if not 1 <= args.unit_id <= 247 or not 0 <= args.port <= 65535:
        parser.error("unit ID must be 1..247 and port 0..65535")
    if not math.isfinite(args.cycle_seconds) or args.cycle_seconds < 0:
        parser.error("cycle seconds must be finite and nonnegative")
    model = Model(args.scenario, args.cycle_seconds, args.state_file)
    try:
        model.registers()  # Validate the state before accepting connections.
    except (OSError, ValueError, TypeError, OverflowError) as error:
        parser.error(str(error))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    with Server((args.host, args.port), model, args.unit_id) as server:
        logging.info("SolarEdge fixture listening on %s:%s, unit=%s; Ctrl+C stops",
                     *server.server_address, args.unit_id)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
