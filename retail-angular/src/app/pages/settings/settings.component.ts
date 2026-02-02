import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { I18nService } from '../../services/i18n.service';
import { AppLanguage } from '../../i18n/translations';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss'
})
export class SettingsComponent {
  private readonly i18n = inject(I18nService);

  readonly lang$ = this.i18n.lang$;

  setLanguage(lang: AppLanguage): void {
    this.i18n.setLanguage(lang);
  }
}
