import { Injectable, NgZone } from '@angular/core';
import { Subject, BehaviorSubject } from 'rxjs';

// Import ElectronService za tipove
import '../services/electron.service';

export interface RabbitStatus {
  connected: boolean;
  terminalId?: number;
  locationId?: number;
  error?: string;
}

export interface PrintJob {
  uniqueEntityId: string;
  printDocument: any;
  timestamp?: string;
}

export interface PrintResult {
  success: boolean;
  uniqueEntityId?: string;
  error?: string;
}

export interface RabbitMessage {
  id: string;
  // main process sends ISO string today; keep flexible
  timestamp: any;
  command: string;
  content: any;
  headers: any;
  raw?: string;
}

@Injectable({
  providedIn: 'root'
})
export class RabbitService {

  public printJob$ = new Subject<PrintJob>();
  public prepaymentEvent$ = new Subject<any>();
  public ticketAuthEvent$ = new Subject<any>();
  public w3Event$ = new Subject<any>();
  public ping$ = new Subject<any>();
  public printResult$ = new Subject<PrintResult>();
  public allMessages$ = new Subject<RabbitMessage>();

  public rabbitStatus$ = new BehaviorSubject<RabbitStatus>({ connected: false });

  // Čuva sve primljene poruke
  public allMessages: RabbitMessage[] = [];

  private isElectron = false;

  constructor(private ngZone: NgZone) {
    this.isElectron = this.checkElectron();

    if (this.isElectron) {
      console.log('🐰 Running in Electron mode - initializing RabbitMQ listeners');
      this.initElectronListeners();

      // Odmah proveri status nakon inicijalizacije listener-a
      setTimeout(() => {
        this.getRabbitStatus().then(status => {
          this.rabbitStatus$.next(status);
        });
      }, 1000);
    } else {
      console.warn('⚠️  Not running in Electron - RabbitMQ features disabled');
    }
  }

  private checkElectron(): boolean {
    return !!(window && window.electronAPI);
  }

  private initElectronListeners() {
    if (!window.electronAPI) {
      console.warn('⚠️  window.electronAPI not available yet, retrying in 500ms...');
      setTimeout(() => this.initElectronListeners(), 500);
      return;
    }

    // Proveri da li sve metode postoje
    if (!window.electronAPI.onRabbitMessage || typeof window.electronAPI.onRabbitMessage !== 'function') {
      console.error('❌ window.electronAPI.onRabbitMessage is not defined!');
      return;
    }

    console.log('✅ Initializing Electron listeners...');

    // Print job listener
    window.electronAPI.onPrintJob((data: PrintJob) => {
      this.ngZone.run(() => {
        console.log('📄 Print job received:', data.uniqueEntityId);
        this.printJob$.next(data);
      });
    });

    // Print result listener
    window.electronAPI.onPrintResult((data: PrintResult) => {
      this.ngZone.run(() => {
        console.log('🖨️  Print result:', data);
        this.printResult$.next(data);
      });
    });

    // // Prepayment event listener
    // window.electronAPI.onPrepaymentEvent((data: any) => {
    //   this.ngZone.run(() => {
    //     console.log('💰 Prepayment event:', data);
    //     this.prepaymentEvent$.next(data);
    //   });
    // });

    // // Ticket auth event listener
    // window.electronAPI.onTicketAuthEvent((data: any) => {
    //   this.ngZone.run(() => {
    //     console.log('🎫 Ticket auth event:', data);
    //     this.ticketAuthEvent$.next(data);
    //   });
    // });

    // // W3 event listener
    // window.electronAPI.onW3Event((data: any) => {
    //   this.ngZone.run(() => {
    //     console.log('🌐 W3 event:', data);
    //     this.w3Event$.next(data);
    //   });
    // });

    // // Ping listener
    // window.electronAPI.onPing((data: any) => {
    //   this.ngZone.run(() => {
    //     console.log('🏓 Ping received');
    //     this.ping$.next(data);
    //   });
    // });

    // All messages listener - novi listener za sve poruke
    window.electronAPI.onRabbitMessage((data: RabbitMessage) => {
      this.ngZone.run(() => {
        // Keep a history for the UI, but DO NOT print payloads from here.
        // Printing is handled in the Electron main process (Rabbit PRINT -> ESC/POS bytes).
        this.allMessages.unshift(data);
        // Keep only last 200 messages to avoid memory growth
        if (this.allMessages.length > 200) {
          this.allMessages = this.allMessages.slice(0, 200);
        }
        this.allMessages$.next(data);
      });
    });

    // RabbitMQ status listener
    window.electronAPI.onRabbitStatus((status: RabbitStatus) => {
      this.ngZone.run(() => {
        this.rabbitStatus$.next(status);
      });
    });
  }

  async getRabbitStatus(): Promise<RabbitStatus> {
    if (!this.isElectron || !window.electronAPI) {
      return { connected: false };
    }

    try {
      return await window.electronAPI.getRabbitStatus();
    } catch (error) {
      console.error('Error getting RabbitMQ status:', error);
      return { connected: false };
    }
  }

  async getPrinters(): Promise<{ name: string; displayName: string }[]> {
    if (!this.isElectron || !window.electronAPI) {
      return [];
    }

    try {
      return await window.electronAPI.getPrinters();
    } catch (error) {
      console.error('Error getting printers:', error);
      return [];
    }
  }

  async testPrint(printerName: string): Promise<{ success: boolean; error?: string }> {
    if (!this.isElectron || !window.electronAPI) {
      return { success: false, error: 'Not running in Electron' };
    }

    try {
      return await window.electronAPI.testPrint(printerName);
    } catch (error: any) {
      console.error('Error testing print:', error);
      return { success: false, error: error.message };
    }
  }

  cleanup() {
    if (this.isElectron && window.electronAPI) {
      window.electronAPI.removeAllListeners('print-job');
      window.electronAPI.removeAllListeners('print-result');
      window.electronAPI.removeAllListeners('prepayment-event');
      window.electronAPI.removeAllListeners('ticket-auth-event');
      window.electronAPI.removeAllListeners('w3-event');
      window.electronAPI.removeAllListeners('ping');
      window.electronAPI.removeAllListeners('rabbit-status');
    }
  }
}
