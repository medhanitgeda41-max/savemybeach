/*
  LiwaLoop station v6 - ESP32 + RC522 + 3.5" colour screen (ILI9488) + DS1307
  The SAME file goes on every station. Nothing to edit. Staff never need Arduino.
    1) Wi-Fi: on first start (or when its saved Wi-Fi can't be found) the station makes its own
       Wi-Fi "LiwaLoop-Setup-XXXX". The screen shows its password. Join it with a phone,
       a page opens (or go to 192.168.4.1), pick the festival Wi-Fi, type its password, Save.
       Pushing the SETUP pinhole (BOOT button) for 3 seconds also opens Wi-Fi setup.
    2) Pairing: the screen shows a 6-digit pair code. Website > Staff > Add a station.
    3) The station shows the seller's shop and products (colour slideshow).
       A visitor taps their wristband -> the shop is saved -> at home they see it on the website (My Liwa).
  ENERGY SAVING: the ultrasonic sensor (the two "eyes") sees people within ~1.2 m. Nobody for 60 s ->
       the screen backlight dims to off and the animation stops. Someone walks up or taps -> it wakes at once.
       Wristband taps always work, even while it sleeps.
  Photos: public JPG links (Google Drive "Anyone with the link" works), under ~60 KB, not progressive.
          They are kept in the ESP32's flash so they are downloaded only once.

  WIRING
    RC522   SDA -> D27   SCK -> D14   MOSI -> D13   MISO -> D34   RST -> D26   3.3V, GND
    SCREEN  (3.5" ILI9488 SPI, pins on the red board)
            VCC -> 3V3   GND -> GND   CS -> D5   RESET -> D16   DC/RS -> D4
            SDI(MOSI) -> D23   SCK -> D18   LED -> D17   SDO(MISO): not connected
            (touch pins T_* and SD card pins: not connected)
    DS1307  SDA -> D33   SCL -> D32   VCC -> VIN (5V)   GND -> GND
    HC-SR04 VCC -> VIN (5V)   GND -> GND   TRIG -> D25
                    ECHO -> D35 through a divider: ECHO -- 1k -- D35 -- 2k -- GND   (ECHO is 5 V, the ESP32 takes 3.3 V)
            (optional: without the sensor the station simply never sleeps)
    LIGHTS  WS2812B LED strip (5 V, max 8 mm wide, 6-8 LEDs) under the light bar of the lid:
            5V -> VIN   GND -> GND   DIN -> 330 ohm -> D21
  NEW in v6 (this file):
    * LIGHTS: the light bar glows softly when someone comes within 1.2 m and gets brighter the closer
      they come; green flash = saved, gold flash = kept for later. Nobody near -> lights off.
    * PEOPLE COUNTER for the seller: the ultrasonic sensor counts people who come close and people who
      STOP (3 s or more) and how long they stay. Every 5 minutes the numbers go to the LiwaLoop server;
      the seller sees them on the website (Seller > Today at your stall). No camera, nobody is identified.

  LIBRARIES (Tools > Manage Libraries):
    MFRC522 (GithubCommunity), "GFX Library for Arduino" (moononournation), RTClib (Adafruit),
    ArduinoJson (Benoit Blanchon), JPEGDEC (Larry Bank / bitbank2), Adafruit NeoPixel (Adafruit)
  Board: "ESP32 Dev Module", Partition scheme: "Default 4MB with spiffs". Serial Monitor: 115200.
*/

#include <SPI.h>
#include <Wire.h>
#include <MFRC522.h>
#include <Arduino_GFX_Library.h>
#include <LittleFS.h>
#include <RTClib.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <JPEGDEC.h>
#include <time.h>
#include <Adafruit_NeoPixel.h>

// ------------------ the only setting (same for every station) ------------------
const char* API_URL       = "https://liwaloop-ai.medhanitgeda41.workers.dev/station";   // LiwaLoop secure server
const int   SETUP_BUTTON  = 0;                      // the BOOT button on the ESP32 board
const bool  SCREEN_UPSIDE_DOWN = false;             // TURN THE DISPLAY: picture upside down in the case? -> true, then Upload again
// ---------------------------------------------------------------------------------

// saved in the ESP32's memory by Wi-Fi setup and pairing (not in this file)
Preferences cfg;
String wifiName = "", wifiPass = "", STATION_ID = "", STATION_KEY = "";
bool needPairing = false;

