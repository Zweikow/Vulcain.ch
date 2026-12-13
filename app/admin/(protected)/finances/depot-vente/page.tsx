import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { getSettings } from '@/lib/settings'
import { requireCapability } from '@/lib/guards'
import { can } from '@/lib/permissions'
import { deliveryNoteSender } from '@/lib/delivery-note'
import { zurichYearMonth } from '@/lib/finances'
import {
  clampToFirstMonth,
  FIRST_STATEMENT_MONTH,
  formatMonthKey,
  parseMonth,
  statementDueDate,
  statementReference,
} from '@/lib/depot-vente'
import {
  getConsignmentAccount,
  getConsignmentProducers,
  getConsignmentStatement,
  getProducerProducts,
  getSampleExits,
} from '@/lib/depot-vente-data'
import { DepotVenteSamples } from '@/components/admin/DepotVenteSamples'
import { DepotVentePayments } from '@/components/admin/DepotVentePayments'
import { MONTH_NAMES } from '@/lib/finances-xlsx'
import { DecompteDocument } from '@/components/admin/DecompteDocument'
import { BonLivraisonPrintStyles } from '@/components/admin/BonLivraisonDocument'
import { PrintButton } from '@/components/admin/PrintButton'

export const dynamic = 'force-dynamic'

const monthLabel = (year: number, month: number) => `${MONTH_NAMES[month].toLowerCase()} ${year}`

export default async function DepotVentePage({
  searchParams,
}: {
  searchParams: Promise<{ producteur?: string; mois?: string }>
}) {
  await requireCapability(can.seeFinances)
  const params = await searchParams

  const [producers, settings] = await Promise.all([getConsignmentProducers(), getSettings()])

  // Par défaut : le mois précédent, celui qu'on règle à la fin du mois en cours
  const now = zurichYearMonth(new Date())
  const previous = { year: now.month === 0 ? now.year - 1 : now.year, month: (now.month + 11) % 12 }
  const { year, month } = clampToFirstMonth(parseMonth(params.mois) ?? previous)
  const producer = producers.find((p) => p.id === params.producteur) ?? producers[0]

  // Du mois en cours au premier décompte officiel, du plus récent au plus ancien
  const first = FIRST_STATEMENT_MONTH.year * 12 + FIRST_STATEMENT_MONTH.month
  const count = Math.max(1, now.year * 12 + now.month - first + 1)
  const months = Array.from({ length: count }, (_, i) => {
    const m = now.month - i
    const y = now.year + Math.floor(m / 12)
    const mm = ((m % 12) + 12) % 12
    return { key: formatMonthKey(y, mm), label: monthLabel(y, mm) }
  })

  const back = (
    <Link
      href="/admin/finances"
      className="text-sm text-text-secondary hover:underline dark:text-text-secondary-dark"
    >
      <ArrowLeft className="inline-block h-[1em] w-[1em] align-[-0.125em]" /> Finances
    </Link>
  )

  if (!producer) {
    return (
      <div className="card mx-auto flex max-w-xl flex-col items-start gap-3 p-6">
        {back}
        <h1 className="font-display text-xl font-semibold text-text-primary dark:text-text-primary-dark">
          Aucun producteur en dépôt-vente
        </h1>
        <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
          Un producteur payé en pourcentage du prix de vente (fiche producteur) apparaît ici.
        </p>
      </div>
    )
  }

  const exits = await getSampleExits(producer.id, year, month)
  const [statement, account, products] = await Promise.all([
    getConsignmentStatement(producer.id, year, month, exits),
    getConsignmentAccount(producer.id, clampToFirstMonth(now)),
    getProducerProducts(producer.id),
  ])
  // Date proposée pour un échantillon : aujourd'hui si le mois affiché est le mois en cours
  const todayKey = new Date().toISOString().slice(0, 10)
  const defaultSampleDate = todayKey.startsWith(formatMonthKey(year, month))
    ? todayKey
    : `${formatMonthKey(year, month)}-01`
  const selectedKey = formatMonthKey(year, month)
  // Reste à payer sur les décomptes antérieurs au mois affiché
  const previousBalanceCents = account.ledger
    .filter((r) => r.key < selectedKey)
    .reduce((n, r) => n + r.balanceCents, 0)
  const selectedBalance = account.ledger.find((r) => r.key === selectedKey)?.balanceCents ?? 0
  const reference = statementReference(producer.name, year, month)
  const lastDay = new Date(Date.UTC(year, month + 1, 0))

  return (
    <div className="flex flex-col gap-4">
      <form
        method="get"
        className="mx-auto flex w-full max-w-[210mm] flex-wrap items-end justify-between gap-3 print:hidden"
      >
        <div className="flex flex-wrap items-end gap-3">
          {back}
          <label className="flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            Producteur
            <select name="producteur" defaultValue={producer.id} className="input-field text-sm">
              {producers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            Mois
            <select
              name="mois"
              defaultValue={formatMonthKey(year, month)}
              className="input-field text-sm"
            >
              {months.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-secondary text-sm">
            Afficher
          </button>
        </div>
        <PrintButton />
      </form>
      <p className="mx-auto w-full max-w-[210mm] text-xs text-text-secondary dark:text-text-secondary-dark print:hidden">
        Pour le PDF, choisissez « Imprimer » puis « Enregistrer au format PDF ». Nom conseillé :{' '}
        <span className="font-mono">{reference}.pdf</span>
      </p>
      {statement.missingCostLines > 0 && (
        <div className="card mx-auto w-full max-w-[210mm] border-[#F3D5D5] bg-[#FDF2F2] p-3 text-sm text-[#C62828] dark:border-[#5a2a2a] dark:bg-[#2a1717] dark:text-[#EF5350] print:hidden">
          {statement.missingCostLines} ligne{statement.missingCostLines > 1 ? 's' : ''} vendue
          {statement.missingCostLines > 1 ? 's' : ''} sans prix d&apos;achat (CHF 0.00) : le total
          dû est trop bas. Corrigez le prix d&apos;achat de ces commandes avant d&apos;envoyer le
          décompte.
        </div>
      )}
      <div className="bon-livraison-shell mx-auto">
        <DecompteDocument
          sender={deliveryNoteSender(settings)}
          producerName={producer.name}
          discountPercent={producer.discountPercent}
          reference={reference}
          monthLabel={monthLabel(year, month)}
          periodStart={new Date(Date.UTC(year, month, 1))}
          periodEnd={lastDay}
          dueDate={statementDueDate(year, month)}
          issuedAt={new Date()}
          statement={statement}
          previousBalanceCents={previousBalanceCents}
        />
      </div>
      <DepotVenteSamples
        products={products}
        exits={(exits ?? []).map((x) => ({ ...x, date: x.date.toISOString() }))}
        available={exits !== null}
        defaultDate={defaultSampleDate}
        monthLabel={monthLabel(year, month)}
      />
      <DepotVentePayments
        producerId={producer.id}
        selectedMonth={selectedKey}
        ledger={account.ledger.map((r) => ({ ...r, label: monthLabel(r.year, r.month) })).reverse()}
        payments={account.payments.map((p) => ({ ...p, paidAt: p.paidAt.toISOString() }))}
        available={account.paymentsAvailable}
        suggestedCents={Math.max(0, selectedBalance)}
      />
      <BonLivraisonPrintStyles />
      <title>{reference}</title>
    </div>
  )
}
