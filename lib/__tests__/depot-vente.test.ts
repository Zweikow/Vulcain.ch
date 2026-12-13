import { describe, it, expect } from 'vitest'
import {
  clampToFirstMonth,
  consignmentLedger,
  consignmentStatement,
  parseMonth,
  statementDueDate,
  statementReference,
  type ConsignmentLineInput,
} from '@/lib/depot-vente'

const line = (over: Partial<ConsignmentLineInput> = {}): ConsignmentLineInput => ({
  productId: 'p1',
  productName: 'Turgowy 2023',
  articleNumber: 12,
  bottlesPerUnit: 1,
  quantity: 2,
  unitPriceCents: 1800,
  purchasePriceCents: 1440,
  clientType: 'PRIVE',
  ...over,
})

describe('consignmentStatement (décompte dépôt-vente)', () => {
  it('regroupe par sorte et tarif, et totalise le prix d achat', () => {
    const s = consignmentStatement([
      line(),
      line({ quantity: 3 }),
      line({ clientType: 'PRO', unitPriceCents: 1440, purchasePriceCents: 1152, quantity: 6 }),
      line({ productId: 'p2', productName: 'Brute de Rue 2020', purchasePriceCents: 1280 }),
    ])
    expect(s.sold.map((r) => [r.productName, r.tariff, r.quantity, r.amountCents])).toEqual([
      ['Brute de Rue 2020', 'Privé', 2, 2560],
      ['Turgowy 2023', 'Privé', 5, 7200],
      ['Turgowy 2023', 'Pro', 6, 6912],
    ])
    expect(s.soldBottles).toBe(13)
    expect(s.totalDueCents).toBe(2560 + 7200 + 6912)
  })

  it('sort les bouteilles offertes à part, sans montant', () => {
    const s = consignmentStatement([
      line(),
      line({ unitPriceCents: 0, purchasePriceCents: 0, quantity: 1 }),
    ])
    expect(s.totalDueCents).toBe(2880)
    expect(s.samples).toEqual([
      {
        productId: 'p1',
        productName: 'Turgowy 2023',
        articleNumber: 12,
        bottles: 1,
        reason: 'OFFERTE',
      },
    ])
    expect(s.sampleBottles).toBe(1)
  })

  it('ajoute les échantillons saisis (dégustation, casse, cadeau), sans montant', () => {
    const s = consignmentStatement(
      [line()],
      [
        {
          productId: 'p1',
          productName: 'Turgowy 2023',
          articleNumber: 12,
          bottles: 2,
          reason: 'CASSE',
        },
        {
          productId: 'p1',
          productName: 'Turgowy 2023',
          articleNumber: 12,
          bottles: 3,
          reason: 'DEGUSTATION',
        },
        {
          productId: 'p1',
          productName: 'Turgowy 2023',
          articleNumber: 12,
          bottles: 1,
          reason: 'CASSE',
        },
      ]
    )
    expect(s.totalDueCents).toBe(2880)
    expect(s.samples.map((r) => [r.reason, r.bottles])).toEqual([
      ['DEGUSTATION', 3],
      ['CASSE', 3],
    ])
    expect(s.sampleBottles).toBe(6)
  })

  it('compte les bouteilles des cartons', () => {
    const s = consignmentStatement([
      line({ bottlesPerUnit: 6, quantity: 2, purchasePriceCents: 8000 }),
    ])
    expect(s.sold[0]).toMatchObject({ quantity: 2, bottles: 12, amountCents: 16000 })
  })

  it('sépare deux prix d achat différents de la même sorte', () => {
    const s = consignmentStatement([line(), line({ purchasePriceCents: 1500 })])
    expect(s.sold).toHaveLength(2)
  })

  it('signale une ligne vendue sans prix d achat', () => {
    const s = consignmentStatement([line(), line({ purchasePriceCents: 0 })])
    expect(s.missingCostLines).toBe(1)
  })
})

describe('référence, mois et échéance', () => {
  it('lit le mois au format AAAA-MM', () => {
    expect(parseMonth('2026-11')).toEqual({ year: 2026, month: 10 })
    expect(parseMonth('2026-13')).toBeNull()
    expect(parseMonth('nov')).toBeNull()
  })

  it('nomme le décompte par mois et producteur', () => {
    expect(statementReference('Jacques Perritaz', 2026, 10)).toBe('DEC-2026-11-PERRITAZ')
    expect(statementReference('Domaine Hélène', 2026, 0)).toBe('DEC-2026-01-HELENE')
  })

  it('commence les décomptes en janvier 2026', () => {
    expect(clampToFirstMonth({ year: 2025, month: 11 })).toEqual({ year: 2026, month: 0 })
    expect(clampToFirstMonth({ year: 2026, month: 10 })).toEqual({ year: 2026, month: 10 })
    expect(clampToFirstMonth({ year: 2027, month: 0 })).toEqual({ year: 2027, month: 0 })
  })

  it('fixe l échéance au dernier jour du mois suivant', () => {
    expect(statementDueDate(2026, 10).toISOString().slice(0, 10)).toBe('2026-12-31')
    expect(statementDueDate(2026, 11).toISOString().slice(0, 10)).toBe('2027-01-31')
    expect(statementDueDate(2026, 0).toISOString().slice(0, 10)).toBe('2026-02-28')
  })
})

describe('consignmentLedger (solde par décompte)', () => {
  it('part de janvier 2026 et rattache chaque virement à son décompte', () => {
    const ledger = consignmentLedger(
      new Map([
        ['2025-12', 99999], // avant le premier décompte : ignoré
        ['2026-01', 50000],
        ['2026-02', 30000],
      ]),
      [
        { month: '2026-01', amountCents: 50000 },
        { month: '2026-02', amountCents: 10000 },
      ],
      { year: 2026, month: 2 }
    )
    expect(ledger.map((r) => [r.key, r.dueCents, r.paidCents, r.balanceCents])).toEqual([
      ['2026-01', 50000, 50000, 0],
      ['2026-02', 30000, 10000, 20000],
      ['2026-03', 0, 0, 0],
    ])
  })
})