const int RC_SCK = 14, RC_MISO = 34, RC_MOSI = 13, RC_SS = 27, RC_RST = 26;
const int I2C_SDA = 33, I2C_SCL = 32;
const int TFT_SCK = 18, TFT_MOSI = 23, TFT_CS = 5, TFT_DC = 4, TFT_RST = 16, TFT_BL = 17;
const int US_TRIG = 25, US_ECHO = 35;                 // ultrasonic "eyes" (wake-up sensor)
const int WAKE_CM = 120;                              // someone closer than this wakes the station
const unsigned long SLEEP_AFTER_MS = 60000;           // nobody for this long -> sleep
// light bar (WS2812B) - change LED_COUNT to the number of LEDs you cut
const int LED_PIN = 21, LED_COUNT = 8;
Adafruit_NeoPixel strip(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
// people counter
const unsigned long STOP_MS = 3000;                   // near for 3 s or more = "stopped at the stall"
const unsigned long GONE_MS = 2000;                   // nobody for 2 s = that person left
const unsigned long STATS_EVERY_MS = 300000;          // send the numbers every 5 minutes

MFRC522 rfid(RC_SS, RC_RST);
Arduino_DataBus* bus = new Arduino_ESP32SPI(TFT_DC, TFT_CS, TFT_SCK, TFT_MOSI, GFX_NOT_DEFINED, HSPI);
Arduino_GFX* gfx = new Arduino_ILI9488_18bit(bus, TFT_RST, SCREEN_UPSIDE_DOWN ? 3 : 1 /* landscape, or landscape turned 180 deg */, false);
const int SW = 480, SH = 320;
// colours (RGB565)
const uint16_t C_DARK = 0x18C2, C_SAND = 0xF77B, C_GOLD = 0xCC47, C_TEAL = 0x144E, C_RED = 0xB123, C_WHITE = 0xFFDF, C_GREY = 0x8410, C_PANEL = 0x2945;
RTC_DS1307 rtc;
Preferences queueStore;
JPEGDEC jpeg;

bool hasOled = true, hasRtc = false, rtcSetFromInternet = false;   // hasOled = screen present
String stationMode = "seller";        // "seller" or "quest" (set by staff on the website)
int questStages = 3;
String lastUid = "";
unsigned long lastTapMs = 0, lastFlushMs = 0, lastRefreshMs = 0;

// ---------- data shown on the screen ----------
const int MAX_PRODUCTS = 5;
struct Product { String name, price, size, photoUrl, loadedUrl; bool hasImg; };
Product products[MAX_PRODUCTS];
int productCount = 0, visitors = 0;
String seller = "", shopName = "", shopPlace = "", shopAbout = "", shopPhotoUrl = "", shopLoadedUrl = "";
bool shopHasImg = false;

// ================= TIME =================
String nowIso() {
  struct tm t;
  if (getLocalTime(&t, 20) && t.tm_year > 120) {
    if (hasRtc && !rtcSetFromInternet) {
      rtc.adjust(DateTime(t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec));
      rtcSetFromInternet = true;
    }
    char b[25]; strftime(b, sizeof(b), "%Y-%m-%dT%H:%M:%S", &t); return String(b);
  }
  if (hasRtc && rtc.isrunning()) {
    DateTime d = rtc.now(); char b[25];
    snprintf(b, sizeof(b), "%04d-%02d-%02dT%02d:%02d:%02d", d.year(), d.month(), d.day(), d.hour(), d.minute(), d.second());
    return String(b);
  }
  return "unknown-time";
}
String clockText() { String s = nowIso(); return s.length() >= 16 && s[4] == '-' ? s.substring(11, 16) : "--:--"; }

// ================= LIWALOOP SECURE SERVER =================
// The station never touches the database. It asks the LiwaLoop server, and proves who it is with STATION_KEY.
int api(const String& action, const String& extraJson, JsonDocument& reply) {
  if (WiFi.status() != WL_CONNECTED) return -1;
  WiFiClientSecure client; client.setInsecure();
  HTTPClient http; http.setTimeout(10000);
  if (!http.begin(client, API_URL)) return -1;
  http.addHeader("Content-Type", "application/json");
  if (STATION_KEY.length()) http.addHeader("X-Station-Key", STATION_KEY);
  String body = String("{\"action\":\"") + action + "\"";
  if (STATION_ID.length()) body += ",\"station\":\"" + STATION_ID + "\"";
  body += extraJson + "}";
  int code = http.POST(body);
  if (code > 0) { String out = http.getString(); if (deserializeJson(reply, out)) code = -2; }
  http.end();
  if (code == 401 && String(reply["error"] | "") == "unpaired") {
    Serial.println("Server says this station is not paired (or was unpaired by staff).");
    needPairing = true;
  }
  return code;
}

String sellerOfStation() {
  JsonDocument r;
  if (api("info", "", r) != 200) return "";
  return r["seller"] | "";
}

// ================= PHOTOS (JPG -> 64x64 black/white) =================
class BufWriter : public Stream {            // collects a download into memory
 public:
  uint8_t* b; size_t n = 0, cap;
  BufWriter(uint8_t* buf, size_t c) : b(buf), cap(c) {}
  size_t write(uint8_t c) override { if (n < cap) { b[n++] = c; return 1; } return 0; }
  size_t write(const uint8_t* d, size_t l) override { size_t k = (l < cap - n) ? l : cap - n; memcpy(b + n, d, k); n += k; return k; }
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
  void flush() override {}
};

String directLink(String u) {                // Google Drive share link -> direct download link
  u.trim();
  if (u.indexOf("drive.google.com") >= 0) {
    String id = "";
    int i = u.indexOf("/d/");
    if (i >= 0) { int j = u.indexOf('/', i + 3); id = u.substring(i + 3, j < 0 ? u.length() : j); }
    else if ((i = u.indexOf("id=")) >= 0) { int j = u.indexOf('&', i); id = u.substring(i + 3, j < 0 ? u.length() : j); }
    if (id.length()) return "https://drive.google.com/uc?export=download&id=" + id;
  }
  return u;
}

// Photos are downloaded once into the ESP32's flash (LittleFS) and drawn in colour from there.
static int boxX, boxY;
int jpegDraw(JPEGDRAW* d) {
  gfx->draw16bitBeRGBBitmap(boxX + d->x, boxY + d->y, d->pPixels, d->iWidth, d->iHeight);
  return 1;
}

bool savePhoto(const String& url, const char* path) {
  if (url.length() < 8 || WiFi.status() != WL_CONNECTED) return false;
  const size_t MAXB = 60000;            // photo file must be under ~60 KB
  uint8_t* buf = (uint8_t*)malloc(MAXB);
  if (!buf) { Serial.println("Photo: not enough memory"); return false; }
  WiFiClientSecure client; client.setInsecure();
  HTTPClient http; http.setTimeout(12000);
  http.setFollowRedirects(HTTPC_FORCE_FOLLOW_REDIRECTS);   // Google Drive redirects
  size_t got = 0;
  String link = directLink(url);
  int code = http.begin(client, link) ? http.GET() : -1;
  if (code == 200) {
    BufWriter w(buf, MAXB);
    int r = http.writeToStream(&w);
    got = w.n;
    if (r < 0 && got >= MAXB) Serial.println("Photo: file too big (over 60 KB) - make it smaller");
  }
  http.end();
  bool ok = got > 100 && buf[0] == 0xFF && buf[1] == 0xD8;
  if (got > 1 && !ok) Serial.println("Photo: this is NOT a JPG (maybe a PNG, or a sign-in page because the file is not shared publicly)");
  if (ok) { File f = LittleFS.open(path, "w"); if (f) { f.write(buf, got); f.close(); } else ok = false; }
  free(buf);
  Serial.printf("Photo: %s -> HTTP %d, %u bytes, %s\n", link.c_str(), code, (unsigned)got, ok ? "saved" : "FAILED");
  return ok;
}

// draws the saved photo centred inside the box (w x h); returns false if it can't
bool drawPhoto(const char* path, int x, int y, int w, int h) {
  File f = LittleFS.open(path, "r"); if (!f) return false;
  size_t n = f.size(); uint8_t* buf = (uint8_t*)malloc(n);
  if (!buf) { f.close(); return false; }
  f.read(buf, n); f.close();
  bool ok = false;
  if (jpeg.openRAM(buf, n, jpegDraw)) {
    jpeg.setPixelType(RGB565_BIG_ENDIAN);
    int iw = jpeg.getWidth(), ih = jpeg.getHeight(), scale = 1, opt = 0;
    while (scale < 8 && (iw / scale > w || ih / scale > h)) scale *= 2;
    if (scale == 2) opt = JPEG_SCALE_HALF; else if (scale == 4) opt = JPEG_SCALE_QUARTER; else if (scale == 8) opt = JPEG_SCALE_EIGHTH;
    int dw = iw / scale, dh = ih / scale;
    if (dw <= w && dh <= h) {
      boxX = x + (w - dw) / 2; boxY = y + (h - dh) / 2;
      ok = jpeg.decode(0, 0, opt) == 1;
    }
    jpeg.close();
  }
  free(buf);
  return ok;
}

// ================= READ STATION + SELLER (through the LiwaLoop server) =================
void refreshStation() {
  if (WiFi.status() != WL_CONNECTED) return;
  JsonDocument doc;
  if (api("info", "", doc) != 200) return;
  stationMode = String(doc["mode"] | "seller");
  questStages = doc["stages"] | 3;
  seller = doc["seller"] | "";
  if (seller == "") { shopName = shopPlace = shopAbout = shopPhotoUrl = ""; productCount = 0; visitors = 0; shopHasImg = false; return; }
  shopName = doc["nameEn"] | ""; shopPlace = doc["placeEn"] | ""; shopAbout = doc["aboutEn"] | ""; shopPhotoUrl = doc["photo"] | "";
  if (shopName == "") shopName = seller;
  int n = 0;
  for (JsonObject p : doc["products"].as<JsonArray>()) {
    if (n >= MAX_PRODUCTS) break;
    products[n].name = p["name"] | "Product";
    products[n].price = p["price"] | "";
    products[n].size = p["size"] | "";
    products[n].photoUrl = p["photo"] | "";
    n++;
  }
  productCount = n;
  visitors = doc["visitors"] | 0;

  // photos: download only when the link changed
  // (a photo that failed is tried again at the next refresh)
  if (shopPhotoUrl != shopLoadedUrl) { shopHasImg = savePhoto(shopPhotoUrl, "/shop.jpg"); if (shopHasImg) shopLoadedUrl = shopPhotoUrl; }
  for (int i = 0; i < productCount; i++) {
    if (products[i].photoUrl == "") { Serial.printf("Product %d (%s) has no photo link\n", i + 1, products[i].name.c_str()); products[i].hasImg = false; continue; }
    if (products[i].photoUrl != products[i].loadedUrl) {
      products[i].hasImg = savePhoto(products[i].photoUrl, ("/p" + String(i) + ".jpg").c_str());
      if (products[i].hasImg) products[i].loadedUrl = products[i].photoUrl;
    }
  }
  Serial.printf("Station %s -> seller %s, %d products, %d visitors\n", STATION_ID.c_str(), seller.c_str(), productCount, visitors);
}

// ================= TAP SAVING + OFFLINE QUEUE =================
// "Already saved?" is decided by the LiwaLoop DATABASE (through the server), not by the ESP32's memory.
// returns  1 = newly saved, 2 = was already saved (nothing written), 0 = failed (keep it and try later)
int sendTap(const String& card, const String& when, String* since = nullptr) {
  JsonDocument r;
  String extra = ",\"card\":\"" + card + "\",\"time\":\"" + when + "\"";
  if (api("tap", extra, r) != 200) return 0;
  int result = r["result"] | 0;
  String s = r["seller"] | "";
  if (s != "") seller = s;
  if (result == 2 && since) *since = r["since"] | "";
  return result;
}
int queued() { queueStore.begin("queue", true); int n = queueStore.getInt("n", 0); queueStore.end(); return n; }
void queueTap(const String& card, const String& when) {
  queueStore.begin("queue", false);
  int n = queueStore.getInt("n", 0);
  if (n < 50) { queueStore.putString(("c" + String(n)).c_str(), card + "," + when); queueStore.putInt("n", n + 1); }
  queueStore.end();
}
void flushQueue() {
  queueStore.begin("queue", false);
  int n = queueStore.getInt("n", 0), sent = 0;
  while (sent < n) {
    String item = queueStore.getString(("c" + String(sent)).c_str(), "");
    int comma = item.indexOf(',');
    // a queued tap is done if it was saved now OR the database says it was already saved
    if (comma < 0 || sendTap(item.substring(0, comma), item.substring(comma + 1)) == 0) break;
    sent++;
  }
  if (sent > 0) {
    for (int i = sent; i < n; i++)
      queueStore.putString(("c" + String(i - sent)).c_str(), queueStore.getString(("c" + String(i)).c_str(), ""));
    queueStore.putInt("n", n - sent);
  }
  queueStore.end();
}

// ================= ENERGY SAVING (ultrasonic wake-up) =================
extern int slideDrawn; extern bool questIdleDrawn; extern unsigned long questUntil;
bool asleep = false, sensorSeen = false;
unsigned long lastPresenceMs = 0, lastPingMs = 0, bootMs = 0;
void backlight(int level) {                        // 0 = off ... 255 = full
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(TFT_BL, level);
#else
  ledcWrite(0, level);
#endif
}
void backlightSetup() {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(TFT_BL, 5000, 8);
#else
  ledcSetup(0, 5000, 8); ledcAttachPin(TFT_BL, 0);
#endif
  backlight(255);
}
int distanceCm() {                                 // -1 = no echo (nobody in range, or no sensor)
  digitalWrite(US_TRIG, LOW); delayMicroseconds(3);
  digitalWrite(US_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_TRIG, LOW);
  unsigned long us = pulseIn(US_ECHO, HIGH, 12000);  // 12 ms = about 2 m, keeps the loop fast
  return us ? (int)(us / 58) : -1;
}
void wakeUp() {
  lastPresenceMs = millis();
  if (!asleep) return;
  asleep = false;
  slideDrawn = -1; questIdleDrawn = false;          // redraw the screen
  for (int b = 40; b <= 255; b += 35) { backlight(b); delay(12); }
  backlight(255);
  Serial.println("Wake up");
}
// ---------------- LIGHTS ----------------
uint8_t glow = 0, glowTarget = 0; unsigned long flashUntil = 0; uint32_t flashColor = 0;
void lightsSetup() { strip.begin(); strip.setBrightness(120); strip.clear(); strip.show(); }
void lightsFlash(bool ok) { flashColor = ok ? strip.Color(40, 220, 120) : strip.Color(230, 160, 40); flashUntil = millis() + 1500; }
void lightsUpdate() {                                // called often from the loop
  static unsigned long last = 0; unsigned long now = millis();
  if (now - last < 30) return; last = now;
  if (now < flashUntil) {                            // tap result: blink 3 times
    bool on = ((flashUntil - now) / 250) % 2 == 0;
    for (int i = 0; i < LED_COUNT; i++) strip.setPixelColor(i, on ? flashColor : 0);
    strip.show(); return;
  }
  if (glow < glowTarget) glow = min(255, glow + 12); else if (glow > glowTarget) glow = max(0, glow - 6);
  float wave = 0.85 + 0.15 * sin(now / 400.0);      // gentle "breathing"
  for (int i = 0; i < LED_COUNT; i++) {
    float k = glow / 255.0 * wave;
    strip.setPixelColor(i, strip.Color(10 * k, 170 * k, 160 * k));   // LiwaLoop teal
  }
  strip.show();
}
// ---------------- PEOPLE COUNTER (for the seller) ----------------
unsigned long visitStart = 0, visitLast = 0; bool inVisit = false;
long statNear = 0, statStops = 0, statDwell = 0; long statHours[24]; unsigned long lastStatsMs = 0;
int uaeHour() { String t = nowIso(); return t.length() >= 13 ? t.substring(11, 13).toInt() : -1; }
void countPerson(int cm) {
  unsigned long now = millis();
  bool near = cm > 2 && cm < WAKE_CM;
  if (near) {
    if (!inVisit) { inVisit = true; visitStart = now; }
    visitLast = now;
  } else if (inVisit && now - visitLast > GONE_MS) {           // that person has left
    inVisit = false;
    unsigned long stay = visitLast - visitStart;
    statNear++;
    if (stay >= STOP_MS) {
      statStops++; statDwell += stay / 1000;
      int h = uaeHour(); if (h >= 0 && h < 24) statHours[h]++;
    }
  }
}
void sendStats() {
  if (millis() - lastStatsMs < STATS_EVERY_MS) return;
  lastStatsMs = millis();
  if (!statNear && !statStops) return;
  if (WiFi.status() != WL_CONNECTED || !paired()) return;      // keep counting, send next time
  String hours = "{"; bool first = true;
  for (int h = 0; h < 24; h++) if (statHours[h]) { hours += String(first ? "" : ",") + "\"" + h + "\":" + statHours[h]; first = false; }
  hours += "}";
  String extra = ",\"near\":" + String(statNear) + ",\"stops\":" + String(statStops) + ",\"dwell\":" + String(statDwell) +
                 ",\"day\":\"" + nowIso().substring(0, 10) + "\",\"hours\":" + hours;
  JsonDocument r;
  if (api("stats", extra, r) == 200) { statNear = statStops = statDwell = 0; for (int h = 0; h < 24; h++) statHours[h] = 0; Serial.println("People stats sent"); }
}
void checkPresence() {
  unsigned long now = millis();
  lightsUpdate();
  if (now - lastPingMs < 250) return;
  lastPingMs = now;
  int cm = distanceCm();
  if (cm > 0) sensorSeen = true;
  countPerson(cm);
  glowTarget = (cm > 2 && cm < WAKE_CM) ? map(constrain(cm, 20, WAKE_CM), 20, WAKE_CM, 255, 70) : 0;   // closer = brighter
  if (cm > 2 && cm < WAKE_CM) wakeUp();
  // no sensor connected -> never sleep (the station keeps working as before)
  if (!sensorSeen && now - bootMs > 15000) { lastPresenceMs = now; return; }
  if (!asleep && now - lastPresenceMs > SLEEP_AFTER_MS && !questUntil) {
    asleep = true;
    for (int b = 255; b >= 0; b -= 25) { backlight(b); delay(15); }
    backlight(0);
    Serial.println("Sleeping (nobody near)");
  }
}

// ================= DRAWING HELPERS (480 x 320 colour) =================
// built-in font: each letter is 6 x 8 pixels times the size
void txt(int x, int y, const String& s, int size = 2, uint16_t c = C_WHITE) {
  gfx->setTextSize(size); gfx->setTextColor(c); gfx->setCursor(x, y); gfx->print(s);
}
int textW(const String& s, int size) { return s.length() * 6 * size; }
void ctxt(int y, const String& s, int size, uint16_t c) { txt((SW - textW(s, size)) / 2, y, s, size, c); }
// word-wrap inside a box; returns the y below the last line
int wrap(int x, int y, int w, const String& s, int size, int maxLines, uint16_t c = C_WHITE) {
  int perLine = max(1, w / (6 * size)), line = 0; String rest = s; rest.trim();
  while (rest.length() && line < maxLines) {
    String part = rest;
    if ((int)rest.length() > perLine) {
      int cut = rest.lastIndexOf(' ', perLine);
      if (cut <= 0) cut = perLine;
      part = rest.substring(0, cut);
      if (line == maxLines - 1) part = rest.substring(0, perLine - 1) + "~";
    }
    txt(x, y + line * (8 * size + 6), part, size, c);
    rest = rest.substring(part.length()); rest.trim();
    line++;
  }
  return y + line * (8 * size + 6);
}
void logo(int x, int y, uint16_t c) {            // "loop" sign: two joined rings
  for (int k = 0; k < 3; k++) { gfx->drawCircle(x + 14, y + 14, 14 - k, c); gfx->drawCircle(x + 36, y + 14, 14 - k, c); }
}
void topBar(const String& left, const String& right, uint16_t bg = C_GOLD) {
  gfx->fillRect(0, 0, SW, 44, bg);
  txt(14, 14, left, 2, C_DARK);
  txt(SW - 14 - textW(right, 2), 14, right, 2, C_DARK);
}
void footer(const String& s) {
  gfx->fillRect(0, SH - 34, SW, 34, C_PANEL);
  txt(14, SH - 24, s, 2, C_SAND);
}
void tick(int cx, int cy, int r, bool ok) {
  gfx->fillCircle(cx, cy, r, ok ? C_TEAL : C_RED);
  for (int w = -3; w <= 3; w++) {
    if (ok) { gfx->drawLine(cx - r / 2, cy + w, cx - r / 8, cy + r / 3 + w, C_WHITE); gfx->drawLine(cx - r / 8, cy + r / 3 + w, cx + r / 2, cy - r / 3 + w, C_WHITE); }
    else { gfx->drawLine(cx - r / 3 + w, cy - r / 3, cx + r / 3 + w, cy + r / 3, C_WHITE); gfx->drawLine(cx + r / 3 + w, cy - r / 3, cx - r / 3 + w, cy + r / 3, C_WHITE); }
  }
}
String statusText() {
  int q = queued();
  return String(WiFi.status() == WL_CONNECTED ? "Online" : "Offline") + (q ? "  waiting " + String(q) : "") + "   " + clockText();
}

// ================= SELLER MODE: SLIDESHOW =================
enum { S_HOME, S_SHOP, S_ABOUT, S_PRODUCT, S_INFO };
struct Slide { int type, idx; };
Slide slides[4 + MAX_PRODUCTS];
int slideTotal = 0, slideNow = 0, slideDrawn = -1;
unsigned long slideStart = 0;

void buildSlides() {
  slideTotal = 0;
  slides[slideTotal++] = {S_HOME, 0};
  if (seller != "") {
    slides[slideTotal++] = {S_SHOP, 0};
    if (shopAbout.length()) slides[slideTotal++] = {S_ABOUT, 0};
    for (int i = 0; i < productCount; i++) slides[slideTotal++] = {S_PRODUCT, i};
  }
  slides[slideTotal++] = {S_INFO, 0};
  if (slideNow >= slideTotal) slideNow = 0;
  slideDrawn = -1;
}
unsigned long slideLength(int k) { return slides[k].type == S_HOME ? 7000 : 5000; }

void drawSlide(int k) {
  Slide s = slides[k];
  String shop = shopName.length() ? shopName : "LiwaLoop";
  if (s.type == S_HOME) {
    gfx->fillScreen(C_DARK);
    logo(24, 24, C_GOLD); txt(92, 28, "LiwaLoop", 3, C_SAND);
    wrap(24, 92, 300, seller != "" ? shop : "No seller yet", 4, 2, C_WHITE);
    if (shopPlace.length()) txt(24, 190, shopPlace, 2, C_GOLD);
    wrap(24, 226, 280, seller != "" ? "Tap your wristband to save this shop" : "Register this station on the website", 2, 2, C_SAND);
    footer(String("Station ") + STATION_ID + "   " + statusText());
  } else if (s.type == S_SHOP) {
    gfx->fillScreen(C_SAND);
    topBar("Welcome to", String(visitors) + " saved");
    bool img = shopHasImg && drawPhoto("/shop.jpg", 16, 56, 210, 210);
    int tx = img ? 240 : 24, tw = img ? 226 : 430;
    int y = wrap(tx, 64, tw, shop, 3, 3, C_DARK);
    if (shopPlace.length()) wrap(tx, y + 6, tw, shopPlace, 2, 2, C_GOLD);
    footer("Tap your wristband to save this shop");
  } else if (s.type == S_ABOUT) {
    gfx->fillScreen(C_SAND);
    topBar("About", shop.substring(0, 18));
    wrap(24, 66, 432, shopAbout, 2, 9, C_DARK);
    footer("Tap your wristband to save this shop");
  } else if (s.type == S_PRODUCT) {
    Product& p = products[s.idx];
    gfx->fillScreen(C_SAND);
    topBar(shop.substring(0, 22), String(s.idx + 1) + "/" + String(productCount));
    bool img = p.hasImg && drawPhoto(("/p" + String(s.idx) + ".jpg").c_str(), 16, 56, 210, 210);
    int tx = img ? 240 : 24, tw = img ? 226 : 430;
    int y = wrap(tx, 64, tw, p.name, 3, 3, C_DARK);
    txt(tx, y + 14, p.price, 5, C_TEAL); txt(tx + textW(p.price, 5) + 8, y + 34, "AED", 2, C_TEAL);
    if (p.size.length()) txt(tx, y + 74, p.size, 2, C_GREY);
    footer("Tap your wristband to save this shop");
  } else {                                                          // S_INFO
    gfx->fillScreen(C_DARK);
    txt(24, 24, String("Station ") + STATION_ID, 2, C_GOLD);
    String d = nowIso();
    ctxt(90, clockText(), 8, C_WHITE);
    if (d[4] == '-') ctxt(170, d.substring(8, 10) + "/" + d.substring(5, 7) + "/" + d.substring(0, 4), 3, C_SAND);
    ctxt(220, String(visitors) + " visitors saved this shop", 2, C_SAND);
    footer(statusText());
  }
}

// ================= QUEST MODE: SCREENS =================
unsigned long questUntil = 0;        // a result screen stays up until this time, then back to the start screen
bool questIdleDrawn = false;

void questIdle() {
  gfx->fillScreen(C_DARK);
  logo(24, 20, C_GOLD); txt(92, 24, "LiwaLoop", 3, C_SAND);
  ctxt(84, "AL DHAFRA QUEST", 4, C_GOLD);
  ctxt(140, "Tap your wristband", 3, C_WHITE);
  ctxt(176, "to play and win a discount!", 2, C_SAND);
  ctxt(212, String(questStages) + " stages - find the stalls - scan the tokens", 2, C_SAND);
  footer(String("Station ") + STATION_ID + "   Everyone plays free   " + clockText());
  questIdleDrawn = true;
}

// shows the answer the server sent for a tap in quest mode
void showQuest(JsonDocument& r) {
  String screen = r["screen"] | "error", title = r["title"] | "", text = r["text"] | "";
  int stage = r["stage"] | 0, total = r["total"] | questStages;
  String stageTxt = stage ? "Stage " + String(stage) + " of " + String(total) : "Al Dhafra Quest";
  questIdleDrawn = false;
  if (screen == "question") {
    gfx->fillScreen(C_DARK);
    topBar(r["back"] ? "Welcome back!" : "Your question", stageTxt);
    wrap(24, 70, 432, r["question"] | "", 3, 5, C_WHITE);
    gfx->fillRoundRect(16, 224, SW - 32, 50, 10, C_PANEL);
    txt(30, 241, r["back"] ? "Now scan your quest token here" : "Find the stall, bring its quest token", 2, C_GOLD);
    footer("Your progress is saved on your wristband");
    questUntil = millis() + 30000;
  } else if (screen == "correct") {
    gfx->fillScreen(C_DARK);
    tick(70, 110, 46, true);
    txt(140, 80, "Correct!", 5, C_WHITE);
    txt(140, 130, stageTxt + " done", 2, C_GOLD);
    String fact = r["fact"] | "";
    if (fact.length()) wrap(24, 180, 432, "Did you know? " + fact, 2, 3, C_SAND);
    footer("Drop the token in the slot, then tap your band");
    questUntil = millis() + 9000;
  } else if (screen == "win") {
    gfx->fillScreen(C_DARK);
    ctxt(24, "QUEST COMPLETE!", 4, C_GOLD);
    if (!r["voucher"].isNull()) {
      gfx->fillRoundRect(40, 76, SW - 80, 170, 16, C_SAND);
      ctxt(92, String(r["voucher"]["discount"] | 0) + "% OFF", 6, C_TEAL);
      ctxt(152, "at " + String(r["voucher"]["shop"] | ""), 3, C_DARK);
      ctxt(196, "Your voucher is saved on My Liwa", 2, C_DARK);
      ctxt(222, "Valid until " + String(r["voucher"]["expires"] | ""), 2, C_GREY);
      footer("Log in: liwaloop-1.onrender.com + your wristband");
    } else {
      ctxt(120, "Well done, explorer!", 3, C_WHITE);
      ctxt(170, "Ask the LiwaLoop team for your prize", 2, C_SAND);
      footer("Drop the token in the slot");
    }
    questUntil = millis() + 20000;
  } else {
    bool ok = screen == "linked" || screen == "done";
    gfx->fillScreen(C_DARK);
    tick(70, 110, 46, ok);
    wrap(140, 76, 320, title, 3, 2, C_WHITE);
    String hint = r["hint"] | "";
    int y = wrap(24, 176, 432, text, 2, 3, C_SAND);
    if (hint.length()) wrap(24, y + 8, 432, "Hint: " + hint, 2, 3, C_GOLD);
    footer(screen == "wrong" ? stageTxt : "Al Dhafra Quest");
    questUntil = millis() + 8000;
  }
}

void drawFrame() {
  unsigned long now = millis();
  if (stationMode == "quest") {
    if (questUntil && now > questUntil) { questUntil = 0; questIdleDrawn = false; }
    if (!questUntil && !questIdleDrawn) questIdle();
    static unsigned long lastClock = 0;
    if (!questUntil && now - lastClock > 30000) { lastClock = now; questIdle(); }
    return;
  }
  if (now - slideStart > slideLength(slideNow)) { slideNow = (slideNow + 1) % slideTotal; slideStart = now; }
  if (slideDrawn != slideNow) { drawSlide(slideNow); slideDrawn = slideNow; }
  if (slides[slideNow].type == S_HOME && seller != "") {                 // ripples = "tap here"
    static int r = 0; static unsigned long lastR = 0;
    if (now - lastR > 80) {
      lastR = now;
      gfx->drawCircle(392, 150, 20 + r, C_DARK); r = (r + 4) % 44;
      gfx->drawCircle(392, 150, 20 + r, C_GOLD); gfx->fillCircle(392, 150, 18, C_GOLD);
    }
  }
}

// ================= SELLER MODE: TAP RESULT =================
void rippleAnim() {
  for (int r = 10; r < 200; r += 30) gfx->drawCircle(SW / 2, SH / 2, r, C_GOLD);
  ctxt(SH / 2 - 12, "Saving...", 3, C_WHITE);
}
void resultAnim(bool ok, const String& l1, const String& l2, const String& l3) {
  lightsFlash(ok);
  gfx->fillScreen(C_DARK);
  tick(SW / 2, 96, 56, ok);
  ctxt(170, l1, 4, C_WHITE);
  ctxt(220, l2, 2, C_SAND);
  ctxt(250, l3, 2, C_GOLD);
  delay(2600);
  slideDrawn = -1;
}

void bootScreen(const String& msg) {
  Serial.println(msg);
  gfx->fillScreen(C_DARK);
  logo(SW / 2 - 25, 90, C_GOLD); ctxt(140, "LiwaLoop", 4, C_SAND);
  ctxt(220, msg, 2, C_WHITE);
}

// ================= SAVED SETTINGS =================
void loadConfig() {
  cfg.begin("cfg", true);
  wifiName = cfg.getString("ssid", ""); wifiPass = cfg.getString("pass", "");
  STATION_ID = cfg.getString("station", ""); STATION_KEY = cfg.getString("key", "");
  cfg.end();
}
void saveConfig() {
  cfg.begin("cfg", false);
  cfg.putString("ssid", wifiName); cfg.putString("pass", wifiPass);
  cfg.putString("station", STATION_ID); cfg.putString("key", STATION_KEY);
  cfg.end();
}
bool paired() { return STATION_ID.length() > 0 && STATION_KEY.length() > 0; }
String randomDigits(int n) { String s = ""; for (int i = 0; i < n; i++) s += char('0' + esp_random() % 10); return s; }
String randomHex(int bytes) { String s = ""; for (int i = 0; i < bytes; i++) { uint8_t b = esp_random() & 0xFF; if (b < 0x10) s += "0"; s += String(b, HEX); } return s; }

void infoScreen(const String& title, const String& l1, const String& l2, const String& l3, const String& l4 = "") {
  Serial.println(title + " | " + l1 + " | " + l2 + " | " + l3 + " | " + l4);
  gfx->fillScreen(C_DARK);
  topBar(title, "LiwaLoop");
  txt(24, 70, l1, 3, C_SAND); txt(24, 120, l2, 3, C_WHITE); txt(24, 170, l3, 3, C_GOLD); txt(24, 230, l4, 2, C_SAND);
  questIdleDrawn = false; slideDrawn = -1;
}

// ================= WI-FI SETUP FROM A PHONE =================
// The station makes its own Wi-Fi. Staff join it with a phone and choose the festival Wi-Fi.
String htmlEsc(const String& s) { String o = s; o.replace("&", "&amp;"); o.replace("<", "&lt;"); o.replace(">", "&gt;"); o.replace("\"", "&quot;"); return o; }

// returns true when new Wi-Fi details were saved (the station then restarts)
bool wifiSetupPortal(unsigned long minutes) {
  char apName[32]; snprintf(apName, sizeof(apName), "LiwaLoop-Setup-%04X", (unsigned)(ESP.getEfuseMac() & 0xFFFF));
  String apPass = randomDigits(8);                 // shown only on this station's screen
  WiFi.disconnect(true); delay(100);
  WiFi.mode(WIFI_AP_STA);
  int n = WiFi.scanNetworks();
  WiFi.softAP(apName, apPass.c_str());
  delay(200);
  DNSServer dns; dns.start(53, "*", WiFi.softAPIP());   // any web address opens the setup page
  WebServer server(80);
  String options = "";
  for (int i = 0; i < n && i < 20; i++) {
    String ssid = WiFi.SSID(i); if (ssid == "" || options.indexOf(">" + htmlEsc(ssid) + "<") >= 0) continue;
    options += "<option>" + htmlEsc(ssid) + "</option>";
  }
  bool saved = false;
  auto page = [&]() {
    server.send(200, "text/html; charset=utf-8",
      "<!DOCTYPE html><html><head><meta name=viewport content='width=device-width,initial-scale=1'><title>LiwaLoop setup</title>"
      "<style>body{font-family:system-ui,Arial;background:#f5ecdd;color:#26201a;margin:0;padding:20px}"
      ".b{background:#fff;border-radius:16px;padding:18px;max-width:420px;margin:auto;box-shadow:0 2px 14px #0001}"
      "label{display:block;margin:12px 0 4px;font-weight:600;font-size:14px}select,input{width:100%;font-size:17px;padding:11px;border:1px solid #d9ccb8;border-radius:12px;box-sizing:border-box}"
      "button{margin-top:16px;width:100%;font-size:17px;padding:13px;border:0;border-radius:12px;background:#7a4a22;color:#fff;font-weight:600}</style></head>"
      "<body><div class=b><h2>LiwaLoop station Wi-Fi</h2><p>Choose the Wi-Fi this station should use.<br>اختر شبكة الواي فاي لهذا الجهاز.</p>"
      "<form method=POST action=/save><label>Wi-Fi network / الشبكة</label><select name=s onchange=\"o.value=''\">" + options + "</select>"
      "<label>Not in the list? Type its name / غير موجودة؟ اكتب اسمها</label><input id=o name=o autocapitalize=none>"
      "<label>Wi-Fi password / كلمة المرور</label><input name=p type=password>"
      "<button>Save / حفظ</button></form></div></body></html>");
  };
  server.on("/", page);
  server.on("/save", HTTP_POST, [&]() {
    String ssid = server.arg("o"); ssid.trim(); if (ssid == "") ssid = server.arg("s");
    if (ssid == "") { page(); return; }
    wifiName = ssid; wifiPass = server.arg("p"); saveConfig(); saved = true;
    server.send(200, "text/html; charset=utf-8", "<!DOCTYPE html><meta name=viewport content='width=device-width'><body style='font-family:system-ui;padding:30px;text-align:center'>"
      "<h2>Saved ✓</h2><p>The station will now join <b>" + htmlEsc(ssid) + "</b>.<br>You can close this page.</p><p>تم الحفظ ✓</p></body>");
  });
  server.onNotFound([&]() { server.sendHeader("Location", "http://192.168.4.1/", true); server.send(302, "text/plain", ""); });
  server.begin();
  infoScreen("Wi-Fi setup", "1 On a phone join:", String(apName), "Password " + apPass, "2 Open 192.168.4.1");
  unsigned long start = millis();
  while (!saved && millis() - start < minutes * 60000UL) { dns.processNextRequest(); server.handleClient(); delay(5); }
  if (saved) { unsigned long t = millis(); while (millis() - t < 1500) { server.handleClient(); delay(5); } }
  server.stop(); dns.stop(); WiFi.softAPdisconnect(true); WiFi.mode(WIFI_STA);
  return saved;
}

bool connectWifi(int seconds) {
  if (wifiName == "") return false;
  infoScreen("Wi-Fi", "Joining", wifiName, "...");
  WiFi.mode(WIFI_STA);
  WiFi.begin(wifiName.c_str(), wifiPass.c_str());
  for (int i = 0; i < seconds * 2 && WiFi.status() != WL_CONNECTED; i++) delay(500);
  return WiFi.status() == WL_CONNECTED;
}

// Holding the BOOT button for 3 seconds opens Wi-Fi setup
void checkSetupButton() {
  if (digitalRead(SETUP_BUTTON) != LOW) return;
  unsigned long t = millis();
  while (digitalRead(SETUP_BUTTON) == LOW) { if (millis() - t > 3000) { if (wifiSetupPortal(10)) ESP.restart(); connectWifi(15); return; } delay(20); }
}

// ================= PAIRING WITH THE WEBSITE =================
// The station makes its own secret key and shows a 6-digit code.
// Staff type the code on the website (Staff > Add a station). Then the server trusts this key.
void pairingMode() {
  STATION_ID = ""; STATION_KEY = ""; saveConfig();
  needPairing = false;
  String key = randomHex(16);
  while (true) {
    if (WiFi.status() != WL_CONNECTED) {
      infoScreen("Pairing", "No internet", "Check Wi-Fi", "Hold BOOT 3s = setup");
      checkSetupButton(); delay(500);
      if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); delay(4000); }
      continue;
    }
    String code = randomDigits(6); if (code[0] == '0') code[0] = '1';
    String extra = ",\"code\":\"" + code + "\",\"key\":\"" + key + "\"";
    JsonDocument r;
    int c = api("pairStart", extra, r);
    if (c == 409) continue;                                 // code already in use: pick another
    if (c != 200) { infoScreen("Pairing", "Server not", "reachable", "Trying again..."); delay(5000); continue; }
    gfx->fillScreen(C_DARK);
    topBar("Pair this station", "Staff only");
    ctxt(80, "Pair code", 3, C_SAND);
    ctxt(130, code, 8, C_GOLD);
    ctxt(220, "Website > Staff > Add a station", 2, C_WHITE);
    ctxt(250, "Type the station number and this code", 2, C_SAND);
    Serial.println("PAIR CODE: " + code);
    unsigned long start = millis();
    while (millis() - start < 9UL * 60000UL) {             // the code works for about 10 minutes
      delay(3000);
      checkSetupButton();
      JsonDocument p;
      int k = api("pairCheck", extra, p);
      if (k == 200 && String(p["station"] | "") != "") {
        STATION_ID = String(p["station"] | ""); STATION_KEY = key; saveConfig();
        infoScreen("Paired", STATION_ID + " is ready", "", "Loading shop...");
        Serial.println("Paired as " + STATION_ID);
        delay(1500);
        return;
      }
      if (k == 404) break;                                  // expired: show a new code
    }
  }
}

