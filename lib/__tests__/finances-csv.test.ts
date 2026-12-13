import { describe, it, expect } from 'vitest'
import { csvAmount, csvCell, ordersCsv, productsCsv, type CsvOrder } from '@/lib/finances-csv'

const order = (over: Partial<CsvOrder> = {}): CsvOrder => ({
  id: 'o1',
  numero: 'CMD-2026-0042',
  invoiceNumber: 'FAC-2026-0010',
  clientName: 'Marie Dupont',
  clientCompany: null,
  clientType: 'PRIVE',
  promoDiscountCents: 0,
  paidAt: null,
  shippedAt: new Date('2026-11-15T10:00:00Z'),
  shippingCents: 1000,
  totalCents: 4000,
  items: [
    {
      productId: 'p1',
      productName: 'Turgowy 2023',
      quantity: 2,
      unitPriceCents: 1500,
      purchasePriceCents: 1200,
    },
  ],
  ...over,
})

describe('lib/finances-csv', () => {
  it('formate les montants pour Excel suisse', () => {
    expect(csvAmount(123450)).toBe('1234.50')
    expect(csvAmount(5)).toBe('0.05')
    expect(csvAmount(-500)).toBe('-5.00')
  })

  it('échappe les cellules et neutralise les formules', () => {
    expect(csvCell('A;B')).toBe('"A;B"')
    expect(csvCell('dit "oui"')).toBe('"dit ""oui"""')
    expect(csvCell('=SOMME(A1)')).toBe("'=SOMME(A1)")
    expect(csvCell('-5.00')).toBe('-5.00')
    expect(csvCell('-')).toBe('-')
    expect(csvCell('-1+1')).toBe("'-1+1")
    expect(csvCell('＝HYPERLINK()')).toBe("'＝HYPERLINK()")
    expect(csvCell('\tcmd')).toBe("'\tcmd")
    expect(csvCell(null)).toBe('')
  })

  it('exporte une ligne par commande avec le total, BOM et ;', () => {
    const csv = ordersCsv([order(), order({ numero: 'CMD-2026-0043', clientType: 'PRO' })])
    expect(csv.startsWith('﻿')).toBe(true)
    const lines = csv.trim().split('\r\n')
    expect(lines).toHaveLength(4)
    expect(lines[1]).toBe(
      '15.11.2026;CMD-2026-0042;FAC-2026-0010;Marie Dupont;Privé;30.00;;10.00;40.00;24.00;6.00;20.0;;'
    )
    expect(lines[3]).toContain('Total;2 commandes')
    expect(lines[3]).toContain('60.00;;20.00;80.00;48.00;12.00;20.0')
  })

  it('signale une ligne sans prix d achat', () => {
    const csv = ordersCsv([
      order({
        items: [
          {
            productId: 'p1',
            productName: 'X',
            quantity: 1,
            unitPriceCents: 3000,
            purchasePriceCents: 0,
          },
        ],
      }),
    ])
    expect(csv.split('\r\n')[1].endsWith(';oui')).toBe(true)
  })

  it('exporte par produit avec les codes promo à part', () => {
    const csv = productsCsv([order({ totalCents: 3700, promoDiscountCents: 300 })])
    const lines = csv.trim().split('\r\n')
    expect(lines[1]).toBe('Turgowy 2023;2;30.00;24.00;6.00;20.0;')
    expect(lines[2]).toBe('Codes promo;;-3.00;;-3.00;;')
    expect(lines[3]).toBe('Total;2;27.00;24.00;3.00;11.1;')
  })
})
