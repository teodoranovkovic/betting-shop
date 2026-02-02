const { app, BrowserWindow, ipcMain } = require('electron');
const amqp = require('amqplib');
const path = require('path');
const { exec } = require('child_process');
const fs = require('fs');

let mainWindow;
let rabbitConnection;
let rabbitChannel;

const DISABLE_RABBIT = process.env.DISABLE_RABBIT === '1' || process.env.DISABLE_RABBIT === 'true';

// RabbitMQ konfiguracija - iz Java aplikacije parametara
const RABBIT_HOSTS = [
    'HOST_1:PORT_1',
    'HOST_2:PORT_2'
];

const RABBIT_CONFIG = {
    protocol: 'amqp',
    hostname: 'HOST_1',
    port: 0,
    username: 'YOUR_USERNAME',
    password: 'YOUR_PASSWORD',
    vhost: '/'
};

const TERMINAL_ID = 94; // TODO: Učitaj iz config-a
const LOCATION_ID = 89;

// Kreiranje Electron prozora
function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        }
    });

    // Development mode - učitaj Angular dev server
    mainWindow.loadURL('http://localhost:4200');

    // Production mode - učitaj build
    // mainWindow.loadFile(path.join(__dirname, 'dist/retail-angular/browser/index.html'));

    mainWindow.webContents.openDevTools(); // Za debug

    // Poveži se na RabbitMQ nakon što se prozor učita
    mainWindow.webContents.on('did-finish-load', () => {
        console.log('🎯 Window loaded, checking RabbitMQ...');
        if (DISABLE_RABBIT) {
            console.log('🐰 RabbitMQ disabled (DISABLE_RABBIT=1)');
            sendToRenderer('rabbit-status', { connected: false, terminalId: TERMINAL_ID, locationId: LOCATION_ID });
            return;
        }

        connectToRabbitMQ();
    });

    // Backup: ako did-finish-load ne radi, pokreni nakon 3 sekunde
    setTimeout(() => {
        if (!rabbitConnection && !DISABLE_RABBIT) {
            console.log('⏰ Timeout trigger - connecting to RabbitMQ...');
            connectToRabbitMQ();
        }
    }, 3000);
}

// RabbitMQ konekcija
async function connectToRabbitMQ() {
    try {
        console.log('🐰 Connecting to RabbitMQ cluster...');

        // Probaj da se povezuješ na prvi dostupni host
        let connection = null;
        for (const host of RABBIT_HOSTS) {
            try {
                const hostConfig = {
                    ...RABBIT_CONFIG,
                    hostname: host.split(':')[0],
                    port: parseInt(host.split(':')[1])
                };

                console.log(`🔗 Trying to connect to ${hostConfig.hostname}:${hostConfig.port}`);
                connection = await amqp.connect(hostConfig);

                if (connection) {
                    console.log(`✅ Connected to RabbitMQ on ${hostConfig.hostname}:${hostConfig.port}`);
                    console.log('🔐 Credentials: user=' + hostConfig.username + ', vhost=' + hostConfig.vhost);
                    break;
                }
            } catch (hostError) {
                console.log(`❌ Failed to connect to ${host}: ${hostError.message}`);
                continue;
            }
        }

        if (!connection) {
            throw new Error('Unable to connect to any RabbitMQ host');
        }

        rabbitConnection = connection;
        rabbitChannel = await rabbitConnection.createChannel();

        // Exchange i queue setup (identično kao u Java RabbitStartup)
        const b2betBrokerExchange = `BET_BROKER_EX_${TERMINAL_ID}`;
        const b2betBrokerQueue = `BET_BROKER_Q_${TERMINAL_ID}`;

        // ✅ NIKAD ne brišemo - samo assert i bind!
        // Brisanje: briše poruke, bindinge, resetuje consumer
        // (Zadržavamo sledeće kod kao referenca šta NIKAD ne radimo)
        // await rabbitChannel.deleteExchange(b2betBrokerExchange);
        // await rabbitChannel.deleteQueue(b2betBrokerQueue);

        // Assert exchange i queue
        await rabbitChannel.assertExchange(b2betBrokerExchange, 'topic', { durable: true });
        console.log(`✅ Exchange ${b2betBrokerExchange} ready`);

        await rabbitChannel.assertQueue(b2betBrokerQueue, { durable: true });
        console.log(`✅ Queue ${b2betBrokerQueue} ready`);

        // Binduj queue na exchange
        await rabbitChannel.bindQueue(b2betBrokerQueue, b2betBrokerExchange, '#');
        console.log(`✅ Bound queue to exchange`);

        // Pokušaj da binduješ na sve potrebne exchange-ove (kao u Java kodu)
        const exchangesToBind = [
            { name: 'BET_TERMINAL_EX', routingKey: `#.${TERMINAL_ID}` },
            { name: 'BET_LOCATION_EX', routingKey: `#.${LOCATION_ID}` },
            { name: 'BET_ROOT_EX', routingKey: 'root' },
            { name: 'BET_PRINTER_JOBS_EX', routingKey: `#.${TERMINAL_ID}` },
            { name: 'BET_PREPAYMENT_EX', routingKey: `#.*.${TERMINAL_ID}` },
            { name: 'BET_TICKET_AUTH_EX', routingKey: `#.*.${TERMINAL_ID}` }
        ];

        for (const exchange of exchangesToBind) {
            try {
                // Assert da exchange postoji (kreiraj ako ne postoji)
                await rabbitChannel.assertExchange(exchange.name, 'topic', { durable: true });
                await rabbitChannel.bindExchange(b2betBrokerExchange, exchange.name, exchange.routingKey);
                console.log(`✅ Bound to ${exchange.name} with routing key: ${exchange.routingKey}`);
            } catch (error) {
                console.log(`⚠️  ${exchange.name} not available: ${error.message}`);
            }
        }

        console.log(`✅ Listening on queue: ${b2betBrokerQueue}`);

        // Slušaj poruke
        rabbitChannel.consume(b2betBrokerQueue, handleRabbitMessage, { noAck: false });
        console.log('👂 Consumer registered - waiting for messages');

        // Pošalji status Angular-u
        const statusToSend = { connected: true, terminalId: TERMINAL_ID, locationId: LOCATION_ID };
        console.log('📤 Sending rabbit-status to Angular:', statusToSend);
        sendToRenderer('rabbit-status', statusToSend);

    } catch (error) {
        console.error('❌ RabbitMQ connection error:', error);

        sendToRenderer('rabbit-status', {
            connected: false,
            error: error.message
        });

        // Retry nakon 5 sekundi
        setTimeout(connectToRabbitMQ, 5000);
    }
}

