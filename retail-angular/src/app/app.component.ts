import { Component, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { Router } from '@angular/router';
import { ShellComponent } from './layout/shell/shell.component';
import { AuthService } from './services/auth.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, ShellComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  isAuthenticated$ = this.authService.isAuthenticated$;

  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private authService: AuthService
  ) {
    this.isAuthenticated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((isAuth) => {
        if (isAuth) return;
        if (this.router.url.startsWith('/login')) return;
        this.router.navigate(['/login'], { replaceUrl: true });
      });
  }
}
