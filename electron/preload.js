const { contextBridge, ipcRenderer } = require('electron');

/**
 * Preload script - Bezbedno izlaže API Angular aplikaciji
 * 
 * Koristi contextBridge da omogući komunikaciju između Electron main procesa
 * i Angular renderer procesa bez nodeIntegration
 */

contextBridge.exposeInMainWorld('electronAPI', {

  // Check if running in Electron
  isElectron: true,

  // Print/test/status (used by Angular pages)
  printTicket: (ticketData) => ipcRenderer.invoke('print-ticket', ticketData),
  testPrint: (printerNameOrContent) => ipcRenderer.invoke('test-print', printerNameOrContent),
  getPrinterStatus: () => ipcRenderer.invoke('printer-status'),

  // Platform (used by ElectronService)
  platform: process.platform,

  // RabbitMQ event hooks (used by RabbitService)
  onRabbitMessage: (callback) => ipcRenderer.on('rabbit-message', (_event, data) => callback(data)),
  onPrintJob: (callback) => ipcRenderer.on('print-job', (_event, data) => callback(data)),
  onPrintResult: (callback) => ipcRenderer.on('print-result', (_event, data) => callback(data)),
  onRabbitStatus: (callback) => ipcRenderer.on('rabbit-status', (_event, data) => callback(data)),
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),

  // RabbitMQ helpers
  getRabbitStatus: () => ipcRenderer.invoke('get-rabbit-status'),
  setUserContext: (userInfo) => ipcRenderer.invoke('set-user-context', userInfo),
  clearUserContext: () => ipcRenderer.invoke('clear-user-context'),

  // Printers list (used by print monitor)
  getPrinters: () => ipcRenderer.invoke('get-printers')
});

console.log('✅ Electron preload script učitan');
console.log('Platform:', process.platform);
console.log('Electron:', process.versions.electron);
