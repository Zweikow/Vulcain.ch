import { zipSync, strToU8 } from 'fflate'

/**
 * Écriture d'un classeur Excel (.xlsx) prêt à l'usage : feuilles, formules
 * actives (recalculées à l'ouverture, valeur en cache pour les aperçus),
 * tableaux Excel structurés (filtres, ligne de total, colonnes calculées),
 * mise en forme conditionnelle et graphiques en colonnes.
 *
 * Écrit à la main sur fflate (zip, sans dépendance) plutôt qu'avec exceljs,
 * dont les dépendances traînent des failles connues et qui ne fait pas de
 * graphiques.
 */

export type XlsxStyle =
  | 'text'
  | 'header'
  | 'chf'
  | 'chfBold'
  | 'percent'
  | 'percentBold'
  | 'date'
  | 'bold'
  | 'title'
  | 'note'
  | 'integer'
  | 'integerBold'

export type XlsxValue = string | number | Date | null

/** Une cellule : valeur simple, ou objet avec formule (sans « = ») et valeur en cache. */
export type XlsxCell = XlsxValue | { v?: XlsxValue; f?: string; s?: XlsxStyle }

export type XlsxTableColumn = {
  name: string
  /** Fonction de la ligne de total : somme, nombre, ou formule libre. */
  total?: 'sum' | 'count' | { formula: string; cached: number | string | null }
  totalLabel?: string
  /** Formule de colonne calculée, en références structurées. */
  calculated?: string
}

export type XlsxTable = {
  /** Nom sans espace ni accent, unique dans le classeur (ex. T_Mars). */
  name: string
  /** Coin haut gauche de l'en-tête (ligne et colonne, base 0). */
  row: number
  col: number
  columns: XlsxTableColumn[]
  /** Nombre de lignes de données (au moins 1, une ligne vide si besoin). */
  dataRows: number
  totalsRow: boolean
}

export type XlsxConditional =
  | { type: 'dataBar'; range: string; color: string }
  | { type: 'negativeRed'; range: string }
  | { type: 'colorScale'; range: string }

export type XlsxChart = {
  title: string
  /** Plage de catégories, ex. 'Résumé'!$A$5:$A$16 */
  categories: { ref: string; cache: string[] }
  series: { name: string; ref: string; cache: number[]; color: string }[]
  /** Position : coin haut gauche (colonne, ligne base 0) et taille en cellules. */
  from: { col: number; row: number }
  to: { col: number; row: number }
}

export type XlsxSheet = {
  name: string
  widths?: number[]
  rows: XlsxCell[][]
  /** Lignes figées en haut (ex. 4 : les 4 premières restent visibles). */
  freezeRows?: number
  tables?: XlsxTable[]
  conditionals?: XlsxConditional[]
  charts?: XlsxChart[]
}

const STYLE_INDEX: Record<XlsxStyle, number> = {
  text: 0,
  header: 1,
  chf: 2,
  chfBold: 3,
  percent: 4,
  percentBold: 5,
  date: 6,
  bold: 7,
  title: 8,
  note: 9,
  integer: 10,
  integerBold: 11,
}

// CHF avec négatifs en rouge, pourcentage à une décimale, date suisse
const CHF_FORMAT = '&quot;CHF &quot;#,##0.00;[Red]&quot;-CHF &quot;#,##0.00'

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="${CHF_FORMAT}"/><numFmt numFmtId="165" formatCode="0.0%;[Red]-0.0%"/><numFmt numFmtId="166" formatCode="dd.mm.yyyy"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="16"/><color rgb="FF153243"/><name val="Calibri"/><family val="2"/></font><font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="1"><dxf><font><color rgb="FFC62828"/></font></dxf></dxfs>
</styleSheet>`

export function escapeXml(s: string): string {
  return (
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      // Caractères de contrôle interdits en XML 1.0
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  )
}

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1
  let name = ''
  while (n > 0) {
    const r = (n - 1) % 26
    name = String.fromCharCode(65 + r) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

/** Référence A1 depuis ligne et colonne en base 0. */
export function cellRef(row: number, col: number): string {
  return `${columnName(col)}${row + 1}`
}

/** Date Excel (jours depuis le 30.12.1899), sur le jour civil UTC fourni. */
export function excelDate(date: Date): number {
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  return (day - Date.UTC(1899, 11, 30)) / 86400000
}

/** Nom de feuille valide : 31 caractères au plus, sans : \ / ? * [ ]. */
export function sheetName(name: string): string {
  return name.replace(/[:\\/?*[\]]/g, '-').slice(0, 31) || 'Feuille'
}

/** Référence à une feuille dans une formule : 'Nom'! (apostrophes doublées). */
export function sheetRef(name: string): string {
  return `'${name.replace(/'/g, "''")}'!`
}

