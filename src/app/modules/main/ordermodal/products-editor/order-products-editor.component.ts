import { ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, Output } from "@angular/core";
import { MessageService } from "primeng/api";
import { Subject, Subscription, of } from "rxjs";
import { catchError, debounceTime, switchMap } from "rxjs/operators";
import { OrderBean } from "../../data";
import { OrderService } from "../../service/order.service";
import { OrderResponse } from "../../service/data/response";
import { EditCatalogOption, EditCatalogProduct, EditCatalogSubOption, EditOrderProductsPreview } from "../../service/data/edit-products";
import {
  EditLine, Sel, SS, SU, addLine, addSub, canAdd, catalogUnitPrice, editBlockedReason, hasChanges, hint, lineErrors,
  lineUnitPrice, linesFromOrder, linesTotal, optionError, optionsChanged, productErrors, progress, setQty, toRequestLines,
  toggleSub, undoLine,
} from "./edit-products.rules";

/** Producto de la carta abierto para elegir sus opciones antes de agregarlo. */
interface NewItem { product: EditCatalogProduct, sel: Sel }

/**
 * Editar los productos de una orden tradicional desde el POS (planificacion/edicion-productos-orden/caso_de_uso.md).
 * Escritorio: a la izquierda la orden (cantidades, opciones, quitar) y el resumen; a la derecha la carta de la sede y
 * los botones. Celular: pestañas "Orden" y "Agregar de la carta" con una barra fija abajo para guardar.
 * Los precios grandes son el precio en Piwi (lo que ve y paga el cliente); debajo, el precio de carta.
 * Los montos finales (total del cliente y lo que le corresponde al comercio) los calcula el backend (preview).
 */
@Component({
  selector: 'order-products-editor',
  templateUrl: './order-products-editor.component.html',
  styleUrls: ['../order.modal.component.scss', './order-products-editor.component.scss'],
})
export class OrderProductsEditorComponent implements OnDestroy {

  @Input() order: OrderBean;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  /** Se guardó: trae la orden como la devolvió el backend. */
  @Output() saved = new EventEmitter<any>();

  loading = false;
  loadError: string | null = null;
  blockedReason: string | null = null;
  saving = false;

  catalog = new Map<number, EditCatalogProduct>();
  catalogList: EditCatalogProduct[] = [];
  categories: string[] = [];
  version = 0;

  lines: EditLine[] = [];
  newItem: NewItem | null = null;
  reason = '';
  query = '';
  category = 'Todos';
  mobileTab = 0;

  preview: EditOrderProductsPreview | null = null;
  previewLoading = false;
  previewError: string | null = null;

  private seq = 1000;
  private preview$ = new Subject<void>();
  private subs: Subscription[] = [];

  readonly SS = SS;
  readonly SU = SU;
  readonly hint = hint;
  readonly progress = progress;
  readonly canAdd = canAdd;
  readonly optionError = optionError;

