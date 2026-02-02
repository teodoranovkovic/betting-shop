const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');

// Load .env in dev/local runs (safe no-op if dotenv isn't installed)
// Prefer process.cwd()/.env because Electron is started from repo root.
try {
  // eslint-disable-next-line global-require
  const dotenv = require('dotenv');
  const candidates = [
    process.env.RETAIL_ENV_FILE,
    path.join(process.cwd(), '.env'),
    path.join(__dirname, '..', '.env'),
  ].filter(Boolean);

  let loadedFrom = null;
  for (const p of candidates) {
    const res = dotenv.config({ path: p });
    if (!res.error) {
      loadedFrom = p;
      break;
    }
  }

  if (loadedFrom) {
    console.log(`✅ Loaded environment from: ${loadedFrom}`);
  }
} catch {
  // ignore
}

// Linux: u nekim okruženjima Electron može da padne sa "GPU process isn't usable".
// Ako se to desi, aplikacija se ugasi pre nego što RabbitMQ konekcija uopšte krene.
if (process.platform === 'linux') {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
  app.commandLine.appendSwitch('disable-software-rasterizer');
}

// Globalne promenljive
let mainWindow = null;
let rabbitConnector = null;

function envString(name, fallback = '') {
  const v = process.env[name];
  if (v === undefined || v === null || v === '') return fallback;
  return String(v);
}

function envInt(name, fallback = 0) {
  const v = process.env[name];
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? n : fallback;
}

