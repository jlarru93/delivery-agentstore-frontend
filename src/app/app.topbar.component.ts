import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { AppMainComponent } from './app.main.component';
import { AuthService } from './utils/auth.service';
import { CaseWatchService } from './modules/support/case-watch.service';
import { OpenStoreRequest } from './modules/main/service/data/request';
import { buildOpenStoreRequest, canCloseAllDay, closeHint, confirmQuestion, getBackendMessage } from './modules/main/store-open.helper';
import { Brand, Store } from './models';
import { AgentStoreStoreResponse, MenuService } from './app.menu.service';
import { DataSharedService } from './modules/service/data-shared.service';
import { StatusOpenStoreBean } from './modules/main/data';
import { AudioService } from './modules/service/audio.service';
import { OpenStoreHandler } from './modules/service/handlers/store.open.handler';
import { OverlayPanel } from 'primeng/overlaypanel';
import { MenuItem } from 'primeng/api';
import { PushService } from './modules/service/push.service';
import { AlertServices } from './modules/service/alert.service';
import { PwaInstallService } from './modules/service/pwa-install.service';
import { WokerHandler } from './modules/service/worker.service';
import { AudioBackgroundService } from './modules/service/audio.background.service';
import { Subscription } from 'rxjs';

@Component({
    selector: 'app-topbar',
    templateUrl: 'app.topbar.component.html',
    styleUrls: ['./app.topbar.component.scss'],
    providers: []
})
export class AppTopBarComponent implements OnInit, AfterViewInit, OnDestroy {
    // ==================== VARIABLES ORIGINALES (sin cambios) ====================
    displayOpenStore: boolean = false;
    activeItem: number;
    storesOpen: StatusOpenStoreBean[] = [];
    storeOpenSelected: StatusOpenStoreBean;
    isAllLoadingOpenStatusStore: boolean = false;
    isMobile: boolean = false;
    value: any;
    userDetails: any;
    userName: string;
    isConnectMqtt: boolean = false;
    isDoneGetStatusOpenStore: boolean = false;
    isWindowsAlarmConnected: boolean = false;
    isConnectingAlarm: boolean = false;
    displayAlarmConfig: boolean = false;
    stores: AgentStoreStoreResponse[];
    selectedStore: Store[] = [];
    selectStore: number[] = [];
    brand: Brand;
    origenIcon: any = "assets/images/TRACKING COMERCIO.png";
    listInvoice: any[] = [];
    isShowDialog: boolean = false;
    audioEnabled: boolean;
    invoiceMap = new Map<string, { paymentLink?: string; reportLink?: string }[]>();
    dataReady: boolean = false;
    listInvoices: any[] = [];
    listInvoicesAfterPay: any[] = [];
    listInvoicesBeforeTwoDays: any[] = [];
    invoiceMapAfterPay = new Map<string, { paymentLink?: string; reportLink?: string }[]>();
    invoiceMapBeforeTwoDays = new Map<string, { paymentLink?: string; reportLink?: string }[]>();
    invoices: any;
    iterator: number = 1;
    items: MenuItem[] | undefined;
    statusMsg: string;
    isWelcomeDialogOpen: boolean = true;
    isFirstLogin: boolean = true;
    isVisibleLeyend: boolean = false;

    @ViewChild('op') overlayPanel: OverlayPanel;
    @ViewChild('audioPlayer') audioPlayerRef!: ElementRef<HTMLAudioElement>;
    @ViewChild('quickActionsPanel') quickActionsPanel: OverlayPanel;

    private openStoreDialogSubscription: Subscription;
    private alarmSubscription: Subscription;

    // Suena una alarma nativa (orden nueva / incidencia)
    alarmRinging = false;

    // El botón "Silenciar" se ve mientras suene la alarma de Android o el audio de la versión web
    get soundOn(): boolean { return this.alarmRinging || this.audioService.isPlaying; }

    // Detiene la alarma nativa y el audio web. No marca la orden como atendida: sigue pendiente en la lista.
    silenciar() {
        this.push.stopAlarm();
        this.audioService.stopAudio();
    }

    constructor(
        private auth: AuthService,
        private router: Router,
        public appMain: AppMainComponent,
        private workerHandler: WokerHandler,
        private service: MenuService,
        private dataShared: DataSharedService,
        private audioService: AudioService,
        private openStoreHanlder: OpenStoreHandler,
        private push: PushService,
        private readonly pwaInstallService: PwaInstallService,
        private messageService: AlertServices,
        private audio: AudioBackgroundService,
        private readonly caseWatch: CaseWatchService,
        
        private zone: NgZone
        
    ) { }

