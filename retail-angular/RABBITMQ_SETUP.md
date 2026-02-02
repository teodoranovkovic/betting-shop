# RabbitMQ + Electron Printing Setup

## 📋 Šta je implementirano:

### 1. Electron Main Process (main.js)

- ✅ RabbitMQ konekcija (amqplib)
- ✅ Exchange i Queue setup za Terminal 94 i Location 89
- ✅ Listener za PRINT, PREPAYMENT, TICKET_AUTH, W3EVENTS, PING komande
- ✅ Automatska štampa na Epson štampač (electron-pos-printer)
- ✅ Auto-reconnect nakon pada konekcije

### 2. Preload Script (preload.js)

- ✅ Bezbedna komunikacija između Electron i Angular
- ✅ Event listeners za sve RabbitMQ događaje
- ✅ IPC handlers za status i štampače

### 3. Angular Integration

- ✅ RabbitService - sluša RabbitMQ događaje
- ✅ PrintMonitorComponent - prikaz tiketa i status
- ✅ Real-time prikaz print job-ova
- ✅ Lista dostupnih štampača
- ✅ Test print funkcionalnost

## 🚀 Instalacija i pokretanje:

### 1. Instaliraj dependencije:

```bash
cd /home/teodora/Desktop/DUALSOFT/kiosk-parant/retail-app/retail-angular
npm install
```

### 2. Konfiguriši RabbitMQ parametre:

Otvori `main.js` i promeni:

```javascript
const RABBIT_CONFIG = {
  protocol: "amqp",
  hostname: "app.dualsoft.net", // Tvoj RabbitMQ host
  port: <RABBIT_PORT>,
  username: "admin", // Tvoj username
  password: "admin", // Tvoja password
  vhost: "/",
};

const TERMINAL_ID = 94; // Tvoj terminal ID
const LOCATION_ID = 89; // Tvoja lokacija
```

### 3. Pokreni aplikaciju:

**Development mode** (Angular dev server + Electron):

```bash
npm run electron:dev
```

**Ili ručno:**

```bash
# Terminal 1 - Angular dev server
npm start

# Terminal 2 - Electron
npm run electron
```

**Production build:**

```bash
npm run electron:build
```

## 📝 Kako radi:

1. **RabbitMQ Connection:**
   - Electron se automatski povezuje na RabbitMQ
   - Kreira exchange: `BET_BROKER_EX_94`
   - Kreira queue: `BET_BROKER_Q_94`
   - Bind na `BET_PRINTER_JOBS_EX` exchange

2. **Kada stigne PRINT poruka:**
   - Electron prima poruku iz queue-a
   - Parsira print job event
   - Šalje Angular-u za prikaz
   - Automatski štampa na Epson štampač
   - ACK-uje poruku

3. **Angular UI:**
   - Print Monitor stranica prikazuje:
     - RabbitMQ status (Connected/Disconnected)
     - Terminal ID i Location ID
     - Lista print job-ova sa statusima
     - Dostupni štampači
     - Test print dugme

## 🖨️ Štampanje:

Štampač se automatski detektuje:

1. Prvo traži Epson štampač po imenu
2. Ako nema Epson, koristi prvi dostupan
3. Format tiketa se priprema u `preparePrintData()` funkciji

**Podesi format tiketa:**
Otvori `main.js`, funkcija `preparePrintData()` - ovde prilagodi šta se štampa.

## 🔧 Troubleshooting:

### RabbitMQ se ne povezuje:

- Proveri hostname, port, username, password u `main.js`
- Proveri da li RabbitMQ radi: `telnet <RABBIT_HOST> <RABBIT_PORT>`
- Pogledaj Electron konzolu za greške

### Štampač ne radi:

- Proveri da li je štampač uključen i povezan
- Pokreni test print iz Print Monitor stranice
- Proveri Electron konzolu za greške

### Poruke ne stižu:

- Proveri Terminal ID i Location ID
- Proveri exchange i routing keys
- Proveri da li je queue pravilno bind-ovan

## 📦 Production Build:

```bash
# Build executable
npm run dist

# Naći ćeš executable u:
# release/DualSOFT Retail-1.0.0.AppImage (Linux)
```

## ⚠️ KRITIČNI PROBLEMI I REŠENJA:

### Problem 1: Brisanje Queue/Exchange pri svakom startu

❌ **Loše** (u kodu):

```javascript
await rabbitChannel.deleteExchange(b2betBrokerExchange);
await rabbitChannel.deleteQueue(b2betBrokerQueue);
```

✅ **Dobro** - samo assert i bind:

```javascript
await rabbitChannel.assertExchange(b2betBrokerExchange, "topic", { durable: true });
await rabbitChannel.assertQueue(b2betBrokerQueue, { durable: true });
await rabbitChannel.bindQueue(b2betBrokerQueue, b2betBrokerExchange, "#");
```

**Zašto:** Delete briše poruke u queue-u, bindinge, i resetuje consumer!

---

### Problem 2: Consumer se ne registruje

Dodaj log da potvrdis da je consumer stvarno aktiviran:

```javascript
console.log(`✅ Listening on queue: ${b2betBrokerQueue}`);
rabbitChannel.consume(b2betBrokerQueue, handleRabbitMessage, { noAck: false });
console.log("👂 Consumer registered"); // ← DODAJ OVAJ LOG
```

Ako log **nema**, consumer NIKAD nije registrovan!

---

### Problem 3: Konekcija pada bez reconnecta

Dodaj error handlere:

```javascript
rabbitConnection.on("error", (err) => {
  console.error("❌ RabbitMQ connection error:", err);
  rabbitConnection = null;
  rabbitChannel = null;
  // RECONNECT nakon 2 sec
  setTimeout(() => connectToRabbitMQ(), 2000);
});

rabbitConnection.on("close", () => {
  console.warn("⚠️ RabbitMQ connection closed");
  rabbitConnection = null;
  rabbitChannel = null;
  // RECONNECT nakon 2 sec
  setTimeout(() => connectToRabbitMQ(), 2000);
});
```

---

### Problem 4: Gledaš UI za rb1-dev, ali app je konektana na rb2-dev

Provera: U logu traži:

```
✅ Connected to RabbitMQ on rbX-dev...  ← Koji je X?
```

Ako vidis rb2 ili rb3, ali gledas rb1 UI, onda ce Consumers biti 0!

**Rešenje:** Gledaj u UI za **svu 3 node-a**, ili fiksna konekciju na rb1.

---

## 🎯 Sledeći koraci:

1. ✅ Testiraj RabbitMQ konekciju
2. ✅ Pošalji test print job preko RabbitMQ
3. ✅ **OBAVEZNO:** Ukloni delete operacije iz koda
4. ✅ **OBAVEZNO:** Dodaj Consumer log
5. ✅ **OBAVEZNO:** Dodaj error/reconnect handlere
6. ⚠️ Prilagodi `preparePrintData()` za tvoj tiket format
7. ⚠️ Dodaj logging za production

## 📚 Dodatno:

- RabbitMQ dokumentacija: https://www.rabbitmq.com/
- Electron dokumentacija: https://www.electronjs.org/
- electron-pos-printer: https://www.npmjs.com/package/electron-pos-printer
