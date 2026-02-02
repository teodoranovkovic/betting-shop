import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

@Component({
  selector: 'app-virtual-games',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './virtual-games.component.html',
  styleUrl: './virtual-games.component.scss'
})
export class VirtualGamesComponent {
  iframeUrl: SafeResourceUrl;

  constructor(private sanitizer: DomSanitizer) {
    const url = 'https://games-bridge.staging.de-3.nsoft.cloud/view/shop?tenantName=PionirRetailIntegration&productName=LuckySix&walletId=00000000-0000-0000-0000-000000000000&operatorId=00000000-0000-0000-0000-000000000000&operatorToken=00000000-0000-0000-0000-000000000000&hostId=pionir&hostToken=e620488b-93bc-4c6a-8543-56bad70ca4ec&locale=en';
    this.iframeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }
}
