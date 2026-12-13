/**
 * Calculs de l'onglet Finances : chiffre d'affaires, coût des marchandises
 * vendues et marge brute, par période, par mois et par produit.
 *
 * Règles (plan « Onglet Finances dans l'admin », validé par Hugo le 12-12-2026) :
 * - seules les commandes EXPÉDIÉES comptent, à leur date d'expédition ;
 * - le port facturé est tenu à part : il paie le transporteur, ce n'est pas de
 *   la marge sur la marchandise ;
 * - le coût d'une ligne est le prix d'achat FIGÉ sur la ligne de commande ;
 * - une ligne vendue sans prix d'achat (0) n'est pas une marge de 100 % : elle
 *   est comptée à part pour signaler que la marge est surestimée.
 *
 * Tout est en centimes entiers. Les fonctions de ce fichier sont pures : la
 * lecture en base est dans lib/finances-data.ts.
 */

export const FINANCE_TIMEZONE = 'Europe/Zurich'

export type FinanceItem = {
  productId: string
  productName: string
  quantity: number
  unitPriceCents: number
  purchasePriceCents: number
}

export type FinanceOrder = {
  id: string
  /** Date de rattachement : expédition, à défaut création (anciennes commandes). */
  shippedAt: Date
  totalCents: number
  shippingCents: number
  items: FinanceItem[]
}

export type FinanceSummary = {
  orderCount: number
  /** CA marchandises : total payé hors port, remises pro et codes promo déduits. */
  revenueCents: number
  shippingCents: number
  costCents: number
  grossMarginCents: number
  /** Marge en pour-mille du CA (ex. 425 = 42.5 %), null sans CA. */
  marginPermille: number | null
  /** Lignes vendues sans prix d'achat, et le CA qu'elles représentent. */
  missingCostLines: number
  missingCostRevenueCents: number
}

/** Ratio en pour-mille, arrondi. Null quand le dénominateur est nul. */
export function permille(part: number, whole: number): number | null {
  if (whole <= 0) return null
  return Math.round((part * 1000) / whole)
}

/** 425 → « 42.5 % » ; null → « - ». */
export function formatPermille(value: number | null): string {
  if (value === null) return '-'
  const sign = value < 0 ? '-' : ''
  const abs = Math.abs(value)
  return `${sign}${Math.floor(abs / 10)}.${abs % 10} %`
}

/** CA marchandises d'une commande : le total moins le port. */
export function orderRevenueCents(order: Pick<FinanceOrder, 'totalCents' | 'shippingCents'>) {
  return order.totalCents - order.shippingCents
}

export function orderCostCents(order: Pick<FinanceOrder, 'items'>) {
  return order.items.reduce((n, item) => n + item.purchasePriceCents * item.quantity, 0)
}

export function summarize(orders: FinanceOrder[]): FinanceSummary {
  let revenueCents = 0
  let shippingCents = 0
  let costCents = 0
  let missingCostLines = 0
  let missingCostRevenueCents = 0

  for (const order of orders) {
    revenueCents += orderRevenueCents(order)
    shippingCents += order.shippingCents
    costCents += orderCostCents(order)
    for (const item of order.items) {
      // Une bouteille offerte (prix 0) sans prix d'achat ne fausse rien
      if (item.purchasePriceCents === 0 && item.unitPriceCents > 0) {
        missingCostLines += 1
        missingCostRevenueCents += item.unitPriceCents * item.quantity
      }
    }
  }

  const grossMarginCents = revenueCents - costCents
  return {
    orderCount: orders.length,
    revenueCents,
    shippingCents,
    costCents,
    grossMarginCents,
    marginPermille: permille(grossMarginCents, revenueCents),
    missingCostLines,
    missingCostRevenueCents,
  }
}

// ---------------------------------------------------------------------------
// Dates : les mois et les périodes suivent l'heure suisse, pas celle du
// serveur (les Lambdas tournent en UTC).

/** Année et mois (0-11) d'un instant, en heure suisse. */
export function zurichYearMonth(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FINANCE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date)
  const year = Number(parts.find((p) => p.type === 'year')?.value)
  const month = Number(parts.find((p) => p.type === 'month')?.value) - 1
  return { year, month }
}

/** Instant UTC du 1er du mois à minuit, heure suisse. Le mois peut déborder (12 = janvier suivant). */
export function zurichMonthStart(year: number, month: number): Date {
  const y = year + Math.floor(month / 12)
  const m = ((month % 12) + 12) % 12
  const utcGuess = Date.UTC(y, m, 1)
  // Décalage de Zurich à cet instant (+1 h en hiver, +2 h en été)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FINANCE_TIMEZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(utcGuess))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asZurich = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
  return new Date(utcGuess - (asZurich - utcGuess))
}

