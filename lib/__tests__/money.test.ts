import { describe, it, expect } from 'vitest'
import {
  proUnitPriceCents,
  vatIncludedCents,
  orderVatCents,
  shippingCentsFor,
  formatCHF,
  formatInvoiceAmount,
  chfInputToCents,
  parseScaledInput,
  roundToFiveCents,
  formatScaledInput,
  getInvoicePaymentStatus,
} from '@/lib/money'

describe('lib/money', () => {
  describe('proUnitPriceCents', () => {
    it('calcule correctement le prix pro avec une remise standard', () => {
      // 20 CHF public avec 20% de remise -> 16 CHF
      expect(proUnitPriceCents(2000, 20)).toBe(1600)
    })

    it('arrondit au centime le plus proche', () => {
      // 19.50 CHF avec 15% -> 1950 * 0.85 = 1657.5 -> 1658 centimes
      expect(proUnitPriceCents(1950, 15)).toBe(1658)
    })

    it('retourne le prix public si le taux est 0', () => {
      expect(proUnitPriceCents(2500, 0)).toBe(2500)
    })
  })

  describe('vatIncludedCents & orderVatCents', () => {
    it('calcule la TVA incluse (taux suisse 8.1% = 81 pour-mille)', () => {
      // Montant TTC 108.10 CHF -> TVA 8.10 CHF (810 centimes)
      expect(vatIncludedCents(10810, 81)).toBe(810)
    })

    it('orderVatCents retourne 0 si non assujetti', () => {
      const settings = { vatSubject: false, vatRatePermille: 81 }
      expect(orderVatCents(10810, settings)).toBe(0)
    })

    it('orderVatCents retourne la TVA si assujetti', () => {
      const settings = { vatSubject: true, vatRatePermille: 81 }
      expect(orderVatCents(10810, settings)).toBe(810)
    })
  })

  describe('shippingCentsFor', () => {
    const settings = { shippingCents: 1500, francoCents: 12000 }

    it('offre les frais de port aux clients professionnels', () => {
      expect(shippingCentsFor(5000, true, settings)).toBe(0)
    })

    it('offre les frais de port des que le seuil de franco est atteint', () => {
      expect(shippingCentsFor(12000, false, settings)).toBe(0)
      expect(shippingCentsFor(15000, false, settings)).toBe(0)
    })

    it('facture les frais de port sous le seuil pour les particuliers', () => {
      expect(shippingCentsFor(11900, false, settings)).toBe(1500)
    })
  })

  describe('formatCHF', () => {
    it('formate correctement les montants usuels en francs suisses', () => {
      expect(formatCHF(12900)).toBe('CHF 129.00')
      expect(formatCHF(0)).toBe('CHF 0.00')
      expect(formatCHF(95)).toBe('CHF 0.95')
    })

    it('formate avec separateur suisse pour les milliers', () => {
      expect(formatCHF(1234500)).toBe("CHF 12'345.00")
    })

    it('gere les montants negatifs', () => {
      expect(formatCHF(-1500)).toBe('-CHF 15.00')
    })
  })

  describe('formatInvoiceAmount', () => {
    it('affiche .-- quand il ny a pas de centimes', () => {
      expect(formatInvoiceAmount(19200)).toBe('192.--')
      expect(formatInvoiceAmount(100000)).toBe("1'000.--")
    })

    it('affiche les centimes exacts sinon', () => {
      expect(formatInvoiceAmount(19250)).toBe('192.50')
      expect(formatInvoiceAmount(19205)).toBe('192.05')
    })
  })

  describe('chfInputToCents', () => {
    it('convertit les chaines avec point ou virgule en centimes', () => {
      expect(chfInputToCents('24.50')).toBe(2450)
      expect(chfInputToCents('24,50')).toBe(2450)
      expect(chfInputToCents(24.5)).toBe(2450)
    })

    it('retourne 0 pour les saisies invalides ou negatives', () => {
      expect(chfInputToCents('-10')).toBe(0)
      expect(chfInputToCents('invalide')).toBe(0)
    })

    it("accepte la saisie telle qu'on la dit", () => {
      expect(chfInputToCents('57')).toBe(5700)
      expect(chfInputToCents('57,5')).toBe(5750)
      expect(chfInputToCents("1'250.50")).toBe(125050)
      expect(chfInputToCents('CHF 57.-')).toBe(5700)
      expect(chfInputToCents('10.--')).toBe(1000)
      expect(chfInputToCents(' 0.15 ')).toBe(15)
    })
  })

  describe('parseScaledInput', () => {
    it('convertit sans erreur de flottant', () => {
      expect(parseScaledInput('0.15', 2)).toBe(15)
      expect(parseScaledInput('1.005', 2)).toBe(101)
      expect(parseScaledInput('19.99', 2)).toBe(1999)
      expect(parseScaledInput('.5', 2)).toBe(50)
      expect(parseScaledInput('5.', 2)).toBe(500)
    })

    it('lit un taux de TVA en pour-mille et un entier', () => {
      expect(parseScaledInput('8.1', 1)).toBe(81)
      expect(parseScaledInput('8,1 %', 1)).toBe(81)
      expect(parseScaledInput('12', 0)).toBe(12)
      expect(parseScaledInput('12.6', 0)).toBe(13)
    })

    it('renvoie null pour une saisie vide ou illisible', () => {
      expect(parseScaledInput('', 2)).toBeNull()
      expect(parseScaledInput('.', 2)).toBeNull()
      expect(parseScaledInput('abc', 2)).toBeNull()
      expect(parseScaledInput('1.2.3', 2)).toBeNull()
    })
  })

  describe('roundToFiveCents', () => {
    it('arrondit au 5 centimes le plus proche', () => {
      expect(roundToFiveCents(76)).toBe(75)
      expect(roundToFiveCents(78)).toBe(80)
      expect(roundToFiveCents(7650)).toBe(7650)
      expect(roundToFiveCents(1793)).toBe(1795)
      expect(roundToFiveCents(0)).toBe(0)
    })
  })

  describe('formatScaledInput', () => {
    it('affiche les unites en decimal', () => {
      expect(formatScaledInput(5700, 2)).toBe('57.00')
      expect(formatScaledInput(5, 2)).toBe('0.05')
      expect(formatScaledInput(81, 1)).toBe('8.1')
      expect(formatScaledInput(6, 0)).toBe('6')
    })
  })

  describe('getInvoicePaymentStatus', () => {
    it('indique payee si paidAt est renseigne', () => {
      const order = {
        paidAt: new Date('2026-01-15'),
        paymentMethod: 'twint',
        createdAt: new Date('2026-01-10'),
      }
      const status = getInvoicePaymentStatus(order, 30)
      expect(status.isPaid).toBe(true)
      expect(status.isOverdue).toBe(false)
      expect(status.daysOverdue).toBe(0)
    })

    it('calcule correctement l echeance a 30 jours', () => {
      const order = {
        paidAt: null,
        createdAt: new Date('2026-01-01'),
      }
      const status = getInvoicePaymentStatus(order, 30)
      expect(status.isPaid).toBe(false)
      expect(status.dueDate.toISOString().startsWith('2026-01-31')).toBe(true)
    })
  })
})
