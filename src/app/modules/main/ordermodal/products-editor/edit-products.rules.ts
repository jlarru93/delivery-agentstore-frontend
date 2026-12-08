import { OrderBean, ProductBean } from "../../data";
import { EditCatalogOption, EditCatalogProduct, EditOrderProductLineRequest } from "../../service/data/edit-products";

/**
 * Reglas puras de la edición de productos de una orden en el POS (planificacion/edicion-productos-orden/caso_de_uso.md).
 * Mismas reglas que el backend (catalog.validation.ts → optionRuleProblems) y que la app del cliente:
 *   SU  una sola subopción; obligatoria = hay que elegir una.
 *   SM  subopciones distintas entre minOption y maxOption.
 *   SS  unidades en total entre minQuantity y maxQuantity.
 *   Un mínimo o máximo en 0 = sin límite. Una opción no obligatoria sin tocar está bien.
 */

/** Selección de una línea: { [optionId]: { [subOptionId]: cantidad } }. En SU y SM la cantidad es 1. */
export type Sel = Record<number, Record<number, number>>;

export const SU = 'SU', SM = 'SM', SS = 'SS';

export interface EditLine {
  /** Identificador local de la línea en la pantalla. */
  key: number
  productId: number
  name: string
  review: string
  picture: string
  qty: number
  /** Cantidad con la que la línea está guardada en la orden (0 = línea nueva). */
  orig: number
  sel: Sel
  /** Clave de la selección guardada: si sigue igual, la línea conserva sus precios. */
  origSelKey: string
  /** Producto tal como está guardado en la orden (solo líneas que ya estaban). */
  stored?: ProductBean
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x ?? {}));

/** Clave normalizada de una selección (sin subopciones en 0, ordenada). */
export function selKey(sel: Sel): string {
  const out: Record<string, Record<string, number>> = {};
  Object.keys(sel ?? {}).map(Number).sort((a, b) => a - b).forEach(o => {
    const m = sel[o] ?? {};
    const ks = Object.keys(m).map(Number).filter(k => m[k] > 0).sort((a, b) => a - b);
    if (ks.length) out[o] = Object.fromEntries(ks.map(k => [k, m[k]]));
  });
  return JSON.stringify(out);
}

/** Selección de un producto guardado en la orden (en la orden solo están las subopciones elegidas). */
export function selFromOrderProduct(p: ProductBean): Sel {
  const sel: Sel = {};
  for (const o of p.options ?? []) {
    const m: Record<number, number> = {};
    for (const s of o.subOptions ?? []) {
      const n = o.control === SS ? Number(s.quantity ?? 0) : 1;
      if (n > 0) m[Number(s.id)] = n;
    }
    if (Object.keys(m).length) sel[Number(o.id)] = m;
  }
  return sel;
}

/** Líneas iniciales de la edición: las de la orden, cada una con su selección. */
export function linesFromOrder(order: OrderBean, catalog: Map<number, EditCatalogProduct>): EditLine[] {
  return (order.products ?? []).map((p, i) => {
    const sel = selFromOrderProduct(p);
    const c = catalog.get(Number(p.id));
    return {
      key: i + 1, productId: Number(p.id), name: p.name ?? c?.name ?? '', review: p.review ?? c?.review ?? '',
      picture: p.picture || c?.picture || '', qty: Number(p.quantity ?? 1), orig: Number(p.quantity ?? 1),
      sel, origSelKey: selKey(sel), stored: p,
    };
  });
}

/* ---------------- reglas de una opción ---------------- */

const units = (o: EditCatalogOption, sel: Sel) => Object.values(sel[o.id] ?? {}).reduce((a, n) => a + n, 0);
const distinct = (o: EditCatalogOption, sel: Sel) => Object.values(sel[o.id] ?? {}).filter(n => n > 0).length;

/** Cuánto lleva elegido la opción: unidades en SS, subopciones distintas en SU/SM. */
export function count(o: EditCatalogOption, sel: Sel): number {
  return o.control === SS ? units(o, sel) : distinct(o, sel);
}

/** Límites efectivos. max = Infinity si no hay límite. */
export function limits(o: EditCatalogOption): { min: number, max: number } {
  if (o.control === SS) {
    const min = o.minQuantity || 0;
    return { min: o.isRequired ? Math.max(1, min) : min, max: o.maxQuantity || Infinity };
  }
  if (o.control === SM) {
    const min = o.minOption || 0;
    return { min: o.isRequired ? Math.max(1, min) : min, max: o.maxOption || Infinity };
  }
  return { min: o.isRequired ? 1 : 0, max: 1 };
}

