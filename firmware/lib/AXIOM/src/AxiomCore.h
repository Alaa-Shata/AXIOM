// AXIOM protocol core (see docs/PROTOCOL.md). Team Vanguard.
// Hardware-independent: the same code runs on the UNO and in the PC test harness.
#pragma once
#include <stdint.h>
#include <string.h>

#ifndef CG_VERSION
#error "Define CG_VERSION as 1, 2 or 3 before including AXIOM"
#endif

#ifdef __AVR__
#include <avr/pgmspace.h>
#else
#define PSTR(s) (s)
#define PGM_P const char *
#define pgm_read_byte(p) (*(p))
#define strcmp_P strcmp
#define strncmp_P strncmp
#endif

#if CG_VERSION == 3
#include <Crypto.h>
#include <SHA256.h>
#endif

// ---- Provided by the board layer (Axiom.h) or the test harness ----
enum HalPin : uint8_t { HAL_GREEN, HAL_RED, HAL_BUZZER };
void halPutc(char c);
void halPin(HalPin pin, bool on);
void halServoUs(uint16_t us);
uint8_t halEepromRead(uint16_t addr);
void halEepromUpdate(uint16_t addr, uint8_t value);
uint32_t halMillis();

namespace cg {

const uint8_t RX_SIZE = 80;
const uint8_t MAX_ANGLE = 90;
const uint16_t RX_IDLE_MS = 1000;
const uint16_t LED_MS = 800;
const uint16_t BUZZ_MS = 300;
const uint16_t LOCK_BUZZ_MS = 10000;
const uint8_t TAG_HEX = 32;

char rx[RX_SIZE];
uint8_t rxLen;
bool rxOverflow, rxBad;
uint32_t rxLast;

uint8_t tgt;
bool locked;
uint16_t us0, us90;
uint32_t pulseAt, lockAt;
enum Pulse : uint8_t { NONE, GREEN, RED };
Pulse pulse;

// Reply text is assembled here so V3 can authenticate it before sending.
char tx[64];
uint8_t txLen;

void put(char c) {
  if (txLen < sizeof(tx) - 1) tx[txLen++] = c;
  tx[txLen] = 0;
}
void putP(PGM_P s) {
  while (char c = pgm_read_byte(s++)) put(c);
}
void putNum(uint32_t v) {
  char d[10];
  uint8_t n = 0;
  do { d[n++] = '0' + v % 10; v /= 10; } while (v);
  while (n) put(d[--n]);
}
void sendTx() {
  for (uint8_t i = 0; i < txLen; i++) halPutc(tx[i]);
  halPutc('\n');
  txLen = 0;
}
void startTx(PGM_P s) { txLen = 0; putP(s); }

void signal(Pulse p) { pulse = p; pulseAt = halMillis(); }

// The mapping tested on the physical servo: map(angle, 0, 90, us0, us90), written directly.
void writeServo() {
  halServoUs((uint16_t)((int32_t)tgt * ((int32_t)us90 - (int32_t)us0) / MAX_ANGLE + us0));
}

#if CG_VERSION == 3
// ---- Persistent state. ADDR_MAGIC is written last, so a torn KEY write stays unprovisioned ----
const uint16_t ADDR_MAGIC = 0, ADDR_KEY = 2, ADDR_BOOT = 40, ADDR_LOCK = 56, ADDR_CAL = 58;

SHA256 sha;
uint8_t key[32], sessionKey[32];
bool provisioned, storageOk, session;
uint32_t bootCount, sessionCount, lastSeq;

char hexDigit(uint8_t v) { return v < 10 ? '0' + v : 'a' + v - 10; }
int8_t hexValue(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}
bool isHex(const char *s, uint8_t n) {
  for (uint8_t i = 0; i < n; i++) if (hexValue(s[i]) < 0) return false;
  return true;
}
void macP(PGM_P s) {
  while (char c = pgm_read_byte(s++)) sha.update(&c, 1);
}
void macNum(uint32_t v) {
  char d[10];
  uint8_t n = 10;
  do { d[--n] = '0' + v % 10; v /= 10; } while (v);
  sha.update(d + n, 10 - n);
}
void macBegin(const uint8_t *k, PGM_P domain) {
  sha.resetHMAC(k, 32);
  macP(domain);
}
void macEnd(const uint8_t *k, uint8_t *dst, uint8_t len) { sha.finalizeHMAC(k, 32, dst, len); }

void putTag(const uint8_t *tag) {
  put(' ');
  for (uint8_t i = 0; i < TAG_HEX / 2; i++) { put(hexDigit(tag[i] >> 4)); put(hexDigit(tag[i] & 15)); }
}

uint32_t read32(uint16_t a) {
  uint32_t v = 0;
  for (uint8_t i = 0; i < 4; i++) v = v << 8 | halEepromRead(a + i);
  return v;
}
void write32(uint16_t a, uint32_t v) {
  for (uint8_t i = 0; i < 4; i++) halEepromUpdate(a + i, v >> (24 - 8 * i));
}
void writeBootSlot(uint8_t slot, uint32_t v) {
  write32(ADDR_BOOT + slot * 8, v);
  write32(ADDR_BOOT + slot * 8 + 4, ~v);
}
// Two copies written alternately: a power cut mid-write can damage only the older one.
void advanceBoot() {
  bool found = false;
  uint8_t newest = 0;
  for (uint8_t s = 0; s < 2; s++) {
    uint32_t v = read32(ADDR_BOOT + s * 8);
    if (v == ~read32(ADDR_BOOT + s * 8 + 4) && (!found || v > bootCount)) {
      found = true; bootCount = v; newest = s;
    }
  }
  storageOk = found && bootCount != 0xFFFFFFFFUL;
  if (storageOk) writeBootSlot(!newest, ++bootCount);
}

bool calValid(uint16_t a, uint16_t b) {
  // Never outside the 1000-2000 us range tested on the hardware.
  return a >= 1000 && a <= 2000 && b >= 1000 && b <= 2000 && (a > b ? a - b : b - a) >= 200;
}
void loadState() {
  provisioned = halEepromRead(ADDR_MAGIC) == 'C' && halEepromRead(ADDR_MAGIC + 1) == '3';
  session = storageOk = false;
  bootCount = sessionCount = lastSeq = 0;
  if (!provisioned) return;
  for (uint8_t i = 0; i < 32; i++) key[i] = halEepromRead(ADDR_KEY + i);
  advanceBoot();
  locked = halEepromRead(ADDR_LOCK) != 0;  // anything unexpected means locked
  uint32_t cal = read32(ADDR_CAL);
  if (read32(ADDR_CAL + 4) == ~cal && calValid(cal >> 16, cal & 0xFFFF)) { us0 = cal >> 16; us90 = cal & 0xFFFF; }
}
#endif

void setLock(bool on) {
  locked = on;
  if (on) { tgt = 0; writeServo(); lockAt = halMillis(); }
#if CG_VERSION == 3
  halEepromUpdate(ADDR_LOCK, on ? 1 : 0);
#endif
}

// Strict canonical decimal. Returns 0 ok, 1 not a number, 2 does not fit / negative.
uint8_t parseNum(const char *s, uint8_t maxDigits, uint32_t &v) {
  bool neg = *s == '-';
  if (neg) s++;
  uint8_t n = 0;
  v = 0;
  for (; s[n]; n++) {
    if (s[n] < '0' || s[n] > '9') return 1;
    if (n < maxDigits) v = v * 10 + (s[n] - '0');
  }
  if (!n || (n > 1 && s[0] == '0')) return 1;
  return neg || n > maxDigits ? 2 : 0;
}

// Executes one validated-or-rejected command and leaves the reply text in tx.
// `head` keeps whatever the caller already put in tx (the V3 "R <seq> " prefix).
bool fail(PGM_P code) { putP(PSTR("ERR ")); putP(code); signal(RED); return false; }

bool moveTo(uint8_t angle) {
  if (locked) return fail(PSTR("LOCKED"));
  tgt = angle;
  writeServo();
  return true;
}

void execute(char *cmd) {
  char *arg = strchr(cmd, ' ');
  if (arg) *arg++ = 0;
  bool ok = true, quiet = false;
  bool isAngle = !strcmp_P(cmd, PSTR("ANGLE"));
  bool takesArg = isAngle;
#if CG_VERSION == 3
  bool isCal = !strcmp_P(cmd, PSTR("CAL"));
  takesArg = takesArg || isCal;
#endif
  bool known = takesArg || !strcmp_P(cmd, PSTR("OPEN")) || !strcmp_P(cmd, PSTR("CLOSE")) ||
               !strcmp_P(cmd, PSTR("STATUS")) || !strcmp_P(cmd, PSTR("ALERT"));
#if CG_VERSION >= 2
  known = known || !strcmp_P(cmd, PSTR("LOCK")) || !strcmp_P(cmd, PSTR("UNLOCK"));
#endif
  if (!known) { fail(PSTR("BAD_CMD")); return; }
  if (takesArg != (arg != 0)) { fail(PSTR("BAD_ARG")); return; }

  if (isAngle) {
    uint32_t v;
    uint8_t r = parseNum(arg, 5, v);
    if (r == 1) ok = fail(PSTR("BAD_ARG"));
    else if (r == 2 || v > MAX_ANGLE) ok = fail(PSTR("RANGE"));
    else ok = moveTo(v);
  }
#if CG_VERSION == 3
  else if (isCal) {
    char *second = strchr(arg, ' ');
    uint32_t a, b;
    if (second) *second++ = 0;
    uint8_t ra = parseNum(arg, 5, a), rb = second ? parseNum(second, 5, b) : 1;
    if (ra == 1 || rb == 1) ok = fail(PSTR("BAD_ARG"));
    else if (ra || rb || a > 2000 || b > 2000 || !calValid(a, b)) ok = fail(PSTR("RANGE"));
    else {
      us0 = a; us90 = b;
      uint32_t cal = a << 16 | b;
      write32(ADDR_CAL, cal);
      write32(ADDR_CAL + 4, ~cal);
      writeServo();
    }
  }
#endif
  else if (!strcmp_P(cmd, PSTR("OPEN"))) ok = moveTo(MAX_ANGLE);
  else if (!strcmp_P(cmd, PSTR("CLOSE"))) ok = moveTo(0);
  else if (!strcmp_P(cmd, PSTR("STATUS"))) quiet = true;
  else if (!strcmp_P(cmd, PSTR("ALERT"))) { quiet = true; signal(RED); }
#if CG_VERSION >= 2
  else if (!strcmp_P(cmd, PSTR("LOCK"))) { quiet = true; setLock(true); pulse = NONE; }
  else if (!strcmp_P(cmd, PSTR("UNLOCK"))) setLock(false);
#endif
  if (!ok) return;
  if (!quiet) signal(GREEN);
  putP(PSTR("OK "));
  while (*cmd) put(*cmd++);
  putP(PSTR(" tgt=")); putNum(tgt);
  putP(PSTR(" out=")); putNum(tgt);  // no ramp: the pulse is already at the target
  putP(PSTR(" lock=")); put(locked ? '1' : '0');
}

void hello() {
  startTx(PSTR("HELLO CG ver=")); putNum(CG_VERSION);
  putP(PSTR(" fw=")); putNum(CG_VERSION); putP(PSTR(".1.0 proto=1 prov="));
#if CG_VERSION == 3
  put(provisioned ? '1' : '0');
  putP(PSTR(" dev="));
  uint8_t id[4] = {0, 0, 0, 0};
  if (provisioned) { macBegin(key, PSTR("CG3|ID")); macEnd(key, id, 4); }
  for (uint8_t i = 0; i < 4; i++) { put(hexDigit(id[i] >> 4)); put(hexDigit(id[i] & 15)); }
#else
  putP(PSTR("0 dev=00000000"));
#endif
  sendTx();
}

void reject(PGM_P code) { txLen = 0; fail(code); sendTx(); }

#if CG_VERSION == 3
void provision(const char *hex) {
  if (provisioned) return reject(PSTR("ALREADY_PROVISIONED"));
  if (strlen(hex) != 64 || !isHex(hex, 64)) return reject(PSTR("BAD_ARG"));
  for (uint8_t i = 0; i < 32; i++) halEepromUpdate(ADDR_KEY + i, hexValue(hex[2 * i]) << 4 | hexValue(hex[2 * i + 1]));
  writeBootSlot(0, 0);
  writeBootSlot(1, 0);
  halEepromUpdate(ADDR_LOCK, 0);
  halEepromUpdate(ADDR_MAGIC, 'C');
  halEepromUpdate(ADDR_MAGIC + 1, '3');
  loadState();
  signal(GREEN);
  startTx(PSTR("OK KEY"));
  sendTx();
}

void macSession(PGM_P domain, const char *nonce) {
  macBegin(key, domain);
  sha.update(nonce, 32);
  macP(PSTR("|")); macNum(bootCount);
  macP(PSTR("|")); macNum(sessionCount);
}

void openSession(const char *nonce) {
  if (!provisioned) return reject(PSTR("NOT_PROVISIONED"));
  if (!storageOk) return reject(PSTR("STORAGE"));
  if (strlen(nonce) != 32 || !isHex(nonce, 32)) return reject(PSTR("BAD_ARG"));
  sessionCount++;
  macSession(PSTR("CG3|K|"), nonce);
  macEnd(key, sessionKey, 32);
  uint8_t tag[TAG_HEX / 2];
  macSession(PSTR("CG3|D|"), nonce);
  macEnd(key, tag, sizeof tag);
  lastSeq = 0;
  session = true;
  startTx(PSTR("SES ")); putNum(bootCount); put(' '); putNum(sessionCount); putTag(tag);
  sendTx();
}

// tx holds at most: "R 4294967295 OK UNLOCK tgt=90 out=90 lock=1" = 43 characters; the tag is streamed after it.
void signedCommand(char *f) {
  uint8_t len = strlen(f);
  char *cmd = strchr(f, ' ');
  if (!cmd || len < TAG_HEX + 4) return reject(PSTR("MALFORMED"));
  char *tagHex = f + len - TAG_HEX;
  if (tagHex[-1] != ' ' || tagHex - 1 <= cmd || !isHex(tagHex, TAG_HEX)) return reject(PSTR("MALFORMED"));
  *cmd++ = 0;
  tagHex[-1] = 0;
  uint32_t seq;
  uint8_t digits = strlen(f);
  // A 10-digit number overflowing 32 bits wraps to a different canonical text, so compare as text.
  if (*f == '-' || digits > 10 || parseNum(f, 10, seq)) return reject(PSTR("MALFORMED"));
  if (digits == 10 && strcmp_P(f, PSTR("4294967295")) > 0) return reject(PSTR("MALFORMED"));
  if (!session) return reject(PSTR("NO_SESSION"));

  uint8_t want[TAG_HEX / 2], got[TAG_HEX / 2];
  for (uint8_t i = 0; i < sizeof got; i++) got[i] = hexValue(tagHex[2 * i]) << 4 | hexValue(tagHex[2 * i + 1]);
  macBegin(sessionKey, PSTR("CG3|C|"));
  sha.update(f, digits);
  macP(PSTR("|"));
  sha.update(cmd, strlen(cmd));
  macEnd(sessionKey, want, sizeof want);
  if (!secure_compare(want, got, sizeof want)) return reject(PSTR("BAD_MAC"));
  if (seq <= lastSeq) return reject(PSTR("REPLAY"));
  lastSeq = seq;

  startTx(PSTR("R ")); putNum(seq); put(' ');
  uint8_t body = txLen;
  execute(cmd);
  macBegin(sessionKey, PSTR("CG3|R|"));
  macNum(seq);
  macP(PSTR("|"));
  sha.update(tx + body, txLen - body);
  macEnd(sessionKey, want, sizeof want);
  for (uint8_t i = 0; i < txLen; i++) halPutc(tx[i]);
  txLen = 0;
  putTag(want);
  sendTx();
}
#endif

void handleLine() {
  if (!strcmp_P(rx, PSTR("HELLO"))) return hello();
#if CG_VERSION == 3
  if (!strncmp_P(rx, PSTR("A "), 2)) return signedCommand(rx + 2);
  if (!strncmp_P(rx, PSTR("SES "), 4)) return openSession(rx + 4);
  if (!strncmp_P(rx, PSTR("KEY "), 4)) return provision(rx + 4);
  reject(PSTR("AUTH_REQUIRED"));
#else
  txLen = 0;
  execute(rx);
  sendTx();
#endif
}

void feed(char c) {
  rxLast = halMillis();
  if (c == '\n') {
    if (rxLen && rx[rxLen - 1] == '\r') rxLen--;
    rx[rxLen] = 0;
    if (rxOverflow) reject(PSTR("TOO_LONG"));
    else if (rxBad || memchr(rx, '\r', rxLen)) reject(PSTR("MALFORMED"));
    else if (rxLen) handleLine();
    rxLen = 0;
    rxOverflow = rxBad = false;
    return;
  }
  if (rxOverflow) return;
  if (rxLen >= RX_SIZE - 1) { rxOverflow = true; return; }
  if ((c < 0x20 || c > 0x7E) && c != '\r') rxBad = true;
  rx[rxLen++] = c;
}

void begin(uint16_t defaultUs0, uint16_t defaultUs90) {
  rxLen = txLen = tgt = 0;
  rxOverflow = rxBad = locked = false;
  pulse = NONE;
  us0 = defaultUs0; us90 = defaultUs90;
  lockAt = rxLast = halMillis();
#if CG_VERSION == 3
  loadState();
#endif
  writeServo();
  startTx(PSTR("EVT BOOT AXIOM"));
  sendTx();
}

// Never blocks: call as often as possible.
void tick() {
  uint32_t now = halMillis();
  if ((rxLen || rxOverflow) && now - rxLast > RX_IDLE_MS) {
    rxLen = 0;
    rxOverflow = rxBad = false;
    startTx(PSTR("EVT RX_TIMEOUT"));
    sendTx();
  }
  uint32_t age = now - pulseAt, lockAge = now - lockAt;
  if (pulse != NONE && age >= LED_MS) pulse = NONE;
  halPin(HAL_GREEN, pulse == GREEN && !locked);
  halPin(HAL_RED, pulse == RED || locked);
  halPin(HAL_BUZZER, (pulse == RED && age < BUZZ_MS) ||
                     (locked && lockAge < LOCK_BUZZ_MS && lockAge % 1000 < 200));
}

}  // namespace cg
