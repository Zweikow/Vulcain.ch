import { describe, it, expect } from 'vitest'
import {
  byMonth,
  byProduct,
  formatPermille,
  periodRange,
  permille,
  summarize,
  zurichMonthStart,
  zurichYearMonth,
  type FinanceOrder,
} from '@/lib/finances'

function order(partial: Partial<FinanceOrder> & Pick<FinanceOrder, 'items'>): FinanceOrder {
  const lines = partial.items.reduce((n, i) => n + i.unitPriceCents * i.quantity, 0)
  const shippingCents = partial.shippingCents ?? 0
  return {
    id: partial.id ?? 'o1',
    shippedAt: partial.shippedAt ?? new Date('2026-11-15T10:00:00Z'),
    shippingCents,
    totalCents: partial.totalCents ?? lines + shippingCents,
    items: partial.items,
  }
}

const cidre = (quantity: number, unit = 1500, cost = 900) => ({
  productId: 'cidre',
  productName: 'Cidre brut',
  quantity,
  unitPriceCents: unit,
  purchasePriceCents: cost,
})

describe('lib/finances', () => {
  describe('summarize', () => {
    it('sépare le port de la marge sur la marchandise', () => {
      const s = summarize([order({ shippingCents: 1000, items: [cidre(2)] })])
      expect(s.revenueCents).toBe(3000)
      expect(s.shippingCents).toBe(1000)
      expect(s.costCents).toBe(1800)
      expect(s.grossMarginCents).toBe(1200)
      expect(s.marginPermille).toBe(400)
    })

    it('déduit le code promo du CA via le total de la commande', () => {
      // 2 x 15.00 = 30.00, code promo -3.00, port 10.00 : total 37.00
      const s = summarize([order({ shippingCents: 1000, totalCents: 3700, items: [cidre(2)] })])
      expect(s.revenueCents).toBe(2700)
      expect(s.grossMarginCents).toBe(900)
    })

    it('signale les lignes vendues sans prix d achat', () => {
      const s = summarize([order({ items: [cidre(1), cidre(3, 2000, 0)] })])
      expect(s.missingCostLines).toBe(1)
      expect(s.missingCostRevenueCents).toBe(6000)
    })

    it('ne signale pas une bouteille offerte sans prix d achat', () => {
      const s = summarize([order({ items: [cidre(1, 0, 0)] })])
      expect(s.missingCostLines).toBe(0)
    })

    it('compte le coût d une bouteille offerte', () => {
      const s = summarize([order({ items: [cidre(2), cidre(1, 0, 900)] })])
      expect(s.revenueCents).toBe(3000)
      expect(s.costCents).toBe(2700)
    })

    it('rend une marge nulle sans vente', () => {
      const s = summarize([])
      expect(s.revenueCents).toBe(0)
      expect(s.marginPermille).toBeNull()
    })
  })

  describe('permille et formatPermille', () => {
    it('arrondit au pour-mille', () => {
      expect(permille(1, 3)).toBe(333)
      expect(permille(5, 0)).toBeNull()
    })

    it('affiche une décimale', () => {
      expect(formatPermille(425)).toBe('42.5 %')
      expect(formatPermille(-75)).toBe('-7.5 %')
      expect(formatPermille(null)).toBe('-')
    })
  })

  describe('dates en heure suisse', () => {
    it('trouve minuit à Zurich en hiver et en été', () => {
      expect(zurichMonthStart(2026, 0).toISOString()).toBe('2025-12-31T23:00:00.000Z')
      expect(zurichMonthStart(2026, 6).toISOString()).toBe('2026-06-30T22:00:00.000Z')
    })

    it('gère les mois qui débordent sur l année', () => {
      expect(zurichMonthStart(2026, 12).toISOString()).toBe('2026-12-31T23:00:00.000Z')
      expect(zurichMonthStart(2026, -1).toISOString()).toBe('2025-11-30T23:00:00.000Z')
    })

    it('range le soir du 31 décembre UTC dans le mois de janvier suisse', () => {
      expect(zurichYearMonth(new Date('2026-12-31T23:30:00Z'))).toEqual({ year: 2027, month: 0 })
    })

    it('calcule les bornes des périodes', () => {
      const now = new Date('2026-12-12T09:00:00Z')
      expect(periodRange('MOIS', now).start.toISOString()).toBe('2026-11-30T23:00:00.000Z')
      expect(periodRange('MOIS_PREC', now).start.toISOString()).toBe('2026-10-31T23:00:00.000Z')
      expect(periodRange('TRIMESTRE', now).start.toISOString()).toBe('2026-09-30T22:00:00.000Z')
      expect(periodRange('ANNEE_PREC', now).end.toISOString()).toBe('2025-12-31T23:00:00.000Z')
    })
  })

  describe('byMonth', () => {
    it('produit 12 mois, le plus ancien en premier, mois vides compris', () => {
      const now = new Date('2026-12-12T09:00:00Z')
      const rows = byMonth(
        [
          order({ shippedAt: new Date('2026-12-02T10:00:00Z'), items: [cidre(1)] }),
          order({ shippedAt: new Date('2026-03-10T10:00:00Z'), items: [cidre(2)] }),
        ],
        12,
        now
      )
      expect(rows).toHaveLength(12)
      expect(rows[0].key).toBe('2026-01')
      expect(rows[11].key).toBe('2026-12')
      expect(rows[11].revenueCents).toBe(1500)
      expect(rows[2].revenueCents).toBe(3000)
      expect(rows[5].orderCount).toBe(0)
    })
  })

  describe('byProduct', () => {
    it('agrège par produit, trie par marge et isole les codes promo', () => {
      const poire = {
        productId: 'poire',
        productName: 'Poiré',
        quantity: 1,
        unitPriceCents: 2000,
        purchasePriceCents: 0,
      }
      const { rows, promoCents } = byProduct([
        order({ items: [cidre(2)] }),
        order({ totalCents: 3000, items: [cidre(1), poire] }),
      ])
      expect(promoCents).toBe(500)
      // Le poiré sans prix d'achat paraît plus rentable : d'où le signalement
      expect(rows.map((r) => r.productId)).toEqual(['poire', 'cidre'])
      const c = rows.find((r) => r.productId === 'cidre')!
      expect(c.quantity).toBe(3)
      expect(c.grossMarginCents).toBe(1800)
      const p = rows.find((r) => r.productId === 'poire')!
      expect(p.missingCost).toBe(true)
      expect(p.grossMarginCents).toBe(2000)
    })
  })
})
