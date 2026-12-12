/**
 * Décompte mensuel d'un producteur en dépôt-vente (ex. Jacques Perritaz).
 *
 * Le producteur laisse son stock à disposition ; Drinkcider lui verse chaque
 * mois le prix d'achat des bouteilles vendues, sorte par sorte. Le document
 * ne contient que ce qui le concerne : quantités, prix d'achat, total dû.
 * Jamais de prix de vente, de marge ni de nom de client.
 *
 * Règles (décisions d'Hugo du 12-12-2026) :
 * - une vente compte dans le mois de son expédition ;
 * - le prix dû est le prix d'achat figé sur la ligne de commande (tarif privé
 *   ou pro moins le pourcentage du producteur) : les promotions n'y changent rien ;
 * - une bouteille offerte n'est pas payée : elle sort comme dégustation, et
 *   apparaît à part, pour information, sans montant.
 */

export type ConsignmentLineInput = {
  productId: string
  /** Nom actuel du produit (pas celui de la ligne, qui peut porter « offert »). */
  productName: string
  articleNumber: number | null
  bottlesPerUnit: number
  quantity: number
  unitPriceCents: number
  purchasePriceCents: number
  clientType: 'PRIVE' | 'PRO'
}

export type ConsignmentSoldRow = {
  productId: string
  productName: string
  articleNumber: number | null
  tariff: 'Privé' | 'Pro'
  quantity: number
  bottles: number
  bottlesPerUnit: number
  purchaseUnitCents: number
  amountCents: number
}

export type ConsignmentFreeRow = {
  productId: string
  productName: string
  articleNumber: number | null
  bottles: number
}

export type ConsignmentStatement = {
  sold: ConsignmentSoldRow[]
  free: ConsignmentFreeRow[]
  soldBottles: number
  freeBottles: number
  totalDueCents: number
  /** Lignes vendues sans prix d'achat : le décompte serait trop bas, à corriger avant envoi. */
  missingCostLines: number
}

const byName = (a: { productName: string }, b: { productName: string }) =>
  a.productName.localeCompare(b.productName, 'fr-CH')

export function consignmentStatement(lines: ConsignmentLineInput[]): ConsignmentStatement {
  const sold = new Map<string, ConsignmentSoldRow>()
  const free = new Map<string, ConsignmentFreeRow>()
  let missingCostLines = 0

  for (const l of lines) {
    const perUnit = l.bottlesPerUnit > 0 ? l.bottlesPerUnit : 1
    const bottles = l.quantity * perUnit
    if (l.unitPriceCents === 0) {
      const row = free.get(l.productId) ?? {
        productId: l.productId,
        productName: l.productName,
        articleNumber: l.articleNumber,
        bottles: 0,
      }
      row.bottles += bottles
      free.set(l.productId, row)
      continue
    }
    if (l.purchasePriceCents === 0) missingCostLines++
    const tariff = l.clientType === 'PRO' ? 'Pro' : 'Privé'
    // Une ligne par sorte, tarif et prix : un prix qui change en cours de mois
    // donne deux lignes, chacune vérifiable.
    const key = `${l.productId}|${tariff}|${l.purchasePriceCents}|${perUnit}`
    const row = sold.get(key) ?? {
      productId: l.productId,
      productName: l.productName,
      articleNumber: l.articleNumber,
      tariff,
      quantity: 0,
      bottles: 0,
      bottlesPerUnit: perUnit,
      purchaseUnitCents: l.purchasePriceCents,
      amountCents: 0,
    }
    row.quantity += l.quantity
    row.bottles += bottles
    row.amountCents += l.quantity * l.purchasePriceCents
    sold.set(key, row)
  }

  const soldRows = [...sold.values()].sort(
    (a, b) =>
      byName(a, b) || a.tariff.localeCompare(b.tariff) || b.purchaseUnitCents - a.purchaseUnitCents
  )
  const freeRows = [...free.values()].sort(byName)
  return {
    sold: soldRows,
    free: freeRows,
    soldBottles: soldRows.reduce((n, r) => n + r.bottles, 0),
    freeBottles: freeRows.reduce((n, r) => n + r.bottles, 0),
    totalDueCents: soldRows.reduce((n, r) => n + r.amountCents, 0),
    missingCostLines,
  }
}

/** Premier décompte officiel : décembre 2026 (décision d'Hugo, le passé est soldé). */
export const FIRST_STATEMENT_MONTH = { year: 2026, month: 11 }

/** Mois ramené au premier décompte officiel s'il est antérieur. */
export function clampToFirstMonth(ym: { year: number; month: number }) {
  const f = FIRST_STATEMENT_MONTH
  return ym.year * 12 + ym.month < f.year * 12 + f.month ? { ...f } : ym
}

/** « 2026-11 » → { year, month (0-11) }, ou null si invalide. */
export function parseMonth(
  value: string | undefined | null
): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(value ?? '')
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2]) - 1
  if (year < 2020 || year > 2100 || month < 0 || month > 11) return null
  return { year, month }
}

export function formatMonthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

/**
 * Référence du décompte : DEC-AAAA-MM-CODE, un seul décompte par producteur et
 * par mois, donc unique sans compteur. CODE : premières lettres du nom de
 * famille (ex. « Jacques Perritaz » → PERRITAZ).
 */
export function statementReference(producerName: string, year: number, month: number): string {
  const last = producerName.trim().split(/\s+/).pop() ?? ''
  const code =
    last
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 12) || 'PROD'
  return `DEC-${formatMonthKey(year, month)}-${code}`
}

/** Echéance de paiement : le 10 du mois suivant (jour civil, minuit UTC). */
export function statementDueDate(year: number, month: number): Date {
  return new Date(Date.UTC(year, month + 1, 10))
}

export type LedgerMonth = {
  key: string
  year: number
  month: number
  dueCents: number
  paidCents: number
  /** Reste à payer sur ce décompte (négatif : trop versé). */
  balanceCents: number
}

/**
 * Solde mois par mois, du premier décompte officiel au mois donné inclus.
 * Un virement compte pour le mois du décompte qu'il règle.
 */
export function consignmentLedger(
  dueByMonth: Map<string, number>,
  payments: { month: string; amountCents: number }[],
  upTo: { year: number; month: number }
): LedgerMonth[] {
  const paid = new Map<string, number>()
  for (const p of payments) paid.set(p.month, (paid.get(p.month) ?? 0) + p.amountCents)
  const first = FIRST_STATEMENT_MONTH.year * 12 + FIRST_STATEMENT_MONTH.month
  const rows: LedgerMonth[] = []
  for (let i = first; i <= upTo.year * 12 + upTo.month; i++) {
    const year = Math.floor(i / 12)
    const month = i % 12
    const key = formatMonthKey(year, month)
    const dueCents = dueByMonth.get(key) ?? 0
    const paidCents = paid.get(key) ?? 0
    rows.push({ key, year, month, dueCents, paidCents, balanceCents: dueCents - paidCents })
  }
  return rows
}
