import { Routes } from '@angular/router';
import { LoginComponent } from './pages/login/login.component';
import { PrintTestComponent } from './pages/print-test/print-test.component';
import { PrintMonitorComponent } from './pages/print-monitor/print-monitor.component';
import { VirtualGamesComponent } from './pages/virtual-games/virtual-games.component';
import { TicketsComponent } from './pages/tickets/tickets.component';
import { SettingsComponent } from './pages/settings/settings.component';
import { authGuard } from './guards/auth.guard';

export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  { path: 'virtual-games', component: VirtualGamesComponent, canActivate: [authGuard] },
  { path: 'tickets', component: TicketsComponent, canActivate: [authGuard] },
  { path: 'settings', component: SettingsComponent, canActivate: [authGuard] },
  { path: 'print', component: PrintTestComponent, canActivate: [authGuard] },
  { path: 'print-monitor', component: PrintMonitorComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: 'virtual-games' },
];
