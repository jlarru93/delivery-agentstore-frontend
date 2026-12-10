import { ProductResponse } from "../../service/data/response";
import { OrderBean } from "../../data";
import { EditCatalogProduct } from "../../service/data/edit-products";
import {
  addLine, addSub, editBlockedReason, hasChanges, hint, lineErrors, linesFromOrder, linesTotal, optionError, progress,
  selKey, setQty, toggleSub, toRequestLines, undoLine,
} from "./edit-products.rules";

const sub = (id: number, name: string, value = 0, commerce = 0) => ({ id, name, price: { value, commerce } });
const opt = (id: number, name: string, control: string, over: any, subOptions: any[]) =>
  ({ id, name, control, isRequired: false, minOption: 0, maxOption: 0, minQuantity: 0, maxQuantity: 0, ...over, subOptions });

const pollo: EditCatalogProduct = {
  id: 1, name: 'Pollo 1/4', review: '', picture: '', menu: ['Pollos'], available: true, price: { value: 21, commerce: 19 },
  options: [
    opt(11, 'Presa', 'SU', { isRequired: true }, [sub(111, 'Pecho'), sub(112, 'Pierna')]),
    opt(12, 'Cremas', 'SM', { maxOption: 2 }, [sub(121, 'Mayonesa'), sub(122, 'Ají'), sub(123, 'Huancaína', 1, 0.8)]),
    opt(13, 'Extras', 'SS', { maxQuantity: 3 }, [sub(131, 'Papas extra', 3, 2.5)]),
  ],
};
const combo: EditCatalogProduct = {
  id: 2, name: 'Combo', review: '', picture: '', menu: ['Combos'], available: true, price: { value: 72, commerce: 65 },
  options: [opt(23, 'Cremas en sobre', 'SS', { isRequired: true, minQuantity: 2, maxQuantity: 4 }, [sub(231, 'Mayonesa'), sub(232, 'Ají')])],
};
const catalog = new Map([[1, pollo], [2, combo]]);

// Orden guardada con el pollo a 20 (hoy el catálogo dice 21)
const order = () => {
  const o = new OrderBean();
  o.uuid = 'u'; o.type = 'traditional'; o.status = 'preparingOrder'; o.productsVersion = 3;
  o.payment = { method: { type: 'CASH' } } as any;
  o.products = [ProductResponse.toBean({ id: 1, name: 'Pollo 1/4', quantity: 2, price: { value: 20, commerce: 18, currency: 'S/' }, options: [
    { id: 11, name: 'Presa', control: 'SU', subOption: [{ id: 112, name: 'Pierna', quantity: 1, price: { value: 0, currency: 'S/' } }] },
    { id: 13, name: 'Extras', control: 'SS', subOption: [{ id: 131, name: 'Papas extra', quantity: 1, price: { value: 3, commerce: 2.5, currency: 'S/' } }] },
  ] } as any)];
  return o;
};

describe('edit-products.rules', () => {
  it('textos de ayuda: 0 es sin límite', () => {
    expect(hint(pollo.options[0])).toBe('Elegir 1 opción');
    expect(hint(pollo.options[1])).toBe('Elegir máximo 2 opciones');
    expect(hint(combo.options[0])).toBe('Elegir entre 2 y 4 unidades');
    expect(hint(opt(9, 'X', 'SS', {}, []))).toBe('Opcional');
    expect(progress(pollo.options[2], { 13: { 131: 2 } })).toBe('2/3');
  });

  it('errores: obligatoria sin elegir, mínimo de unidades; opcional sin tocar está bien', () => {
    expect(optionError(pollo.options[0], {})).toBe('Falta elegir presa');
    expect(optionError(combo.options[0], { 23: { 231: 1 } })).toBe('Cremas en sobre: falta 1 unidad');
    expect(optionError(pollo.options[1], {})).toBeNull();
  });

  it('SU reemplaza, SM respeta el máximo, SS suma hasta el máximo', () => {
    let s = toggleSub(pollo, {}, 11, 111);
    s = toggleSub(pollo, s, 11, 112);
    expect(s[11]).toEqual({ 112: 1 });
    s = toggleSub(pollo, s, 12, 121);
    s = toggleSub(pollo, s, 12, 122);
    s = toggleSub(pollo, s, 12, 123);   // ya hay 2: no entra
    expect(Object.keys(s[12]).length).toBe(2);
    for (let i = 0; i < 5; i++) s = addSub(pollo, s, 13, 131, 1);
    expect(s[13][131]).toBe(3);
    s = addSub(pollo, s, 13, 131, -3);
    expect(s[13][131]).toBeUndefined();
  });

  it('la línea que no cambia de opciones conserva su precio; si cambia, va con el catálogo de hoy', () => {
    const lines = linesFromOrder(order(), catalog);
    expect(linesTotal(lines, catalog, 'value')).toBe(46);
    expect(linesTotal(lines, catalog, 'commerce')).toBe(41);
    const more = setQty(lines, lines[0].key, 3);
    expect(linesTotal(more, catalog, 'value')).toBe(69);
    const changed = more.map(l => ({ ...l, sel: toggleSub(pollo, l.sel, 11, 111) }));
    expect(linesTotal(changed, catalog, 'value')).toBe(72);   // (21 + 3) x 3
    expect(linesTotal(changed, catalog, 'value', 'orig')).toBe(46);
    expect(hasChanges(changed)).toBe(true);
    expect(hasChanges(undoLine(changed, lines[0].key))).toBe(false);
  });

  it('agregar del catálogo suma a la línea igual o crea una nueva; quitar una nueva la borra', () => {
    let lines = linesFromOrder(order(), catalog);
    lines = addLine(lines, combo, { 23: { 231: 2 } }, 10);
    lines = addLine(lines, combo, { 23: { 231: 2 } }, 11);
    expect(lines.length).toBe(2);
    expect(lines[1].qty).toBe(2);
    expect(lineErrors(lines[1], catalog)).toEqual([]);
    lines = setQty(lines, 10, 0);
    expect(lines.length).toBe(1);
    lines = setQty(lines, lines[0].key, 0);   // la de la orden queda como quitada
    expect(lines.length).toBe(1);
    expect(toRequestLines(lines)).toEqual([]);
  });

  it('petición: lista final con cantidades de SS', () => {
    const lines = linesFromOrder(order(), catalog);
    expect(toRequestLines(lines)).toEqual([{ id: 1, quantity: 2, options: [
      { id: 11, subOption: [{ id: 112, quantity: 1 }] }, { id: 13, subOption: [{ id: 131, quantity: 1 }] }] }]);
    expect(selKey({ 13: { 131: 0 }, 11: { 112: 1 } })).toBe('{"11":{"112":1}}');
  });

  it('cuándo no se puede editar', () => {
    const o = order();
    expect(editBlockedReason(o)).toBeNull();
    o.payment.method.type = 'E-WALLET';
    expect(editBlockedReason(o)).toContain('ya pagó');
    const p = order();
    p.deliveryMan = { status: 'toHome' } as any;
    expect(editBlockedReason(p)).toContain('callCenter');
    const q = order();
    q.type = 'SendAndReciveStore';
    expect(editBlockedReason(q)).toContain('carta');
  });
});