// Handler za RabbitMQ poruke
function handleRabbitMessage(msg) {
    if (!msg) return;

    try {
        const headers = msg.properties.headers || {};
        const command = headers.COMMAND;
        const messageContent = msg.content.toString();
      if(command =='PRINT'){
        console.log('='.repeat(80));
        console.log(`📨 RABBITMQ MESSAGE RECEIVED - Command: ${command}`);
        console.log('-'.repeat(80));
        console.log('📋 Headers:', JSON.stringify(headers, null, 2));
        console.log('📄 Content:', messageContent);
        console.log('='.repeat(80));
      }

        // Pripremi podatke za Angular
        const rabbitMessage = {
            id: Math.random().toString(36).substring(7),
            timestamp: new Date().toISOString(),
            command: command,
            headers: headers,
            content: messageContent,
            raw: messageContent
        };

        // Pošalji sve poruke Angular-u za prikaz
        sendToRenderer('rabbit-message', rabbitMessage.content);

        switch (command) {
            case 'PRINT':
                const printJobEvent = JSON.parse(rabbitMessage.content);
                console.log('🖨️  Print job:',rabbitMessage.content);

                // Pošalji Angular-u za prikaz
                sendToRenderer('print-job', printJobEvent);

                // Štampaj tiket
              //  handlePrint(printJobEvent);
                break;



            default:
                console.log('❓ Unknown command:', command);
        }

        // ACK poruku
        rabbitChannel.ack(msg);


    } catch (error) {
        console.error('❌ Error handling message:', error);
        rabbitChannel.nack(msg, false, false);
    }
}

