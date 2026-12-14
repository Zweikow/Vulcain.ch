import { describe, it, expect } from 'vitest'
import { proUnitPriceCents, purchaseUnitCents } from '@/lib/money'

describe('purchaseUnitCents (prix d achat figé sur la ligne)', () => {
  it('garde le prix d achat fixe du produit sans taux producteur', () => {
    expect(purchaseUnitCents(900, 1500, null)).toBe(900)
    expect(purchaseUnitCents(900, 1500, undefined)).toBe(900)
  })

  it('Jacques Perritaz, client privé : prix affiché moins 20 %', () => {
    // 18.00 affiché -> 14.40 d'achat
    expect(purchaseUnitCents(0, 1800, 20)).toBe(1440)
  })

  it('Jacques Perritaz, client pro : prix pro moins 20 %', () => {
    const pro = proUnitPriceCents(1800, 20) // 14.40
    // 11.52 arrondi aux 5 centimes
    expect(purchaseUnitCents(0, pro, 20)).toBe(1150)
  })

  it('arrondit aux 5 centimes les plus proches', () => {
    expect(purchaseUnitCents(0, 1295, 20)).toBe(1035) // 10.36
    expect(purchaseUnitCents(0, 7640, 20)).toBe(6110) // Effervescence : 61.12
    expect(purchaseUnitCents(0, 1290, 20)).toBe(1030) // 10.32
    expect(purchaseUnitCents(0, 1297, 20)).toBe(1040) // 10.376
  })

  it('un taux de 0 % rend le tarif entier', () => {
    expect(purchaseUnitCents(500, 1500, 0)).toBe(1500)
  })

  it('ne paie pas une bouteille offerte au producteur en dépôt-vente', () => {
    expect(purchaseUnitCents(0, 1800, 20, true)).toBe(0)
    // Marchandise achetée ferme : la bouteille offerte garde son coût
    expect(purchaseUnitCents(900, 1800, null, true)).toBe(900)
  })
})
