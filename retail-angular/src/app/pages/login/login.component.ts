import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent implements OnInit, OnDestroy {
  username = '';
  password = '';
  errorMessage = '';
  isLoading = false;

  constructor(
    private authService: AuthService,
    private i18n: I18nService,
    private router: Router
  ) { }

  ngOnInit(): void {
    document?.body?.classList.add('no-scroll');
  }

  ngOnDestroy(): void {
    document?.body?.classList.remove('no-scroll');
  }

  onSubmit(): void {
    if (!this.username || !this.password) {
      this.errorMessage = this.i18n.t('login.error.missingCreds');
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    this.authService.login(this.username, this.password).subscribe({
      next: (success) => {
        this.isLoading = false;
        if (success) {
          this.router.navigate(['/']);
        } else {
          this.errorMessage = this.i18n.t('login.error.invalidCreds');
        }
      },
      error: (error) => {
        this.isLoading = false;

        const status = typeof error?.status === 'number' ? error.status : undefined;
        const rawMessage: string | undefined =
          typeof error?.rawMessage === 'string' ? error.rawMessage :
            typeof error?.message === 'string' ? error.message :
              undefined;

        if (status === 401 || status === 403) {
          this.errorMessage = this.i18n.t('login.error.invalidCreds');
          return;
        }

        if (!rawMessage || rawMessage === 'Login failed') {
          this.errorMessage = this.i18n.t('login.error.generic');
          return;
        }

        const normalized = rawMessage.trim().toLowerCase();
        if (normalized === 'invalid credentials' || normalized === 'bad credentials') {
          this.errorMessage = this.i18n.t('login.error.invalidCreds');
          return;
        }

        // Fallback: show backend message if provided
        this.errorMessage = rawMessage;
      }
    });
  }
}