// Štampanje tiketa na Epson štampač
async function handlePrint(printJobEvent) {
    console.log('🖨️  Printing ticket:', printJobEvent.uniqueEntityId);

    const DRY_RUN_PRINT = (() => {
        const v = process.env.RETAIL_DRY_RUN_PRINT;
        if (v === undefined || v === null || v === '') return true;
        return v === '1' || v === 'true';
    })();

    try {
        // Pripremi podatke za štampu
        const printData = preparePrintData(printJobEvent);

        // Kreiraj sadržaj za štampanje
        const printContent = [
            '================================',
            '    *** RABBITMQ PRINT ***     ',
            '        ELECTRON SERVICE       ',
            '================================',
            `Job ID: ${printJobEvent.uniqueEntityId}`,
            `Time: ${new Date().toLocaleString()}`,
            `Terminal: ${TERMINAL_ID}`,
            '--------------------------------',
        ];

        // Dodaj sadržaj iz print data
        for (const item of printData) {
            if (item.type === 'text') {
                printContent.push(item.value);
            }
        }

        printContent.push('--------------------------------');
        printContent.push('');
        printContent.push('');

        const printText = printContent.join('\\n');

        if (DRY_RUN_PRINT) {
            const preview = printText.length > 4000
                ? `${printText.slice(0, 4000)}\\n…(truncated, len=${printText.length})`
                : printText;
            console.log('🧪 DRY-RUN enabled - NOT sending to printer. Ticket text preview:\\n' + preview);
            sendToRenderer('print-result', {
                success: true,
                uniqueEntityId: printJobEvent.uniqueEntityId,
                dryRun: true
            });
            return;
        }

        return new Promise((resolve) => {
            const command = `printf "${printText}" | lp -d epson`;

            exec(command, (error, stdout, stderr) => {
                if (error) {
                    console.error('❌ Print error:', error.message);
                    sendToRenderer('print-result', {
                        success: false,
                        error: error.message,
                        uniqueEntityId: printJobEvent.uniqueEntityId
                    });
                    resolve();
                } else {
                    console.log('✅ Print successful:', stdout);
                    sendToRenderer('print-result', {
                        success: true,
                        uniqueEntityId: printJobEvent.uniqueEntityId
                    });
                    resolve();
                }
            });
        });

    } catch (error) {
        console.error('❌ Print error:', error);
        sendToRenderer('print-result', {
            success: false,
            error: error.message,
            uniqueEntityId: printJobEvent.uniqueEntityId
        });
    }
}

function safeXmlToTextMaybe(xmlString) {
    try {
        // Optional dependency (avoid crash if not installed in this package)
        const { XMLParser } = require('fast-xml-parser');
        const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });
        const obj = parser.parse(String(xmlString));

        // very small heuristic: collect primitive leaf values
        const lines = [];
        const walk = (cur, path) => {
            if (cur === undefined || cur === null) return;
            if (typeof cur === 'string' || typeof cur === 'number' || typeof cur === 'boolean') {
                const t = String(cur).trim();
                if (!t) return;
                lines.push(path ? `${path}: ${t}` : t);
                return;
            }
            if (Array.isArray(cur)) {
                cur.forEach((v, idx) => walk(v, path ? `${path}.${idx}` : String(idx)));
                return;
            }
            if (typeof cur === 'object') {
                for (const [k, v] of Object.entries(cur)) {
                    if (k === '@_xmlns' || k === '@_xmlns:xsi' || k === '@_xsi:schemaLocation') continue;
                    walk(v, path ? `${path}.${k}` : k);
                }
            }
        };

        walk(obj, '');
        return lines.slice(0, 200).join('\\n');
    } catch (e) {
        console.warn('⚠️  XML parse fallback (fast-xml-parser missing or XML invalid):', e?.message || e);
        return String(xmlString);
    }
}

// Pripremi podatke za štampu (format zavisi od printJobEvent strukture)
function preparePrintData(printJobEvent) {
    const printDocument = printJobEvent.printDocument || {};

    // If printDocument is a raw XML string, convert to human-readable text.
    if (typeof printDocument === 'string' && /^\s*</.test(printDocument)) {
        return [
            {
                type: 'text',
                value: safeXmlToTextMaybe(printDocument),
                style: { textAlign: 'left' }
            }
        ];
    }

    // ESC/POS komande za Epson
    const data = [
        {
            type: 'text',
            value: '================================',
            style: { textAlign: 'center' }
        },
        {
            type: 'text',
            value: 'DUALSOFT - BET TICKET',
            style: { textAlign: 'center', fontWeight: 'bold', fontSize: '18px' }
        },
        {
            type: 'text',
            value: '================================',
            style: { textAlign: 'center' }
        },
        {
            type: 'text',
            value: `Ticket ID: ${printJobEvent.uniqueEntityId}`,
            style: { fontSize: '14px', marginTop: '10px' }
        },
        {
            type: 'text',
            value: `Terminal: ${TERMINAL_ID} | Location: ${LOCATION_ID}`,
            style: { fontSize: '12px' }
        },
        {
            type: 'text',
            value: `Date: ${new Date().toLocaleString()}`,
            style: { fontSize: '12px', marginBottom: '10px' }
        },
        {
            type: 'text',
            value: '--------------------------------',
            style: { textAlign: 'center' }
        }
    ];

    // Dodaj sadržaj tiketa iz printDocument
    if (printDocument.content) {
        data.push({
            type: 'text',
            value: printDocument.content,
            style: { fontSize: '12px' }
        });
    }

    // TODO: Parsuj printDocument i dodaj sve relevantne podatke
    // (stakes, odds, events, totals, etc.)

    data.push(
        {
            type: 'text',
            value: '================================',
            style: { textAlign: 'center', marginTop: '10px' }
        },
        {
            type: 'text',
            value: 'Thank you!',
            style: { textAlign: 'center', fontSize: '14px' }
        },
        {
            type: 'text',
            value: ' ',
            style: { marginTop: '20px' }
        }
    );

    return data;
}