function envList(name, fallback = []) {
  const raw = envString(name, '');
  if (!raw) return fallback;
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

const PRINTER_NAME = envString('RETAIL_PRINTER_NAME', 'epson');

// RabbitMQ konfiguracija (isključivo iz env; bez hardkodovanih hostova/portova u kodu)
const RABBIT_HOSTS = envList('RETAIL_RABBIT_HOSTS', []);

const RABBIT_CONFIG = {
  protocol: envString('RETAIL_RABBIT_PROTOCOL', 'amqp'),
  // NOTE: hostname/port are overridden by entries in RETAIL_RABBIT_HOSTS.
  // Kept here only because amqplib expects these fields; values come from env.
  hostname: envString('RETAIL_RABBIT_HOSTNAME', ''),
  port: envInt('RETAIL_RABBIT_PORT', 0),
  username: envString('RETAIL_RABBIT_USERNAME', ''),
  password: envString('RETAIL_RABBIT_PASSWORD', ''),
  vhost: envString('RETAIL_RABBIT_VHOST', '/'),
};

// Helpful diagnostics (never log password)
if (RABBIT_HOSTS.length > 0) {
  console.log(
    `🐰 RabbitMQ config: protocol=${RABBIT_CONFIG.protocol} hosts=${RABBIT_HOSTS.join(',')} user=${
      RABBIT_CONFIG.username || '(missing)'
    } vhost=${RABBIT_CONFIG.vhost || '(missing)'}`
  );
  if (RABBIT_CONFIG.username === 'guest') {
    console.warn(
      "⚠️  RabbitMQ username is 'guest'. RabbitMQ blocks 'guest' remote logins by default; use a dedicated user or enable loopback_users for guest on the broker."
    );
  }
}

// TERMINAL_ID / LOCATION_ID dolaze iz userInfo nakon login-a.
// (opciono) kao fallback mogu da se postave preko env var-ova.
let terminalId = envInt('RETAIL_TERMINAL_ID', 0);
let locationId = envInt('RETAIL_LOCATION_ID', 0);

function hasUserContext() {
  return Number.isFinite(terminalId) && terminalId > 0 && Number.isFinite(locationId) && locationId > 0;
}

function extractInt(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? n : null;
}

function extractTerminalId(userInfo) {
  return (
    extractInt(userInfo?.terminalId) ??
    extractInt(userInfo?.terminal) ??
    extractInt(userInfo?.TERMINAL_ID) ??
    extractInt(userInfo?.terminal_id) ??
    null
  );
}

function extractLocationId(userInfo) {
  return (
    extractInt(userInfo?.locationId) ??
    extractInt(userInfo?.location) ??
    extractInt(userInfo?.LOCATION_ID) ??
    extractInt(userInfo?.location_id) ??
    null
  );
}

function getReconnectAttemptSafe() {
  try {
    return rabbitConnector ? rabbitConnector.getReconnectAttempt() : 0;
  } catch {
    return 0;
  }
}

function sendRabbitStatusFallback(extra = {}) {
  sendToRenderer('rabbit-status', {
    connected: false,
    terminalId: hasUserContext() ? terminalId : null,
    locationId: hasUserContext() ? locationId : null,
    reconnectAttempt: getReconnectAttemptSafe(),
    ...extra,
  });
}

function hasRabbitCredentials() {
  return !!(RABBIT_CONFIG.username && RABBIT_CONFIG.password);
}

function hasRabbitHosts() {
  return Array.isArray(RABBIT_HOSTS) && RABBIT_HOSTS.length > 0;
}

// Konfiguracija
const isDev = process.argv.includes('--dev');
const DRY_RUN_PRINT = (() => {
  const v = process.env.RETAIL_DRY_RUN_PRINT;
  // Default: ALWAYS print (even in dev). Enable dry-run only if explicitly requested.
  if (v === undefined || v === null || v === '') return false;
  return v === '1' || v === 'true';
})();
const config = {
  isDev: isDev,
  angularDevUrl: 'http://localhost:4200',
  angularProdPath: path.join(__dirname, '../retail-angular/dist/retail-angular/browser'),
};

console.log('=================================');
console.log('Retail App - Electron');
console.log(`Mode: ${isDev ? 'DEVELOPMENT' : 'PRODUCTION'}`);
console.log(`Print: ${DRY_RUN_PRINT ? 'DRY-RUN (no printer output)' : 'ENABLED'}`);
console.log('=================================');



/**
 * Kreira glavni prozor (primary display)
 */
function createMainWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;

  const iconPath = path.join(__dirname, 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    width: isDev ? 1400 : width,
    height: isDev ? 900 : height,
    fullscreen: !isDev,
    kiosk: !isDev,
    frame: isDev,
    backgroundColor: '#ffffff',
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  // Učitaj Angular aplikaciju
  const startUrl = isDev 
    ? config.angularDevUrl
    : `file://${path.join(config.angularProdPath, 'index.html')}`;

  console.log(`📱 Učitavanje aplikacije: ${startUrl}`);
  mainWindow.loadURL(startUrl);

  // Dev tools samo u dev modu
  if (isDev) {
    mainWindow.webContents.openDevTools();
  }

  // Disable refresh (osim u dev modu)
  if (!isDev) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.key === 'F5' || (input.control && input.key === 'r'))) {
        event.preventDefault();
      }
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  console.log('✅ Glavni prozor kreiran');

    mainWindow.webContents.on('did-finish-load', () => {
      console.log('🎯 Window loaded, starting RabbitMQ...');
      if (hasUserContext() && hasRabbitHosts() && hasRabbitCredentials()) {
        connectToRabbitMQ();
      } else {
        console.log('🐰 RabbitMQ not started yet (waiting for userInfo and/or env creds)');
        if (!hasRabbitHosts()) {
          console.warn('⚠️  Missing RabbitMQ hosts. Set RETAIL_RABBIT_HOSTS in env.');
        }
        if (!hasRabbitCredentials()) {
          console.warn('⚠️  Missing RabbitMQ credentials. Set RETAIL_RABBIT_USERNAME/RETAIL_RABBIT_PASSWORD in env.');
        }
        sendRabbitStatusFallback({
          error: !hasUserContext()
            ? 'Waiting for user login'
            : !hasRabbitHosts()
              ? 'Missing RabbitMQ hosts'
              : !hasRabbitCredentials()
                ? 'Missing RabbitMQ credentials'
                : 'RabbitMQ not started',
        });
      }
    });

    // Backup: ako did-finish-load ne radi, pokreni nakon 3 sekunde
    setTimeout(() => {
      if (!isRabbitConnected()) {
        console.log('⏰ Timeout trigger - connecting to RabbitMQ...');
        if (hasUserContext() && hasRabbitHosts() && hasRabbitCredentials()) {
          connectToRabbitMQ();
        } else {
          console.log('🐰 Still waiting for userInfo and/or env creds; skipping auto-connect');
        }
      }
    }, 3000);
  
}

let rabbitConnectorModule = null;
function getRabbitConnectorModule() {
  if (rabbitConnectorModule) return rabbitConnectorModule;
  try {
    // Compiled output from `electron/src/rabbit/rabbit-connector.ts`
    rabbitConnectorModule = require('./dist/rabbit/rabbit-connector');
    return rabbitConnectorModule;
  } catch (e) {
    console.error('❌ Failed to load Rabbit connector module. Did you run `npm run electron:compile`?', e);
    throw e;
  }
}

