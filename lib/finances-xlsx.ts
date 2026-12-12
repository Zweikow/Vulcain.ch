import {
  byProduct,
  orderCostCents,
  orderRevenueCents,
  zurichYearMonth,
  FINANCE_TIMEZONE,
} from '@/lib/finances'
import type { CsvOrder } from '@/lib/finances-csv'
import {
  buildXlsx,
  cellRef,
  sheetRef,
  type XlsxCell,
  type XlsxSheet,
  type XlsxStyle,
  type XlsxTableColumn,
} from '@/lib/xlsx'

/**
 * Classeur Excel annuel de l'onglet Finances, prêt à l'usage :
 * - « Résumé » : un tableau par mois relié aux feuilles mensuelles par des
 *   formules, avec total et graphique CA / marge ;
 * - « Produits » : le bilan de l'année par produit, avec graphique ;
 * - « Quantités » : bouteilles vendues par produit et par mois ;
 * - une feuille par mois : le détail des commandes dans un tableau Excel.
 *
 * Chaque feuille porte un vrai tableau Excel (filtres, ligne de total,
 * colonnes calculées) : modifier un montant met à jour marges, totaux et
 * résumé. Les valeurs calculées ici servent de cache pour les aperçus qui ne
 * recalculent pas ; Excel recalcule tout à l'ouverture.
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

/** Noms de tableaux Excel : ASCII, sans espace. */
const TABLE_NAMES = [
  'T_Janvier',
  'T_Fevrier',
  'T_Mars',
  'T_Avril',
  'T_Mai',
  'T_Juin',
  'T_Juillet',
  'T_Aout',
  'T_Septembre',
  'T_Octobre',
  'T_Novembre',
  'T_Decembre',
]

const GREEN = '7BC47F'
const NAVY = '153243'
const HEADER_ROW = 3 // ligne 4 dans Excel : titre, sous-titre, ligne vide, en-tête

const chf = (cents: number, bold = false): XlsxCell => ({
  v: cents / 100,
  s: bold ? 'chfBold' : 'chf',
})
const ratio = (part: number, whole: number): number | string =>
  whole === 0 ? '' : Math.round((part / whole) * 10000) / 10000
const f = (formula: string, v: number | string | null, s: XlsxStyle): XlsxCell => ({
  f: formula,
  v,
  s,
})
const header = (names: string[]): XlsxCell[] => names.map((v) => ({ v, s: 'header' }))
/** Référence de la ligne courante d'un tableau : T[[#This Row],[Col]]. */
const row = (table: string, col: string) => `${table}[[#This Row],[${col}]]`
const sub = (fn: 109 | 103, table: string, col: string) => `SUBTOTAL(${fn},${table}[${col}])`
const marginPct = (table: string, margin: string, revenue: string, fn: 'row' | 'sub') => {
  const m = fn === 'row' ? row(table, margin) : sub(109, table, margin)
  const r = fn === 'row' ? row(table, revenue) : sub(109, table, revenue)
  return `IF(${r}=0,"",${m}/${r})`
}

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

type MonthTotals = {
  orders: number
  revenue: number
  shipping: number
  cost: number
  missing: number
}

function monthTotals(orders: CsvOrder[]): MonthTotals {
  return orders.reduce<MonthTotals>(
    (t, o) => ({
      orders: t.orders + 1,
      revenue: t.revenue + orderRevenueCents(o),
      shipping: t.shipping + o.shippingCents,
      cost: t.cost + orderCostCents(o),
      missing: t.missing + (missingCost(o) ? 1 : 0),
    }),
    { orders: 0, revenue: 0, shipping: 0, cost: 0, missing: 0 }
  )
}

const MONTH_COLUMNS = [
  'Date',
  'Commande',
  'Facture',
  'Client',
  'Type',
  'Articles',
  'CA hors port',
  'dont code promo',
  'Port facturé',
  'Total encaissé',
  'Coût achat',
  'Marge brute',
  'Marge %',
  'Payée le',
  'Prix achat manquant',
] as const