/** Texto de ayuda, como en la app del cliente. */
export function hint(o: EditCatalogOption): string {
  if (o.control !== SS && o.control !== SM) return o.isRequired ? 'Elegir 1 opción' : 'Opcional · elegir 1';
  const { min, max } = limits(o);
  const u = o.control === SS ? 'unidades' : 'opciones';
  if (min > 0 && min === max) return `Elegir ${min} ${u}`;
  if (min > 0 && max !== Infinity) return `Elegir entre ${min} y ${max} ${u}`;
  if (min > 0) return `Elegir mínimo ${min} ${u}`;
  return max !== Infinity ? `Elegir máximo ${max} ${u}` : 'Opcional';
}

/** "2/3" (o "2" sin máximo). Vacío en SU. */
export function progress(o: EditCatalogOption, sel: Sel): string {
  if (o.control !== SS && o.control !== SM) return '';
  const m = limits(o).max;
  return m === Infinity ? `${count(o, sel)}` : `${count(o, sel)}/${m}`;
}

/** Error de una opción, o null si está bien. */
export function optionError(o: EditCatalogOption, sel: Sel): string | null {
  const c = count(o, sel), { min, max } = limits(o);
  if (c === 0 && !o.isRequired) return null;
  if (c < min) {
    if (o.control !== SS && o.control !== SM) return `Falta elegir ${o.name.toLowerCase()}`;
    const f = min - c;
    const u = o.control === SS ? (f > 1 ? 'unidades' : 'unidad') : (f > 1 ? 'opciones' : 'opción');
    return `${o.name}: falta${f > 1 ? 'n' : ''} ${f} ${u}`;
  }
  if (c > max) return `${o.name}: máximo ${max}`;
  return null;
}

export function productErrors(p: EditCatalogProduct | undefined, sel: Sel): string[] {
  return (p?.options ?? []).map(o => optionError(o, sel)).filter((e): e is string => !!e);
}

export function canAdd(o: EditCatalogOption, sel: Sel): boolean {
  return count(o, sel) < limits(o).max;
}

/* ---------------- interacción ---------------- */

/** Tocar una subopción de SU (elige; si no es obligatoria, tocar la elegida la quita) o de SM (marca o desmarca). */
export function toggleSub(p: EditCatalogProduct, sel: Sel, optionId: number, subId: number): Sel {
  const o = p.options.find(x => x.id === optionId);
  if (!o) return sel;
  const s = clone(sel), m = { ...(s[optionId] ?? {}) };
  if (o.control === SM) {
    if (m[subId]) delete m[subId]; else if (canAdd(o, sel)) m[subId] = 1;
    s[optionId] = m;
  } else if (o.control !== SS) {
    s[optionId] = (m[subId] && !o.isRequired) ? {} : { [subId]: 1 };
  }
  return s;
}

/** Sumar o restar una unidad de una subopción SS (respeta el máximo). */
export function addSub(p: EditCatalogProduct, sel: Sel, optionId: number, subId: number, delta: number): Sel {
  const o = p.options.find(x => x.id === optionId);
  if (!o || (delta > 0 && !canAdd(o, sel))) return sel;
  const s = clone(sel), m = { ...(s[optionId] ?? {}) };
  const n = (m[subId] ?? 0) + delta;
  if (n <= 0) delete m[subId]; else m[subId] = n;
  s[optionId] = m;
  return s;
}

/* ---------------- precios ---------------- */

export type PriceField = 'value' | 'commerce';

/** Precio de una unidad con el catálogo de hoy: producto + subopciones elegidas. */
export function catalogUnitPrice(p: EditCatalogProduct | undefined, sel: Sel, field: PriceField): number {
  if (!p) return 0;
  let t = Number(p.price?.[field] ?? 0);
  for (const o of p.options ?? []) {
    for (const s of o.subOptions ?? []) t += Number(s.price?.[field] ?? 0) * (sel[o.id]?.[s.id] ?? 0);
  }
  return t;
}

/** Precio de una unidad tal como quedó guardado en la orden. */
export function storedUnitPrice(p: ProductBean, field: PriceField): number {
  const pick = (price: any) => field === 'commerce'
    ? Number(price?.commerce > 0 ? price.commerce : price?.value ?? 0)
    : Number(price?.value ?? 0);
  let t = pick(p.price);
  for (const o of p.options ?? []) {
    for (const s of o.subOptions ?? []) t += pick(s.price) * (o.control === SS ? Number(s.quantity ?? 0) : 1);
  }
  return t;
}

/** ¿La línea cambió de opciones respecto a lo guardado? */
export const optionsChanged = (l: EditLine) => l.orig > 0 && selKey(l.sel) !== l.origSelKey;

/**
 * Precio de una unidad de la línea. Igual que el backend: si la línea ya estaba y no cambió de opciones, conserva el
 * precio con que se pidió; si es nueva o cambió de opciones, va con el precio de hoy del catálogo.
 */
export function lineUnitPrice(l: EditLine, catalog: Map<number, EditCatalogProduct>, field: PriceField): number {
  if (l.stored && !optionsChanged(l)) return storedUnitPrice(l.stored, field);
  return catalogUnitPrice(catalog.get(l.productId), l.sel, field);
}