    // ==================== LIFECYCLE HOOKS ====================
    ngOnInit(): void {
        this.alarmSubscription = this.push.alarmRinging$.subscribe((r) => (this.alarmRinging = r));
        this.caseWatch.start(); // casos de Piwi: aviso en Órdenes y etiqueta CASO en el pedido
        this.getFirstLogin();
        this.checkDevice();
        window.addEventListener('resize', () => this.checkDevice());

        var flagAudio = JSON.parse(localStorage.getItem('audioEnabled'));
        var lstIdStore = JSON.parse(localStorage.getItem('lstIdStore'));
        if (flagAudio != undefined) {
            this.audioEnabled = flagAudio;
        }

        // ⚡ CRÍTICO: Obtener estado de tiendas
        this.getStatusOpenStore();

        // ⚡ CRÍTICO: Suscribirse a cambios de estado de tiendas
        this.openStoreHanlder._data.subscribe((resp) => {
            if (!resp) { return; }
            const data = resp.data;
            const indexUpdate = this.storesOpen.findIndex(s => s.id === data.id);
            if (indexUpdate >= 0) {
                this.storesOpen[indexUpdate].isOpen = data.isOpen;
            }
        });

        // ⚡ CRÍTICO: Suscribirse a conexión MQTT. onConnectAsync$ avisa con SharedWorker y sin él (WebView de Android,
        // MqttService directo); _onConnectWorker solo cambiaba con el worker y en Android nunca se suscribía.
        this.workerHandler.onConnectAsync$.subscribe((isConnect) => {
            this.isConnectMqtt = isConnect;
            this.validateConnectMqttAndGetStatus();
        });

        // Obtener detalles del usuario
        this.auth.getUserDetails().then((data) => {
            this.userDetails = data;
            let username = this.userDetails.find(user => user.Name == 'name');
            this.userName = username.Value;
            this.lstAgentStore();
        });

        // Service Worker para audio
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
                console.log("serviceWorker::message:::event", event);
                const data = event.data || {};
                this.zone.run(() => {
                    if (data.type === 'PLAY_AUDIO') {
                        const audioUrl = data.audioUrl ?? "assets/audio/audio.mp3";
                        this.audio.play(audioUrl, data.metadata);
                    }
                    if (data.type === 'PAUSE_AUDIO') {
                        this.audio.pause();
                    }
                });
            });
        }

        this.openStoreDialogSubscription = this.dataShared.openStoreDialog$.subscribe((store) => {
            if (store) {
                this.showDialogOpenStore(store);
            }
        });
    }

    ngAfterViewInit() { }

    // ==================== MÉTODOS CRÍTICOS (sin cambios en lógica) ====================

    /**
     * ⚡ CRÍTICO: Valida conexión MQTT y estado de tiendas
     * Solo procede cuando AMBOS flags están activos
     */
    validateConnectMqttAndGetStatus() {
        if (this.isConnectMqtt && this.isDoneGetStatusOpenStore) {
            this.storesOpen.forEach(s => {
                this.processSubsCribeStore(s.id);
                this.processSubsCribeOpenStore(s.id);
                this.workerHandler.subscribe("wb/store/" + s.id); // casos de la Mesa de ayuda (abierto o cerrado)
            });
        }
    }

    /**
     * ⚡ CRÍTICO: Suscribe/desuscribe a canal de tienda según estado
     */
    processSubsCribeStore(id?: any) {
        var chanelStore = "store/" + id;
        const store = this.storesOpen.find(s => s.id == id);
        if (store.isOpen) {
            this.workerHandler.subscribe(chanelStore);
        } else {
            this.workerHandler.unsubscribe(chanelStore);
        }
    }

    /**
     * ⚡ CRÍTICO: Suscribe al canal de apertura de tienda
     */
    processSubsCribeOpenStore(id?: any) {
        var chanelStore = "open/store/" + id;
        this.workerHandler.subscribe(chanelStore);
    }

    /**
     * ⚡ CRÍTICO: Obtiene estado de apertura de todas las tiendas
     * Setea isDoneGetStatusOpenStore = true cuando termina
     */
    getStatusOpenStore() {
        this.isAllLoadingOpenStatusStore = true;
        this.appMain.getStatusOpen().subscribe((resp) => {
            this.storesOpen = resp.data;
            if (this.storesOpen) {
                this.items = this.storesOpen.map(storeOpen => ({
                    label: storeOpen.name ?? 'Tienda',
                    icon: storeOpen.isOpen ? 'pi pi-check-circle' : 'pi pi-times-circle',
                    styleClass: storeOpen.isOpen ? 'open-store' : 'closed-store',
                    command: () => this.showDialogOpenStore(storeOpen)
                }));
            }
            this.isAllLoadingOpenStatusStore = false;
            this.isDoneGetStatusOpenStore = true;  // ⚡ FLAG CRÍTICO
            this.validateConnectMqttAndGetStatus();

            // Compartir estado con el menú lateral
            this.dataShared.setStoresOpenStatus(this.storesOpen);
        }, (error) => {
            this.isAllLoadingOpenStatusStore = false;
        }, () => { });
    }

    // Casilla "Cerrar todo el día" del diálogo de abrir/cerrar.
    closeAllDay: boolean = false;
    // Mientras se vuelve a pedir hasMoreSlotsToday al abrir el diálogo, no se puede confirmar.
    isRefreshingOpenStatus: boolean = false;

    get confirmQuestionText(): string { return confirmQuestion(this.storeOpenSelected); }
    get showCloseAllDay(): boolean { return canCloseAllDay(this.storeOpenSelected); }
    get closeHintText(): string { return closeHint(this.storeOpenSelected, this.closeAllDay); }

    // Único camino para abrir o cerrar una tienda (el menú lateral y la barra superior abren este mismo diálogo).
    changeStatusOpenStore() {
        const request: OpenStoreRequest = buildOpenStoreRequest(this.storeOpenSelected, this.closeAllDay);

        this.displayOpenStore = false;
        this.storeOpenSelected.isLoadingOpenStatusStore = true;

        this.appMain.changeStatusOpenStore(request).subscribe((resp) => {
            const data = resp.data;
            this.storeOpenSelected.isOpen = data.isOpen;
            this.storeOpenSelected.hasMoreSlotsToday = data.hasMoreSlotsToday;
            this.updateMenuItems();
            this.processSubsCribeStore(data.id);
            this.storeOpenSelected.isLoadingOpenStatusStore = false;

            // Actualizar estado compartido
            this.dataShared.setStoresOpenStatus(this.storesOpen);
        }, (error) => {
            this.storeOpenSelected.isLoadingOpenStatusStore = false;
            this.messageService.showError('', getBackendMessage(error, 'No se pudo cambiar el estado de la tienda'));
        }, () => { });
    }

    updateMenuItems() {
        this.items = this.storesOpen.map(storeOpen => ({
            label: storeOpen.name ?? 'Tienda',
            icon: storeOpen.isOpen ? 'pi pi-check-circle' : 'pi pi-times-circle',
            styleClass: storeOpen.isOpen ? 'open-store' : 'closed-store',
            command: () => this.showDialogOpenStore(storeOpen)
        }));
    }

    // ==================== MÉTODOS DE TIENDAS/AGENTE ====================

    // Si falla (al abrir la app en frío: red o sesión renovándose), se reintenta: sin las tiendas el POS no pide órdenes
    // y la pantalla quedaba vacía hasta volver a entrar.
    private lstAgentStoreRetries = 0;

    lstAgentStore() {
        this.service.getStoreByIdAgent().subscribe({ error: (err) => {
            console.warn('[Topbar] no se pudieron leer las tiendas del agente', err?.status ?? err);
            if (this.lstAgentStoreRetries++ < 6) {
                setTimeout(() => this.lstAgentStore(), Math.min(2000 * this.lstAgentStoreRetries, 10000));
            }
        }, next: (data) => {
            this.lstAgentStoreRetries = 0;
            this.selectStore = data.data.map(s => s.store_id);
            this.stores = data.data;
            console.log("this.stores", this.stores);
            console.log("this.selectStore", this.selectStore);

            localStorage.setItem('lstIdStore', JSON.stringify(this.selectStore));
            this.dataShared.updateListStore(this.selectStore);
            this.dataShared.setStoreAviliable(this.stores);
            //this.setStoreToWindows();
            this.stores.forEach(s => this.processSubsCribeStore(s.store_id));
        }});
    }

    setStoreId(store: Store, id: any, event: any) {
        this.dataShared.updateListStore(this.selectStore);
        console.log("this.selectStore", this.selectStore);
        console.log("ID", id);
        console.log("STORES", store);
        
        // ❌ ELIMINAR - ya no se llama automáticamente
        // this.setStoreToWindows();
        
        localStorage.setItem('lstIdStore', JSON.stringify(this.selectStore));
        this.processSubsCribeStore(id);
        
        // Si ya está conectada la alarma, actualizar las tiendas
        if (this.isWindowsAlarmConnected) {
            this.connectWindowsAlarm();
        }
    }

    setStoreToWindows() {
        try {
            this.service.setFileAgentStore(this.selectStore).subscribe(resp => {
                if (!resp.success) {
                    console.log("No se pudo registrar en el archivo", resp.error);
                }
            });
        } catch (error) { }
    }

    // ==================== MÉTODOS DE UI ====================

    checkDevice() {
        this.isMobile = window.innerWidth <= 768;
    }

    mobileMegaMenuItemClick(index) {
        this.appMain.megaMenuMobileClick = true;
        this.activeItem = this.activeItem === index ? null : index;
    }

    showDialogOpenStore(storeOpen: StatusOpenStoreBean) {
        this.displayOpenStore = true;
        this.listBrands();
        this.storeOpenSelected = storeOpen;
        this.closeAllDay = false;
        this.refreshHasMoreSlotsToday(storeOpen);
    }

    // hasMoreSlotsToday cambia con la hora: se vuelve a pedir al abrir el diálogo para no decidir con un dato viejo.
    private refreshHasMoreSlotsToday(storeOpen: StatusOpenStoreBean) {
        this.isRefreshingOpenStatus = true;
        this.appMain.getStatusOpen().subscribe((resp) => {
            const fresh = (resp.data || []).find(s => s.id === storeOpen.id);
            if (fresh) {
                storeOpen.hasMoreSlotsToday = fresh.hasMoreSlotsToday;
            }
            this.isRefreshingOpenStatus = false;
        }, () => {
            this.isRefreshingOpenStatus = false;
        });
    }

    showLeyend() {
        this.isVisibleLeyend = true;
    }

    // ==================== MÉTODOS DE AUDIO/NOTIFICACIONES ====================

    onChangeFlagAudio() {
        this.audioService.audioEnabled = this.audioEnabled;
        this.audioService.storeAudioEnabledStateInLocalStorage();
    }

    onPlayAudioOnDialog() {
        this.audioService.onPlayAudioFirstLoad();
        this.isWelcomeDialogOpen = false;
    }

    async permitToNotify() {
        console.log("permitToNotify");
        this.audio.play("assets/audio/audio.mp3");
        try {
            const resp = await this.push.requestPermissionAndToken();
            if (resp.perm != 'granted') { }
            if (resp?.error) {
                this.messageService.showError('Error', resp.error);
            }
        } catch (error) {
            console.log("Error", error);
            this.messageService.showError('Error', error);
        }
    }

    // ==================== MÉTODOS DE FACTURAS ====================

    startDataFetch() {
        this.listBrands();
        const intervalFiveMinutes = 5 * 60 * 1000;
        setInterval(() => {
            this.listBrands();
            this.iterator++;
            console.log("ITERATOR:::", this.iterator);
        }, intervalFiveMinutes);
    }

    listBrands() {
        this.service.getBrandsInvoice().subscribe(async (resp) => {
            //await this.getLastInvoiceFromABrand(resp.data);
        },
            (_error) => { },
            () => { });
    }

    async getLastInvoiceFromABrand(brands: Brand[]) {
        try {
            if (this.listInvoicesAfterPay.length > 0) {
                this.isShowDialog = false;
            }

            this.listInvoicesAfterPay = [];
            this.listInvoicesBeforeTwoDays = [];
            this.invoiceMapAfterPay = new Map<string, { paymentLink?: string; reportLink?: string }[]>();
            this.invoiceMapBeforeTwoDays = new Map<string, { paymentLink?: string; reportLink?: string }[]>();

            const statusFilters = ['pending', 'intent', 'failed'];
            const date = new Date();
            const timestampInSeconds = Number(date.getTime().toString().substring(0, 10));

            const processInvoices = (data: any[], map: Map<string, { paymentLink?: string; reportLink?: string }[]>, condition: (invoice: any) => boolean) => {
                data.filter(condition).forEach(invoice => {
                    if (!map.has(invoice.brandName)) {
                        map.set(invoice.brandName, []);
                    }
                    map.get(invoice.brandName)?.push({
                        paymentLink: invoice.paymentLink,
                        reportLink: invoice.reportLink
                    });
                });
            };

            const promises = brands.map(brand => {
                const request = {
                    filters: [{ field: "brand_id", value: brand.id }],
                    page: 1,
                    size: 50
                };
                return this.service.getLastInvoiceOfABrand(request).toPromise();
            });

            const responses = await Promise.all(promises);

            responses.forEach((response: any) => {
                this.invoices = response.data;

                processInvoices(this.invoices, this.invoiceMapAfterPay, invoice =>
                    statusFilters.includes(invoice.status) && timestampInSeconds > invoice.due_date
                );

                processInvoices(this.invoices, this.invoiceMapBeforeTwoDays, invoice =>
                    statusFilters.includes(invoice.status) && timestampInSeconds >= (invoice.due_date - (2 * 24 * 60 * 60)) && timestampInSeconds < invoice.due_date
                );
            });

            this.listInvoicesAfterPay = Array.from(this.invoiceMapAfterPay, ([brandName, invoices]) => ({ brandName, invoices }));
            this.listInvoicesBeforeTwoDays = Array.from(this.invoiceMapBeforeTwoDays, ([brandName, invoices]) => ({ brandName, invoices }));

            this.dataReady = true;
            if (this.dataReady && (this.listInvoicesAfterPay.length || this.listInvoicesBeforeTwoDays.length)) {
                if (this.iterator > 1 && this.listInvoicesBeforeTwoDays.length > 0) {
                    this.isShowDialog = false;
                } else {
                    this.isShowDialog = true;
                }
                this.dataReady = false;
            }
        } catch (error) {
            console.log('error', error);
        }
    }

    // ==================== OTROS MÉTODOS ====================

    getFirstLogin() {
        let firstLogin = JSON.parse(localStorage.getItem('isFirstLogin'));
        if (firstLogin) {
            this.isWelcomeDialogOpen = false;
        } else {
            localStorage.setItem('isFirstLogin', JSON.stringify(this.isFirstLogin));
            this.isWelcomeDialogOpen = true;
        }
    }

    async logout() {
        await this.push.unregisterFromEngine();
        await this.auth.signOut();
        // El aviso de "Alertas de órdenes" es por equipo: no vuelve a salir en cada inicio de sesión
        const notifShown = localStorage.getItem('piwi_notif_onboarding_shown');
        localStorage.clear();
        if (notifShown) localStorage.setItem('piwi_notif_onboarding_shown', notifShown);
        try {
            this.service.deleteContentFileAgentStore().subscribe((resp) => {
                if (!resp.success) {
                    console.log("Error en la limpieza del archivo", resp.error);
                }
            });
        } catch (error) { }
        this.router.navigate(['/login']);
    }

    // ==================== GETTER PARA NOTIFICACIONES ====================
    get hasNotifications(): boolean {
        // Puedes implementar lógica real aquí
        return this.listInvoicesAfterPay?.length > 0 || this.listInvoicesBeforeTwoDays?.length > 0;
    }

    // Método para conectar alarma Windows
    connectWindowsAlarm() {
        if (this.selectStore.length === 0) {
            this.messageService.showWarning('Advertencia', 'No hay tiendas seleccionadas');
            return;
        }
        
        this.isConnectingAlarm = true;
        this.service.setFileAgentStore(this.selectStore).subscribe(
            resp => {
                this.isConnectingAlarm = false;
                if (resp.success) {
                    this.isWindowsAlarmConnected = true;
                    this.messageService.showSuccess('Conectado', `Alarma configurada para ${this.selectStore.length} tienda(s)`);
                } else {
                    this.isWindowsAlarmConnected = false;
                    this.messageService.showError('Error', resp.error || 'No se pudo conectar');
                }
            },
            error => {
                this.isConnectingAlarm = false;
                this.isWindowsAlarmConnected = false;
                // No mostrar error - el servicio simplemente no está disponible
                console.log('Servicio de alarma Windows no disponible');
            }
        );
    }

    // Mostrar diálogo de configuración
    showAlarmConfig() {
        this.displayAlarmConfig = true;
    }
    ngOnDestroy(): void {
        if (this.openStoreDialogSubscription) {
            this.openStoreDialogSubscription.unsubscribe();
        }
        this.alarmSubscription?.unsubscribe();
    }
    
}