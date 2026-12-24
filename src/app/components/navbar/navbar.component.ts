import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterModule } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { DrawerModule } from 'primeng/drawer';

import { AuthService } from '../../core/services/auth.service';
import { ThemeService } from '../../core/services/theme.service';
import { routesEnum } from '../../core/enums/router.enum';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [NgTemplateOutlet, RouterModule, AvatarModule, DrawerModule],
  templateUrl: './navbar.component.html',
  styleUrl: './navbar.component.scss'
})
export class NavbarComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly theme = inject(ThemeService);
  readonly user = toSignal(this.authService.user$);
  readonly isMenuOpen = signal(false);

  readonly navItems = [
    { label: 'Inicio', icon: 'pi pi-home', route: '/' },
    { label: 'Ingresos', icon: 'pi pi-arrow-down-left', route: `/${routesEnum.income}` },
    { label: 'Gastos', icon: 'pi pi-arrow-up-right', route: `/${routesEnum.expenses}` },
    { label: 'Analítica', icon: 'pi pi-chart-bar', route: `/${routesEnum.analytics}` },
    { label: 'Comparar meses', icon: 'pi pi-arrow-right-arrow-left', route: `/${routesEnum.compare}` },
    { label: 'Capital acumulado', icon: 'pi pi-chart-line', route: `/${routesEnum.capital}` },
    { label: 'Categorías', icon: 'pi pi-tags', route: `/${routesEnum.category}` }
  ];

  /** Los que caben en la barra inferior del celular; el resto está en el menú. */
  readonly quickItems = this.navItems.slice(0, 4);

  get userInitial(): string {
    const user = this.user();
    return (user?.displayName?.trim()[0] ?? user?.email?.trim()[0] ?? 'U').toUpperCase();
  }

  closeMenu(): void {
    this.isMenuOpen.set(false);
  }

  async onLogout(): Promise<void> {
    await this.authService.logout();
    await this.router.navigate([routesEnum.signIn]);
  }
}
