"""Exercise the simulator over real local TCP connections, without dependencies."""
import importlib.util
import json
from pathlib import Path
import socket
import struct
import tempfile
import threading
import unittest

SPEC = importlib.util.spec_from_file_location(
    "simulator", Path(__file__).resolve().parents[1] / "tools/solaredge_modbus_simulator.py")
sim = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sim)


def request(address, count=1, transaction=42, function=3):
    return struct.pack(">HHHBBHH", transaction, 0, 6, 1, function, address, count)


def response(sock, transaction=42):
    header = sim.receive_exact(sock, 7)
    tid, protocol, length, unit = struct.unpack(">HHHB", header)
    assert (tid, protocol, unit) == (transaction, 0, 1)
    return sim.receive_exact(sock, length - 1)


class SimulatorTest(unittest.TestCase):
    def setUp(self):
        self.model = sim.Model()
        self.server = sim.Server(("127.0.0.1", 0), self.model)
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def connect(self):
        return socket.create_connection(self.server.server_address, timeout=2)

    def test_fragmented_and_pipelined_requests(self):
        with self.connect() as sock:
            data = request(40083, 2)
            sock.sendall(data[:4])
            sock.sendall(data[4:] + request(40093, 3, 43))
            self.assertEqual(response(sock), bytes.fromhex("03 04 09 C4 00 00"))
            # Lifetime counter: 22,268,460 Wh, high word first, exponent zero.
            self.assertEqual(response(sock, 43), bytes.fromhex("03 06 01 53 CA 2C 00 00"))

    def test_battery_and_pv_concurrent_connections(self):
        self.model.scenario = "discharging"
        with self.connect() as pv, self.connect() as battery:
            pv.sendall(request(40083))
            battery.sendall(request(57716, 2))
            self.assertEqual(response(pv), bytes.fromhex("03 02 04 B0"))
            # -1200.0 float32 = C4960000, transmitted low word first.
            self.assertEqual(response(battery), bytes.fromhex("03 04 00 00 C4 96"))
            battery.sendall(request(57732, 4))
            self.assertEqual(response(battery), bytes.fromhex("03 08 00 00 42 5C 00 04 00 00"))

    def test_exceptions_and_connection_stays_usable(self):
        with self.connect() as sock:
            for packet, expected in (
                (request(40083, function=6), b"\x86\x01"),
                (request(123), b"\x83\x02"),
                (request(40083, 0), b"\x83\x03"),
                (request(40083, 126), b"\x83\x03"),
            ):
                sock.sendall(packet)
                self.assertEqual(response(sock), expected)
            sock.sendall(request(40083))
            self.assertEqual(response(sock), bytes.fromhex("03 02 09 C4"))

    def test_live_state_file_and_negative_ac(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            self.model.state_file = path
            path.write_text(json.dumps(sim.SCENARIOS["grid-charging"]))
            with self.connect() as sock:
                sock.sendall(request(40083))
                self.assertEqual(response(sock), bytes.fromhex("03 02 FC 18"))
                path.write_text('{"ac_w": 99999}')
                sock.sendall(request(40083))
                self.assertEqual(response(sock), b"\x83\x04")
                path.write_text('{"ac_w": 0}')
                sock.sendall(request(40083))
                self.assertEqual(response(sock), bytes.fromhex("03 02 00 00"))

    def test_wrong_unit_and_invalid_header(self):
        with self.connect() as sock:
            packet = bytearray(request(40083))
            packet[6] = 2
            sock.sendall(packet)
            sock.settimeout(0.1)
            with self.assertRaises(socket.timeout):
                sock.recv(1)
            sock.settimeout(2)
            sock.sendall(request(40083))
            self.assertEqual(response(sock), bytes.fromhex("03 02 09 C4"))
        with self.connect() as sock:
            sock.sendall(struct.pack(">HHHB", 42, 0, 0, 1))
            self.assertEqual(sock.recv(1), b"")

    def test_lifetime_energy_and_cycle(self):
        clock = [0.0]
        model = sim.Model(clock=lambda: clock[0])
        model.registers()
        clock[0] = 3600
        registers, _, _ = model.registers()
        self.assertEqual((registers[40093] << 16) | registers[40094], 22270960)
        model.scenario = "grid-charging"
        model.registers()
        clock[0] += 3600
        self.assertEqual(model.registers()[0][40094], registers[40094])
        cycle = sim.Model(cycle_seconds=60, clock=lambda: clock[0])
        clock[0] += 60
        self.assertEqual(cycle.registers()[1], "charging")


if __name__ == "__main__":
    unittest.main()