function monthSheet(m: number, year: number, orders: CsvOrder[]): XlsxSheet {
  const T = TABLE_NAMES[m]
  const t = monthTotals(orders)
  const subtitle = orders.length
    ? `${t.orders} commande${t.orders > 1 ? 's' : ''} expédiée${t.orders > 1 ? 's' : ''}, à la date d'expédition. Les colonnes Total encaissé, Marge brute et Marge % se recalculent.`
    : `Aucune commande expédiée en ${MONTH_NAMES[m].toLowerCase()} ${year}. Vous pouvez saisir une vente hors site dans le tableau, le résumé la reprendra.`
  const rows: XlsxCell[][] = [
    [{ v: `${MONTH_NAMES[m]} ${year}`, s: 'title' }],
    [{ v: subtitle, s: 'note' }],
    [],
    header([...MONTH_COLUMNS]),
  ]
  for (const o of orders) {
    const revenue = orderRevenueCents(o)
    const cost = orderCostCents(o)
    rows.push([
      { v: zurichDay(o.shippedAt), s: 'date' },
      o.numero,
      o.invoiceNumber,
      o.clientCompany ? `${o.clientCompany} (${o.clientName})` : o.clientName,
      o.clientType === 'PRO' ? 'Pro' : 'Privé',
      o.items.map((i) => `${i.quantity} x ${i.productName}`).join(', '),
      chf(revenue),
      o.promoDiscountCents > 0 ? chf(-o.promoDiscountCents) : null,
      chf(o.shippingCents),
      f(
        `${row(T, 'CA hors port')}+${row(T, 'Port facturé')}`,
        (revenue + o.shippingCents) / 100,
        'chf'
      ),
      chf(cost),
      f(`${row(T, 'CA hors port')}-${row(T, 'Coût achat')}`, (revenue - cost) / 100, 'chf'),
      f(
        marginPct(T, 'Marge brute', 'CA hors port', 'row'),
        ratio(revenue - cost, revenue),
        'percent'
      ),
      o.paidAt ? { v: zurichDay(o.paidAt), s: 'date' } : null,
      missingCost(o) ? 'oui' : null,
    ])
  }
  // Un tableau Excel a au moins une ligne de données : ligne vide prête à saisir
  if (orders.length === 0) rows.push([])

  const promo = orders.reduce((n, o) => n + o.promoDiscountCents, 0)
  const totalsRow = HEADER_ROW + Math.max(orders.length, 1) + 1
  rows[totalsRow] = [
    { v: 'Total', s: 'bold' },
    f(sub(103, T, 'Commande'), t.orders, 'integerBold'),
    null,
    null,
    null,
    null,
    f(sub(109, T, 'CA hors port'), t.revenue / 100, 'chfBold'),
    f(sub(109, T, 'dont code promo'), -promo / 100, 'chfBold'),
    f(sub(109, T, 'Port facturé'), t.shipping / 100, 'chfBold'),
    f(sub(109, T, 'Total encaissé'), (t.revenue + t.shipping) / 100, 'chfBold'),
    f(sub(109, T, 'Coût achat'), t.cost / 100, 'chfBold'),
    f(sub(109, T, 'Marge brute'), (t.revenue - t.cost) / 100, 'chfBold'),
    f(
      marginPct(T, 'Marge brute', 'CA hors port', 'sub'),
      ratio(t.revenue - t.cost, t.revenue),
      'percentBold'
    ),
    null,
    f(`COUNTIF(${T}[Prix achat manquant],"oui")`, t.missing, 'integerBold'),
  ]

  const sums = new Set([
    'CA hors port',
    'dont code promo',
    'Port facturé',
    'Total encaissé',
    'Coût achat',
    'Marge brute',
  ])
  const columns: XlsxTableColumn[] = MONTH_COLUMNS.map((name) => {
    const col: XlsxTableColumn = { name }
    if (name === 'Date') col.totalLabel = 'Total'
    if (name === 'Commande') col.total = { formula: sub(103, T, 'Commande'), cached: t.orders }
    if (sums.has(name)) col.total = 'sum'
    if (name === 'Total encaissé')
      col.calculated = `${row(T, 'CA hors port')}+${row(T, 'Port facturé')}`
    if (name === 'Marge brute') col.calculated = `${row(T, 'CA hors port')}-${row(T, 'Coût achat')}`
    if (name === 'Marge %') {
      col.calculated = marginPct(T, 'Marge brute', 'CA hors port', 'row')
      col.total = { formula: marginPct(T, 'Marge brute', 'CA hors port', 'sub'), cached: null }
    }
    if (name === 'Prix achat manquant') {
      col.total = { formula: `COUNTIF(${T}[Prix achat manquant],"oui")`, cached: t.missing }
    }
    return col
  })

  return {
    name: MONTH_NAMES[m],
    widths: [12, 20, 15, 32, 8, 50, 15, 16, 14, 15, 14, 14, 10, 13, 20],
    freezeRows: HEADER_ROW + 1,
    rows,
    tables: [
      {
        name: T,
        row: HEADER_ROW,
        col: 0,
        columns,
        dataRows: Math.max(orders.length, 1),
        totalsRow: true,
      },
    ],
  }
}

