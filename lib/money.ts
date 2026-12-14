// Tout calcul monétaire se fait en centimes entiers. Aucun Number flottant
// ne doit transporter un montant (DESIGN.md §2). Seul endroit qui calcule.

/** Prix pro dérivé du prix public et du taux de remise unique (Setting). */
export function proUnitPriceCents(publicCents: number, proRatePercent: number): number {
  return Math.round((publicCents * (100 - proRatePercent)) / 100)
}

/**
 * Prix d'achat unitaire figé sur une ligne de commande.
 * - Producteur payé au pourcentage (Producer.purchaseDiscountPercent, ex. 20) :
 *   tarif du client (prix privé affiché, ou prix pro) moins ce pourcentage.
 *   Les promotions de la boutique ne le changent pas : c'est la cidrerie qui
 *   les décide, sa marge baisse mais le prix d'achat reste le même.
 *   Une bouteille offerte (prix appliqué nul) n'est pas payée au producteur :
 *   elle sort du dépôt comme bouteille de dégustation (décision du 12-12-2026).
 * - Sinon : le prix d'achat fixe saisi sur le produit, offerte ou non (la
 *   marchandise a été achetée).
 */
export function purchaseUnitCents(
  productPurchaseCents: number,
  tariffCents: number,
  producerDiscountPercent: number | null | undefined,
  offered = false
): number {
  if (producerDiscountPercent === null || producerDiscountPercent === undefined) {
    return productPurchaseCents
  }
  if (offered) return 0
  // Arrondi aux 5 centimes, comme un prix payé en francs suisses (61.12 → 61.10)
  return Math.round((tariffCents * (100 - producerDiscountPercent)) / 500) * 5
}

/**
 * Arrondi aux 5 centimes, la plus petite pièce suisse : 0.76 → 0.75,
 * 0.78 → 0.80. Utilisé pour les prix saisis à la main (commande manuelle).
 */
export function roundToFiveCents(cents: number): number {
  return Math.round(cents / 5) * 5
}

/** TVA incluse dans un montant TTC, au taux en pour-mille (81 = 8.1%). */
export function vatIncludedCents(totalCents: number, vatRatePermille: number): number {
  return Math.round((totalCents * vatRatePermille) / (1000 + vatRatePermille))
}

/**
 * TVA d'une commande. Nulle tant que la cidrerie n'est pas assujettie : on ne
 * peut pas faire état d'une TVA qu'on ne perçoit pas. Passer par cette fonction
 * plutôt que par le taux seul, qui reste renseigné en prévision du jour où le
 * seuil d'assujettissement sera franchi.
 */
export function orderVatCents(
  totalCents: number,
  settings: { vatSubject: boolean; vatRatePermille: number }
): number {
  if (!settings.vatSubject) return 0
  return vatIncludedCents(totalCents, settings.vatRatePermille)
}

/** Port : offert aux professionnels et dès le seuil de franco. */
export function shippingCentsFor(
  subtotalCents: number,
  isPro: boolean,
  settings: { shippingCents: number; francoCents: number }
): number {
  if (isPro || subtotalCents >= settings.francoCents) return 0
  return settings.shippingCents
}

/** Format suisse : CHF 129.00 */
export function formatCHF(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const francs = Math.floor(abs / 100)
  const centimes = String(abs % 100).padStart(2, '0')
  return `${sign}CHF ${francs.toLocaleString('fr-CH').replace(/ |\s/g, "'")}.${centimes}`
}

/**
 * Format des montants de la facture papier : « 192.-- » quand il n'y a pas de
 * centimes, « 192.50 » sinon. Convention suisse reprise du modèle de la cidrerie.
 */
export function formatInvoiceAmount(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const francs = Math.floor(abs / 100)
    .toLocaleString('fr-CH')
    .replace(/[\s  ]/g, "'")
  const rest = abs % 100
  return rest === 0 ? `${sign}${francs}.--` : `${sign}${francs}.${String(rest).padStart(2, '0')}`
}

