import { Component, OnInit, OnDestroy, AfterViewInit, ViewChild } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { appVersionLabel } from './utils/app-version';
import { AppMainComponent } from './app.main.component';
import { ProductService } from './modules/product/service/product.service';
import { StoreResponse } from './modules/product/service/data/response';
import { Router } from '@angular/router';
import { DataSharedService } from './modules/service/data-shared.service';
import { RequestTripService } from './modules/request-trip/services/request-trip.service';
import { ZoneResponse } from './modules/request-trip/data/response';
import { StatusOpenStoreBean } from './modules/main/data';
import { Subscription } from 'rxjs';
import { Dropdown } from 'primeng/dropdown';
import { PushService } from './modules/service/push.service';
import { AlertServices } from './modules/service/alert.service';
import { NotificationConfigModalComponent } from './modules/notification-config/notification-config-modal.component';
import { AuthService } from './utils/auth.service';
import { MenuService } from './app.menu.service';
import { ConfirmationService } from 'primeng/api';

/** Ya se mostró en este equipo el modal de "Alertas de órdenes" al primer ingreso. */
export const NOTIF_ONBOARDING_KEY = 'piwi_notif_onboarding_shown';

@Component({
    selector: 'app-menu',
    styleUrls: ['./app.menu.component.scss'],
    templateUrl: './app.menu.component.html',
    providers: [ConfirmationService]
})
export class AppMenuComponent implements OnInit, OnDestroy, AfterViewInit {

    model: any[];

    /** Versión instalada (pie del menú): Android versionName (versionCode), iOS versión (build), web version.json */
    appVersion = '';

    /** Extensión de Chrome POS Piwi (alarma de órdenes y pedidos Express desde WhatsApp Web) */
    readonly chromeExtensionUrl = 'https://chromewebstore.google.com/detail/pos-piwi/jlehmjidbjcnmocidlcifaejannpllki?hl=es';
    readonly showChromeExtension = AppMenuComponent.canInstallChromeExtension();

    storesOpen: StatusOpenStoreBean[] = [];
    selectedStoreOpen: StatusOpenStoreBean | null = null;
    private storesSubscription: Subscription;

    @ViewChild('notifConfigModal') notifConfigModal: NotificationConfigModalComponent;

    constructor(
        public appMain: AppMainComponent,
        private productService: ProductService,
        private router: Router,
        private store: DataSharedService,
        private requestTripService: RequestTripService,
        private push: PushService,
        private messageService: AlertServices,
        private auth: AuthService,
        private menuService: MenuService,
        private confirmationService: ConfirmationService
    ) { }

    /**
     * Solo en computadora con un navegador basado en Chromium (Chrome, Edge, Brave, Opera): ahí se instalan
     * extensiones de la Chrome Web Store. Ni en las apps nativas ni en el navegador del celular o la tablet.
     */
    private static canInstallChromeExtension(): boolean {
        if (Capacitor.isNativePlatform()) return false;
        const nav: any = navigator;
        if (nav.userAgentData) return !nav.userAgentData.mobile && nav.userAgentData.platform !== 'Android'; // solo Chromium lo expone; tablet Android dice mobile=false
        const ua = navigator.userAgent || '';
        if (/Android|iPhone|iPad|iPod|Mobi/i.test(ua)) return false;
        if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false; // iPad que se presenta como Mac
        return /Chrome\/|Chromium\/|Edg\//.test(ua);
    }

    ngOnInit() {
        appVersionLabel().then(v => this.appVersion = v);
        this.model = [
            { label: 'Perfil', icon: 'pi pi-fw pi-user', routerLink: ['/profile'] },
            { label: 'Órdenes', icon: 'pi pi-fw pi-user-plus', routerLink: ['/main'] },
            { label: 'Incidencias', icon: 'pi pi-fw pi-comments', routerLink: ['/support'] },
            { label: 'Productos', icon: 'pi pi-fw pi-flag', routerLink: ['/product'] },
            { label: 'Solicitar Viaje', icon: 'pi pi-fw pi-car', command: () => this.redirectRequestTrip() },
            { label: 'Solicitar Viaje V2', icon: 'pi pi-fw pi-history', routerLink: ['/request-order'] },
            //{ label: 'Servicios en curso', icon: 'pi pi-fw pi-history', routerLink: ['/order-course'] },
            //{ label: 'Reporte de usuarios', icon: 'pi pi-fw pi-users', routerLink: ['/user-report'] },
            { label: 'Reporte dinamico', icon: 'pi pi-fw pi-file', routerLink: ['/dynamic-report'] },
        ];

        this.store.storeAviliable.subscribe((storesAvilible) => {
            if (storesAvilible?.length == 0) return;
            this.getProducts(storesAvilible[0].store_id);
        });

        this.storesSubscription = this.store.storesOpenStatus$.subscribe((stores) => {
            if (stores && stores.length > 0) {
                this.storesOpen = stores;
                if (!this.selectedStoreOpen) {
                    this.selectedStoreOpen = this.storesOpen[0];
                } else {
                    const updated = this.storesOpen.find(s => s.id === this.selectedStoreOpen.id);
                    if (updated) this.selectedStoreOpen = updated;
                }
            }
        });
    }