// Helper funkcija za slanje poruka Angular-u
function sendToRenderer(channel, data) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        console.log(`📡 Sending to renderer - channel: ${channel}`, data);
        mainWindow.webContents.send(channel, data);
    } else {
        console.log(`⚠️  Cannot send to renderer - window not ready. Channel: ${channel}`);
    }
}

// IPC handlers
ipcMain.handle('get-rabbit-status', async () => {
    const status = {
        connected: rabbitChannel !== null && rabbitConnection !== null,
        terminalId: TERMINAL_ID,
        locationId: LOCATION_ID
    };
    console.log('📞 get-rabbit-status called, returning:', status);
    return status;
});

ipcMain.handle('get-printers', async () => {
    if (mainWindow) {
        const printers = await mainWindow.webContents.getPrintersAsync();
        return printers.map(p => ({ name: p.name, displayName: p.displayName }));
    }
    return [];
});

ipcMain.handle('test-print', async (event, printerName) => {
    try {
        console.log(`Starting test print to: ${printerName}`);

        // Kreiraj test sadržaj
        const testContent = [
            '================================',
            '          ZDRAVO               ',
            '        TEST PRINT             ',
            '================================',
            `Printer: ${printerName}`,
            `Time: ${new Date().toLocaleString()}`,
            '--------------------------------',
        ];

        // Dodaj 25 linija "ZDRAVO"
        for (let i = 1; i <= 25; i++) {
            testContent.push(`Linija ${String(i).padStart(2, '0')}: ZDRAVO`);
        }

        testContent.push('--------------------------------');
        testContent.push('');
        testContent.push('');
        testContent.push('');

        const printText = testContent.join('\\n');

        return new Promise((resolve) => {
            // Probaj lp komandu direktno
            const command = `printf "${printText}" | lp -d epson`;

            exec(command, (error, stdout, stderr) => {
                if (error) {
                    console.error('Print error:', error.message);
                    resolve({ success: false, error: error.message });
                } else {
                    console.log('Print successful:', stdout);
                    resolve({ success: true, message: 'Sent to printer queue' });
                }
            });
        });

    } catch (error) {
        console.error('Print error:', error);
        return { success: false, error: error.message };
    }
});

// Stari handler za print-ticket (kompatibilnost sa electron.service.ts)
ipcMain.handle('print-ticket', async (event, data) => {
    try {
        const printContent = [
            '================================',
            '      ELECTRON PRINT TICKET    ',
            '================================',
            `Content: ${data.content || 'No content'}`,
            `Time: ${new Date().toLocaleString()}`,
            `Terminal: ${TERMINAL_ID}`,
            '--------------------------------',
            '',
            '',
        ];

        const printText = printContent.join('\\n');

        return new Promise((resolve) => {
            const command = `printf "${printText}" | lp -d epson`;

            exec(command, (error, stdout, stderr) => {
                if (error) {
                    console.error('Print ticket error:', error.message);
                    resolve({ success: false, error: error.message });
                } else {
                    console.log('Print ticket successful:', stdout);
                    resolve({ success: true });
                }
            });
        });

    } catch (error) {
        console.error('Print ticket error:', error);
        return { success: false, error: error.message };
    }
});

// Handler za get-printer-status (kompatibilnost sa electron.service.ts)
ipcMain.handle('get-printer-status', async () => {
    try {
        if (mainWindow) {
            const printers = await mainWindow.webContents.getPrintersAsync();
            return {
                success: true,
                data: {
                    status: 'READY',
                    printers: printers.length,
                    message: 'Printer available'
                }
            };
        }
        return { success: false, data: { status: 'ERROR', message: 'Window not available' } };
    } catch (error) {
        return { success: false, data: { status: 'ERROR', message: error.message } };
    }
});

// Cleanup
app.on('window-all-closed', () => {
    if (rabbitChannel) rabbitChannel.close();
    if (rabbitConnection) rabbitConnection.close();

    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

app.whenReady().then(createWindow);

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('Shutting down...');
    if (rabbitChannel) await rabbitChannel.close();
    if (rabbitConnection) await rabbitConnection.close();
    app.quit();
});