/**
 * Nettoie une saisie numérique libre : espaces et apostrophes de milliers,
 * « CHF », « % », « .- » / « .-- » final retirés, virgule lue comme un point.
 * « 1'250,50 » → « 1250.50 », « CHF 57.- » → « 57 ».
 */
export function normalizeNumberInput(value: string): string {
  return value
    .trim()
    .replace(/chf|fr\.?|%/gi, '')
    .replace(/[\s'’  ]/g, '')
    .replace(/\.-+$/, '')
    .replace(',', '.')
}

/**
 * Lit une saisie décimale et la convertit en unités entières (centimes pour
 * `decimals = 2`, pour-mille pour `decimals = 1`, unités pour `decimals = 0`)
 * sans passer par un flottant : « 0.15 » donne exactement 15, « 1.005 » 101.
 * Renvoie null si la saisie est vide ou illisible.
 */
export function parseScaledInput(value: string, decimals: number): number | null {
  const s = normalizeNumberInput(value)
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s)
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return null
  const [, sign, intPart, fracPart = ''] = m
  const scale = 10 ** decimals
  const kept = fracPart.slice(0, decimals).padEnd(decimals, '0')
  let units = Number(intPart || '0') * scale + Number(kept || '0')
  // Arrondi commercial sur le chiffre suivant.
  if (Number(fracPart.charAt(decimals) || '0') >= 5) units += 1
  if (!Number.isSafeInteger(units)) return null
  return sign && units !== 0 ? -units : units
}

/** Affiche des unités entières en décimal pour un champ de saisie : 5700 → « 57.00 ». */
export function formatScaledInput(units: number, decimals: number): string {
  if (decimals === 0) return String(units)
  const sign = units < 0 ? '-' : ''
  const abs = Math.abs(units)
  const scale = 10 ** decimals
  return `${sign}${Math.floor(abs / scale)}.${String(abs % scale).padStart(decimals, '0')}`
}

/** Saisie admin en CHF (ex. « 24.50 », « 24,5 », « 1'200.- ») → centimes entiers. */
export function chfInputToCents(value: string | number): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return 0
    return Math.round(value * 100)
  }
  const cents = parseScaledInput(value, 2)
  if (cents === null || cents < 0) return 0
  return cents
}

export type InvoicePaymentStatus = {
  isPaid: boolean
  paidAt: Date | null
  paymentMethod: string | null
  dueDate: Date
  isOverdue: boolean
  daysOverdue: number
}

/**
 * Détermine le statut d'encaissement et de retard d'une facture.
 * L'échéance court à partir de l'émission de la facture (invoicedAt)
 * ou de la date de commande (createdAt).
 */
export function getInvoicePaymentStatus(
  order: {
    paidAt: Date | string | null
    paymentMethod?: string | null
    invoicedAt?: Date | string | null
    createdAt: Date | string
  },
  paymentTermsDays = 30
): InvoicePaymentStatus {
  const isPaid = Boolean(order.paidAt)
  const paidAt = order.paidAt ? new Date(order.paidAt) : null
  const paymentMethod = order.paymentMethod ?? null

  const baseDate = order.invoicedAt ? new Date(order.invoicedAt) : new Date(order.createdAt)
  const dueDate = new Date(baseDate)
  dueDate.setDate(dueDate.getDate() + paymentTermsDays)

  if (isPaid) {
    return {
      isPaid: true,
      paidAt,
      paymentMethod,
      dueDate,
      isOverdue: false,
      daysOverdue: 0,
    }
  }

  const now = new Date()
  const dueMidnight = new Date(
    dueDate.getFullYear(),
    dueDate.getMonth(),
    dueDate.getDate()
  ).getTime()
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  const diffDays = Math.floor((todayMidnight - dueMidnight) / (1000 * 60 * 60 * 24))
  const isOverdue = diffDays > 0

  return {
    isPaid: false,
    paidAt: null,
    paymentMethod: null,
    dueDate,
    isOverdue,
    daysOverdue: Math.max(0, diffDays),
  }
}