function getRabbitConnector() {
  if (rabbitConnector) return rabbitConnector;

  if (!hasUserContext()) {
    throw new Error('RabbitMQ user context not set yet (terminalId/locationId missing)');
  }
  if (!hasRabbitCredentials()) {
    throw new Error('RabbitMQ credentials missing in env');
  }

  rabbitConnector = getRabbitConnectorModule().createRabbitConnector({
    rabbitHosts: RABBIT_HOSTS,
    rabbitConfig: RABBIT_CONFIG,
    terminalId: terminalId,
    locationId: locationId,
    sendToRenderer,
    onMessage: handleRabbitMessage,
  });
  return rabbitConnector;
}

function isRabbitConnected() {
  try {
    return getRabbitConnector().isConnected();
  } catch {
    return false;
  }
}

// RabbitMQ konekcija (delegira na TS modul)
async function connectToRabbitMQ() {
  if (!hasUserContext()) {
    sendRabbitStatusFallback({ error: 'Waiting for user login' });
    return;
  }
  if (!hasRabbitHosts()) {
    sendRabbitStatusFallback({ error: 'Missing RabbitMQ hosts' });
    return;
  }
  if (!hasRabbitCredentials()) {
    sendRabbitStatusFallback({ error: 'Missing RabbitMQ credentials' });
    return;
  }
  return getRabbitConnector().connectToRabbitMQ();
}

async function handleRabbitMessage(msg, channel) {
  if (!msg) return;

  try {
    const headers = msg.properties.headers || {};
    const command = headers.COMMAND;
    const commandStr = (command === undefined || command === null || command === '') ? 'UNKNOWN' : String(command);
    const messageContent = msg.content.toString();

    // Loguj samo PRINT poruke (u ostalim slučajevima ništa)
    if (commandStr === 'PRINT') {
      const contentPreview = messageContent.length > 200 ? `${messageContent.slice(0, 200)}…` : messageContent;
      console.log(`📨 [RABBIT] cmd=${commandStr} bytes=${msg.content.length} preview=${JSON.stringify(contentPreview)}`);

      console.log('='.repeat(80));
      console.log(`📨 RABBITMQ MESSAGE RECEIVED - Command: ${commandStr}`);
      console.log('-'.repeat(80));
      console.log('📋 Headers:', JSON.stringify(headers, null, 2));
      console.log('📄 Content:', messageContent);
      console.log('='.repeat(80));
    }

    const rabbitMessage = {
      id: Math.random().toString(36).substring(7),
      timestamp: new Date().toISOString(),
      command: command,
      headers: headers,
      content: messageContent,
      raw: messageContent
    };

    sendToRenderer('rabbit-message', rabbitMessage);


    switch (commandStr) {
      case 'PRINT':
        try {
          const printJobEvent = JSON.parse(messageContent);
          console.log('*************** 🖨️  PRINT JOB RECEIVED 🖨️ ***************');
          console.log(`🖨️  uniqueEntityId=${printJobEvent?.uniqueEntityId || 'n/a'}`);
          console.log(`🖨️  printerJobType=${printJobEvent?.jobType || printJobEvent?.type || 'n/a'}`);
          console.log('*******************************************************');
         sendToRenderer('print-job', printJobEvent);
          console.log('printJobEvent:', printJobEvent);

          logPrintableValue(
            '🧾 PRINT value (printDocument/content/raw/document)',
            printJobEvent?.printDocument ?? printJobEvent?.content ?? printJobEvent?.raw ?? printJobEvent?.document
          );

          const bytesJob = await tryBuildPrintJobBytes(printJobEvent);
          if (bytesJob) {
            console.log(bytesJob.summary);
            console.log('🖨️  PRINT komanda - štampanje RAW bytes (ESC/POS raster) okinuto!');
           handlePrint(bytesJob.bytes, printJobEvent?.uniqueEntityId);
          }
        } catch (e) {
          const fallbackId =
            headers?.uniqueEntityId ||
            headers?.UNIQUE_ENTITY_ID ||
            headers?.ID ||
            `raw-${Date.now()}`;

          const printJobEvent = {
            uniqueEntityId: String(fallbackId),
            printDocument: messageContent,
            raw: messageContent,
          };
          sendToRenderer('print-job', printJobEvent);

          logPrintableValue('🧾 PRINT value (raw payload)', messageContent);

          const bytesJob = await tryBuildPrintJobBytes(printJobEvent);
          if (bytesJob) {
            console.log(bytesJob.summary);
            console.log('🖨️  PRINT komanda - štampanje RAW bytes (ESC/POS raster) okinuto!');
           handlePrint(bytesJob.bytes, printJobEvent?.uniqueEntityId);
          } 
        }
        break;
   
      case 'PING':
        sendToRenderer('ping', messageContent);
        break;
      default:
    }

    channel.ack(msg);
  } catch (error) {
    console.error('❌ Error handling message:', error);
    channel.nack(msg, false, false);
  }
}
function normalizeText(value) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function logPrintableValue(label, value, maxLen = 2000) {
  try {
    if (value === undefined) {
      console.log(`${label}: <undefined>`);
      return;
    }
    if (value === null) {
      console.log(`${label}: <null>`);
      return;
    }

    if (typeof value === 'string') {
      const s = normalizeText(value);
      const preview = s.length > maxLen ? `${s.slice(0, maxLen)}\n…(truncated, len=${s.length})` : s;
      console.log(`${label}: (string, len=${s.length})\n${preview}`);
      return;
    }

    const json = JSON.stringify(value, null, 2);
    const preview = json.length > maxLen ? `${json.slice(0, maxLen)}\n…(truncated, len=${json.length})` : json;
    console.log(`${label}: (${typeof value})\n${preview}`);
  } catch (e) {
    console.log(`${label}: <unloggable> ${e?.message || e}`);
  }
}

