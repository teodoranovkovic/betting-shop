import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ElectronService } from '../../services/electron.service';
import { TranslatePipe } from '../../i18n/translate.pipe';

@Component({
  selector: 'app-print-test',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './print-test.component.html',
  styleUrl: './print-test.component.scss'
})
export class PrintTestComponent {
  ticketContent = 'Sample ticket content\nItem 1: $10.00\nItem 2: $15.00\nTotal: $25.00';
  printResult: any = null;
  printerStatus: any = null;
  isElectron = false;

  constructor(private electronService: ElectronService) {
    this.isElectron = this.electronService.isElectron();
  }

  async testPrint() {
    try {
      this.printResult = { loading: true };
      const result = await this.electronService.testPrint();
      this.printResult = result;
    } catch (error: any) {
      this.printResult = { success: false, error: error.message };
    }
  }

  async printTicket() {
    try {
      this.printResult = { loading: true };
      const result = await this.electronService.printTicket(this.ticketContent);
      this.printResult = result;
    } catch (error: any) {
      this.printResult = { success: false, error: error.message };
    }
  }

  async checkStatus() {
    try {
      this.printerStatus = { loading: true };
      const result = await this.electronService.getPrinterStatus();
      this.printerStatus = result;
    } catch (error: any) {
      this.printerStatus = { success: false, error: error.message };
    }
  }
}