const SUMMARY_COLUMNS = [
  'Mois',
  'Commandes',
  'CA hors port',
  'Port facturé',
  'Total encaissé',
  'Coût achat',
  'Marge brute',
  'Marge %',
  'Prix achat manquant',
] as const

function summarySheet(year: number, totals: MonthTotals[]): XlsxSheet {
  const T = 'T_Resume'
  const sheet = 'Résumé'
  const rows: XlsxCell[][] = [
    [{ v: `Finances ${year}`, s: 'title' }],
    [
      {
        v: "Commandes expédiées, comptées à leur date d'expédition. CA hors port : remises pro et codes promo déduits. Le port facturé n'entre pas dans la marge. Chaque ligne reprend le tableau de la feuille du mois.",
        s: 'note',
      },
    ],
    [],
    header([...SUMMARY_COLUMNS]),
  ]
  totals.forEach((t, m) => {
    const M = TABLE_NAMES[m]
    rows.push([
      MONTH_NAMES[m],
      f(`COUNTA(${M}[Commande])`, t.orders, 'integer'),
      f(`SUM(${M}[CA hors port])`, t.revenue / 100, 'chf'),
      f(`SUM(${M}[Port facturé])`, t.shipping / 100, 'chf'),
      f(
        `${row(T, 'CA hors port')}+${row(T, 'Port facturé')}`,
        (t.revenue + t.shipping) / 100,
        'chf'
      ),
      f(`SUM(${M}[Coût achat])`, t.cost / 100, 'chf'),
      f(`${row(T, 'CA hors port')}-${row(T, 'Coût achat')}`, (t.revenue - t.cost) / 100, 'chf'),
      f(
        marginPct(T, 'Marge brute', 'CA hors port', 'row'),
        ratio(t.revenue - t.cost, t.revenue),
        'percent'
      ),
      f(`COUNTIF(${M}[Prix achat manquant],"oui")`, t.missing, 'integer'),
    ])
  })
  const y = totals.reduce(
    (a, t) => ({
      orders: a.orders + t.orders,
      revenue: a.revenue + t.revenue,
      shipping: a.shipping + t.shipping,
      cost: a.cost + t.cost,
      missing: a.missing + t.missing,
    }),
    { orders: 0, revenue: 0, shipping: 0, cost: 0, missing: 0 }
  )
  rows.push([
    { v: `Total ${year}`, s: 'bold' },
    f(sub(109, T, 'Commandes'), y.orders, 'integerBold'),
    f(sub(109, T, 'CA hors port'), y.revenue / 100, 'chfBold'),
    f(sub(109, T, 'Port facturé'), y.shipping / 100, 'chfBold'),
    f(sub(109, T, 'Total encaissé'), (y.revenue + y.shipping) / 100, 'chfBold'),
    f(sub(109, T, 'Coût achat'), y.cost / 100, 'chfBold'),
    f(sub(109, T, 'Marge brute'), (y.revenue - y.cost) / 100, 'chfBold'),
    f(
      marginPct(T, 'Marge brute', 'CA hors port', 'sub'),
      ratio(y.revenue - y.cost, y.revenue),
      'percentBold'
    ),
    f(sub(109, T, 'Prix achat manquant'), y.missing, 'integerBold'),
  ])

  const first = HEADER_ROW + 2 // première ligne de données, en numérotation Excel
  const last = first + 11
  const abs = (col: string) => `${sheetRef(sheet)}$${col}$${first}:$${col}$${last}`
  const columns: XlsxTableColumn[] = SUMMARY_COLUMNS.map((name) => {
    const col: XlsxTableColumn = { name }
    if (name === 'Mois') col.totalLabel = `Total ${year}`
    else if (name === 'Marge %') {
      col.calculated = marginPct(T, 'Marge brute', 'CA hors port', 'row')
      col.total = { formula: marginPct(T, 'Marge brute', 'CA hors port', 'sub'), cached: null }
    } else col.total = 'sum'
    if (name === 'Total encaissé')
      col.calculated = `${row(T, 'CA hors port')}+${row(T, 'Port facturé')}`
    if (name === 'Marge brute') col.calculated = `${row(T, 'CA hors port')}-${row(T, 'Coût achat')}`
    return col
  })

  return {
    name: sheet,
    widths: [14, 12, 15, 14, 15, 15, 15, 10, 20],
    freezeRows: HEADER_ROW + 1,
    rows,
    tables: [{ name: T, row: HEADER_ROW, col: 0, columns, dataRows: 12, totalsRow: true }],
    conditionals: [{ type: 'dataBar', range: `G${first}:G${last}`, color: `FF${GREEN}` }],
    charts: [
      {
        title: `CA et marge brute par mois, ${year}`,
        categories: { ref: abs('A'), cache: MONTH_NAMES },
        series: [
          {
            name: 'CA hors port',
            ref: abs('C'),
            cache: totals.map((t) => t.revenue / 100),
            color: NAVY,
          },
          {
            name: 'Marge brute',
            ref: abs('G'),
            cache: totals.map((t) => (t.revenue - t.cost) / 100),
            color: GREEN,
          },
        ],
        from: { col: 0, row: last + 2 },
        to: { col: 9, row: last + 24 },
      },
    ],
  }
}

