import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

/**
 * Versión de la app para mostrar en el pie del menú lateral, según la plataforma (igual que la app de usuario):
 *  - Android: versionName (versionCode)              → android/app/build.gradle
 *  - iOS:     CFBundleShortVersionString (CFBundleVersion)
 *             = MARKETING_VERSION de ios/App/App.xcodeproj (el build lo pone el CI: 100 + corrida)
 *  - Web:     src/assets/version.json
 * Nunca falla: si no se puede leer devuelve ''.
 */
export async function appVersionLabel(): Promise<string> {
  try {
    if (Capacitor.isNativePlatform()) {
      const info = await App.getInfo();
      return info.build ? `${info.version} (${info.build})` : info.version;
    }
    const res = await fetch(`assets/version.json?t=${Date.now()}`, { cache: 'no-store' });
    const data = await res.json();
    return data?.version ? String(data.version) : '';
  } catch {
    return '';
  }
}
