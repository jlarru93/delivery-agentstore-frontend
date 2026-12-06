import { AfterViewInit, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, OnInit, SimpleChanges, ViewChild } from '@angular/core';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { Subscription } from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { ChatBean, StoreBean, UserBean } from 'src/app/chat/data.chat';
import { ChatService } from '../../service/chat.service';
import { ChatResponse } from '../../service/data/chat.response';
import { ChatHandler } from 'src/app/modules/service/handlers/chat.handler';
import { OrderRepository } from '../../service/order.repository';
import { AuthService } from 'src/app/utils/auth.service';

/**
 * Chat del pedido con el cliente (y el motorizado), dentro del modal de la orden. Se reactivó el 2026-11-28.
 * - Mensajes: GET /chat/order/{uuid}/agentStore (utils-backend). En vivo: MQTT chat/{uuid} (ChatHandler).
 * - Enviar: POST /chat/message/agentStore. El cliente recibe push (utils-backend › chat.customer.push).
 * - Tipos de autor en Mongo: user (cliente), deliveryMan, agentStore (POS), adminZone (Piwi).
 */
@Component({
    selector: 'app-order-chat',
    templateUrl: './order-chat.component.html',
    styleUrls: ['./order-chat.component.scss'],
})
export class OrderChatComponent implements OnInit, OnChanges, OnDestroy, AfterViewInit {
    @Input() orderUuid: string;
    @Input() store: { id?: number; name?: string } | null;
    @Input() customerName = 'Cliente';
    /** Pedido terminado o cancelado: solo lectura */
    @Input() readOnly = false;

    @ViewChild('scroll') scroll?: ElementRef<HTMLDivElement>;

    /**
     * ¿Estaba al fondo de la conversación? Si sí, cuando la lista cambia de alto (teclado que se abre o cierra, o la
     * pestaña que se muestra) se queda pegada abajo: antes el teclado tapaba los últimos mensajes.
     */
    private atBottom = true;
    private resizeObserver?: ResizeObserver;

    ngAfterViewInit(): void {
        const el = this.scroll?.nativeElement;
        if (!el || typeof ResizeObserver === 'undefined') return;
        this.resizeObserver = new ResizeObserver(() => {
            if (this.atBottom) el.scrollTop = el.scrollHeight;
        });
        this.resizeObserver.observe(el);
    }

    onListScroll(): void {
        const el = this.scroll?.nativeElement;
        if (el) this.atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    }

    messages: ChatBean[] = [];
    loading = false;
    sending = false;
    text = '';
    error = '';

    private sub?: Subscription;
    private readonly myId: number;

    /** Teclado abierto (iPhone): sin el margen de la barra de inicio, el campo queda pegado al teclado */
    keyboardOpen = false;
    private keyboardListeners: PluginListenerHandle[] = [];
    private readonly isNative = Capacitor.isNativePlatform();

