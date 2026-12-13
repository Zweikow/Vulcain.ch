import {
  byProduct,
  formatPermille,
  orderCostCents,
  orderRevenueCents,
  permille,
  summarize,
  FINANCE_TIMEZONE,
  type FinanceOrder,
} from '@/lib/finances'

/**
 * Exports CSV de l'onglet Finances, pensés pour Excel en Suisse : séparateur
 * « ; », montants « 1234.50 » sans séparateur de milliers, UTF-8 avec BOM
 * pour que les accents s'affichent. Fonctions pures, testées.
 */

export type CsvOrder = FinanceOrder & {
  numero: string
  invoiceNumber: string | null
  clientName: string
  clientCompany: string | null
  clientType: 'PRIVE' | 'PRO'
  promoDiscountCents: number
  paidAt: Date | null
}

export const CSV_VIEWS = ['commandes', 'produits'] as const
export type CsvView = (typeof CSV_VIEWS)[number]

const BOM = '﻿'

const DATE = new Intl.DateTimeFormat('fr-CH', {
  timeZone: FINANCE_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/** 123450 → « 1234.50 », -500 → « -5.00 ». */
export function csvAmount(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Échappe une cellule : guillemets si elle contient ; " ou un retour à la ligne. */
export function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value)
  // Une cellule qui commence par = + - @ serait lue comme une formule par Excel
  // Seuls un nombre entier et le tiret seul (« - ») échappent à la protection :
  // un nom de client comme « -1+... » serait sinon pris pour une formule.
  const isPlainValue = /^-?\d+(\.\d+)?$/.test(s) || s === '-'
  const safe = !isPlainValue && /^[=+\-@\t\r＝＋－＠]/.test(s) ? `'${s}` : s
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

function toCsv(rows: (string | number | null)[][]): string {
  return BOM + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n'
}

/** Une ligne par commande expédiée, et une ligne de total. */
export function ordersCsv(orders: CsvOrder[]): string {
  const rows: (string | number | null)[][] = [
    [
      'Date expédition',
      'Commande',
      'Facture',
      'Client',
      'Type',
      'CA hors port (CHF)',
      'dont code promo (CHF)',
      'Port facturé (CHF)',
      'Total encaissé (CHF)',
      "Coût d'achat (CHF)",
      'Marge brute (CHF)',
      'Marge (%)',
      'Payée le',
      "Prix d'achat manquant",
    ],
  ]
  for (const o of orders) {
    const revenue = orderRevenueCents(o)
    const cost = orderCostCents(o)
    const missing = o.items.some((i) => i.purchasePriceCents === 0 && i.unitPriceCents > 0)
    rows.push([
      DATE.format(o.shippedAt),
      o.numero,
      o.invoiceNumber,
      o.clientCompany ? `${o.clientCompany} (${o.clientName})` : o.clientName,
      o.clientType === 'PRO' ? 'Pro' : 'Privé',
      csvAmount(revenue),
      o.promoDiscountCents > 0 ? csvAmount(-o.promoDiscountCents) : '',
      csvAmount(o.shippingCents),
      csvAmount(o.totalCents),
      csvAmount(cost),
      csvAmount(revenue - cost),
      formatPermille(permille(revenue - cost, revenue)).replace(' %', ''),
      o.paidAt ? DATE.format(o.paidAt) : '',
      missing ? 'oui' : '',
    ])
  }
  const s = summarize(orders)
  rows.push([
    'Total',
    `${s.orderCount} commande${s.orderCount > 1 ? 's' : ''}`,
    '',
    '',
    '',
    csvAmount(s.revenueCents),
    '',
    csvAmount(s.shippingCents),
    csvAmount(s.revenueCents + s.shippingCents),
    csvAmount(s.costCents),
    csvAmount(s.grossMarginCents),
    formatPermille(s.marginPermille).replace(' %', ''),
    '',
    s.missingCostLines > 0 ? `${s.missingCostLines} ligne(s)` : '',
  ])
  return toCsv(rows)
}

/** Une ligne par produit, les codes promo à part, et une ligne de total. */
export function productsCsv(orders: CsvOrder[]): string {
  const { rows: products, promoCents } = byProduct(orders)
  const rows: (string | number | null)[][] = [
    [
      'Produit',
      'Quantité',
      'CA (CHF)',
      "Coût d'achat (CHF)",
      'Marge brute (CHF)',
      'Marge (%)',
      "Prix d'achat manquant",
    ],
  ]
  for (const p of products) {
    rows.push([
      p.productName,
      p.quantity,
      csvAmount(p.revenueCents),
      csvAmount(p.costCents),
      csvAmount(p.grossMarginCents),
      formatPermille(p.marginPermille).replace(' %', ''),
      p.missingCost ? 'oui' : '',
    ])
  }
  if (promoCents > 0) {
    rows.push(['Codes promo', '', csvAmount(-promoCents), '', csvAmount(-promoCents), '', ''])
  }
  const s = summarize(orders)
  rows.push([
    'Total',
    products.reduce((n, p) => n + p.quantity, 0),
    csvAmount(s.revenueCents),
    csvAmount(s.costCents),
    csvAmount(s.grossMarginCents),
    formatPermille(s.marginPermille).replace(' %', ''),
    '',
  ])
  return toCsv(rows)
}
