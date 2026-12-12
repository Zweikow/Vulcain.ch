import { OrderStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { zurichMonthStart } from '@/lib/finances'
import { consignmentStatement, type ConsignmentStatement } from '@/lib/depot-vente'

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

/** Décompte d'un producteur pour un mois, à la date d'expédition (heure de Zurich). */
export async function getConsignmentStatement(
  producerId: string,
  year: number,
  month: number
): Promise<ConsignmentStatement> {
  const start = zurichMonthStart(year, month)
  const end = zurichMonthStart(year, month + 1)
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
      order: { select: { clientType: true } },
      product: { select: { name: true, articleNumber: true } },
    },
  })
  return consignmentStatement(
    items.map((i) => ({
      productId: i.productId,
      productName: i.product.name,
      articleNumber: i.product.articleNumber,
      bottlesPerUnit: i.bottlesPerUnit,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      purchasePriceCents: i.purchasePriceCents,
      clientType: i.order.clientType === 'PRO' ? 'PRO' : 'PRIVE',
    }))
  )
}
