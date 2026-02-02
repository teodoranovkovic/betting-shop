const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  printTicket: (data) => ipcRenderer.invoke('print-ticket', data),
  testPrint: () => ipcRenderer.invoke('test-print'),
  getPrinterStatus: () => ipcRenderer.invoke('printer-status'),
  platform: process.platform
});
