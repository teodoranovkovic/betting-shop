import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RabbitService, PrintJob, RabbitMessage } from '../../services/rabbit.service';
import { Subscription } from 'rxjs';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';

@Component({
  selector: 'app-print-monitor',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './print-monitor.component.html',
  styleUrl: './print-monitor.component.scss'
})
export class PrintMonitorComponent implements OnInit, OnDestroy {

  isElectron = false;

  rabbitConnected = false;
  terminalId?: number;
  locationId?: number;

  printers: { name: string; displayName: string }[] = [];
  selectedPrinter?: string;

  printJobs: (PrintJob & { status: 'pending' | 'success' | 'error', error?: string })[] = [];
  lastPrintTime?: Date;

  // Nova sekcija za sve RabbitMQ poruke
  allRabbitMessages: RabbitMessage[] = [];

  private subscriptions = new Subscription();

  constructor(
    public rabbitService: RabbitService,
    private i18n: I18nService
  ) { }

  ngOnInit() {
    this.isElectron = !!(window && (window as any).electronAPI);

    // Sluša RabbitMQ status
    this.subscriptions.add(
      this.rabbitService.rabbitStatus$.subscribe(status => {
        this.rabbitConnected = status.connected;
        this.terminalId = status.terminalId;
        this.locationId = status.locationId;
      })
    );

    // Sluša print job-ove
    this.subscriptions.add(
      this.rabbitService.printJob$.subscribe(printJob => {
        console.log('📄 New print job:', printJob.printDocument);
        console.log(printJob.printDocument);


        this.printJobs.unshift({
          ...printJob,
          status: 'pending'
        });

        // Keep only last 20 jobs
        if (this.printJobs.length > 20) {
          this.printJobs = this.printJobs.slice(0, 20);
        }
      })
    );

    // Sluša print rezultate
    this.subscriptions.add(
      this.rabbitService.printResult$.subscribe(result => {
        console.log('🖨️  Print result:', result);

        const job = this.printJobs.find(j => j.uniqueEntityId === result.uniqueEntityId);
        if (job) {
          job.status = result.success ? 'success' : 'error';
          job.error = result.error;
          this.lastPrintTime = new Date();
        }
      })
    );

    // Sluša i prikazuje samo PRINT poruke
    this.subscriptions.add(
      this.rabbitService.allMessages$.subscribe(message => {
        if ((message.command || '').toUpperCase() !== 'PRINT') {
          return; // Ignoriši sve ostale komande
        }

        console.log('📩 Print-only listener:', message);
        this.allRabbitMessages = this.rabbitService.allMessages.filter(
          m => (m.command || '').toUpperCase() === 'PRINT'
        );
      })
    );

    // Učitaj inicijalni status
    this.checkRabbitStatus();
    this.loadPrinters();
  }

  async checkRabbitStatus() {
    console.log('🔍 Checking RabbitMQ status...');
    const status = await this.rabbitService.getRabbitStatus();
    console.log('📊 RabbitMQ status received:', status);
    this.rabbitConnected = status.connected;
    this.terminalId = status.terminalId;
    this.locationId = status.locationId;
  }

  async loadPrinters() {
    this.printers = await this.rabbitService.getPrinters();
    if (this.printers.length > 0 && !this.selectedPrinter) {
      // Auto-select Epson or first printer
      const epson = this.printers.find(p => p.name.toLowerCase().includes('epson'));
      this.selectedPrinter = epson?.name || this.printers[0].name;
    }
  }

  async testPrint() {
    if (!this.selectedPrinter) {
      alert(this.i18n.t('printMonitor.alert.selectPrinterFirst'));
      return;
    }

    const result = await this.rabbitService.testPrint(this.selectedPrinter);

    if (result.success) {
      alert(this.i18n.t('printMonitor.alert.testPrintSuccess'));
    } else {
      alert(this.i18n.t('printMonitor.alert.testPrintFailed', { error: result.error }));
    }
  }

  clearJobs() {
    this.printJobs = [];
  }

  clearAllMessages() {
    this.allRabbitMessages = [];
    this.rabbitService.allMessages = [];
  }

  formatJson(obj: any): string {
    try {
      return JSON.stringify(obj, null, 2);
    } catch {
      return String(obj);
    }
  }

  hasHeaders(headers: any): boolean {
    return headers && Object.keys(headers).length > 0;
  }

  ngOnDestroy() {
    this.subscriptions.unsubscribe();
    this.rabbitService.cleanup();
  }
}
