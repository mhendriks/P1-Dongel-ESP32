# Generic HTTP POST provisioning

HTTP POST is part of every 5.10.0 build and is inactive by default. Put a
`post.json` file on the dongle, then restart it. A valid file is copied to NVS
and removed from the filesystem, so API keys are not left in LittleFS.

```json
{
  "enabled": true,
  "provider": "generic",
  "url": "https://example.invalid/measurements",
  "interval": 300,
  "payload": 3,
  "auth": 1,
  "auth_key": "replace-me",
  "auth_name": "Authorization",
  "extra_header_name": "X-MAC-Address",
  "extra_header_value": "{mac}",
  "accept_interval": false
}
```

`provider` is `generic`, `kemp`, `meent`, or `powerc`. All payloads include
cumulative energy readings (`t1`, `t2`, `t1r`, `t2r`) in Wh.
`payload` values `0` and `1` select the base message; `2` and `3` additionally
include voltage and sag/swell counters. `auth` is `0` (none), `1` (Bearer), `2` (named header), or `3`
(JSON field). `{mac}` in the additional-header value is replaced by the
dongle MAC ID.

Production firmware accepts HTTPS endpoints only. A `DEBUG` build additionally
accepts `http://` so a local mock server can be used during development.

## KEMP: minimal configuration

```json
{
  "enabled": true,
  "provider": "kemp",
  "url": "https://cegeproductions.nl/tload/TLA_P1_sample.php",
  "interval": 60,
  "auth_key": "<device-api-key>"
}
```

Replace `<device-api-key>` with the device's actual key. A copy is available
in `secrets-examples/kemp.post.json.example`; upload it as `/post.json` and
restart the dongle.

The KEMP provider always sends the agreed sample fields (when available),
adds `message_type` and the JSON `api_key`, processes server `interval_s`
and commands, and sends separate config messages. `payload`, `auth`,
`auth_name`, `accept_interval`, and the extra-header settings are not used
by KEMP and should be omitted. `interval` is the initial interval in seconds;
the server can override it with `interval_s`.

Production endpoints must use HTTPS. The server response contract is
documented in `KEMP_API.md`.

Selecting MEENT in
the settings page retains its provisioning screens and writes MEENT's data
endpoint and credentials to the same NVS connector.

## PowerC (5.10.5)

Provision the standard firmware with this file at `/post.json` in LittleFS:

```json
{
  "enabled": true,
  "provider": "powerc",
  "url": "https://example.invalid/measurements",
  "interval": 300,
  "payload": 0,
  "auth": 0,
  "accept_interval": false
}
```

The interval, payload and authentication above are examples; use the agreed
server settings. PowerC uses the generic POST payload, including the Chip-ID
in `id`. HTTPS connections to the configured endpoint verify its certificate
with the ESP32's built-in CA bundle.

Startup imports the file before starting networking, stores it in NVS and
removes the file. Subsequent boots restore the same provider from NVS.
Existing KEMP/MEENT/generic NVS records retain their provider values.

With PowerC enabled:

- Both the WiFi hotspot SSID and password are `p1-hotspot`.
- The normal HTTP/REST and browser WebSocket servers and their mDNS
  advertisements are disabled, except in `DEBUG` firmware.
- The captive portal stays available for WiFi setup at `4.3.2.1`.
- A five-to-fifteen-second button press performs the same network reset as every other profile:
  clear WiFi/cached AP credentials, disable `skip-network`, remove fixed-IP
  settings and reboot. The settings document and POST provisioning survive.
- Holding the button for more than fifteen seconds gives red blinking feedback.
  Releasing then erases settings and POST provisioning and reboots to defaults.
  Upload the customer settings and `post.json` again to re-enable the profile.
- LED feedback follows the active network and latest POST result: no usable
  WiFi/Ethernet connection or a failed request gives steady red; HTTP 404
  gives red blinking at 500 ms on / 500 ms off. A successful 2xx response
  restores normal blue/green activity. Before the first response, normal
  network/activity feedback applies. Button feedback has priority over errors,
  and `LED: false` still turns the LED off. These indications also apply in
  `DEBUG` firmware; other providers keep their existing LED behavior.

Provisioning `"enabled": false` or selecting a different provider restores
normal hotspot and local-server behavior at the next boot. The physical
button reset thresholds are the same for every provider.
No PowerC compiler option is required. Flashing a firmware sketch alone
does not provision files; include the LittleFS filesystem image as well.

### Remote firmware updates

To request an update, return HTTP 200 with a JSON body such as:

```json
{"command":"OTAupdate","firmware_version":"5.11.8"}
```

Send the command only to the dongle you want to update. The version must be
a published firmware version newer than the running version, in `major.minor.patch`
format. The device checks and downloads the image for its hardware profile from
the configured Smart Stuff OTA path over certificate-verified HTTPS. The update
retains saved WiFi credentials and PowerC provisioning. PowerC accepts the
command independently of `accept_interval` and sends no separate KEMP-style
acknowledgement. Dongles must first run firmware containing this feature.
