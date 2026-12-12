import { OrderStatus, StockMovementReason } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { zurichMonthStart, zurichYearMonth } from '@/lib/finances'
import {
  consignmentLedger,
  consignmentStatement,
  formatMonthKey,
  FIRST_STATEMENT_MONTH,
  type ConsignmentLineInput,
  type ConsignmentStatement,
  type LedgerMonth,
  type SampleInput,
  type SampleReason,
} from '@/lib/depot-vente'

export type ConsignmentProducer = { id: string; name: string; discountPercent: number }

/**
 * Producteurs en dépôt-vente. En attendant un mode explicite sur la fiche
 * producteur, ce sont ceux payés au pourcentage (aujourd'hui Jacques Perritaz,
 * dont tous les produits sont en dépôt).
 */
export async function getConsignmentProducers(): Promise<ConsignmentProducer[]> {
  const producers = await prisma.producer.findMany({
    where: { purchaseDiscountPercent: { not: null } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, purchaseDiscountPercent: true },
  })
  return producers.map((p) => ({
    id: p.id,
    name: p.name,
    discountPercent: p.purchaseDiscountPercent ?? 0,
  }))
}

type DatedLine = ConsignmentLineInput & { monthKey: string }

/** Lignes vendues du producteur, expédiées entre deux instants (heure de Zurich). */
async function loadLines(producerId: string, start: Date, end: Date): Promise<DatedLine[]> {
  const items = await prisma.orderItem.findMany({
    where: {
      product: { producerId },
      order: {
        status: OrderStatus.EXPEDIEE,
        OR: [
          { shippedAt: { gte: start, lt: end } },
          { shippedAt: null, createdAt: { gte: start, lt: end } },
        ],
      },
    },
    select: {
      productId: true,
      quantity: true,
      unitPriceCents: true,
      purchasePriceCents: true,
      bottlesPerUnit: true,
      order: { select: { clientType: true, shippedAt: true, createdAt: true } },
      product: { select: { name: true, articleNumber: true } },
    },
  })
  return items.map((i) => {
    const ym = zurichYearMonth(i.order.shippedAt ?? i.order.createdAt)
    return {
      monthKey: formatMonthKey(ym.year, ym.month),
      productId: i.productId,
      productName: i.product.name,
      articleNumber: i.product.articleNumber,
      bottlesPerUnit: i.bottlesPerUnit,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      purchasePriceCents: i.purchasePriceCents,
      clientType: i.order.clientType === 'PRO' ? 'PRO' : 'PRIVE',
    }
  })
}

const SAMPLE_REASONS = [
  StockMovementReason.CADEAU,
  StockMovementReason.DEGUSTATION,
  StockMovementReason.CASSE,
]

export type SampleExit = {
  id: string
  date: Date
  productId: string
  articleNumber: number | null
  productName: string
  quantity: number
  bottles: number
  reason: Exclude<SampleReason, 'OFFERTE'>
  note: string | null
}

/**
 * Echantillons saisis à la main (sorties de stock du mois). null tant que la
 * migration 20261212180000_echantillons n'est pas appliquée.
 */
export async function getSampleExits(
  producerId: string,
  year: number,
  month: number
): Promise<SampleExit[] | null> {
  try {
    const rows = await prisma.stockMovement.findMany({
      where: {
        product: { producerId },
        reason: { in: SAMPLE_REASONS },
        createdAt: { gte: zurichMonthStart(year, month), lt: zurichMonthStart(year, month + 1) },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        createdAt: true,
        delta: true,
        reason: true,
        note: true,
        product: { select: { id: true, name: true, articleNumber: true, bottlesPerUnit: true } },
      },
    })
    return rows.map((r) => ({
      id: r.id,
      date: r.createdAt,
      productId: r.product.id,
      articleNumber: r.product.articleNumber,
      productName: r.product.name,
      quantity: -r.delta,
      bottles: -r.delta * (r.product.bottlesPerUnit || 1),
      reason: r.reason as SampleExit['reason'],
      note: r.note,
    }))
  } catch {
    return null
  }
}

/** Décompte d'un producteur pour un mois, à la date d'expédition. */
export async function getConsignmentStatement(
  producerId: string,
  year: number,
  month: number,
  exits: SampleExit[] | null = null
): Promise<ConsignmentStatement> {
  const lines = await loadLines(
    producerId,
    zurichMonthStart(year, month),
    zurichMonthStart(year, month + 1)
  )
  const samples: SampleInput[] = (exits ?? []).map((e) => ({
    productId: e.productId,
    productName: e.productName,
    articleNumber: e.articleNumber,
    bottles: e.bottles,
    reason: e.reason,
  }))
  return consignmentStatement(lines, samples)
}

/** Produits du producteur, pour saisir un échantillon. */
export async function getProducerProducts(producerId: string) {
  return prisma.product.findMany({
    where: { producerId, archived: false },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, bottlesPerUnit: true, stock: true },
  })
}

export type ConsignmentPayment = {
  id: string
  month: string
  paidAt: Date
  amountCents: number
  reference: string | null
}

export type ConsignmentAccount = {
  ledger: LedgerMonth[]
  payments: ConsignmentPayment[]
  /** Faux tant que la migration des virements n'est pas appliquée. */
  paymentsAvailable: boolean
}

/** Solde du producteur, du premier décompte officiel au mois donné inclus. */
export async function getConsignmentAccount(
  producerId: string,
  upTo: { year: number; month: number }
): Promise<ConsignmentAccount> {
  const f = FIRST_STATEMENT_MONTH
  const lines = await loadLines(
    producerId,
    zurichMonthStart(f.year, f.month),
    zurichMonthStart(upTo.year, upTo.month + 1)
  )
  const dueByMonth = new Map<string, number>()
  for (const l of lines) {
    if (l.unitPriceCents === 0) continue // offerte : non payée
    dueByMonth.set(
      l.monthKey,
      (dueByMonth.get(l.monthKey) ?? 0) + l.quantity * l.purchasePriceCents
    )
  }

  let payments: ConsignmentPayment[] = []
  let paymentsAvailable = true
  try {
    payments = await prisma.producerPayment.findMany({
      where: { producerId },
      orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, month: true, paidAt: true, amountCents: true, reference: true },
    })
  } catch {
    // Table absente : migration 20261212170000_virements_producteur pas encore jouée
    paymentsAvailable = false
  }

  return { ledger: consignmentLedger(dueByMonth, payments, upTo), payments, paymentsAvailable }
}
