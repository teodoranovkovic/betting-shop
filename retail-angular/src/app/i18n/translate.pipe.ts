import { ChangeDetectorRef, OnDestroy, Pipe, PipeTransform } from '@angular/core';
import { Subscription } from 'rxjs';
import { I18nService } from '../services/i18n.service';
import { TranslationParams } from './translations';

@Pipe({
  name: 't',
  standalone: true,
  pure: false
})
export class TranslatePipe implements PipeTransform, OnDestroy {
  private readonly subscription: Subscription;
  private lastKey: string | null = null;
  private lastParams: TranslationParams | undefined;
  private lastValue = '';

  constructor(
    private readonly i18n: I18nService,
    private readonly cdr: ChangeDetectorRef
  ) {
    this.subscription = this.i18n.lang$.subscribe(() => {
      if (!this.lastKey) return;
      this.lastValue = this.i18n.t(this.lastKey, this.lastParams);
      this.cdr.markForCheck();
    });
  }

  transform(key: string, params?: TranslationParams): string {
    this.lastKey = key;
    this.lastParams = params;
    this.lastValue = this.i18n.t(key, params);
    return this.lastValue;
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }
}
