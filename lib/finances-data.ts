import { OrderStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  byMonth,
  byProduct,
  periodRange,
  summarize,
  zurichMonthStart,
  zurichYearMonth,
  type FinanceOrder,
  type FinancePeriod,
  type MonthRow,
  type ProductRow,
  type FinanceSummary,
} from '@/lib/finances'

/**
 * Lecture en base pour l'onglet Finances. Seules les commandes expédiées sont
 * lues, rattachées à leur date d'expédition. Les anciennes commandes passées
 * en EXPEDIEE sans date d'expédition retombent sur leur date de création.
 */
async function loadShippedOrders(start: Date, end: Date): Promise<FinanceOrder[]> {
  const orders = await prisma.order.findMany({
    where: {
      status: OrderStatus.EXPEDIEE,
      OR: [
        { shippedAt: { gte: start, lt: end } },
        { shippedAt: null, createdAt: { gte: start, lt: end } },
      ],
    },
    select: {
      id: true,
      shippedAt: true,
      createdAt: true,
      totalCents: true,
      shippingCents: true,
      items: {
        select: {
          productId: true,
          productName: true,
          quantity: true,
          unitPriceCents: true,
          purchasePriceCents: true,
          product: { select: { name: true } },
        },
      },
    },
  })

  return orders.map((o) => ({
    id: o.id,
    shippedAt: o.shippedAt ?? o.createdAt,
    totalCents: o.totalCents,
    shippingCents: o.shippingCents,
    items: o.items.map((i) => ({
      productId: i.productId,
      productName: i.productName || i.product.name,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      purchasePriceCents: i.purchasePriceCents,
    })),
  }))
}

export type MissingCostProduct = { id: string; name: string; articleNumber: number }

export type FinancesData = {
  summary: FinanceSummary
  months: MonthRow[]
  products: ProductRow[]
  promoCents: number
  /** Produits actifs du catalogue sans prix d'achat : à compléter. */
  missingCostProducts: MissingCostProduct[]
}

export async function getFinances(period: FinancePeriod, now = new Date()): Promise<FinancesData> {
  const range = periodRange(period, now)
  const { year, month } = zurichYearMonth(now)
  const twelveMonthsAgo = zurichMonthStart(year, month - 11)
  const nextMonth = zurichMonthStart(year, month + 1)

  // Une seule lecture couvre la période choisie et les 12 derniers mois
  const start = range.start < twelveMonthsAgo ? range.start : twelveMonthsAgo
  const end = range.end > nextMonth ? range.end : nextMonth

  const [orders, missingCostProducts] = await Promise.all([
    loadShippedOrders(start, end),
    prisma.product.findMany({
      where: { archived: false, purchasePriceCents: 0 },
      select: { id: true, name: true, articleNumber: true },
      orderBy: { name: 'asc' },
    }),
  ])

  const inPeriod = orders.filter((o) => o.shippedAt >= range.start && o.shippedAt < range.end)
  const { rows, promoCents } = byProduct(inPeriod)

  return {
    summary: summarize(inPeriod),
    months: byMonth(orders, 12, now),
    products: rows,
    promoCents,
    missingCostProducts,
  }
}