void setup() {
  lightsSetup();                                   // light bar off at start
  Serial.begin(115200);
  Wire.begin(I2C_SDA, I2C_SCL);
  backlightSetup();
  pinMode(US_TRIG, OUTPUT); pinMode(US_ECHO, INPUT);
  bootMs = lastPresenceMs = millis();
  if (!gfx->begin()) Serial.println("SCREEN NOT FOUND - check CS D5, DC D4, RESET D16, SCK D18, SDI D23");
  gfx->fillScreen(C_DARK);
  if (!LittleFS.begin(true)) Serial.println("Flash storage failed: photos will not show");
  hasRtc = rtc.begin();
  Serial.println(hasRtc ? "Clock ok" : "Clock NOT FOUND (internet time still works)");
  bootScreen("Starting...");

  SPI.begin(RC_SCK, RC_MISO, RC_MOSI, RC_SS);
  rfid.PCD_Init(); delay(50);
  rfid.PCD_SetAntennaGain(rfid.RxGain_max);
  byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  bool readerOk = !(v == 0x00 || v == 0xFF);
  Serial.printf("READER,0x%X,%s\n", v, readerOk ? "ok" : "NOT FOUND - check wiring");
  if (!readerOk) { bootScreen("Reader NOT FOUND"); delay(3000); }

  pinMode(SETUP_BUTTON, INPUT_PULLUP);
  loadConfig();
  // ---- Wi-Fi: no saved Wi-Fi, or it can't be found -> setup from a phone ----
  if (!connectWifi(15)) {
    if (wifiSetupPortal(wifiName == "" ? 30 : 3)) ESP.restart();   // first time: wait up to 30 min; later: 3 min, then work offline
    connectWifi(15);
  }
  configTzTime("<+04>-4", "pool.ntp.org");        // UAE local time
  // ---- pairing: not paired yet -> show a pair code for staff ----
  if (!paired() && WiFi.status() == WL_CONNECTED) pairingMode();
  bootScreen(WiFi.status() == WL_CONNECTED ? "Loading shop..." : "Offline");
  refreshStation();
  lastRefreshMs = millis();
  buildSlides(); slideStart = millis();
}

