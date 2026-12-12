import {
  byProduct,
  orderCostCents,
  orderRevenueCents,
  permille,
  summarize,
  zurichYearMonth,
  FINANCE_TIMEZONE,
} from '@/lib/finances'
import type { CsvOrder } from '@/lib/finances-csv'
import { buildXlsx, type XlsxCell, type XlsxSheet } from '@/lib/xlsx'

/**
 * Classeur Excel annuel de l'onglet Finances :
 * - « Résumé » : une ligne par mois, de janvier à décembre, et le total ;
 * - « Produits » : le bilan de l'année par produit ;
 * - « Quantités par mois » : bouteilles vendues par produit et par mois ;
 * - une feuille par mois (Janvier à Décembre) : le détail des commandes.
 * Les montants sont écrits en CHF (nombre), les calculs restent en centimes.
 */

export const MONTH_NAMES = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
]

const chf = (cents: number): XlsxCell => ({ value: cents / 100, style: 'chf' })
const chfBold = (cents: number): XlsxCell => ({ value: cents / 100, style: 'chfBold' })
const pct = (part: number, whole: number, bold = false): XlsxCell => {
  const p = permille(part, whole)
  return p === null ? null : { value: p / 1000, style: bold ? 'percentBold' : 'percent' }
}
const h = (value: string): XlsxCell => ({ value, style: 'header' })
const b = (value: string): XlsxCell => ({ value, style: 'bold' })

/** Jour civil suisse, ramené à minuit UTC pour la date Excel. */
function zurichDay(date: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FINANCE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return new Date(Date.UTC(get('year'), get('month') - 1, get('day')))
}

function missingCost(order: CsvOrder) {
  return order.items.some((i) => i.purchasePriceCents === 0 && i.unitPriceCents > 0)
}

function summarySheet(year: number, byMonthOrders: CsvOrder[][]): XlsxSheet {
  const rows: XlsxCell[][] = [
    [
      h('Mois'),
      h('Commandes'),
      h('CA hors port'),
      h('Port facturé'),
      h('Total encaissé'),
      h("Coût d'achat"),
      h('Marge brute'),
      h('Marge'),
      h("Lignes sans prix d'achat"),
    ],
  ]
  byMonthOrders.forEach((orders, m) => {
    const s = summarize(orders)
    rows.push([
      `${MONTH_NAMES[m]} ${year}`,
      s.orderCount,
      chf(s.revenueCents),
      chf(s.shippingCents),
      chf(s.revenueCents + s.shippingCents),
      chf(s.costCents),
      chf(s.grossMarginCents),
      pct(s.grossMarginCents, s.revenueCents),
      s.missingCostLines || null,
    ])
  })
  const t = summarize(byMonthOrders.flat())
  rows.push([
    b(`Total ${year}`),
    { value: t.orderCount, style: 'bold' },
    chfBold(t.revenueCents),
    chfBold(t.shippingCents),
    chfBold(t.revenueCents + t.shippingCents),
    chfBold(t.costCents),
    chfBold(t.grossMarginCents),
    pct(t.grossMarginCents, t.revenueCents, true),
    t.missingCostLines ? { value: t.missingCostLines, style: 'bold' } : null,
  ])
  rows.push([])
  rows.push([
    "Commandes expédiées, à leur date d'expédition. CA hors port : remises pro et codes promo déduits. Le port facturé n'est pas de la marge.",
  ])
  return { name: 'Résumé', widths: [18, 12, 15, 14, 15, 15, 15, 10, 22], rows }
}

function productsSheet(year: number, orders: CsvOrder[]): XlsxSheet {
  const { rows: products, promoCents } = byProduct(orders)
  const rows: XlsxCell[][] = [
    [
      h('Produit'),
      h('Quantité'),
      h('CA'),
      h("Coût d'achat"),
      h('Marge brute'),
      h('Marge'),
      h("Prix d'achat manquant"),
    ],
  ]
  for (const p of products) {
    rows.push([
      p.productName,
      p.quantity,
      chf(p.revenueCents),
      chf(p.costCents),
      chf(p.grossMarginCents),
      pct(p.grossMarginCents, p.revenueCents),
      p.missingCost ? 'oui' : null,
    ])
  }
  if (promoCents > 0) {
    rows.push(['Codes promo', null, chf(-promoCents), null, chf(-promoCents), null, null])
  }
  const t = summarize(orders)
  rows.push([
    b(`Total ${year}`),
    { value: products.reduce((n, p) => n + p.quantity, 0), style: 'bold' },
    chfBold(t.revenueCents),
    chfBold(t.costCents),
    chfBold(t.grossMarginCents),
    pct(t.grossMarginCents, t.revenueCents, true),
    null,
  ])
  return { name: 'Produits', widths: [34, 10, 14, 14, 14, 10, 20], rows }
}

