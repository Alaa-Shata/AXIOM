// CyberGuard firmware, Version 3. Advanced Security: HMAC-SHA256 signed commands, replay protection, lockdown kept in EEPROM.
// Protocol: docs/PROTOCOL.md. Build: scripts/firmware.ps1
#define CG_VERSION 3

// Servo calibration in microseconds: adjust if your valve does not reach its end stops.
#define SERVO_US_0 1000
#define SERVO_US_90 2000

#include <EEPROM.h>
#include <Servo.h>
#include <Crypto.h>
#include <SHA256.h>
#include <CyberGuard.h>
