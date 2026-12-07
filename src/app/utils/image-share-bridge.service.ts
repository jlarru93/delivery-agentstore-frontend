import { Injectable, OnDestroy } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Menú del día: el micro de productos (iframe) genera la imagen y la manda con
 * postMessage({type: 'PIWI_SHARE_IMAGE', fileName, dataUrl}). En la app nativa la guardamos en caché y abrimos
 * la hoja de compartir del sistema (WhatsApp, Instagram, Galería…). En el navegador el micro ya la descarga solo.
 */
@Injectable({ providedIn: 'root' })
export class ImageShareBridgeService implements OnDestroy {
    private readonly handler = (e: MessageEvent) => this.onMessage(e);

    constructor() {
        window.addEventListener('message', this.handler);
    }

    ngOnDestroy(): void {
        window.removeEventListener('message', this.handler);
    }

    private allowed(origin: string): boolean {
        return origin.endsWith('.piwi.pe') || /^http:\/\/localhost:\d+$/.test(origin);
    }

    private async onMessage(e: MessageEvent) {
        const msg = e.data;
        if (msg?.type !== 'PIWI_SHARE_IMAGE' || !this.allowed(e.origin) || !Capacitor.isNativePlatform()) return;
        const dataUrl: string = String(msg.dataUrl || '');
        const fileName = String(msg.fileName || 'menu-del-dia.png').replace(/[^\w.-]/g, '_');
        if (!dataUrl.startsWith('data:image/png;base64,')) return;
        try {
            const file = await Filesystem.writeFile({ path: fileName, data: dataUrl.split(',')[1], directory: Directory.Cache });
            await Share.share({ title: 'Menú del día', files: [file.uri], dialogTitle: 'Compartir menú del día' });
        } catch (err: any) {
            // Cerrar la hoja de compartir sin elegir también llega como error: no es un fallo.
            console.warn('ImageShareBridge', err?.message || err);
        }
    }
}