export function linesTotal(lines: EditLine[], catalog: Map<number, EditCatalogProduct>, field: PriceField, which: 'qty' | 'orig' = 'qty'): number {
  let t = 0;
  for (const l of lines) {
    const q = l[which];
    if (q <= 0) continue;
    if (which === 'orig') t += (l.stored ? storedUnitPrice(l.stored, field) : 0) * q;
    else t += lineUnitPrice(l, catalog, field) * q;
  }
  return Math.round(t * 100) / 100;
}

/* ---------------- estado de la edición ---------------- */

/** Errores de opciones de la línea (solo si se van a guardar y cambiaron; las que no cambian el backend no las revalida). */
export function lineErrors(l: EditLine, catalog: Map<number, EditCatalogProduct>): string[] {
  if (l.qty <= 0 || (l.orig > 0 && !optionsChanged(l))) return [];
  return productErrors(catalog.get(l.productId), l.sel);
}

export function hasChanges(lines: EditLine[]): boolean {
  return lines.some(l => l.qty !== l.orig || optionsChanged(l));
}

/** Suma una unidad a la línea igual (producto + opciones) o crea una nueva. Devuelve la lista nueva. */
export function addLine(lines: EditLine[], p: EditCatalogProduct, sel: Sel, nextKey: number): EditLine[] {
  const k = selKey(sel);
  const same = lines.find(l => l.productId === p.id && l.qty > 0 && selKey(l.sel) === k);
  if (same) return lines.map(l => l === same ? { ...l, qty: l.qty + 1 } : l);
  return [...lines, { key: nextKey, productId: p.id, name: p.name, review: p.review, picture: p.picture, qty: 1, orig: 0,
    sel: clone(sel), origSelKey: k }];
}

/** Cambia la cantidad. Una línea nueva que llega a 0 desaparece; una que ya estaba queda marcada como quitada. */
export function setQty(lines: EditLine[], key: number, qty: number): EditLine[] {
  return lines
    .map(l => l.key === key ? { ...l, qty: Math.max(0, qty) } : l)
    .filter(l => l.qty > 0 || l.orig > 0);
}

/** Vuelve la línea a como estaba guardada. */
export function undoLine(lines: EditLine[], key: number): EditLine[] {
  return lines.map(l => l.key === key && l.orig > 0 ? { ...l, qty: l.orig, sel: JSON.parse(l.origSelKey) } : l);
}

/** Lista final de productos para el backend (las líneas quitadas no van). */
export function toRequestLines(lines: EditLine[]): EditOrderProductLineRequest[] {
  return lines.filter(l => l.qty > 0).map(l => ({
    id: l.productId,
    quantity: l.qty,
    options: Object.keys(l.sel).map(Number)
      .map(o => ({ id: o, subOption: Object.entries(l.sel[o] ?? {}).filter(([, n]) => n > 0).map(([s, n]) => ({ id: Number(s), quantity: n })) }))
      .filter(o => o.subOption.length > 0),
  }));
}

/** Resumen corto de la selección: "Pierna · Mayonesa, Ají · Papas extra x1". */
export function selLabel(p: EditCatalogProduct | undefined, sel: Sel): string {
  return (p?.options ?? []).map(o => {
    const m = sel[o.id] ?? {};
    return o.subOptions.filter(s => m[s.id] > 0).map(s => o.control === SS ? `${s.name} x${m[s.id]}` : s.name).join(', ');
  }).filter(Boolean).join(' · ');
}

/* ---------------- cuándo se puede editar ---------------- */

const EDITABLE_STATUS = ['open', 'preparingOrder', 'orderReady'];
const DRIVER_PICKED_UP = ['reciveOrderDeliveryMan', 'toHome', 'nearHome', 'inHome'];
const PAID_IN_ADVANCE = ['CARD', 'PAYMENT-BUTTON', 'E-WALLET', 'BANK'];

/**
 * Motivo por el que el comercio no puede editar los productos, o null. Es la misma regla del backend
 * (edit.order.products.rules.ts → notEditableReason); el backend la vuelve a revisar al abrir y al guardar.
 */
export function editBlockedReason(order: OrderBean): string | null {
  if (!order) return 'Orden no disponible.';
  if (order.type && order.type !== 'traditional') {
    return 'Solo se pueden editar los productos de pedidos de la carta.';
  }
  if (!EDITABLE_STATUS.includes(order.status ?? '')) return 'La orden ya no se puede editar en este estado.';
  if (DRIVER_PICKED_UP.includes(order.deliveryMan?.status ?? '')) return 'El driver ya recogió el pedido. Pide el cambio al callCenter.';
  if (PAID_IN_ADVANCE.includes(order.payment?.method?.type ?? '')) return 'El cliente ya pagó esta orden. No se pueden cambiar los productos.';
  return null;
}
