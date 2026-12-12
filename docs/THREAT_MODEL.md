# Threat model

CyberGuard is an educational prototype. This page says what it defends, against whom, and where it stops.

## What is protected

1. The valve must not move unless someone allowed to move it asked for it.
2. The valve must never be driven outside 0–90°.
3. The record of what happened must show when it has been altered.

## Attackers considered

| Attacker | Can do | V1 | V2 | V3 |
|---|---|---|---|---|
| Visitor without an account | Reach the web interface on this computer | Not stopped | Stopped | Stopped |
| Guest or operator abusing the account | Send any API request | Not stopped | Stopped by the backend | Stopped by the backend |
| Password guesser | Send many logins | Not applicable | Slowed: 5 tries, then 60 s lockout | Same |
| Someone on the serial cable | Read, change, replay, inject bytes | Not stopped | Not stopped | Change, replay and injection stopped. Reading is not |
| Malicious web page open in the same browser | Send requests to localhost | Origin and Host checks | Same | Same |
| Anyone sending malformed input | Oversized, binary, out-of-range | Stopped | Stopped | Stopped |

Run *Attack simulation → Run all attacks* to reproduce the V1 to V3 rows against the real code.

## How V3 works

Details are in [PROTOCOL.md](PROTOCOL.md). In short: every command carries an HMAC-SHA256 tag and a counter
under a session key. The session key depends on a random number from the computer and on a boot counter in the
Arduino's EEPROM, so nothing recorded before a reset is valid after it. The Arduino checks the tag, then the
counter, then the command, then its own safety range and lockdown latch.

## Known limits

**Physical access to the Arduino defeats V3.**
- The device key is stored unencrypted in EEPROM. The ATmega328P has no secure element.
- Anyone who can hold the board can upload a sketch that prints the key, or read it with a programmer. Fuse
  lock bits would make this harder, but they are not set: they get in the way of teaching and do not stop a
  determined attacker.
- They can also move the servo by hand or replace the board. A replaced board is noticed at reconnection,
  because it cannot prove that it has the key.

**The first key transfer is trusted.** `KEY` crosses the USB cable once, in clear text. Provision on a cable and
computer you trust. Afterwards the board refuses a second key until its EEPROM is erased.

**Commands are authenticated, not secret.** Someone on the cable can read them.

**Someone on the cable can still interrupt.** Cutting the cable, flooding it, or opening a new session stops
control until the backend reconnects. The valve then holds its last position; a lost link does not close it.

**The computer is trusted.** Malware running as the same Windows user can read `data/`, which holds the device
keys and the audit key. The folder is restricted to that user and to Windows administrators, nothing more.

**The audit log is tamper-evident, not tamper-proof.** It shows edits by someone without the audit key. Someone
with the key, or someone who restores an older copy of the *whole* data folder, is not detected.

**Lockout can be abused.** An attacker who knows a username can keep it locked by failing on purpose. The lock is
short for that reason.

**Plain HTTP.** The service listens on `127.0.0.1` only. Do not expose it to a network without adding TLS.

**First start.** Until the administrator exists, whoever opens the page first on this computer creates it.

**Closing is the safe state for this prototype only.** Some real processes are safer with a valve open.

**There is no position sensor.** "Acknowledged" means that the firmware accepted the target, not that the servo
arrived. A jammed or unpowered servo cannot be detected.

## Downgrade protection

- In simulation, choosing a lower version needs an administrator's password and is logged.
- In live mode the version comes from the firmware. Without an explicit demonstration profile (administrator,
  password, logged), V1 and V2 boards are refused.
- Once any V3 board has been provisioned, an offered V1 or V2 board raises a critical alert.
- Automatic reconnection accepts only the same version and device id as before.
- Even with a V1 board, moving the physical valve needs a login.
