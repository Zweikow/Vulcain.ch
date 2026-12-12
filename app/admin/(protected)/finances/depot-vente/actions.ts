'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { assertCapability } from '@/lib/guards'
import { can } from '@/lib/permissions'
import { chfInputToCents } from '@/lib/money'
import { clampToFirstMonth, parseMonth } from '@/lib/depot-vente'

const schema = z.object({
  producerId: z.string().min(1),
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Mois invalide'),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide'),
  amount: z.string().trim().min(1, 'Le montant est requis'),
  reference: z.string().trim().max(140, 'La référence est trop longue').optional(),
})

export async function addProducerPayment(input: z.infer<typeof schema>) {
  const guard = await assertCapability(can.seeFinances)
  if (!guard.ok) return { error: guard.error }

  const parsed = schema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Saisie invalide' }
  const { producerId, month, paidAt, amount, reference } = parsed.data

  const ym = parseMonth(month)
  if (!ym) return { error: 'Mois invalide' }
  const clamped = clampToFirstMonth(ym)
  if (clamped.year !== ym.year || clamped.month !== ym.month) {
    return { error: 'Les décomptes commencent en décembre 2026.' }
  }
  const amountCents = chfInputToCents(amount)
  if (amountCents <= 0) return { error: 'Le montant doit être supérieur à zéro.' }

  const producer = await prisma.producer.findUnique({
    where: { id: producerId },
    select: { purchaseDiscountPercent: true },
  })
  if (!producer || producer.purchaseDiscountPercent === null) {
    return { error: "Ce producteur n'est pas en dépôt-vente." }
  }

  try {
    await prisma.producerPayment.create({
      data: {
        producerId,
        month,
        paidAt: new Date(`${paidAt}T00:00:00Z`),
        amountCents,
        reference: reference || null,
        createdById: guard.user.id,
      },
    })
  } catch {
    return { error: 'Les virements ne sont pas encore disponibles (migration à appliquer).' }
  }
  revalidatePath('/admin/finances/depot-vente')
  return { ok: true }
}

export async function deleteProducerPayment(id: string) {
  const guard = await assertCapability(can.seeFinances)
  if (!guard.ok) return { error: guard.error }
  try {
    await prisma.producerPayment.delete({ where: { id } })
  } catch {
    return { error: 'Virement introuvable.' }
  }
  revalidatePath('/admin/finances/depot-vente')
  return { ok: true }
}

const sampleSchema = z.object({
  productId: z.string().min(1, 'Choisissez une sorte'),
  reason: z.enum(['DEGUSTATION', 'CASSE', 'CADEAU']),
  quantity: z
    .number()
    .int('Quantité entière')
    .min(1, 'Au moins 1')
    .max(1000, 'Quantité trop grande'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide'),
  note: z.string().trim().max(140, 'La précision est trop longue').optional(),
})

/**
 * Echantillon : sortie de stock sans vente (dégustation, casse, cadeau).
 * Décrémente le stock et trace le mouvement ; compté sur le décompte du mois,
 * jamais payé au producteur.
 */
export async function addSampleExit(input: z.infer<typeof sampleSchema>) {
  const guard = await assertCapability(can.seeFinances)
  if (!guard.ok) return { error: guard.error }

  const parsed = sampleSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Saisie invalide' }
  const { productId, reason, quantity, date, note } = parsed.data

  const ym = parseMonth(date.slice(0, 7))
  if (!ym) return { error: 'Date invalide' }
  const clamped = clampToFirstMonth(ym)
  if (clamped.year !== ym.year || clamped.month !== ym.month) {
    return { error: 'Les décomptes commencent en décembre 2026.' }
  }

  try {
    await prisma.$transaction([
      prisma.product.update({ where: { id: productId }, data: { stock: { decrement: quantity } } }),
      prisma.stockMovement.create({
        data: {
          productId,
          delta: -quantity,
          reason,
          note: note || null,
          // Midi à Zurich : le jour saisi reste le bon quel que soit le fuseau
          createdAt: new Date(`${date}T11:00:00Z`),
        },
      }),
    ])
  } catch {
    return { error: 'Les échantillons ne sont pas encore disponibles (migration à appliquer).' }
  }
  revalidatePath('/admin/finances/depot-vente')
  revalidatePath('/admin/produits')
  return { ok: true }
}

export async function deleteSampleExit(id: string) {
  const guard = await assertCapability(can.seeFinances)
  if (!guard.ok) return { error: guard.error }
  const movement = await prisma.stockMovement.findUnique({
    where: { id },
    select: { productId: true, delta: true, reason: true },
  })
  if (!movement || !['DEGUSTATION', 'CASSE', 'CADEAU'].includes(movement.reason)) {
    return { error: 'Echantillon introuvable.' }
  }
  // On remet la quantité en stock
  await prisma.$transaction([
    prisma.product.update({
      where: { id: movement.productId },
      data: { stock: { increment: -movement.delta } },
    }),
    prisma.stockMovement.delete({ where: { id } }),
  ])
  revalidatePath('/admin/finances/depot-vente')
  revalidatePath('/admin/produits')
  return { ok: true }
}