void loop() {
  checkSetupButton();
  if ((needPairing || !paired()) && WiFi.status() == WL_CONNECTED) {   // unpaired by staff, or never paired
    pairingMode(); refreshStation(); buildSlides(); lastRefreshMs = millis();
  }
  unsigned long now = millis();
  if (now - lastFlushMs > 30000) {                 // Wi-Fi + upload waiting taps
    if (WiFi.status() != WL_CONNECTED) WiFi.reconnect(); else if (stationMode == "seller") flushQueue();
    lastFlushMs = now;
  }
  if (now - lastRefreshMs > 60000 && (stationMode == "quest" ? !questUntil : slides[slideNow].type == S_HOME)) {   // new info every minute
    refreshStation(); buildSlides(); lastRefreshMs = millis();
  }

  checkPresence();
  sendStats();                                     // people counter -> seller's website (every 5 min)
  if (!asleep) drawFrame();

  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  String uid = "";
  for (byte i = 0; i < rfid.uid.size; i++) { if (rfid.uid.uidByte[i] < 0x10) uid += "0"; uid += String(rfid.uid.uidByte[i], HEX); }
  uid.toUpperCase();
  rfid.PICC_HaltA(); rfid.PCD_StopCrypto1();
  wakeUp();                                        // a tap always wakes the screen
  if (uid == lastUid && millis() - lastTapMs < 5000) return;
  lastUid = uid; lastTapMs = millis();

  String when = nowIso();
  // ---- QUEST MODE: the server decides (wristband, token, or a token being linked by staff) ----
  if (stationMode == "quest") {
    if (WiFi.status() != WL_CONNECTED) { JsonDocument e; e["screen"] = "error"; e["title"] = "No internet"; e["text"] = "Please try again in a minute."; showQuest(e); return; }
    gfx->fillCircle(SW - 30, 30, 10, C_GOLD);                // small "reading" dot
    JsonDocument r;
    String extra = ",\"card\":\"" + uid + "\",\"time\":\"" + when + "\"";
    int c = api("tap", extra, r);
    if (c == 200 && String(r["mode"] | "") == "quest") showQuest(r);
    else if (c == 200) { stationMode = "seller"; refreshStation(); buildSlides(); }   // staff switched back to seller mode
    else { JsonDocument e; e["screen"] = "error"; e["title"] = "Server error"; e["text"] = "Please tap again."; showQuest(e); }
    return;
  }
  // ---- SELLER MODE: a tap interrupts the slideshow ----
  rippleAnim();
  String since = "";
  int result = WiFi.status() == WL_CONNECTED ? sendTap(uid, when, &since) : 0;
  String shop = shopName.length() ? shopName : seller;
  if (result == 1) {
    visitors++;
    resultAnim(true, "Saved!", shop, "See it on My Liwa");   // no wristband code on the public screen
  } else if (result == 2) {
    // answer came from the LiwaLoop database
    String day = since.length() >= 10 ? since.substring(8, 10) + "/" + since.substring(5, 7) + "/" + since.substring(0, 4) : "before";
    resultAnim(true, "Already", "saved " + shop, "See it on My Liwa");
  } else {
    queueTap(uid, when);
    if (WiFi.status() != WL_CONNECTED) resultAnim(false, "Kept", "No internet", "Will send later");
    else if (sellerOfStation() == "") resultAnim(false, "No seller", String("Register ") + STATION_ID, "on the website");
    else resultAnim(false, "Kept", "Server error", "Will send later");
  }
  slideNow = 0; slideStart = millis(); slideDrawn = -1;   // back to the home page
}
