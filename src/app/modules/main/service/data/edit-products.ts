/**
 * Edición de productos de una orden (planificacion/edicion-productos-orden/caso_de_uso.md).
 * Tipos del backend de órdenes: GET /order/:uuid/products/catalog/agent-store y PUT /order/:uuid/products/agent-store.
 */

export interface EditCatalogSubOption {
  id: number
  name: string
  /** value = precio en Piwi (el que paga el cliente); commerce = precio de carta del comercio. */
  price: { value: number, commerce: number }
}

export interface EditCatalogOption {
  id: number
  name: string
  /** SU = selección única · SM = selección múltiple · SS = sumable */
  control: string
  isRequired: boolean
  /** 0 = sin límite (igual que la app del cliente). */
  minOption: number
  maxOption: number
  minQuantity: number
  maxQuantity: number
  subOptions: EditCatalogSubOption[]
}

export interface EditCatalogProduct {
  id: number
  name: string
  review: string
  picture: string
  menu: string[]
  price: { value: number, oldValue?: number, commerce: number }
  /** false = agotado o fuera de horario ahora: se muestra, pero no se puede agregar. */
  available: boolean
  options: EditCatalogOption[]
}

export interface EditCatalogResponse {
  /** null = se puede editar; si no, el motivo para mostrar. */
  notEditableReason: string | null
  productsVersion: number
  currency: string
  categories: string[]
  products: EditCatalogProduct[]
}

export interface EditOrderProductLineRequest {
  id: number
  quantity: number
  options?: { id: number, subOption: { id: number, quantity?: number }[] }[]
}

export interface EditOrderProductsRequest {
  /** productsVersion de la orden cuando se abrió la edición: si cambió, el backend rechaza. */
  version: number
  reason?: string
  products: EditOrderProductLineRequest[]
  /** true = solo calcula los montos, no guarda. */
  preview?: boolean
}

export interface EditOrderProductsAmounts {
  productPrice: number
  productPriceDiscount: number
  productPriceWithDiscount: number
  total: number
  totalPayUser: number
  priceToStore: number
  productCommission: number
  driverBonus: number
}

export interface EditOrderProductsPreview extends EditOrderProductsAmounts {
  before: Pick<EditOrderProductsAmounts, 'productPrice' | 'totalPayUser' | 'priceToStore' | 'productCommission' | 'driverBonus'>
  hasChanges: boolean
}