function quantitiesSheet(year: number, byMonthOrders: CsvOrder[][]): XlsxSheet {
  const names = new Map<string, string>()
  const qty = new Map<string, number[]>()
  byMonthOrders.forEach((orders, m) => {
    for (const o of orders) {
      for (const i of o.items) {
        names.set(i.productId, i.productName)
        const row = qty.get(i.productId) ?? Array(12).fill(0)
        row[m] += i.quantity
        qty.set(i.productId, row)
      }
    }
  })
  const rows: XlsxCell[][] = [[h('Produit'), ...MONTH_NAMES.map(h), h(`Total ${year}`)]]
  const sorted = [...qty.entries()].sort(
    (a, b) => b[1].reduce((n, x) => n + x, 0) - a[1].reduce((n, x) => n + x, 0)
  )
  for (const [id, months] of sorted) {
    rows.push([
      names.get(id) ?? '',
      ...months.map((q) => q || null),
      { value: months.reduce((n, x) => n + x, 0), style: 'bold' },
    ])
  }
  return { name: 'Quantités par mois', widths: [34, ...Array(12).fill(10), 12], rows }
}

function monthSheet(m: number, year: number, orders: CsvOrder[]): XlsxSheet {
  const rows: XlsxCell[][] = [
    [
      h('Date expédition'),
      h('Commande'),
      h('Facture'),
      h('Client'),
      h('Type'),
      h('Articles'),
      h('CA hors port'),
      h('dont code promo'),
      h('Port facturé'),
      h('Total encaissé'),
      h("Coût d'achat"),
      h('Marge brute'),
      h('Marge'),
      h('Payée le'),
      h("Prix d'achat manquant"),
    ],
  ]
  for (const o of orders) {
    const revenue = orderRevenueCents(o)
    const cost = orderCostCents(o)
    rows.push([
      { value: zurichDay(o.shippedAt), style: 'date' },
      o.numero,
      o.invoiceNumber,
      o.clientCompany ? `${o.clientCompany} (${o.clientName})` : o.clientName,
      o.clientType === 'PRO' ? 'Pro' : 'Privé',
      o.items.map((i) => `${i.quantity} x ${i.productName}`).join(', '),
      chf(revenue),
      o.promoDiscountCents > 0 ? chf(-o.promoDiscountCents) : null,
      chf(o.shippingCents),
      chf(o.totalCents),
      chf(cost),
      chf(revenue - cost),
      pct(revenue - cost, revenue),
      o.paidAt ? { value: zurichDay(o.paidAt), style: 'date' } : null,
      missingCost(o) ? 'oui' : null,
    ])
  }
  if (orders.length === 0) {
    rows.push([`Aucune commande expédiée en ${MONTH_NAMES[m].toLowerCase()} ${year}.`])
  } else {
    const s = summarize(orders)
    rows.push([
      b('Total'),
      b(`${s.orderCount} commande${s.orderCount > 1 ? 's' : ''}`),
      null,
      null,
      null,
      null,
      chfBold(s.revenueCents),
      null,
      chfBold(s.shippingCents),
      chfBold(s.revenueCents + s.shippingCents),
      chfBold(s.costCents),
      chfBold(s.grossMarginCents),
      pct(s.grossMarginCents, s.revenueCents, true),
      null,
      null,
    ])
  }
  return {
    name: MONTH_NAMES[m],
    widths: [14, 16, 16, 28, 8, 48, 14, 14, 12, 14, 14, 14, 9, 12, 20],
    rows,
  }
}

/** Classeur de l'année : commandes expédiées de l'année, toutes dates confondues. */
export function financesWorkbook(year: number, orders: CsvOrder[]): Uint8Array {
  const byMonthOrders: CsvOrder[][] = Array.from({ length: 12 }, () => [])
  for (const o of [...orders].sort((a, b) => a.shippedAt.getTime() - b.shippedAt.getTime())) {
    const ym = zurichYearMonth(o.shippedAt)
    if (ym.year === year) byMonthOrders[ym.month].push(o)
  }
  const yearOrders = byMonthOrders.flat()
  return buildXlsx([
    summarySheet(year, byMonthOrders),
    productsSheet(year, yearOrders),
    quantitiesSheet(year, byMonthOrders),
    ...byMonthOrders.map((o, m) => monthSheet(m, year, o)),
  ])
}
