import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'wallet-theme';

/** La clase inicial la pone el script de index.html antes de pintar la app. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly isDark = signal(document.documentElement.classList.contains('app-dark'));

  toggle(): void {
    const dark = !this.isDark();
    document.documentElement.classList.toggle('app-dark', dark);
    this.isDark.set(dark);

    try {
      localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light');
    } catch {
      // Sin almacenamiento disponible el tema solo dura la sesión.
    }
  }
}