    /**
     * Primer ingreso en la app (celular): abre "Alertas de órdenes" para que active las notificaciones y le lleguen
     * los pedidos. Se guarda en este equipo y no vuelve a salir solo; queda en el menú lateral.
     */
    ngAfterViewInit() {
        if (!Capacitor.isNativePlatform()) return;
        let shown = false;
        try { shown = localStorage.getItem(NOTIF_ONBOARDING_KEY) === '1'; } catch { }
        if (shown) return;
        setTimeout(() => {
            try { localStorage.setItem(NOTIF_ONBOARDING_KEY, '1'); } catch { }
            this.notifConfigModal?.open();
        }, 1200);
    }

    ngOnDestroy() {
        if (this.storesSubscription) this.storesSubscription.unsubscribe();
    }

    onMenuClick() {
        this.appMain.menuClick = true;
    }

    // ==================== TIENDAS ====================

    // El interruptor no cambia el estado por sí solo: abre el diálogo de confirmación (el mismo de la barra superior).
    onSingleStoreToggle(store: StatusOpenStoreBean): void {
        this.store.setSelectedStoreOpen(store);
        this.store.requestOpenStoreDialog(store);
    }

    onStoreItemClick(store: StatusOpenStoreBean, dropdown: Dropdown): void {
        this.selectedStoreOpen = store;
        dropdown.hide();
        this.store.setSelectedStoreOpen(store);
        this.store.requestOpenStoreDialog(store);
    }

    // ==================== PRODUCTOS / ZONA ====================

    storeFullName: string;
    // Nombre de la marca de la sesión (de la sede cargada; al iniciar, el último guardado)
    brandName: string = this.savedBrandName();

    private savedBrandName(): string {
        try { return JSON.parse(localStorage.getItem('storeBean') || 'null')?.brand?.name || ''; } catch { return ''; }
    }

    getProducts(store_id: number) {
        this.productService.getProducts(store_id).subscribe((resp) => {
            let storeBean = StoreResponse.toBean(resp.data);
            this.brandName = storeBean.brand?.name || this.brandName;
            localStorage.setItem('storeBean', JSON.stringify(storeBean));
            this.store.setStoreBean(storeBean);
            this.getPolygonByZone();
        });
    }

    zoneResponse: ZoneResponse;

    getPolygonByZone() {
        this.requestTripService.onGetPolygonZone().subscribe(
            (resp) => {
                this.zoneResponse = resp.data;
                localStorage.setItem('zoneResponse', JSON.stringify(this.zoneResponse));
            },
            (error) => { console.log('Error zona:', error); }
        );
    }

    redirectRequestTrip() {
        localStorage.removeItem('edit-trip');
        this.router.navigate(['/request-trip']);
    }

    onSidebarMouseLeave(ev: MouseEvent) {
        const to = ev.relatedTarget as HTMLElement | null;
        if (to && to.closest('.store-dropdown-panel')) return;
        this.appMain.sidebarActive = false;
    }

    // ==================== ALERTAS ====================

    openNotifConfig(): void {
        this.notifConfigModal.open();
    }

    // ==================== SESIÓN ====================

    confirmLogout(event: Event): void {
        this.confirmationService.confirm({
            target: event.target,
            key: 'menuLogoutConfirm',
            message: '¿Estás seguro que deseas cerrar sesión?',
            icon: 'pi pi-sign-out',
            acceptLabel: 'Cerrar sesión',
            rejectLabel: 'Cancelar',
            acceptButtonStyleClass: 'p-button-danger',
            rejectButtonStyleClass: 'p-button-text',
            accept: () => this.logout()
        });
    }

    async logout(): Promise<void> {
        await this.push.unregisterFromEngine();
        await this.auth.signOut();
        // El aviso de "Alertas de órdenes" es por equipo: no vuelve a salir en cada inicio de sesión
        const notifShown = localStorage.getItem('piwi_notif_onboarding_shown');
        localStorage.clear();
        if (notifShown) localStorage.setItem('piwi_notif_onboarding_shown', notifShown);
        try {
            this.menuService.deleteContentFileAgentStore().subscribe((resp) => {
                if (!resp.success) {
                    console.log('Error en la limpieza del archivo', resp.error);
                }
            });
        } catch (error) { }
        this.router.navigate(['/login']);
    }
}