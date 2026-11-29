import { Injectable, NgZone } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { BehaviorSubject } from 'rxjs';

export type AppUpdateLevel = 'NONE' | 'OPTIONAL' | 'REQUIRED';

export interface AppUpdateState {
  level: AppUpdateLevel;
  build: number;
  minVersion: number;
  latestVersion: number;
  storeUrl: string;
}

// Parámetros de Firebase Remote Config, por plataforma (0 o vacío = desactivado). Se comparan con el NÚMERO DE BUILD
// instalado: versionCode en Android, CFBundleVersion (el build de TestFlight, p. ej. 105) en iOS.
//   android_min_version / ios_min_version       → por debajo: actualización OBLIGATORIA (no se puede cerrar)
//   android_latest_version / ios_latest_version → por debajo: actualización OPCIONAL (botón "Después")
//   android_store_url / ios_store_url           → ficha en la tienda (en iOS: https://apps.apple.com/app/id<Apple ID>)
// El parámetro viejo "min_version" (versionName, solo Android) lo siguen leyendo las versiones anteriores: no borrarlo
// de Remote Config mientras queden instaladas.
const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=pe.piwi.agent';
// "Después" en la opcional: se vuelve a mostrar pasado este tiempo
const DISMISS_KEY = 'piwi_app_update_dismissed';
const DISMISS_MS = 24 * 3600 * 1000;
// Caché de Remote Config: 1 minuto, así un cambio en la consola llega casi al instante
const FETCH_INTERVAL_S = 60;

const NONE: AppUpdateState = { level: 'NONE', build: 0, minVersion: 0, latestVersion: 0, storeUrl: '' };

@Injectable({ providedIn: 'root' })
export class AppUpdateService {

  readonly state$ = new BehaviorSubject<AppUpdateState>(NONE);

  constructor(private ngZone: NgZone) {}

  // Si algo falla (sin red, Remote Config caído, web) no se muestra nada: nunca bloquea por error.
  async checkForUpdate(): Promise<void> {
    const platform = Capacitor.getPlatform();
    if (platform !== 'android' && platform !== 'ios') return;
    try {
      const build = Number((await App.getInfo()).build);
      if (!Number.isFinite(build) || build <= 0) return;

      const { FirebaseRemoteConfig } = await import('@capacitor-firebase/remote-config');
      try {
        await FirebaseRemoteConfig.fetchConfig({ minimumFetchIntervalInSeconds: FETCH_INTERVAL_S });
      } catch (err) {
        // sin red o limitado por Firebase: se sigue con el último valor descargado
        console.warn('[Update] fetch falló, uso el último valor:', err);
      }
      await FirebaseRemoteConfig.activate();

      const num = async (key: string) => Number((await FirebaseRemoteConfig.getNumber({ key })).value) || 0;
      const minVersion = await num(platform + '_min_version');
      const latestVersion = await num(platform + '_latest_version');
      const storeUrl = ((await FirebaseRemoteConfig.getString({ key: platform + '_store_url' })).value || '').trim()
        || (platform === 'android' ? ANDROID_STORE_URL : '');

      let level: AppUpdateLevel = 'NONE';
      if (minVersion > 0 && build < minVersion) level = 'REQUIRED';
      else if (latestVersion > 0 && build < latestVersion && !this.dismissedRecently(latestVersion)) level = 'OPTIONAL';

      console.log('[Update]', platform, JSON.stringify({ build, minVersion, latestVersion, level }));
      this.ngZone.run(() => this.state$.next({ level, build, minVersion, latestVersion, storeUrl }));
    } catch (e) {
      console.warn('[Update] no se pudo revisar la versión:', e);
    }
  }

  /** "Después" (solo en la opcional): no se vuelve a mostrar por 24 h para esa misma versión. */
  dismiss(): void {
    const s = this.state$.value;
    if (s.level !== 'OPTIONAL') return;
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify({ latestVersion: s.latestVersion, at: Date.now() })); } catch { }
    this.state$.next({ ...s, level: 'NONE' });
  }

  openStore(): void {
    const s = this.state$.value;
    const url = s.storeUrl || (Capacitor.getPlatform() === 'android' ? ANDROID_STORE_URL : 'https://apps.apple.com');
    window.open(url, '_system');
  }

  private dismissedRecently(latestVersion: number): boolean {
    try {
      const d = JSON.parse(localStorage.getItem(DISMISS_KEY) || 'null');
      return !!d && Number(d.latestVersion) === latestVersion && Date.now() - Number(d.at) < DISMISS_MS;
    } catch {
      return false;
    }
  }
}