let ticketPrinterModule = null;
function getTicketPrinterModule() {
  if (ticketPrinterModule) return ticketPrinterModule;
  try {
    // Compiled output from `electron/src/printing/ticket-printer.ts`
    ticketPrinterModule = require('./dist/printing/ticket-printer');
    return ticketPrinterModule;
  } catch (e) {
    console.error('❌ Failed to load ticket printer module. Did you run `npm run electron:compile`?', e);
    throw e;
  }
}


async function tryBuildPrintJobBytes(printJobEvent) {
  return await getTicketPrinterModule().tryBuildPrintJobBytes(printJobEvent);
}

async function handlePrint(printData, uniqueEntityId) {
  return getTicketPrinterModule().handlePrint(printData, uniqueEntityId, {
    printerName: PRINTER_NAME,
    dryRun: DRY_RUN_PRINT,
    sendToRenderer,
  });
}

function sendToRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

function buildTextReceiptBytes(text) {
  const body = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const safeBody = body.endsWith('\n') ? body : body + '\n';

  // Basic ESC/POS: init + text + feeds + cut
  return Buffer.concat([
    Buffer.from([0x1b, 0x40]), // ESC @ init
    Buffer.from(safeBody, 'utf8'),
    Buffer.from('\n\n\n', 'utf8'),
    Buffer.from([0x1d, 0x56, 0x00]), // GS V 0 (full cut)
  ]);
}



/**
 * IPC handlers za komunikaciju sa Angular aplikacijom
 */
