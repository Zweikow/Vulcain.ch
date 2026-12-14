'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  addProducerPayment,
  deleteProducerPayment,
} from '@/app/admin/(protected)/finances/depot-vente/actions'
import { NumericInput } from '@/components/admin/NumericInput'
import { formatCHF } from '@/lib/money'

type LedgerRow = {
  key: string
  label: string
  dueCents: number
  paidCents: number
  balanceCents: number
}
type Payment = {
  id: string
  month: string
  paidAt: string
  amountCents: number
  reference: string | null
}

const dayFormat = new Intl.DateTimeFormat('fr-CH', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})

/**
 * Suivi des virements au producteur : solde par décompte et saisie d'un
 * virement. Jamais imprimé : seul le décompte part chez le producteur.
 */
export function DepotVentePayments({
  producerId,
  selectedMonth,
  ledger,
  payments,
  available,
  suggestedCents,
}: {
  producerId: string
  selectedMonth: string
  ledger: LedgerRow[]
  payments: Payment[]
  available: boolean
  suggestedCents: number
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [month, setMonth] = useState(selectedMonth)
  const [paidAt, setPaidAt] = useState(() => new Date().toISOString().slice(0, 10))
  const [amount, setAmount] = useState(suggestedCents > 0 ? (suggestedCents / 100).toFixed(2) : '')
  const [reference, setReference] = useState('')

  const totalBalance = ledger.reduce((n, r) => n + r.balanceCents, 0)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const res = await addProducerPayment({ producerId, month, paidAt, amount, reference })
      if ('error' in res && res.error) return setError(res.error)
      setReference('')
      router.refresh()
    })
  }

  const remove = (p: Payment) => {
    if (
      !confirm(
        `Supprimer le virement de ${formatCHF(p.amountCents)} du ${dayFormat.format(new Date(p.paidAt))} ?`
      )
    )
      return
    startTransition(async () => {
      const res = await deleteProducerPayment(p.id)
      if ('error' in res && res.error) return setError(res.error)
      router.refresh()
    })
  }

  return (
    <section className="card mx-auto w-full max-w-[210mm] p-5 print:hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-text-primary dark:text-text-primary-dark">
          Virements et solde
        </h2>
        <p className="text-sm tabular-nums text-text-secondary dark:text-text-secondary-dark">
          Reste à payer :{' '}
          <span
            className={`font-semibold ${totalBalance > 0 ? 'text-[#C62828] dark:text-[#EF5350]' : 'text-text-primary dark:text-text-primary-dark'}`}
          >
            {formatCHF(totalBalance)}
          </span>
        </p>
      </div>

      {!available && (
        <p className="mt-3 rounded-md border border-[#F3D5D5] bg-[#FDF2F2] p-3 text-sm text-[#C62828] dark:border-[#5a2a2a] dark:bg-[#2a1717] dark:text-[#EF5350]">
          La table des virements n&apos;existe pas encore en base : la migration
          <span className="font-mono"> 20261212170000_virements_producteur</span> est à appliquer.
        </p>
      )}

      <table className="mt-4 w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-secondary dark:border-border-dark dark:text-text-secondary-dark">
            <th className="py-2">Décompte</th>
            <th className="py-2 text-right">Dû</th>
            <th className="py-2 text-right">Versé</th>
            <th className="py-2 text-right">Reste</th>
          </tr>
        </thead>
        <tbody className="text-text-primary dark:text-text-primary-dark">
          {ledger.map((r) => (
            <tr key={r.key} className="border-b border-border/60 dark:border-border-dark/60">
              <td className="py-2">{r.label}</td>
              <td className="py-2 text-right">{formatCHF(r.dueCents)}</td>
              <td className="py-2 text-right">{formatCHF(r.paidCents)}</td>
              <td
                className={`py-2 text-right font-semibold ${r.balanceCents > 0 ? 'text-[#C62828] dark:text-[#EF5350]' : ''}`}
              >
                {r.balanceCents === 0 ? 'Réglé' : formatCHF(r.balanceCents)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {available && (
        <form onSubmit={submit} className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-5 md:items-end">
          <label className="flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            Décompte réglé
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="input-field text-sm"
            >
              {ledger.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            Date du virement
            <input
              type="date"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              className="input-field text-sm"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            Montant (CHF)
            <NumericInput
              decimals
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="input-field text-sm tabular-nums"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            Référence (facultatif)
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className="input-field text-sm"
              maxLength={140}
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="btn-primary col-span-2 text-sm md:col-span-1"
          >
            {pending ? 'Enregistrement...' : 'Enregistrer le virement'}
          </button>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-[#C62828] dark:text-[#EF5350]">{error}</p>}

      {payments.length > 0 && (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
            Virements enregistrés
          </h3>
          <ul className="mt-2 divide-y divide-border text-sm tabular-nums dark:divide-border-dark">
            {[...payments].reverse().map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-text-primary dark:text-text-primary-dark"
              >
                <span>
                  {dayFormat.format(new Date(p.paidAt))} · décompte{' '}
                  {ledger.find((r) => r.key === p.month)?.label ?? p.month}
                  {p.reference && (
                    <span className="text-text-secondary dark:text-text-secondary-dark">
                      {' '}
                      · {p.reference}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-semibold">{formatCHF(p.amountCents)}</span>
                  <button
                    type="button"
                    onClick={() => remove(p)}
                    disabled={pending}
                    className="text-xs text-text-secondary hover:text-[#C62828] hover:underline dark:text-text-secondary-dark"
                  >
                    Supprimer
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
