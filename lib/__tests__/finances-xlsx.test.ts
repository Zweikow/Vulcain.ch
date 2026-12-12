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
  const wb = () =>
    read(
      financesWorkbook(2026, [
        order('2026-03-10T10:00:00Z'),
        order('2026-03-20T10:00:00Z'),
        order('2025-12-31T23:30:00Z'), // 1er janvier 2026 à Zurich
        order('2025-06-01T10:00:00Z'), // autre année : ignorée
      ])
    )

  it('crée Résumé, Produits, Quantités et 12 feuilles de mois', () => {
    const { text } = wb()
    const names = [...text('xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])
    expect(names).toEqual([
      'Résumé',
      'Produits',
      'Quantités',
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
    expect(text('xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
  })

  it('relie le résumé aux tableaux des mois par des formules', () => {
    const resume = wb().text('xl/worksheets/sheet1.xml')
    // Mars (ligne 7) : 2 commandes, CA 60.00
    expect(resume).toContain('<c r="B7" s="10"><f>COUNTA(T_Mars[Commande])</f><v>2</v></c>')
    expect(resume).toContain('<f>SUM(T_Mars[CA hors port])</f><v>60</v>')
    // Total (ligne 17) : CA 90.00, marge 18.00, 20 %
    expect(resume).toContain('<f>SUBTOTAL(109,T_Resume[CA hors port])</f><v>90</v>')
    expect(resume).toContain('<f>SUBTOTAL(109,T_Resume[Marge brute])</f><v>18</v>')
    expect(resume).toMatch(/<c r="H17" s="5"><f>[^<]+<\/f><v>0.2<\/v><\/c>/)
    expect(resume).toContain('<drawing r:id="rId2"/>')
  })

  it('pose de vrais tableaux Excel avec colonnes calculées et totaux', () => {
    const { text, files } = wb()
    const tables = Object.keys(files).filter((n) => n.startsWith('xl/tables/'))
    expect(tables).toHaveLength(15)
    const resume = text('xl/tables/table1.xml')
    expect(resume).toContain('name="T_Resume"')
    expect(resume).toContain('ref="A4:I17"')
    expect(resume).toContain('totalsRowCount="1"')
    const mars = tables.map(text).find((x) => x.includes('name="T_Mars"'))!
    expect(mars).toContain('ref="A4:O7"')
    expect(mars).toContain(
      '<calculatedColumnFormula>T_Mars[[#This Row],[CA hors port]]-T_Mars[[#This Row],[Coût achat]]</calculatedColumnFormula>'
    )
    expect(Object.keys(files)).toContain('xl/charts/chart1.xml')
    expect(text('[Content_Types].xml')).toContain('spreadsheetml.table+xml')
  })

  it('remplit les feuilles de mois, y compris les mois vides', () => {
    const { text } = wb()
    const mars = text('xl/worksheets/sheet6.xml')
    expect(mars).toContain('Marie &lt;Dupont&gt; &amp; fils')
    expect(mars).toContain('2 x Turgowy 2023')
    const avril = text('xl/worksheets/sheet7.xml')
    expect(avril).toContain('Aucune commande expédiée en avril 2026.')
    expect(avril).toContain('<tablePart r:id="rId1"/>')
  })
})
