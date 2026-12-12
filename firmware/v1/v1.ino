// CyberGuard firmware, Version 1. Basic Protection: strict command validation and safety limits, no authentication.
// Protocol: docs/PROTOCOL.md. Build: scripts/firmware.ps1
#define CG_VERSION 1

// Servo calibration in microseconds: adjust if your valve does not reach its end stops.
#define SERVO_US_0 1000
#define SERVO_US_90 2000

#include <EEPROM.h>
#include <Servo.h>

#include <CyberGuard.h>
