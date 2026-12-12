// Arduino UNO board layer: pins, servo, serial, EEPROM. Include once, from a sketch.
#pragma once
#include <Arduino.h>
#include <EEPROM.h>
#include <Servo.h>
#include "CyberGuardCore.h"

// Fixed by the assembled hardware. Do not change.
const uint8_t PIN_BUZZER = 6, PIN_GREEN = 7, PIN_RED = 8, PIN_SERVO = 9;

// Servo calibration: pulse widths at logical 0 and 90 degrees.
// Override before the include. V3 can also change them at run time with CAL.
#ifndef SERVO_US_0
#define SERVO_US_0 1000
#endif
#ifndef SERVO_US_90
#define SERVO_US_90 2000
#endif

Servo valveServo;

void halPutc(char c) { Serial.write(c); }
void halPin(HalPin pin, bool on) {
  digitalWrite(pin == HAL_GREEN ? PIN_GREEN : pin == HAL_RED ? PIN_RED : PIN_BUZZER, on ? HIGH : LOW);
}
void halServoUs(uint16_t us) { valveServo.writeMicroseconds(us); }
uint8_t halEepromRead(uint16_t addr) { return EEPROM.read(addr); }
void halEepromUpdate(uint16_t addr, uint8_t value) { EEPROM.update(addr, value); }
uint32_t halMillis() { return millis(); }

void setup() {
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_GREEN, OUTPUT);
  pinMode(PIN_RED, OUTPUT);
  Serial.begin(9600);
  cg::begin(SERVO_US_0, SERVO_US_90);              // sets the closed position first
  valveServo.attach(PIN_SERVO, 500, 2500);          // then starts driving the pin
  cg::writeServo();                                 // attach() resets the pulse to its default
}

void loop() {
  while (Serial.available()) cg::feed(Serial.read());
  cg::tick();
}