export type FinancePeriod = 'MOIS' | 'MOIS_PREC' | 'TRIMESTRE' | 'ANNEE' | 'ANNEE_PREC'

export const FINANCE_PERIODS: { value: FinancePeriod; label: string }[] = [
  { value: 'MOIS', label: 'Ce mois' },
  { value: 'MOIS_PREC', label: 'Mois précédent' },
  { value: 'TRIMESTRE', label: 'Ce trimestre' },
  { value: 'ANNEE', label: 'Cette année' },
  { value: 'ANNEE_PREC', label: 'Année précédente' },
]

export function isFinancePeriod(value: unknown): value is FinancePeriod {
  return FINANCE_PERIODS.some((p) => p.value === value)
}

/** Bornes [start, end[ d'une période, en heure suisse. */
export function periodRange(period: FinancePeriod, now = new Date()): { start: Date; end: Date } {
  const { year, month } = zurichYearMonth(now)
  switch (period) {
    case 'MOIS_PREC':
      return { start: zurichMonthStart(year, month - 1), end: zurichMonthStart(year, month) }
    case 'TRIMESTRE': {
      const q = Math.floor(month / 3) * 3
      return { start: zurichMonthStart(year, q), end: zurichMonthStart(year, q + 3) }
    }
    case 'ANNEE':
      return { start: zurichMonthStart(year, 0), end: zurichMonthStart(year + 1, 0) }
    case 'ANNEE_PREC':
      return { start: zurichMonthStart(year - 1, 0), end: zurichMonthStart(year, 0) }
    default:
      return { start: zurichMonthStart(year, month), end: zurichMonthStart(year, month + 1) }
  }
}

const MONTH_LABEL = new Intl.DateTimeFormat('fr-CH', {
  timeZone: FINANCE_TIMEZONE,
  month: 'short',
  year: 'numeric',
})

export type MonthRow = FinanceSummary & { key: string; label: string }

/**
 * Un résumé par mois sur les `count` derniers mois, le plus ancien en premier.
 * Les mois sans vente sont présents, à zéro.
 */
export function byMonth(orders: FinanceOrder[], count = 12, now = new Date()): MonthRow[] {
  const { year, month } = zurichYearMonth(now)
  const groups = new Map<string, FinanceOrder[]>()
  for (const order of orders) {
    const ym = zurichYearMonth(order.shippedAt)
    const key = `${ym.year}-${String(ym.month + 1).padStart(2, '0')}`
    groups.set(key, [...(groups.get(key) ?? []), order])
  }

  const rows: MonthRow[] = []
  for (let i = count - 1; i >= 0; i--) {
    const start = zurichMonthStart(year, month - i)
    const ym = zurichYearMonth(start)
    const key = `${ym.year}-${String(ym.month + 1).padStart(2, '0')}`
    rows.push({ key, label: MONTH_LABEL.format(start), ...summarize(groups.get(key) ?? []) })
  }
  return rows
}

export type ProductRow = {
  productId: string
  productName: string
  quantity: number
  /** CA au prix de ligne (remise pro comprise, codes promo non répartis). */
  revenueCents: number
  costCents: number
  grossMarginCents: number
  marginPermille: number | null
  /** Au moins une ligne vendue sans prix d'achat. */
  missingCost: boolean
}

/**
 * Ventes par produit, triées par marge décroissante. Les codes promo portent
 * sur la commande entière : ils ne sont pas répartis entre les produits et
 * figurent à part (`promoCents`), pour que le total retombe sur le CA.
 */
export function byProduct(orders: FinanceOrder[]): { rows: ProductRow[]; promoCents: number } {
  const map = new Map<string, ProductRow>()
  let linesTotal = 0
  let revenueTotal = 0

  for (const order of orders) {
    revenueTotal += orderRevenueCents(order)
    for (const item of order.items) {
      const lineRevenue = item.unitPriceCents * item.quantity
      const lineCost = item.purchasePriceCents * item.quantity
      linesTotal += lineRevenue
      const row = map.get(item.productId) ?? {
        productId: item.productId,
        productName: item.productName,
        quantity: 0,
        revenueCents: 0,
        costCents: 0,
        grossMarginCents: 0,
        marginPermille: null,
        missingCost: false,
      }
      row.quantity += item.quantity
      row.revenueCents += lineRevenue
      row.costCents += lineCost
      if (item.purchasePriceCents === 0 && item.unitPriceCents > 0) row.missingCost = true
      map.set(item.productId, row)
    }
  }

  const rows = [...map.values()].map((row) => {
    const grossMarginCents = row.revenueCents - row.costCents
    return {
      ...row,
      grossMarginCents,
      marginPermille: permille(grossMarginCents, row.revenueCents),
    }
  })
  rows.sort((a, b) => b.grossMarginCents - a.grossMarginCents)

  return { rows, promoCents: Math.max(0, linesTotal - revenueTotal) }
}
