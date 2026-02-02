import { Component, Inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DOCUMENT } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss'
})
export class HeaderComponent implements OnInit {
  private readonly themeStorageKey = 'theme';

  isDarkMode = false;

  tabs = [
    { label: 'Virtual Games', route: '/virtual-games', icon: 'casino' },
    { label: 'Print Monitor', route: '/print-monitor', icon: 'monitoring' },
    { label: 'Settings', route: '/settings', icon: 'settings' }
  ];

  currentUser$ = this.authService.currentUser$;
  userInfo$ = this.authService.userInfo$;

  constructor(
    private authService: AuthService,
    private router: Router,
    @Inject(DOCUMENT) private document: Document
  ) { }

  ngOnInit(): void {
    this.loadInitialTheme();
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  toggleTheme(): void {
    this.applyTheme(this.isDarkMode ? 'light' : 'dark');
  }

  private loadInitialTheme(): void {
    const stored = this.safeGetStoredTheme();
    if (stored) {
      this.applyTheme(stored);
      return;
    }

    const prefersDark = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches;

    this.applyTheme(prefersDark ? 'dark' : 'light');
  }

  private applyTheme(theme: 'light' | 'dark'): void {
    this.isDarkMode = theme === 'dark';
    this.document.body.classList.toggle('dark-theme', this.isDarkMode);
    this.safeStoreTheme(theme);
  }

  private safeGetStoredTheme(): 'light' | 'dark' | null {
    try {
      const raw = localStorage.getItem(this.themeStorageKey);
      return raw === 'light' || raw === 'dark' ? raw : null;
    } catch {
      return null;
    }
  }

  private safeStoreTheme(theme: 'light' | 'dark'): void {
    try {
      localStorage.setItem(this.themeStorageKey, theme);
    } catch {
      // ignore
    }
  }

  formatExpiry(exp: number): string {
    const date = new Date(exp * 1000);
    return date.toLocaleString();
  }
}