function valueXml(ref: string, s: string, value: XlsxValue, style?: XlsxStyle): string {
  if (value === null || value === undefined || value === '') {
    return s ? `<c r="${ref}"${s}/>` : ''
  }
  if (value instanceof Date) {
    return `<c r="${ref}" s="${STYLE_INDEX[style ?? 'date']}"><v>${excelDate(value)}</v></c>`
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `<c r="${ref}"${s}><v>${value}</v></c>` : ''
  }
  // Texte en ligne : jamais interprété comme une formule par Excel
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
}

function cellXml(cell: XlsxCell, ref: string): string {
  if (cell === null || cell === undefined) return ''
  if (typeof cell !== 'object' || cell instanceof Date) return valueXml(ref, '', cell)
  const s = cell.s ? ` s="${STYLE_INDEX[cell.s]}"` : ''
  if (!cell.f) return valueXml(ref, s, cell.v ?? null, cell.s)
  const f = `<f>${escapeXml(cell.f)}</f>`
  const v = cell.v
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}>${f}<v>${v}</v></c>`
  if (typeof v === 'string') return `<c r="${ref}"${s} t="str">${f}<v>${escapeXml(v)}</v></c>`
  return `<c r="${ref}"${s}>${f}</c>`
}

function tableRange(t: XlsxTable): string {
  const last = t.row + t.dataRows + (t.totalsRow ? 1 : 0)
  return `${cellRef(t.row, t.col)}:${cellRef(last, t.col + t.columns.length - 1)}`
}

function tableXml(t: XlsxTable, id: number): string {
  const ref = tableRange(t)
  const filterRef = `${cellRef(t.row, t.col)}:${cellRef(t.row + t.dataRows, t.col + t.columns.length - 1)}`
  const cols = t.columns
    .map((c, i) => {
      const attrs = [`id="${i + 1}"`, `name="${escapeXml(c.name)}"`]
      let inner = ''
      if (c.totalLabel) attrs.push(`totalsRowLabel="${escapeXml(c.totalLabel)}"`)
      if (c.total === 'sum') attrs.push('totalsRowFunction="sum"')
      else if (c.total === 'count') attrs.push('totalsRowFunction="count"')
      else if (c.total) {
        attrs.push('totalsRowFunction="custom"')
        inner += `<totalsRowFormula>${escapeXml(c.total.formula)}</totalsRowFormula>`
      }
      if (c.calculated) {
        inner = `<calculatedColumnFormula>${escapeXml(c.calculated)}</calculatedColumnFormula>${inner}`
      }
      return inner
        ? `<tableColumn ${attrs.join(' ')}>${inner}</tableColumn>`
        : `<tableColumn ${attrs.join(' ')}/>`
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${t.name}" displayName="${t.name}" ref="${ref}"${t.totalsRow ? ' totalsRowCount="1"' : ' totalsRowShown="0"'}><autoFilter ref="${filterRef}"/><tableColumns count="${t.columns.length}">${cols}</tableColumns><tableStyleInfo name="TableStyleMedium7" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`
}

function conditionalXml(list: XlsxConditional[]): string {
  return list
    .map((c, i) => {
      const p = i + 1
      if (c.type === 'dataBar') {
        return `<conditionalFormatting sqref="${c.range}"><cfRule type="dataBar" priority="${p}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="${c.color}"/></dataBar></cfRule></conditionalFormatting>`
      }
      if (c.type === 'colorScale') {
        return `<conditionalFormatting sqref="${c.range}"><cfRule type="colorScale" priority="${p}"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFFFFFF"/><color rgb="FF7BC47F"/></colorScale></cfRule></conditionalFormatting>`
      }
      return `<conditionalFormatting sqref="${c.range}"><cfRule type="cellIs" dxfId="0" priority="${p}" operator="lessThan"><formula>0</formula></cfRule></conditionalFormatting>`
    })
    .join('')
}

function sheetXml(sheet: XlsxSheet, tableIds: number[], hasDrawing: boolean): string {
  const freeze = sheet.freezeRows
    ? `<pane ySplit="${sheet.freezeRows}" topLeftCell="A${sheet.freezeRows + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${sheet.freezeRows + 1}" sqref="A${sheet.freezeRows + 1}"/>`
    : ''
  const cols = sheet.widths?.length
    ? `<cols>${sheet.widths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
        .join('')}</cols>`
    : ''
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row.map((cell, c) => cellXml(cell, cellRef(r, c))).join('')
      return cells ? `<row r="${r + 1}">${cells}</row>` : ''
    })
    .join('')
  const cond = conditionalXml(sheet.conditionals ?? [])
  // Les relations : rId1..n pour les tableaux, puis le dessin
  const drawing = hasDrawing ? `<drawing r:id="rId${tableIds.length + 1}"/>` : ''
  const tableParts = tableIds.length
    ? `<tableParts count="${tableIds.length}">${tableIds.map((_, i) => `<tablePart r:id="rId${i + 1}"/>`).join('')}</tableParts>`
    : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0">${freeze}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData>${cond}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>${drawing}${tableParts}</worksheet>`
}