function setupIpcHandlers() {
  
  // RabbitMQ status
  ipcMain.handle('get-rabbit-status', async () => {
    return {
      connected: isRabbitConnected(),
      terminalId: hasUserContext() ? terminalId : null,
      locationId: hasUserContext() ? locationId : null,
      reconnectAttempt: getReconnectAttemptSafe(),
    };
  });

  // Called after successful login: set terminal/location from decoded userInfo
  ipcMain.handle('set-user-context', async (_event, userInfo) => {
    const nextTerminalId = extractTerminalId(userInfo);
    const nextLocationId = extractLocationId(userInfo);

    if (!nextTerminalId || !nextLocationId) {
      const msg = `Invalid userInfo for RabbitMQ context (terminalId/locationId missing). terminal=${nextTerminalId} location=${nextLocationId}`;
      console.warn('⚠️  ' + msg);
      sendRabbitStatusFallback({ error: msg });
      return { ok: false, error: msg };
    }

    const changed = terminalId !== nextTerminalId || locationId !== nextLocationId;
    terminalId = nextTerminalId;
    locationId = nextLocationId;

    console.log(`✅ User context set: terminalId=${terminalId}, locationId=${locationId} (changed=${changed})`);

    // Recreate connector if context changed
    if (rabbitConnector) {
      try {
        await rabbitConnector.close();
      } catch {
        // ignore
      }
      rabbitConnector = null;
    }

    if (hasRabbitHosts() && hasRabbitCredentials()) {
      await connectToRabbitMQ();
    } else {
      sendRabbitStatusFallback({ error: !hasRabbitHosts() ? 'Missing RabbitMQ hosts' : 'Missing RabbitMQ credentials' });
    }

    return { ok: true, terminalId, locationId };
  });

  ipcMain.handle('clear-user-context', async () => {
    terminalId = 0;
    locationId = 0;
    if (rabbitConnector) {
      try {
        await rabbitConnector.close();
      } catch {
        // ignore
      }
      rabbitConnector = null;
    }
    sendRabbitStatusFallback({ error: 'User context cleared' });
    return { ok: true };
  });

  // Manual print from UI (Print Test page)
  ipcMain.handle('print-ticket', async (_event, ticketData) => {
    try {
      const content = typeof ticketData === 'string' ? ticketData : ticketData?.content;
      const uniqueEntityId = `manual-${Date.now()}`;
      const bytes = buildTextReceiptBytes(content ?? '');

      const res = await handlePrint(bytes, uniqueEntityId);
      return { success: !!res?.success, uniqueEntityId, ...(res?.success ? { dryRun: res.dryRun } : { error: res.error }) };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { success: false, error: msg };
    }
  });

  // Test print: accepts either a printer name (print monitor) or a content string (legacy usage)
  ipcMain.handle('test-print', async (_event, printerNameOrContent) => {
    try {
      const arg = printerNameOrContent;

      let printerName = PRINTER_NAME;
      let content = null;

      if (typeof arg === 'string') {
        const s = arg.trim();

        // Heuristic: if it looks like payload (json/newlines/very long), treat it as content.
        const looksLikeContent = s.length > 120 || s.includes('\n') || s.startsWith('{') || s.startsWith('[') || s.includes('<');

        if (looksLikeContent) {
          content = s;
        } else if (s.length > 0) {
          printerName = s;
        }
      }

      const uniqueEntityId = `test-${Date.now()}`;
      const bytes = buildTextReceiptBytes(
        content ?? `*** TEST PRINT ***\nPrinter: ${printerName || '(default)'}\nTime: ${new Date().toISOString()}\n`
      );

      // Override printer for this job only
      const ticketPrinter = getTicketPrinterModule();
      const res = await ticketPrinter.handlePrint(bytes, uniqueEntityId, {
        printerName,
        dryRun: DRY_RUN_PRINT,
        sendToRenderer,
      });

      return { success: !!res?.success, uniqueEntityId, printerName, ...(res?.success ? { dryRun: res.dryRun } : { error: res.error }) };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { success: false, error: msg };
    }
  });

  // Printer status (best-effort)
  ipcMain.handle('printer-status', async () => {
    try {
      const printers = mainWindow && !mainWindow.isDestroyed() ? await mainWindow.webContents.getPrintersAsync() : [];
      const hasConfiguredPrinter = !!printers.find(p => (p.name || '').toLowerCase() === (PRINTER_NAME || '').toLowerCase());
      return {
        success: true,
        data: {
          configuredPrinter: PRINTER_NAME,
          dryRun: DRY_RUN_PRINT,
          availablePrinters: printers.map(p => ({ name: p.name, displayName: p.displayName || p.name })),
          configuredPrinterAvailable: hasConfiguredPrinter,
        },
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { success: false, error: msg };
    }
  });


  // Restart application
  ipcMain.handle('restart-app', () => {
    console.log('🔄 Restarting application...');
    app.relaunch();
    app.exit(0);
  });


  // List available printers (from Chromium)
  ipcMain.handle('get-printers', async () => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return [];
      }
      const printers = await mainWindow.webContents.getPrintersAsync();
      return printers.map(p => ({
        name: p.name,
        displayName: p.displayName || p.name
      }));
    } catch (error) {
      console.error('❌ Get printers error:', error.message);
      return [];
    }
  });

  // Get displays info
  ipcMain.handle('get-displays', () => {
    return screen.getAllDisplays().map(d => ({
      id: d.id,
      bounds: d.bounds,
      workArea: d.workArea,
      size: d.size,
      primary: d.id === screen.getPrimaryDisplay().id
    }));
  });

  console.log('✅ IPC handlers postavljeni');
}

/**
 * App ready event
 */
app.whenReady().then(async () => {
  console.log('🚀 Electron aplikacija pokrenuta');
  
  // Setup IPC
  setupIpcHandlers();

  // Kreiraj prozore
  createMainWindow();
  
  // macOS specific
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

