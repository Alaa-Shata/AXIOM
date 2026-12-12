// CyberGuard firmware, Version 2. Access Control: adds the LOCK and UNLOCK latch. Users and roles are enforced by the backend.
// Protocol: docs/PROTOCOL.md. Build: scripts/firmware.ps1
#define CG_VERSION 2

// Servo calibration in microseconds: adjust if your valve does not reach its end stops.
#define SERVO_US_0 1000
#define SERVO_US_90 2000

#include <EEPROM.h>
#include <Servo.h>

#include <CyberGuard.h>
