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
