// Erases the CyberGuard V3 device key, counters, calibration and lockdown latch.
// Use it only to re-provision a board you physically hold, then upload v3 again.
#include <EEPROM.h>

void setup() {
  Serial.begin(9600);
  for (uint16_t i = 0; i < 128; i++) EEPROM.update(i, 0xFF);
  Serial.println(F("CyberGuard EEPROM erased"));
}

void loop() {}
