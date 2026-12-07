import { Component, OnInit, ViewChild, inject } from '@angular/core';
import { PrimeNGConfig } from 'primeng/api';
import { ConnectionService } from './modules/service/connection.service';
import { DialogUpdateWebComponent } from './modules/dialogUpdateWeb/dialogUpdateWeb.component';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { interval, map, Observable, of, switchMap } from 'rxjs';
import { filter, take } from 'rxjs/operators';
import { NavigationEnd, Router } from '@angular/router';
import { PushService } from './modules/service/push.service';
import { WokerHandler } from './modules/service/worker.service';
import { TokenBridgeService } from './utils/token-bridge.service';
import { ImageShareBridgeService } from './utils/image-share-bridge.service';
import { GeoMessageHandlerService } from './modules/service/geo.message.handler.service';
import { ContactMessageHandlerService } from './modules/service/contacts.service';
import { ShareLocationService } from './modules/service/share-location.service';
import { AppUpdateService } from './modules/service/app-update.service';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {

    horizontalMenu: boolean;
    darkMode = false;
    menuColorMode = 'light';
    menuColor = 'layout-menu-light';
    themeColor = 'blue';
    layoutColor = 'blue';
    ripple = true;
    inputStyle = 'outlined';
    isDialogConnectionShow: boolean;
    private previousVersion: string | null = null;
    private currentVersion: string | null = null;
    displayToken: string | null = null;

    private contactHandler = inject(ContactMessageHandlerService);

    @ViewChild(DialogUpdateWebComponent) dialogUpdate!: DialogUpdateWebComponent;

    constructor(
        private primengConfig: PrimeNGConfig,
        private _worker: WokerHandler,
        private connectionService: ConnectionService,
        private http: HttpClient,
        private push: PushService,
        private tokenBridge: TokenBridgeService,
        private imageShareBridge: ImageShareBridgeService, // Menú del día: compartir la imagen del micro de productos
        private geoHandler: GeoMessageHandlerService,
        private shareLocation: ShareLocationService,
        private appUpdate: AppUpdateService,
        private router: Router
    ) {}

    ngOnInit() {
        // ── Status Bar verde PIWI ──
        if (Capacitor.isNativePlatform()) {
            StatusBar.show();
            if (Capacitor.getPlatform() === 'android') {
                StatusBar.setOverlaysWebView({ overlay: true });
            }
            StatusBar.setStyle({ style: Style.Dark });
            StatusBar.setBackgroundColor({ color: '#398E3C' });
        }

        // ── Verificar actualización forzada (Remote Config) ──
        of(this.appUpdate.checkForUpdate()).subscribe(() => {});

        // ── Share Target ──
        this.shareLocation.init();

        // ── Push / FCM: inicializar solo después de primera NavigationEnd ──
        this.router.events.pipe(
            filter(e => e instanceof NavigationEnd),
            take(1)
        ).subscribe(async (e: any) => {
            const url: string = e.urlAfterRedirects || e.url || '';
            if (!url.includes('/login')) {
                await this.push.init();
            }
            await this.push.checkPendingOrder();
        });

        // ── App resume (nativo) ──
        if (Capacitor.isNativePlatform()) {
            App.addListener('appStateChange', async ({ isActive }) => {
                if (isActive) {
                    // Ignorar resumes causados por diálogos nativos del micro-frontend:
                    // — picker de contactos  → evita pedir permiso de notificaciones
                    // — diálogo de ubicación → evita registrar token FCM innecesariamente
                    if (this.contactHandler.isPickerOpen || this.geoHandler.isLocationRequestActive) {
                        console.log('[AppState] Resume ignorado — picker/geo activo');
                        return;
                    }
                    await this.push.init();
                    await this.push.checkPendingOrder();
                    of(this.appUpdate.checkForUpdate()).subscribe(() => {});
                }
            });
        }

        this.geoHandler.init();
        this.primengConfig.ripple = true;

        this.connectionService.isConnected$.subscribe((result) => {
            if (result === false) {
                this.isDialogConnectionShow = true;
            }
        });

        interval(10000)
            .pipe(switchMap(() => this.loadVersion()))
            .subscribe((version) => {
                if (this.previousVersion && this.previousVersion !== version) {
                    this.dialogUpdate.showMessage();
                }
                this.previousVersion = version;
            });

        this.push.onForegroundMessage((payload) => {
            console.log('[Push] Mensaje foreground:', payload);
        });
    }

    private loadVersion(): Observable<string | null> {
        const headers = new HttpHeaders({
            'Cache-Control': 'no-cache',
            'Pragma': 'no-cache',
        });
        const params = new HttpParams().set('t', Date.now().toString());
        return this.http.get<{ version: string }>('assets/version.json', { headers, params }).pipe(
            map((data) => {
                this.currentVersion = data.version;
                return this.currentVersion;
            })
        );
    }
}