  constructor(
    private orderService: OrderService,
    private messageService: MessageService,
    private cdr: ChangeDetectorRef,
  ) {
    this.subs.push(this.preview$.pipe(
      debounceTime(400),
      switchMap(() => {
        const body = this.requestBody();
        if (!body) return of(null);
        this.previewLoading = true;
        return this.orderService.previewEditProducts(this.order.uuid, body).pipe(
          catchError(err => { this.previewError = this.errorMessage(err); return of(null); }),
        );
      }),
    ).subscribe(res => {
      this.previewLoading = false;
      if (res?.data) { this.preview = res.data; this.previewError = null; }
      this.cdr.markForCheck();
    }));
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  get isMobile(): boolean {
    return window.innerWidth <= 768;
  }

  /* ---------------- abrir / cerrar ---------------- */

  onShow(): void {
    this.reset();
    this.blockedReason = editBlockedReason(this.order);
    this.loading = true;
    this.subs.push(this.orderService.getEditProductsCatalog(this.order.uuid).subscribe({
      next: res => {
        const data = res?.data;
        this.loading = false;
        if (!data) { this.loadError = 'No se pudo cargar la carta.'; return; }
        this.blockedReason = data.notEditableReason ?? null;
        this.version = data.productsVersion ?? this.order.productsVersion ?? 0;
        this.catalogList = data.products ?? [];
        this.catalog = new Map(this.catalogList.map(p => [p.id, p]));
        this.categories = ['Todos', ...(data.categories ?? [])];
        this.lines = linesFromOrder(this.order, this.catalog);
        this.cdr.markForCheck();
      },
      error: err => {
        this.loading = false;
        this.loadError = this.errorMessage(err);
        this.cdr.markForCheck();
      },
    }));
  }

  private reset(): void {
    this.loadError = null;
    this.blockedReason = null;
    this.saving = false;
    this.lines = [];
    this.newItem = null;
    this.reason = '';
    this.query = '';
    this.category = 'Todos';
    this.mobileTab = 0;
    this.preview = null;
    this.previewError = null;
    this.previewLoading = false;
  }

  close(): void {
    this.visible = false;
    this.visibleChange.emit(false);
  }

  /* ---------------- líneas de la orden ---------------- */

  trackLine = (_: number, l: EditLine) => l.key;
  trackProduct = (_: number, p: EditCatalogProduct) => p.id;

  productOf(l: EditLine): EditCatalogProduct | undefined {
    return this.catalog.get(l.productId);
  }

  /** La línea se puede cambiar de opciones: el producto sigue en la carta y tiene opciones. */
  canEditOptions(l: EditLine): boolean {
    return l.qty > 0 && (this.productOf(l)?.options?.length ?? 0) > 0;
  }

  removed(l: EditLine): boolean { return l.orig > 0 && l.qty === 0; }
  isNew(l: EditLine): boolean { return l.orig === 0; }
  qtyChanged(l: EditLine): boolean { return l.orig > 0 && l.qty > 0 && l.qty !== l.orig; }
  optsChanged(l: EditLine): boolean { return l.qty > 0 && optionsChanged(l); }
  errorsOf(l: EditLine): string[] { return lineErrors(l, this.catalog); }

  linePrice(l: EditLine, field: 'value' | 'commerce'): number {
    return lineUnitPrice(l, this.catalog, field) * (l.qty > 0 ? l.qty : l.orig);
  }

  /** Opciones elegidas de una línea que ya no está en la carta (solo lectura). */
  storedOptionsLabel(l: EditLine): string {
    return (l.stored?.options ?? []).map(o => (o.subOptions ?? [])
      .map(s => o.control === SS ? `${s.name} x${s.quantity}` : s.name).join(', ')).filter(Boolean).join(' · ');
  }

  changeQty(l: EditLine, delta: number): void {
    this.lines = setQty(this.lines, l.key, l.qty + delta);
    this.changed();
  }

  remove(l: EditLine): void {
    this.lines = setQty(this.lines, l.key, 0);
    this.changed();
  }

  undo(l: EditLine): void {
    this.lines = undoLine(this.lines, l.key);
    this.changed();
  }

  lineToggle(l: EditLine, o: EditCatalogOption, s: EditCatalogSubOption): void {
    const p = this.productOf(l);
    if (!p) return;
    this.lines = this.lines.map(x => x.key === l.key ? { ...x, sel: toggleSub(p, x.sel, o.id, s.id) } : x);
    this.changed();
  }

  lineAdd(l: EditLine, o: EditCatalogOption, s: EditCatalogSubOption, delta: number): void {
    const p = this.productOf(l);
    if (!p) return;
    this.lines = this.lines.map(x => x.key === l.key ? { ...x, sel: addSub(p, x.sel, o.id, s.id, delta) } : x);
    this.changed();
  }

  /* ---------------- carta ---------------- */

  get filteredCatalog(): EditCatalogProduct[] {
    const q = this.query.trim().toLowerCase();
    return this.catalogList.filter(p => (this.category === 'Todos' || (p.menu ?? []).includes(this.category))
      && (!q || p.name.toLowerCase().includes(q)));
  }

  optionNames(p: EditCatalogProduct): string {
    return p.options.map(o => o.name).join(', ');
  }

  add(p: EditCatalogProduct): void {
    if (!p.available) return;
    if (p.options.length) { this.newItem = { product: p, sel: {} }; return; }
    this.lines = addLine(this.lines, p, {}, this.seq++);
    this.toastAdded(p);
    this.changed();
  }

  newToggle(o: EditCatalogOption, s: EditCatalogSubOption): void {
    if (this.newItem) this.newItem = { ...this.newItem, sel: toggleSub(this.newItem.product, this.newItem.sel, o.id, s.id) };
  }

  newAdd(o: EditCatalogOption, s: EditCatalogSubOption, delta: number): void {
    if (this.newItem) this.newItem = { ...this.newItem, sel: addSub(this.newItem.product, this.newItem.sel, o.id, s.id, delta) };
  }

  newErrors(): string[] {
    return this.newItem ? productErrors(this.newItem.product, this.newItem.sel) : [];
  }

  newPrice(field: 'value' | 'commerce'): number {
    return this.newItem ? catalogUnitPrice(this.newItem.product, this.newItem.sel, field) : 0;
  }

  confirmNew(): void {
    if (!this.newItem || this.newErrors().length) return;
    const p = this.newItem.product;
    this.lines = addLine(this.lines, p, this.newItem.sel, this.seq++);
    this.newItem = null;
    this.toastAdded(p);
    this.changed();
  }

  cancelNew(): void { this.newItem = null; }

  private toastAdded(p: EditCatalogProduct): void {
    this.messageService.add({ severity: 'success', summary: 'Agregado', detail: p.name, life: 1500 });
  }

  /* ---------------- montos ---------------- */

  get activeCount(): number { return this.lines.filter(l => l.qty > 0).reduce((a, l) => a + l.qty, 0); }
  get productsBefore(): number { return linesTotal(this.lines, this.catalog, 'value', 'orig'); }
  get productsNow(): number { return linesTotal(this.lines, this.catalog, 'value'); }
  get dirty(): boolean { return hasChanges(this.lines); }

  get pendingErrors(): string[] {
    return this.lines.flatMap(l => this.errorsOf(l).slice(0, 1).map(e => `${l.name}: ${e}`));
  }

  /** Total que pagará el cliente: el del backend; mientras llega, la diferencia de productos sobre el actual. */
  get totalBefore(): number { return this.preview?.before?.totalPayUser ?? this.order?.totalPayUser ?? 0; }
  get totalNow(): number {
    if (this.preview && !this.previewLoading) return this.preview.totalPayUser;
    return Math.max(0, (this.order?.totalPayUser ?? 0) + this.productsNow - this.productsBefore);
  }

  get storeBefore(): number | null { return this.preview?.before?.priceToStore ?? this.order?.priceToStore ?? null; }
  get storeNow(): number | null { return this.preview && !this.previewLoading ? this.preview.priceToStore : null; }

  /** "Le corresponde al comercio" se muestra igual que en el modal de la orden. */
  get showStoreAmount(): boolean {
    return !this.order?.hasNewRegime?.() || !!this.order?.isSelfManaged;
  }

  get canSave(): boolean {
    return !this.blockedReason && !this.saving && !this.loading && this.dirty && this.activeCount > 0 && !this.pendingErrors.length;
  }

  get saveHint(): string | null {
    if (this.blockedReason) return this.blockedReason;
    if (!this.dirty) return 'Sin cambios';
    if (this.activeCount === 0) return 'La orden necesita al menos un producto';
    if (this.pendingErrors.length) return 'Completa las opciones';
    return null;
  }

  money(n: number | null | undefined): string {
    return 'S/ ' + Number(n ?? 0).toFixed(2);
  }

  differs(a: number | null | undefined, b: number | null | undefined): boolean {
    return a != null && b != null && Math.abs(a - b) > 0.005;
  }

  /* ---------------- guardar ---------------- */

  private requestBody() {
    if (!this.order?.uuid || this.blockedReason || !this.dirty || this.activeCount === 0 || this.pendingErrors.length) return null;
    return { version: this.version, reason: this.reason?.trim() || undefined, products: toRequestLines(this.lines) };
  }

  private changed(): void {
    this.preview = null;
    this.previewError = null;
    if (this.requestBody()) { this.previewLoading = true; this.preview$.next(); } else { this.previewLoading = false; }
    this.cdr.markForCheck();
  }

  save(): void {
    const body = this.requestBody();
    if (!body || this.saving) return;
    this.saving = true;
    this.orderService.editProducts(this.order.uuid, body).subscribe({
      next: res => {
        this.saving = false;
        const total = this.totalNow;
        this.messageService.add({ severity: 'success', summary: 'Orden actualizada',
          detail: `Nuevo total: ${this.money(total)}. Se avisó al cliente.`, life: 4000 });
        this.saved.emit(res?.data);
        this.close();
      },
      error: err => {
        this.saving = false;
        this.messageService.add({ severity: 'error', summary: 'No se guardó', detail: this.errorMessage(err), life: 6000 });
        this.cdr.markForCheck();
      },
    });
  }

  private errorMessage(err: any): string {
    const e = err?.error;
    return e?.messages?.[0]?.message ?? e?.meta?.messages?.[0]?.message ?? e?.message ?? 'Ocurrió un error. Intenta de nuevo.';
  }

  /** Convierte la orden que devuelve el backend al bean del POS (si se puede). */
  static toBean(data: any): OrderBean | null {
    try { return data ? OrderResponse.toBean(data) : null; } catch { return null; }
  }
}
