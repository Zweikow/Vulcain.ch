import { NextRequest, NextResponse } from 'next/server'
import { requireCapability } from '@/lib/guards'
import { can } from '@/lib/permissions'
import { zurichYearMonth } from '@/lib/finances'
import { getFinanceOrdersForYear } from '@/lib/finances-data'
import { financesWorkbook } from '@/lib/finances-xlsx'

/**
 * Classeur Excel de l'année : résumé mensuel, produits, quantités par mois et
 * une feuille par mois. GET /api/admin/export-finances/excel?annee=2026
 */
export async function GET(request: NextRequest) {
  await requireCapability(can.seeFinances)

  const currentYear = zurichYearMonth(new Date()).year
  const raw = Number(request.nextUrl.searchParams.get('annee'))
  const year = Number.isInteger(raw) && raw >= 2020 && raw <= currentYear ? raw : currentYear

  const orders = await getFinanceOrdersForYear(year)
  const bytes = financesWorkbook(year, orders)

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="finances_drinkcider_${year}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  })
}