const PRODUCT_COLUMNS = [
  'Produit',
  'Quantité',
  'CA',
  'Coût achat',
  'Marge brute',
  'Marge %',
  'Part du CA',
  'Prix achat manquant',
] as const

function productsSheet(year: number, orders: CsvOrder[]): XlsxSheet {
  const T = 'T_Produits'
  const { rows: products, promoCents } = byProduct(orders)
  const lines = products.map((p) => ({
    name: p.productName,
    quantity: p.quantity as number | null,
    revenue: p.revenueCents,
    cost: p.costCents,
    missing: p.missingCost,
  }))
  if (promoCents > 0) {
    lines.push({
      name: 'Codes promo',
      quantity: null,
      revenue: -promoCents,
      cost: 0,
      missing: false,
    })
  }
  const totalRevenue = lines.reduce((n, l) => n + l.revenue, 0)
  const totalCost = lines.reduce((n, l) => n + l.cost, 0)
  const totalQty = lines.reduce((n, l) => n + (l.quantity ?? 0), 0)

  const rows: XlsxCell[][] = [
    [{ v: `Produits ${year}`, s: 'title' }],
    [
      {
        v: "Bilan de l'année par produit, trié par chiffre d'affaires. Les codes promo sont déduits sur une ligne à part.",
        s: 'note',
      },
    ],
    [],
    header([...PRODUCT_COLUMNS]),
  ]
  for (const l of lines) {
    rows.push([
      l.name,
      l.quantity === null ? null : { v: l.quantity, s: 'integer' },
      chf(l.revenue),
      chf(l.cost),
      f(`${row(T, 'CA')}-${row(T, 'Coût achat')}`, (l.revenue - l.cost) / 100, 'chf'),
      f(marginPct(T, 'Marge brute', 'CA', 'row'), ratio(l.revenue - l.cost, l.revenue), 'percent'),
      f(
        `IF(SUM(${T}[CA])=0,"",${row(T, 'CA')}/SUM(${T}[CA]))`,
        ratio(l.revenue, totalRevenue),
        'percent'
      ),
      l.missing ? 'oui' : null,
    ])
  }
  if (lines.length === 0) rows.push([])
  rows.push([
    { v: `Total ${year}`, s: 'bold' },
    f(sub(109, T, 'Quantité'), totalQty, 'integerBold'),
    f(sub(109, T, 'CA'), totalRevenue / 100, 'chfBold'),
    f(sub(109, T, 'Coût achat'), totalCost / 100, 'chfBold'),
    f(sub(109, T, 'Marge brute'), (totalRevenue - totalCost) / 100, 'chfBold'),
    f(
      marginPct(T, 'Marge brute', 'CA', 'sub'),
      ratio(totalRevenue - totalCost, totalRevenue),
      'percentBold'
    ),
    null,
    f(
      `COUNTIF(${T}[Prix achat manquant],"oui")`,
      lines.filter((l) => l.missing).length,
      'integerBold'
    ),
  ])

  const columns: XlsxTableColumn[] = PRODUCT_COLUMNS.map((name) => {
    const col: XlsxTableColumn = { name }
    if (name === 'Produit') col.totalLabel = `Total ${year}`
    if (['Quantité', 'CA', 'Coût achat', 'Marge brute'].includes(name)) col.total = 'sum'
    if (name === 'Marge brute') col.calculated = `${row(T, 'CA')}-${row(T, 'Coût achat')}`
    if (name === 'Marge %') {
      col.calculated = marginPct(T, 'Marge brute', 'CA', 'row')
      col.total = { formula: marginPct(T, 'Marge brute', 'CA', 'sub'), cached: null }
    }
    if (name === 'Part du CA')
      col.calculated = `IF(SUM(${T}[CA])=0,"",${row(T, 'CA')}/SUM(${T}[CA]))`
    if (name === 'Prix achat manquant') {
      col.total = { formula: `COUNTIF(${T}[Prix achat manquant],"oui")`, cached: 0 }
    }
    return col
  })

  const dataRows = Math.max(lines.length, 1)
  const first = HEADER_ROW + 2
  const last = first + dataRows - 1
  const chartProducts = products.slice(0, 15)
  const sheet: XlsxSheet = {
    name: 'Produits',
    widths: [36, 10, 15, 15, 15, 10, 11, 20],
    freezeRows: HEADER_ROW + 1,
    rows,
    tables: [{ name: T, row: HEADER_ROW, col: 0, columns, dataRows, totalsRow: true }],
    conditionals: [{ type: 'dataBar', range: `E${first}:E${last}`, color: `FF${GREEN}` }],
  }
  if (chartProducts.length > 0) {
    const end = first + chartProducts.length - 1
    const ref = (c: string) => `${sheetRef('Produits')}$${c}$${first}:$${c}$${end}`
    sheet.charts = [
      {
        title: `CA et marge brute par produit, ${year}`,
        categories: { ref: ref('A'), cache: chartProducts.map((p) => p.productName) },
        series: [
          {
            name: 'CA',
            ref: ref('C'),
            cache: chartProducts.map((p) => p.revenueCents / 100),
            color: NAVY,
          },
          {
            name: 'Marge brute',
            ref: ref('E'),
            cache: chartProducts.map((p) => p.grossMarginCents / 100),
            color: GREEN,
          },
        ],
        from: { col: 9, row: HEADER_ROW },
        to: { col: 19, row: HEADER_ROW + 24 },
      },
    ]
  }
  return sheet
}

