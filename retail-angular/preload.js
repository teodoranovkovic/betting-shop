const { contextBridge, ipcRenderer } = require('electron');

// Expose bezbedne API-je prema Angular-u
contextBridge.exposeInMainWorld('electronAPI', {
    // Platform info
    platform: process.platform,

    // Stare metode (iz electron.service.ts)
    printTicket: (data) => ipcRenderer.invoke('print-ticket', data),
    getPrinterStatus: () => ipcRenderer.invoke('get-printer-status'),

    // RabbitMQ Event listeners
    onPrintJob: (callback) => {
        ipcRenderer.on('print-job', (event, data) => callback(data));
    },

    onPrepaymentEvent: (callback) => {
        ipcRenderer.on('prepayment-event', (event, data) => callback(data));
    },

    onTicketAuthEvent: (callback) => {
        ipcRenderer.on('ticket-auth-event', (event, data) => callback(data));
    },

    onW3Event: (callback) => {
        ipcRenderer.on('w3-event', (event, data) => callback(data));
    },

    onPing: (callback) => {
        ipcRenderer.on('ping', (event, data) => callback(data));
    },

    onRabbitStatus: (callback) => {
        ipcRenderer.on('rabbit-status', (event, data) => callback(data));
    },

    onPrintResult: (callback) => {
        ipcRenderer.on('print-result', (event, data) => callback(data));
    },

    onRabbitMessage: (callback) => {
        ipcRenderer.on('rabbit-message', (event, data) => callback(data));
    },

    // Query metode
    getRabbitStatus: () => ipcRenderer.invoke('get-rabbit-status'),

    getPrinters: () => ipcRenderer.invoke('get-printers'),

    testPrint: (printerName) => ipcRenderer.invoke('test-print', printerName),

    // Cleanup listeners
    removeAllListeners: (channel) => {
        ipcRenderer.removeAllListeners(channel);
    }
});
