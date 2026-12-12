import Link from 'next/link'
import { ArrowDown } from 'lucide-react'
import { formatCHF } from '@/lib/money'
import {
  FINANCE_PERIODS,
  formatPermille,
  isFinancePeriod,
  periodRange,
  zurichYearMonth,
  type FinancePeriod,
  type MonthRow,
} from '@/lib/finances'
import { getFinances, type FinancesData } from '@/lib/finances-data'
import { requireCapability } from '@/lib/guards'
import { can } from '@/lib/permissions'
import {
  AlertCircleIcon,
  CoinsIcon,
  MarginIcon,
  RevenueIcon,
  TruckIcon,
} from '@/components/admin/AdminIcons'

export const metadata = { title: 'Finances' }

const EMPTY: FinancesData = {
  summary: {
    orderCount: 0,
    revenueCents: 0,
    shippingCents: 0,
    costCents: 0,
    grossMarginCents: 0,
    marginPermille: null,
    missingCostLines: 0,
    missingCostRevenueCents: 0,
  },
  months: [],
  products: [],
  promoCents: 0,
  missingCostProducts: [],
}

function marginClass(cents: number) {
  if (cents < 0) return 'text-text-error'
  return 'text-text-primary dark:text-text-primary-dark'
}

export default async function FinancesPage({
  searchParams,
}: {
  searchParams: Promise<{ periode?: string }>
}) {
  await requireCapability(can.seeFinances)

  const { periode: raw } = await searchParams
  const periode: FinancePeriod = isFinancePeriod(raw) ? raw : 'MOIS'

  let data = EMPTY
  let unavailable = false
  try {
    data = await getFinances(periode)
  } catch (error) {
    console.warn('Données financières indisponibles', error)
    unavailable = true
  }

  const s = data.summary
  const kpis = [
    {
      label: "Chiffre d'affaires",
      icon: RevenueIcon,
      value: formatCHF(s.revenueCents),
      detail:
        s.orderCount === 0
          ? 'aucune expédition sur la période'
          : `${s.orderCount} commande${s.orderCount > 1 ? 's' : ''} expédiée${s.orderCount > 1 ? 's' : ''}, hors port`,
    },
    {
      label: 'Coût des marchandises',
      icon: CoinsIcon,
      value: formatCHF(s.costCents),
      detail: "au prix d'achat figé sur chaque commande",
    },
    {
      label: 'Marge brute',
      icon: MarginIcon,
      value: formatCHF(s.grossMarginCents),
      detail: `${formatPermille(s.marginPermille)} du chiffre d'affaires`,
    },
    {
      label: 'Port facturé',
      icon: TruckIcon,
      value: formatCHF(s.shippingCents),
      detail: 'reversé au transporteur, hors marge',
    },
  ]

  const periodLabel = FINANCE_PERIODS.find((p) => p.value === periode)?.label ?? ''
  // Le classeur Excel couvre l'année civile de la période affichée
  const exportYear = zurichYearMonth(periodRange(periode).start).year

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-[26px] font-semibold text-text-primary dark:text-text-primary-dark">
            Finances
          </h1>
          <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
            Ventes, coût d&apos;achat et marge des commandes expédiées, à leur date
            d&apos;expédition
          </p>
        </div>
        <div className="flex min-w-0 flex-col items-stretch gap-3 md:items-end">
          <nav
            aria-label="Période"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:justify-end md:overflow-visible md:px-0 md:pb-0"
          >
            {FINANCE_PERIODS.map(({ value, label }) => (
              <Link
                key={value}
                href={`/admin/finances?periode=${value}`}
                aria-current={periode === value ? 'page' : undefined}
                className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  periode === value
                    ? 'bg-primary text-text-on-primary'
                    : 'border border-border bg-bg-card text-text-secondary hover:bg-primary/10 dark:border-border-dark dark:bg-bg-card-dark dark:text-text-secondary-dark'
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2 text-xs md:justify-end">
            <a
              href={`/api/admin/export-finances/excel?annee=${exportYear}`}
              className="flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 font-semibold text-text-on-primary shadow-sm transition-colors hover:bg-primary/90"
            >
              <ArrowDown className="h-3 w-3" aria-hidden /> Excel {exportYear}
            </a>
            <Link
              href="/admin/finances/depot-vente"
              className="flex items-center gap-1 rounded-md border border-border bg-bg-page px-2 py-1 font-medium text-text-secondary shadow-sm transition-colors hover:text-primary-text dark:border-border-dark dark:bg-bg-page-dark dark:text-text-secondary-dark"
            >
              Décompte dépôt-vente
            </Link>
            <span className="text-text-tertiary dark:text-text-tertiary-dark">CSV :</span>
            {[
              { vue: 'commandes', label: 'par commande' },
              { vue: 'produits', label: 'par produit' },
            ].map(({ vue, label }) => (
              <a
                key={vue}
                href={`/api/admin/export-finances?periode=${periode}&vue=${vue}`}
                className="flex items-center gap-1 rounded-md border border-border bg-bg-page px-2 py-1 font-medium text-text-secondary shadow-sm transition-colors hover:text-primary-text dark:border-border-dark dark:bg-bg-page-dark dark:text-text-secondary-dark"
              >
                <ArrowDown className="h-3 w-3" aria-hidden /> {label}
              </a>
            ))}
          </div>
        </div>
      </div>

      {unavailable && (
        <div className="card mb-6 border-[#F3D5D5] bg-[#FDF2F2] p-4 text-sm text-[#C62828] dark:border-[#5a2a2a] dark:bg-[#2a1717] dark:text-[#EF5350]">
          Les données sont momentanément indisponibles. Vérifiez la connexion à la base.
        </div>
      )}

      {(s.missingCostLines > 0 || data.missingCostProducts.length > 0) && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-[#FFB300]/30 bg-[#FFF8E1] p-4 text-sm text-text-warning dark:bg-[#3d2a0a] dark:text-[#FF9800]"
        >
          <p className="flex items-center gap-2 font-semibold">
            <AlertCircleIcon className="h-4 w-4 shrink-0" />
            Prix d&apos;achat manquants
          </p>
          {s.missingCostLines > 0 && (
            <p className="mt-1">
              {s.missingCostLines} ligne{s.missingCostLines > 1 ? 's' : ''} vendue
              {s.missingCostLines > 1 ? 's' : ''} sur la période sans prix d&apos;achat (
              <span className="tabular">{formatCHF(s.missingCostRevenueCents)}</span> de ventes) :
              la marge affichée est surestimée d&apos;autant.
            </p>
          )}
          {data.missingCostProducts.length > 0 && (
            <p className="mt-1">
              {data.missingCostProducts.length} produit
              {data.missingCostProducts.length > 1 ? 's' : ''} du catalogue sans prix d&apos;achat :{' '}
              {data.missingCostProducts
                .slice(0, 8)
                .map((p) => p.name)
                .join(', ')}
              {data.missingCostProducts.length > 8 ? '...' : ''}.{' '}
              <Link href="/admin/produits" className="font-medium underline">
                Compléter dans Produits
              </Link>
            </p>
          )}
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <div key={kpi.label} className="card flex min-w-0 flex-col justify-between p-3 md:p-5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-text-tertiary dark:text-text-tertiary-dark">
                  {kpi.label}
                </span>
                <div className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-text dark:bg-primary/15 sm:flex">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="tabular mt-2 truncate font-display text-lg font-semibold text-text-primary dark:text-text-primary-dark md:text-2xl">
                {kpi.value}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-text-secondary dark:text-text-secondary-dark md:mt-2 md:text-xs">
                {kpi.detail}
              </p>
            </div>
          )
        })}
      </div>

      <section className="card mb-6 p-4 md:p-5">
        <h2 className="mb-4 text-[16px] font-semibold text-text-primary dark:text-text-primary-dark">
          Mois par mois
        </h2>
        <MonthChart months={data.months} />
        <ul className="mt-5 divide-y divide-border/60 dark:divide-border-dark/60 md:hidden">
          {[...data.months].reverse().map((m) => (
            <li key={m.key} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium capitalize text-text-primary dark:text-text-primary-dark">
                  {m.label}
                </span>
                <span
                  className={`tabular text-sm font-semibold ${marginClass(m.grossMarginCents)}`}
                >
                  {formatCHF(m.grossMarginCents)}
                  {m.missingCostLines > 0 && <span className="ml-0.5 text-text-warning">*</span>}
                </span>
              </div>
              <div className="tabular mt-0.5 flex justify-between gap-3 text-xs text-text-secondary dark:text-text-secondary-dark">
                <span>
                  {m.orderCount} cmd · CA {formatCHF(m.revenueCents)}
                  {m.shippingCents > 0 ? ` · port ${formatCHF(m.shippingCents)}` : ''}
                </span>
                <span>{formatPermille(m.marginPermille)}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-6 hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-text-tertiary dark:border-border-dark dark:text-text-tertiary-dark">
                <th className="py-2 pr-3 font-semibold">Mois</th>
                <th className="py-2 pr-3 text-right font-semibold">Commandes</th>
                <th className="py-2 pr-3 text-right font-semibold">CA</th>
                <th className="py-2 pr-3 text-right font-semibold">Coût</th>
                <th className="py-2 pr-3 text-right font-semibold">Marge brute</th>
                <th className="py-2 pr-3 text-right font-semibold">Marge</th>
                <th className="py-2 text-right font-semibold">Port facturé</th>
              </tr>
            </thead>
            <tbody>
              {[...data.months].reverse().map((m) => (
                <tr
                  key={m.key}
                  className="border-b border-border/60 last:border-0 dark:border-border-dark/60"
                >
                  <td className="py-2 pr-3 capitalize text-text-primary dark:text-text-primary-dark">
                    {m.label}
                  </td>
                  <td className="tabular py-2 pr-3 text-right">{m.orderCount}</td>
                  <td className="tabular py-2 pr-3 text-right">{formatCHF(m.revenueCents)}</td>
                  <td className="tabular py-2 pr-3 text-right">{formatCHF(m.costCents)}</td>
                  <td
                    className={`tabular py-2 pr-3 text-right font-medium ${marginClass(m.grossMarginCents)}`}
                  >
                    {formatCHF(m.grossMarginCents)}
                    {m.missingCostLines > 0 && (
                      <span
                        className="ml-1 text-text-warning"
                        title="Des lignes vendues ce mois n'ont pas de prix d'achat"
                      >
                        *
                      </span>
                    )}
                  </td>
                  <td className="tabular py-2 pr-3 text-right">
                    {formatPermille(m.marginPermille)}
                  </td>
                  <td className="tabular py-2 text-right">{formatCHF(m.shippingCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="mb-1 text-[16px] font-semibold text-text-primary dark:text-text-primary-dark">
          Par produit
        </h2>
        <p className="mb-4 text-xs text-text-secondary dark:text-text-secondary-dark">
          {periodLabel}, classé par marge brute. Prix de vente remise pro comprise.
        </p>
        {data.products.length === 0 ? (
          <p className="text-sm text-text-tertiary dark:text-text-tertiary-dark">
            Aucune vente expédiée sur la période.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-border/60 dark:divide-border-dark/60 md:hidden">
              {data.products.map((p) => (
                <li
                  key={p.productId}
                  className={`-mx-2 rounded px-2 py-2.5 ${p.missingCost ? 'bg-[#FFF8E1] dark:bg-[#3d2a0a]' : ''}`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-sm text-text-primary dark:text-text-primary-dark">
                      {p.productName}
                    </span>
                    <span
                      className={`tabular shrink-0 text-sm font-semibold ${marginClass(p.grossMarginCents)}`}
                    >
                      {formatCHF(p.grossMarginCents)}
                    </span>
                  </div>
                  <div className="tabular mt-0.5 flex justify-between gap-3 text-xs text-text-secondary dark:text-text-secondary-dark">
                    <span>
                      {p.quantity} × · CA {formatCHF(p.revenueCents)} · coût{' '}
                      {formatCHF(p.costCents)}
                    </span>
                    <span>{formatPermille(p.marginPermille)}</span>
                  </div>
                  {p.missingCost && (
                    <p className="mt-0.5 text-xs font-medium text-text-warning dark:text-[#FF9800]">
                      prix d&apos;achat manquant
                    </p>
                  )}
                </li>
              ))}
              {data.promoCents > 0 && (
                <li className="tabular flex justify-between py-2.5 text-sm text-text-secondary dark:text-text-secondary-dark">
                  <span>Codes promo</span>
                  <span>-{formatCHF(data.promoCents)}</span>
                </li>
              )}
              <li className="pt-3">
                <div className="tabular flex justify-between text-sm font-semibold text-text-primary dark:text-text-primary-dark">
                  <span>Total</span>
                  <span className={marginClass(s.grossMarginCents)}>
                    {formatCHF(s.grossMarginCents)}
                  </span>
                </div>
                <div className="tabular mt-0.5 flex justify-between text-xs text-text-secondary dark:text-text-secondary-dark">
                  <span>
                    CA {formatCHF(s.revenueCents)} · coût {formatCHF(s.costCents)}
                  </span>
                  <span>{formatPermille(s.marginPermille)}</span>
                </div>
              </li>
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-text-tertiary dark:border-border-dark dark:text-text-tertiary-dark">
                    <th className="py-2 pr-3 font-semibold">Produit</th>
                    <th className="py-2 pr-3 text-right font-semibold">Qté</th>
                    <th className="py-2 pr-3 text-right font-semibold">CA</th>
                    <th className="py-2 pr-3 text-right font-semibold">Coût</th>
                    <th className="py-2 pr-3 text-right font-semibold">Marge brute</th>
                    <th className="py-2 text-right font-semibold">Marge</th>
                  </tr>
                </thead>
                <tbody>
                  {data.products.map((p) => (
                    <tr
                      key={p.productId}
                      className={`border-b border-border/60 last:border-0 dark:border-border-dark/60 ${
                        p.missingCost ? 'bg-[#FFF8E1] dark:bg-[#3d2a0a]' : ''
                      }`}
                    >
                      <td className="py-2 pr-3 text-text-primary dark:text-text-primary-dark">
                        {p.productName}
                        {p.missingCost && (
                          <span className="ml-2 text-xs font-medium text-text-warning dark:text-[#FF9800]">
                            prix d&apos;achat manquant
                          </span>
                        )}
                      </td>
                      <td className="tabular py-2 pr-3 text-right">{p.quantity}</td>
                      <td className="tabular py-2 pr-3 text-right">{formatCHF(p.revenueCents)}</td>
                      <td className="tabular py-2 pr-3 text-right">{formatCHF(p.costCents)}</td>
                      <td
                        className={`tabular py-2 pr-3 text-right font-medium ${marginClass(p.grossMarginCents)}`}
                      >
                        {formatCHF(p.grossMarginCents)}
                      </td>
                      <td className="tabular py-2 text-right">
                        {formatPermille(p.marginPermille)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="text-text-secondary dark:text-text-secondary-dark">
                  {data.promoCents > 0 && (
                    <tr className="border-t border-border dark:border-border-dark">
                      <td className="py-2 pr-3" colSpan={2}>
                        Codes promo
                      </td>
                      <td className="tabular py-2 pr-3 text-right">
                        -{formatCHF(data.promoCents)}
                      </td>
                      <td />
                      <td className="tabular py-2 pr-3 text-right">
                        -{formatCHF(data.promoCents)}
                      </td>
                      <td />
                    </tr>
                  )}
                  <tr className="border-t border-border font-semibold text-text-primary dark:border-border-dark dark:text-text-primary-dark">
                    <td className="py-2 pr-3" colSpan={2}>
                      Total
                    </td>
                    <td className="tabular py-2 pr-3 text-right">{formatCHF(s.revenueCents)}</td>
                    <td className="tabular py-2 pr-3 text-right">{formatCHF(s.costCents)}</td>
                    <td
                      className={`tabular py-2 pr-3 text-right ${marginClass(s.grossMarginCents)}`}
                    >
                      {formatCHF(s.grossMarginCents)}
                    </td>
                    <td className="tabular py-2 text-right">{formatPermille(s.marginPermille)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

/** Barres du CA par mois, la part de marge brute en plein. Rendu serveur, en CSS. */
function MonthChart({ months }: { months: MonthRow[] }) {
  const max = Math.max(...months.map((m) => m.revenueCents), 1)
  if (months.every((m) => m.revenueCents === 0)) {
    return (
      <div className="flex h-48 items-center justify-center text-center text-sm text-text-tertiary dark:text-text-tertiary-dark">
        Aucune commande expédiée sur les 12 derniers mois.
      </div>
    )
  }
  return (
    <div>
      <div className="flex h-40 items-end gap-1 md:h-48 md:gap-1.5">
        {months.map((m) => {
          const margin = Math.max(0, m.grossMarginCents)
          return (
            <div
              key={m.key}
              className="flex h-full flex-1 flex-col justify-end"
              title={`${m.label} : CA ${formatCHF(m.revenueCents)}, marge ${formatCHF(m.grossMarginCents)}`}
            >
              <div
                className="flex w-full flex-col justify-end rounded-t-sm bg-primary/25"
                style={{ height: `${(m.revenueCents / max) * 100}%` }}
              >
                <div
                  className="w-full rounded-t-sm bg-primary"
                  style={{ height: `${(margin / Math.max(m.revenueCents, 1)) * 100}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex gap-1 md:gap-1.5">
        {months.map((m) => (
          <div
            key={m.key}
            className="flex-1 overflow-hidden text-center text-[9px] capitalize text-text-tertiary dark:text-text-tertiary-dark md:text-[10px]"
          >
            {m.label.split(' ')[0]}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-text-secondary dark:text-text-secondary-dark">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full bg-primary/25" /> Chiffre
          d&apos;affaires
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full bg-primary" /> dont marge brute
        </span>
      </div>
    </div>
  )
}