function drawingXml(charts: XlsxChart[], firstChartRel: number): string {
  const anchors = charts
    .map(
      (c, i) =>
        `<xdr:twoCellAnchor><xdr:from><xdr:col>${c.from.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.from.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${c.to.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.to.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Graphique ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${firstChartRel + i}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`
}

function chartXml(chart: XlsxChart): string {
  const cat = `<c:cat><c:strRef><c:f>${escapeXml(chart.categories.ref)}</c:f><c:strCache><c:ptCount val="${chart.categories.cache.length}"/>${chart.categories.cache
    .map((v, i) => `<c:pt idx="${i}"><c:v>${escapeXml(v)}</c:v></c:pt>`)
    .join('')}</c:strCache></c:strRef></c:cat>`
  const series = chart.series
    .map(
      (s, i) =>
        `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${escapeXml(s.name)}</c:v></c:tx><c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${cat}<c:val><c:numRef><c:f>${escapeXml(s.ref)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${s.cache.length}"/>${s.cache
          .map((v, j) => `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`)
          .join('')}</c:numCache></c:numRef></c:val></c:ser>`
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1400" b="1"/></a:pPr><a:r><a:rPr lang="fr-CH" sz="1400" b="1"/><a:t>${escapeXml(chart.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}<c:gapWidth val="60"/><c:axId val="1001"/><c:axId val="1002"/></c:barChart><c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="1002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx><c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="1001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** Construit le classeur et rend les octets du fichier .xlsx. */
export function buildXlsx(sheets: XlsxSheet[]): Uint8Array {
  const names = new Set<string>()
  const safeSheets = sheets.map((sheet) => {
    let name = sheetName(sheet.name)
    for (let i = 2; names.has(name.toLowerCase()); i++) name = sheetName(`${sheet.name} ${i}`)
    names.add(name.toLowerCase())
    return { ...sheet, name }
  })

  const files: Record<string, Uint8Array> = {}
  const overrides: string[] = []
  let tableId = 0
  let chartId = 0
  let drawingId = 0

  safeSheets.forEach((sheet, i) => {
    const n = i + 1
    const rels: string[] = []
    const tableIds: number[] = []
    for (const t of sheet.tables ?? []) {
      tableId++
      tableIds.push(tableId)
      files[`xl/tables/table${tableId}.xml`] = strToU8(tableXml(t, tableId))
      overrides.push(
        `<Override PartName="/xl/tables/table${tableId}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`
      )
      rels.push(
        `<Relationship Id="rId${rels.length + 1}" Type="${REL}/table" Target="../tables/table${tableId}.xml"/>`
      )
    }
    const charts = sheet.charts ?? []
    if (charts.length) {
      drawingId++
      rels.push(
        `<Relationship Id="rId${rels.length + 1}" Type="${REL}/drawing" Target="../drawings/drawing${drawingId}.xml"/>`
      )
      const drawingRels: string[] = []
      charts.forEach((chart) => {
        chartId++
        files[`xl/charts/chart${chartId}.xml`] = strToU8(chartXml(chart))
        overrides.push(
          `<Override PartName="/xl/charts/chart${chartId}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`
        )
        drawingRels.push(
          `<Relationship Id="rId${drawingRels.length + 1}" Type="${REL}/chart" Target="../charts/chart${chartId}.xml"/>`
        )
      })
      files[`xl/drawings/drawing${drawingId}.xml`] = strToU8(drawingXml(charts, 1))
      files[`xl/drawings/_rels/drawing${drawingId}.xml.rels`] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawingRels.join('')}</Relationships>`
      )
      overrides.push(
        `<Override PartName="/xl/drawings/drawing${drawingId}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`
      )
    }
    if (rels.length) {
      files[`xl/worksheets/_rels/sheet${n}.xml.rels`] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`
      )
    }
    files[`xl/worksheets/sheet${n}.xml`] = strToU8(sheetXml(sheet, tableIds, charts.length > 0))
    overrides.push(
      `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
  })

  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides.join('')}</Types>`)
  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  // fullCalcOnLoad : Excel recalcule toutes les formules à l'ouverture
  files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${safeSheets
    .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`)
  files['xl/_rels/workbook.xml.rels'] =
    strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safeSheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join(
        ''
      )}<Relationship Id="rId${safeSheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`)
  files['xl/styles.xml'] = strToU8(STYLES_XML)

  return zipSync(files, { level: 6 })
}
