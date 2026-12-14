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

/** Saisie admin en CHF (ex. « 24.50 ») → centimes entiers. */
export function chfInputToCents(value: string | number): number {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : value
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.round(n * 100)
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