    constructor(private chatService: ChatService, private chatHandler: ChatHandler,
                private orderRepository: OrderRepository, private auth: AuthService, private zone: NgZone) {
        try { this.myId = Number(this.auth.getUserFromToken()?.id) || -1; } catch { this.myId = -1; }
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['orderUuid'] && this.orderUuid) this.load();
    }

    // Igual que el chat de la app de usuario: el campo pegado al teclado y la lista baja al último mensaje al abrirlo.
    async ngOnInit(): Promise<void> {
        if (!this.isNative) return;
        // Sin la barra "∧ ∨ Done" desde que se abre la orden (si se espera al foco, el teclado ya salió con la barra)
        Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => { });
        try {
            this.keyboardListeners.push(
                await Keyboard.addListener('keyboardWillShow', () => this.zone.run(() => {
                    this.keyboardOpen = true;
                    this.scrollToEnd();
                })),
                await Keyboard.addListener('keyboardWillHide', () => this.zone.run(() => this.keyboardOpen = false)),
            );
        } catch { /* sin el plugin (web): nada */ }
    }

    ngOnDestroy(): void {
        this.sub?.unsubscribe();
        this.keyboardListeners.forEach(l => l.remove());
        this.keyboardListeners = [];
        this.resizeObserver?.disconnect();
        if (this.orderRepository.openChatUuid === this.orderUuid) this.orderRepository.openChatUuid = null;
        if (this.isNative) Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => { });
    }

    /** Sin la barra "∧ ∨ Done" encima del teclado mientras se escribe en el chat (solo iPhone) */
    onInputFocus(): void {
        if (this.isNative) Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => { });
    }

    onInputBlur(): void {
        // la barra se devuelve al cerrar la orden (ngOnDestroy), no al salir del campo
    }

    /**
     * Marca como leídos los mensajes que no son del POS y que este agente aún no leyó
     * (POST /chat/message/read/agentStore) y deja en 0 el globo de la tarjeta.
     */
    private markRead(): void {
        if (!this.orderUuid) return;
        this.orderRepository.openChatUuid = this.orderUuid;
        this.orderRepository.markChatRead(this.orderUuid);
        const pending = this.messages
            // "Ya lo leí" = este agente del POS (id y tipo): un cliente o motorizado con el mismo id no cuenta
            .filter(m => !this.isMine(m) && !(m.readUser ?? []).some(r => Number(r.id) === this.myId
                && (r.type === 'agentStore' || r.type === 'agent-store')))
            .map(m => ({ uuidMessage: m.uuid, uuidOrder: m.uuidOrder }));
        if (!pending.length) return;
        this.chatService.readMessages(pending as any).subscribe({ error: () => { /* se reintenta al volver a abrir */ } });
    }

    /** Tocar la conversación cierra el teclado (como Telegram / WhatsApp) */
    hideKeyboard(): void {
        if (this.isNative && this.keyboardOpen) Keyboard.hide().catch(() => { });
    }

    private load(): void {
        this.sub?.unsubscribe();
        this.messages = [];
        this.error = '';
        this.loading = true;
        const uuid = this.orderUuid;
        this.chatService.getMessage(uuid).subscribe({
            next: resp => {
                if (uuid !== this.orderUuid) return;
                const list = (resp?.data ?? []).map(r => ChatResponse.toBean(r));
                this.merge(list);
                this.loading = false;
                this.scrollToEnd(false);
                this.markRead();
            },
            error: () => {
                this.loading = false;
                this.error = 'No se pudieron cargar los mensajes.';
            },
        });
        // En vivo: lo que escriban el cliente o el motorizado
        this.orderRepository.subscribeChat(uuid);
        this.sub = this.chatHandler.data$.subscribe(async => {
            const data = async?.data as any;
            if (!data?.uuid || data.uuidOrder !== this.orderUuid) return;
            this.merge([ChatResponse.toBean(data)]);
            this.scrollToEnd();
            this.markRead();
        });
    }

    private merge(list: ChatBean[]): void {
        for (const m of list) {
            const i = this.messages.findIndex(x => x.uuid === m.uuid);
            if (i >= 0) this.messages[i] = m;
            else this.messages.push(m);
        }
        this.messages.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    }

    isMine(m: ChatBean): boolean {
        return m.user?.type === 'agentStore' || m.user?.type === 'agent-store';
    }

    author(m: ChatBean): string {
        switch (m.user?.type) {
            case 'user': return this.customerName || 'Cliente';
            case 'deliveryMan': return 'Motorizado · ' + ((m.user?.name ?? '').split(' ')[0] || '');
            case 'adminZone': return 'Piwi';
            default: return this.isMine(m) ? 'Tú' : (m.user?.name ?? '');
        }
    }

    time(m: ChatBean): string {
        if (!m.createdAt) return '';
        const d = new Date(m.createdAt * 1000);
        return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    }

    send(): void {
        const body = this.text.trim();
        if (!body || this.sending || this.readOnly || !this.orderUuid) return;
        const bean = new ChatBean();
        bean.uuid = uuidv4();
        bean.uuidOrder = this.orderUuid;
        bean.body = body;
        bean.createdAt = Math.floor(Date.now() / 1000);
        const store = new StoreBean();
        store.id = Number(this.store?.id) || 0;
        store.name = this.store?.name ?? '';
        bean.store = store;
        const me = new UserBean();
        me.id = this.myId;
        me.name = 'Tú';
        me.type = 'agentStore';
        bean.user = me;

        this.sending = true;
        this.error = '';
        this.merge([bean]);            // se ve al instante; MQTT trae la versión guardada con el mismo uuid
        this.text = '';
        this.scrollToEnd();
        this.chatService.sendMessage(ChatBean.toRequest(bean)).subscribe({
            next: () => { this.sending = false; },
            error: err => {
                this.sending = false;
                this.messages = this.messages.filter(x => x.uuid !== bean.uuid);
                this.text = body;
                this.error = err?.error?.messages?.[0]?.message || 'No se pudo enviar. Intenta de nuevo.';
            },
        });
    }

    onKey(ev: KeyboardEvent): void {
        if (ev.key === 'Enter' && !ev.shiftKey) {
            ev.preventDefault();
            this.send();
        }
    }

    /** Mismo uuid = mismo elemento: solo el mensaje nuevo hace la animación de entrada */
    trackByUuid(i: number, m: ChatBean): string | number { return m?.uuid ?? i; }

    /** Al abrir: directo al último mensaje. Con un mensaje nuevo: desplazamiento suave (como la app de usuario). */
    private scrollToEnd(smooth = true): void {
        this.atBottom = true;
        setTimeout(() => {
            const el = this.scroll?.nativeElement;
            if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
        }, 30);
    }
}
