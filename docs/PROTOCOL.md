# AXIOM Serial Protocol (CGP/1)

Shared contract between the backend client (`backend/app/devices/`), the virtual
device (`simulator/virtual_device.py`) and the firmware core
(`firmware/lib/AXIOM/src/AxiomCore.h`). `tests/firmware/` runs the same
conversations against the last two and fails if they differ.

The project was called CyberGuard before. `CG` in messages and MAC inputs is part of the protocol and stays, so that
provisioned boards and older firmware keep working.

## 1. Transport and framing

| Property | Value |
|---|---|
| Link | USB serial, 9600 baud, 8N1 |
| Encoding | Printable ASCII `0x20`–`0x7E`, one message per line |
| Terminator | `\n` (one `\r` directly before it is tolerated) |
| Device input buffer | 80 bytes including terminator; a longer line is discarded whole and answered `ERR TOO_LONG` |
| Partial line | Dropped after 1 s of silence; the device emits `EVT RX_TIMEOUT` |
| Flow | Strict request/response. One outstanding request. Lines starting `EVT` are unsolicited |

Opening the port resets an UNO (DTR). The device prints `EVT BOOT` when ready.

## 2. Commands

| Command | V1 | V2 | V3 | Effect |
|---|---|---|---|---|
| `HELLO` | plain | plain | plain | Identity; changes nothing |
| `OPEN` | plain | plain | signed | Target 90° |
| `CLOSE` | plain | plain | signed | Target 0° |
| `ANGLE <n>` | plain | plain | signed | Target n°, integer 0–90, no leading zeros |
| `STATUS` | plain | plain | signed | Report state |
| `ALERT` | plain | plain | signed | Red LED and buzzer: the backend refused something |
| `LOCK` / `UNLOCK` | – | plain | signed | Close the valve and refuse control / release |
| `CAL <us0> <us90>` | – | – | signed | Servo pulse widths, 1000–2000 µs (the tested range), at least 200 µs apart (may be reversed) |
| `KEY <64 hex>` | – | – | once | Provision the device key. Refused once a key exists |
| `SES <32 hex>` | – | – | yes | Establish a session (section 4) |

Commands are case-sensitive with exactly one space between tokens. Sending a
command that a version does not have gives `ERR BAD_CMD`.

## 3. Replies

```
HELLO CG ver=<1|2|3> fw=<semver> proto=1 prov=<0|1> dev=<8 hex>
OK <CMD> tgt=<0-90> out=<0-90> lock=<0|1>
ERR <CODE>
```

- `tgt`: the **acknowledged target** angle.
- `out`: the angle of the pulse being commanded. Firmware x.1.0 writes the target pulse directly, so it always
  equals `tgt`. Firmware x.0.0 moved in steps. The field stays so that both are understood.
- Neither is a measurement. The hardware has no position sensor, so no message
  ever claims a measured position.

| Code | Meaning |
|---|---|
| `TOO_LONG` | Line exceeded the buffer |
| `MALFORMED` | Non-printable bytes or a broken V3 frame |
| `BAD_CMD` | Unknown command for this version |
| `BAD_ARG` | Missing, extra or non-canonical argument |
| `RANGE` | Well-formed number outside the safe range |
| `LOCKED` | Emergency lockdown is active |
| `AUTH_REQUIRED` | V3 received an unsigned control command |
| `NO_SESSION` | V3 signed frame with no session (for example after a reset) |
| `BAD_MAC` | Authentication tag did not verify |
| `REPLAY` | Valid tag, but the counter was already used |
| `NOT_PROVISIONED` / `ALREADY_PROVISIONED` | Key state does not allow this |
| `STORAGE` | EEPROM counter failed its integrity check; the device refuses to continue |

## 4. Version 3 authentication

Primitive: HMAC-SHA256 (RFC 2104 / FIPS 180-4), tags truncated to the leftmost
128 bits as in RFC 4868, written as 32 lowercase hex characters. The firmware uses
the `Crypto` library by Rhys Weatherley; the host uses Python's `hmac`/`hashlib`.
Both compare tags in constant time.

`K` is the 256-bit device key. All MAC inputs are the ASCII text below, with a
prefix that separates their purpose.

**Session establishment**

```
host   -> SES <hostNonce: 32 hex, CSPRNG>
device -> SES <boot> <n> <tag>     tag = HMAC(K, "CG3|D|" hostNonce "|" boot "|" n)
both      Ks = HMAC(K, "CG3|K|" hostNonce "|" boot "|" n)      (full 256 bits)
```

- `boot` is a counter in EEPROM, incremented on every boot **before** any session
  can exist; `n` counts sessions within a boot. Together they never repeat, so a
  recorded `SES` message produces a different `Ks` and every recorded command fails.
- The tag proves to the host that the device holds `K`. The host proves the same
  with its first signed command.
- The UNO has no true random generator. The device's contribution is therefore
  unique rather than unpredictable, which is what key freshness needs here.
- `boot` is stored twice, each copy with its complement, and written alternately.
  Power loss during a write damages at most one copy. If neither is valid the
  device fails closed with `STORAGE`.

**Signed command and reply**

```
host   -> A <seq> <command> <tag>   tag = HMAC(Ks, "CG3|C|" seq "|" command)
device -> R <seq> <reply> <tag>     tag = HMAC(Ks, "CG3|R|" seq "|" reply)
```

The device checks, in order: frame shape, session, tag, then `seq > last seq`. The
counter advances only for a frame whose tag verified. Only after that is the
command parsed, range-checked and executed.

Failures before the tag verifies are answered with an unsigned `ERR`. The host
treats an unsigned reply as a failure and never as success.

## 5. Indicators

| Event | Green D7 | Red D8 | Buzzer D6 |
|---|---|---|---|
| Accepted command (not `STATUS`, `ALERT`) | 800 ms | off | off |
| Rejected message or `ALERT` | off | 800 ms | 300 ms |
| Lockdown | off | solid | 200 ms on / 800 ms off for 10 s |

The interface derives indicator animation from the device's replies using this
table. It is *acknowledged behaviour*, not a light or sound measurement.
