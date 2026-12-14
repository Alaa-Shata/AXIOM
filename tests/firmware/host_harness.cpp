// Runs the real firmware core on a PC. Time, pins, servo and EEPROM are stand-ins; the protocol,
// cryptography, safety limits and lockdown logic are the same code that is uploaded to the UNO.
//
// stdin, one request per line:   F <hex bytes> feed serial input    T <ms> advance time
//                                R reset (EEPROM survives)          W <addr> <value> write EEPROM
//                                S print pins, servo pulse and EEPROM write count
// Every request is answered with the device's serial output, then a line containing "."
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "AxiomCore.h"

static uint32_t nowMs;
static bool pins[3];
static uint16_t servoUs;
static uint8_t eeprom[1024];
static uint32_t eepromWrites, servoMoves;

void halPutc(char c) { putchar(c); }
void halPin(HalPin pin, bool on) { pins[pin] = on; }
void halServoUs(uint16_t us) {
  if (us != servoUs) servoMoves++;
  servoUs = us;
}
uint8_t halEepromRead(uint16_t a) { return eeprom[a]; }
void halEepromUpdate(uint16_t a, uint8_t v) {
  if (eeprom[a] != v) { eeprom[a] = v; eepromWrites++; }
}
uint32_t halMillis() { return nowMs; }

int main() {
  static char line[8192];
  memset(eeprom, 0xFF, sizeof eeprom);
  cg::begin(1000, 2000);
  puts(".");
  fflush(stdout);
  while (fgets(line, sizeof line, stdin)) {
    char *arg = line + 2;
    switch (line[0]) {
      case 'F':
        for (unsigned v; sscanf(arg, "%2x", &v) == 1; arg += 2) cg::feed((char)v);
        cg::tick();
        break;
      case 'T':
        for (long ms = atol(arg); ms > 0; ms--) { nowMs++; cg::tick(); }
        break;
      case 'R':
        nowMs = 0;
        cg::begin(1000, 2000);
        break;
      case 'W': {
        int a, v;
        if (sscanf(arg, "%d %d", &a, &v) == 2) eeprom[a] = v;
        break;
      }
      case 'S':
        printf("green=%d red=%d buzzer=%d us=%u writes=%u moves=%u\n", pins[HAL_GREEN], pins[HAL_RED], pins[HAL_BUZZER], servoUs, eepromWrites, servoMoves);
        break;
    }
    puts(".");
    fflush(stdout);
  }
}
