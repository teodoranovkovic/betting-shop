import { Component, DestroyRef, Inject, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DOCUMENT } from '@angular/common';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { ElectronService } from '../../services/electron.service';
import { filter } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '../../i18n/translate.pipe';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslatePipe],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss'
})
export class ShellComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly electronService = inject(ElectronService);
  private readonly themeStorageKey = 'theme';
  private readonly sidebarStorageKey = 'sidebar.collapsed';

  isDarkMode = false;
  isSidebarCollapsed = false;

  pageTitleKey = 'page.virtualGames';

  readonly username$ = this.authService.currentUser$;
  readonly userInfo$ = this.authService.userInfo$;

  constructor(
    @Inject(DOCUMENT) private document: Document
  ) { }

  ngOnInit(): void {
    this.loadInitialSidebarState();
    this.loadInitialTheme();
    this.updateTitleFromUrl(this.router.url);
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((e) => this.updateTitleFromUrl(e.urlAfterRedirects));

    // When user logs in/out, sync terminal/location context to Electron main
    this.userInfo$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((userInfo) => {
        if (userInfo) {
          void this.electronService.setUserContext(userInfo);
        } else {
          void this.electronService.clearUserContext();
        }
      });
  }

  toggleSidebar(): void {
    this.isSidebarCollapsed = !this.isSidebarCollapsed;
    this.safeStoreSidebarCollapsed(this.isSidebarCollapsed);
  }

  private loadInitialSidebarState(): void {
    const stored = this.safeGetStoredSidebarCollapsed();
    this.isSidebarCollapsed = stored ?? false;
  }

  private safeGetStoredSidebarCollapsed(): boolean | null {
    try {
      const raw = localStorage.getItem(this.sidebarStorageKey);
      if (raw === '1') return true;
      if (raw === '0') return false;
      return null;
    } catch {
      return null;
    }
  }

  private safeStoreSidebarCollapsed(value: boolean): void {
    try {
      localStorage.setItem(this.sidebarStorageKey, value ? '1' : '0');
    } catch {
      // ignore
    }
  }

  private updateTitleFromUrl(url: string): void {
    const path = (url || '').split('?')[0];
    if (path.startsWith('/tickets')) {
      this.pageTitleKey = 'page.tickets';
      return;
    }
    if (path.startsWith('/settings')) {
      this.pageTitleKey = 'page.settings';
      return;
    }
    if (path.startsWith('/print-monitor')) {
      this.pageTitleKey = 'page.printMonitor';
      return;
    }
    if (path.startsWith('/print')) {
      this.pageTitleKey = 'page.print';
      return;
    }
    if (path.startsWith('/virtual-games') || path === '/' || path === '') {
      this.pageTitleKey = 'page.virtualGames';
      return;
    }

    this.pageTitleKey = 'app.name';
  }

  logout(): void {
    this.authService.logout();
    void this.electronService.clearUserContext();
    this.router.navigate(['/login'], { replaceUrl: true });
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
}
