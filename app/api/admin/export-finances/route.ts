import { NextRequest, NextResponse } from 'next/server'
import { requireCapability } from '@/lib/guards'
import { can } from '@/lib/permissions'
import { isFinancePeriod, type FinancePeriod } from '@/lib/finances'
import { getFinanceOrders } from '@/lib/finances-data'
import { CSV_VIEWS, ordersCsv, productsCsv, type CsvView } from '@/lib/finances-csv'

const ISO_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' })

/** Export CSV de l'onglet Finances : par commande ou par produit, sur la période choisie. */
export async function GET(request: NextRequest) {
  await requireCapability(can.seeFinances)

  const params = request.nextUrl.searchParams
  const rawPeriod = params.get('periode')
  const period: FinancePeriod = isFinancePeriod(rawPeriod) ? rawPeriod : 'MOIS'
  const rawView = params.get('vue')
  const view: CsvView = CSV_VIEWS.includes(rawView as CsvView) ? (rawView as CsvView) : 'commandes'

  const { orders, start, end } = await getFinanceOrders(period)
  const csv = view === 'produits' ? productsCsv(orders) : ordersCsv(orders)

  // Bornes lisibles : la fin est exclusive, on affiche le dernier jour inclus
  const lastDay = new Date(end.getTime() - 1)
  const filename = `finances_${view}_${ISO_DATE.format(start)}_au_${ISO_DATE.format(lastDay)}.csv`

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