function quantitiesSheet(year: number, byMonthOrders: CsvOrder[][]): XlsxSheet {
  const T = 'T_Quantites'
  const names = new Map<string, string>()
  const qty = new Map<string, number[]>()
  byMonthOrders.forEach((orders, m) => {
    for (const o of orders) {
      for (const i of o.items) {
        names.set(i.productId, i.productName)
        const r = qty.get(i.productId) ?? Array(12).fill(0)
        r[m] += i.quantity
        qty.set(i.productId, r)
      }
    }
  })
  const sorted = [...qty.entries()].sort(
    (a, b) => b[1].reduce((n, x) => n + x, 0) - a[1].reduce((n, x) => n + x, 0)
  )
  const totalName = `Total ${year}`
  const rows: XlsxCell[][] = [
    [{ v: `Bouteilles vendues par mois, ${year}`, s: 'title' }],
    [
      {
        v: 'Quantités par produit, bouteilles offertes comprises. Plus la case est verte, plus le mois a été fort.',
        s: 'note',
      },
    ],
    [],
    header(['Produit', ...MONTH_NAMES, totalName]),
  ]
  for (const [id, months] of sorted) {
    rows.push([
      names.get(id) ?? '',
      ...months.map((q): XlsxCell => (q ? { v: q, s: 'integer' } : null)),
      f(
        `SUM(${T}[[#This Row],[Janvier]:[Décembre]])`,
        months.reduce((n, x) => n + x, 0),
        'integerBold'
      ),
    ])
  }
  if (sorted.length === 0) rows.push([])
  const monthTotals = MONTH_NAMES.map((_, m) => sorted.reduce((n, [, r]) => n + r[m], 0))
  rows.push([
    { v: 'Total', s: 'bold' },
    ...MONTH_NAMES.map((name, m) => f(sub(109, T, name), monthTotals[m], 'integerBold')),
    f(
      sub(109, T, totalName),
      monthTotals.reduce((n, x) => n + x, 0),
      'integerBold'
    ),
  ])
  const columns: XlsxTableColumn[] = [
    { name: 'Produit', totalLabel: 'Total' },
    ...MONTH_NAMES.map((name): XlsxTableColumn => ({ name, total: 'sum' })),
    { name: totalName, total: 'sum', calculated: `SUM(${T}[[#This Row],[Janvier]:[Décembre]])` },
  ]
  const dataRows = Math.max(sorted.length, 1)
  const first = HEADER_ROW + 2
  return {
    name: 'Quantités',
    widths: [36, ...Array(12).fill(10), 12],
    freezeRows: HEADER_ROW + 1,
    rows,
    tables: [{ name: T, row: HEADER_ROW, col: 0, columns, dataRows, totalsRow: true }],
    conditionals: [
      { type: 'colorScale', range: `B${first}:${cellRef(first - 1 + dataRows - 1, 12)}` },
    ],
  }
}

/** Classeur de l'année : commandes expédiées de l'année, toutes dates confondues. */
export function financesWorkbook(year: number, orders: CsvOrder[]): Uint8Array {
  const byMonthOrders: CsvOrder[][] = Array.from({ length: 12 }, () => [])
  for (const o of [...orders].sort((a, b) => a.shippedAt.getTime() - b.shippedAt.getTime())) {
    const ym = zurichYearMonth(o.shippedAt)
    if (ym.year === year) byMonthOrders[ym.month].push(o)
  }
  return buildXlsx([
    summarySheet(year, byMonthOrders.map(monthTotals)),
    productsSheet(year, byMonthOrders.flat()),
    quantitiesSheet(year, byMonthOrders),
    ...byMonthOrders.map((o, m) => monthSheet(m, year, o)),
  ])
}
