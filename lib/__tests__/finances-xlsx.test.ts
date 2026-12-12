import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { buildXlsx, columnName, escapeXml, excelDate, sheetName } from '@/lib/xlsx'
import { financesWorkbook } from '@/lib/finances-xlsx'
import type { CsvOrder } from '@/lib/finances-csv'

const order = (shippedAt: string, over: Partial<CsvOrder> = {}): CsvOrder => ({
  id: shippedAt,
  numero: 'CMD-2026-0042',
  invoiceNumber: null,
  clientName: 'Marie <Dupont> & fils',
  clientCompany: null,
  clientType: 'PRIVE',
  promoDiscountCents: 0,
  paidAt: null,
  shippedAt: new Date(shippedAt),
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

function read(bytes: Uint8Array) {
  const files = unzipSync(bytes)
  const text = (name: string) => strFromU8(files[name])
  return { files, text }
}

describe('lib/xlsx', () => {
  it('nomme les colonnes comme Excel', () => {
    expect(columnName(0)).toBe('A')
    expect(columnName(25)).toBe('Z')
    expect(columnName(26)).toBe('AA')
  })

  it('échappe le XML et retire les caractères de contrôle', () => {
    expect(escapeXml('a<b>&"c"\u0001')).toBe('a&lt;b&gt;&amp;&quot;c&quot;')
  })

  it('convertit les dates au format Excel', () => {
    expect(excelDate(new Date(Date.UTC(2026, 0, 1)))).toBe(46023)
  })

  it('rend des noms de feuille valides et uniques', () => {
    expect(sheetName('a/b:c')).toBe('a-b-c')
    const { text } = read(
      buildXlsx([
        { name: 'X', rows: [] },
        { name: 'X', rows: [] },
      ])
    )
    expect(text('xl/workbook.xml')).toContain('name="X 2"')
  })

  it('écrit le texte en ligne, jamais comme une formule', () => {
    const { text } = read(buildXlsx([{ name: 'S', rows: [['=1+1', 3.5]] }]))
    const sheet = text('xl/worksheets/sheet1.xml')
    expect(sheet).toContain('t="inlineStr"')
    expect(sheet).not.toContain('<f>')
    expect(sheet).toContain('<v>3.5</v>')
  })
})

describe('lib/finances-xlsx', () => {
  it('crée Résumé, Produits, Quantités et 12 feuilles de mois', () => {
    const { text } = read(
      financesWorkbook(2026, [
        order('2026-03-10T10:00:00Z'),
        order('2026-03-20T10:00:00Z'),
        order('2025-12-31T23:30:00Z'), // 1er janvier 2026 à Zurich
        order('2025-06-01T10:00:00Z'), // autre année : ignorée
      ])
    )
    const wb = text('xl/workbook.xml')
    const names = [...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])
    expect(names).toEqual([
      'Résumé',
      'Produits',
      'Quantités par mois',
      'Janvier',
      'Février',
      'Mars',
      'Avril',
      'Mai',
      'Juin',
      'Juillet',
      'Août',
      'Septembre',
      'Octobre',
      'Novembre',
      'Décembre',
    ])

    const resume = text('xl/worksheets/sheet1.xml')
    // Total : 3 commandes, CA 90.00, port 30.00, coût 72.00, marge 18.00 (20 %)
    expect(resume).toContain('Total 2026')
    expect(resume).toMatch(/<c r="C14" s="3"><v>90<\/v><\/c>/)
    expect(resume).toMatch(/<c r="D14" s="3"><v>30<\/v><\/c>/)
    expect(resume).toMatch(/<c r="G14" s="3"><v>18<\/v><\/c>/)
    expect(resume).toMatch(/<c r="H14" s="5"><v>0.2<\/v><\/c>/)

    const mars = text('xl/worksheets/sheet6.xml')
    expect(mars).toContain('Marie &lt;Dupont&gt; &amp; fils')
    expect(mars).toContain('2 x Turgowy 2023')

    const avril = text('xl/worksheets/sheet7.xml')
    expect(avril).toContain('Aucune commande expédiée en avril 2026.')
  })
})
