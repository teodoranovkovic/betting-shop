import { Injectable } from '@angular/core';

// Deklarišemo globalni window.electronAPI
declare global {
  interface Window {
    electronAPI?: {
      // Postojeće metode
      printTicket: (data: any) => Promise<any>;
      testPrint: (printerName?: string) => Promise<any>;
      getPrinterStatus: () => Promise<any>;
      platform: string;

      // Nove RabbitMQ metode
      onPrintJob: (callback: (data: any) => void) => void;
      onPrintResult: (callback: (data: any) => void) => void;
      onPrepaymentEvent: (callback: (data: any) => void) => void;
      onTicketAuthEvent: (callback: (data: any) => void) => void;
      onW3Event: (callback: (data: any) => void) => void;
      onPing: (callback: (data: any) => void) => void;
      onRabbitStatus: (callback: (data: any) => void) => void;
      onRabbitMessage: (callback: (data: any) => void) => void;

      getRabbitStatus: () => Promise<any>;
      setUserContext?: (userInfo: any) => Promise<any>;
      clearUserContext?: () => Promise<any>;
      getPrinters: () => Promise<any[]>;
      removeAllListeners: (channel: string) => void;
    };
  }
}

@Injectable({
  providedIn: 'root'
})
export class ElectronService {

  constructor() { }

  isElectron(): boolean {
    return !!(window && window.electronAPI);
  }

  async printTicket(content: string): Promise<any> {
    if (!this.isElectron()) {
      console.log('Not running in Electron, simulating print...');
      return { success: true, message: 'Simulated print (browser mode)' };
    }

    try {
      const result = await window.electronAPI!.printTicket({ content });
      return result;
    } catch (error) {
      console.error('Print error:', error);
      throw error;
    }
  }

  async testPrint(): Promise<any> {
    if (!this.isElectron()) {
      console.log('Not running in Electron, simulating test print...');
      return { success: true, message: 'Simulated test print (browser mode)' };
    }

    try {
      const result = await window.electronAPI!.testPrint();
      return result;
    } catch (error) {
      console.error('Test print error:', error);
      throw error;
    }
  }

  async getPrinterStatus(): Promise<any> {
    if (!this.isElectron()) {
      return { success: true, data: { status: 'SIMULATED', message: 'Browser mode' } };
    }

    try {
      const result = await window.electronAPI!.getPrinterStatus();
      return result;
    } catch (error) {
      console.error('Status error:', error);
      throw error;
    }
  }

  getPlatform(): string {
    return this.isElectron() ? window.electronAPI!.platform : 'browser';
  }

  async setUserContext(userInfo: any): Promise<void> {
    if (!this.isElectron()) return;
    const fn = window.electronAPI?.setUserContext;
    if (typeof fn !== 'function') return;
    try {
      await fn(userInfo);
    } catch (error) {
      console.warn('Failed to set Electron user context:', error);
    }
  }

  async clearUserContext(): Promise<void> {
    if (!this.isElectron()) return;
    const fn = window.electronAPI?.clearUserContext;
    if (typeof fn !== 'function') return;
    try {
      await fn();
    } catch (error) {
      console.warn('Failed to clear Electron user context:', error);
    }
  }
}
