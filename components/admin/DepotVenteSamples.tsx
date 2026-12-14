'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  addSampleExit,
  deleteSampleExit,
} from '@/app/admin/(protected)/finances/depot-vente/actions'
import { NumericInput } from '@/components/admin/NumericInput'

type Product = { id: string; name: string; bottlesPerUnit: number; stock: number }
type Exit = {
  id: string
  date: string
  productName: string
  bottles: number
  reason: 'DEGUSTATION' | 'CASSE' | 'CADEAU'
  note: string | null
}

const REASONS = [
  { value: 'DEGUSTATION', label: 'Dégustation' },
  { value: 'CASSE', label: 'Casse' },
  { value: 'CADEAU', label: 'Cadeau' },
] as const

const dayFormat = new Intl.DateTimeFormat('fr-CH', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Zurich',
})

/**
 * Echantillons du mois : bouteilles sorties du stock sans vente. Elles
 * apparaissent sur le décompte, sans montant. Jamais imprimé.
 */
export function DepotVenteSamples({
  products,
  exits,
  available,
  defaultDate,
  monthLabel,
}: {
  products: Product[]
  exits: Exit[]
  available: boolean
  defaultDate: string
  monthLabel: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [productId, setProductId] = useState(products[0]?.id ?? '')
  const [reason, setReason] = useState<Exit['reason']>('DEGUSTATION')
  const [quantity, setQuantity] = useState('1')
  const [date, setDate] = useState(defaultDate)
  const [note, setNote] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const res = await addSampleExit({
        productId,
        reason,
        quantity: Number(quantity),
        date,
        note,
      })
      if ('error' in res && res.error) return setError(res.error)
      setQuantity('1')
      setNote('')
      router.refresh()
    })
  }

  const remove = (x: Exit) => {
    if (
      !confirm(
        `Supprimer cet échantillon (${x.bottles} x ${x.productName}) ? Le stock sera rétabli.`
      )
    )
      return
    startTransition(async () => {
      const res = await deleteSampleExit(x.id)
      if ('error' in res && res.error) return setError(res.error)
      router.refresh()
    })
  }

  const label = 'flex flex-col gap-1 text-xs text-text-secondary dark:text-text-secondary-dark'

  return (
    <section className="card mx-auto w-full max-w-[210mm] p-5 print:hidden">
      <h2 className="font-display text-lg font-semibold text-text-primary dark:text-text-primary-dark">
        Echantillons de {monthLabel}
      </h2>
      <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
        Dégustation, casse ou cadeau : la bouteille sort du stock, figure sur le décompte et
        n&apos;est pas payée. Les bouteilles offertes avec une commande y sont reprises
        d&apos;office.
      </p>

      {!available && (
        <p className="mt-3 rounded-md border border-[#F3D5D5] bg-[#FDF2F2] p-3 text-sm text-[#C62828] dark:border-[#5a2a2a] dark:bg-[#2a1717] dark:text-[#EF5350]">
          La saisie des échantillons attend la migration
          <span className="font-mono"> 20261212180000_echantillons</span>.
        </p>
      )}

      {available && products.length > 0 && (
        <form onSubmit={submit} className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-6 md:items-end">
          <label className={`${label} col-span-2`}>
            Sorte
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="input-field text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.bottlesPerUnit > 1 ? ` (carton de ${p.bottlesPerUnit})` : ''} - stock {p.stock}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Motif
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as Exit['reason'])}
              className="input-field text-sm"
            >
              {REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Quantité
            <NumericInput
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="input-field text-sm tabular-nums"
              required
            />
          </label>
          <label className={label}>
            Date
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input-field text-sm"
              required
            />
          </label>
          <button type="submit" disabled={pending} className="btn-primary text-sm">
            {pending ? 'Enregistrement...' : 'Ajouter'}
          </button>
          <label className={`${label} col-span-2 md:col-span-6`}>
            Précision (facultatif)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ex. salon de Bulle, carton tombé à la livraison"
              className="input-field text-sm"
              maxLength={140}
            />
          </label>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-[#C62828] dark:text-[#EF5350]">{error}</p>}

      {exits.length > 0 && (
        <ul className="mt-4 divide-y divide-border text-sm tabular-nums dark:divide-border-dark">
          {exits.map((x) => (
            <li
              key={x.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-text-primary dark:text-text-primary-dark"
            >
              <span>
                {dayFormat.format(new Date(x.date))} ·{' '}
                {REASONS.find((r) => r.value === x.reason)?.label} · {x.bottles} x {x.productName}
                {x.note && (
                  <span className="text-text-secondary dark:text-text-secondary-dark">
                    {' '}
                    · {x.note}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => remove(x)}
                disabled={pending}
                className="text-xs text-text-secondary hover:text-[#C62828] hover:underline dark:text-text-secondary-dark"
              >
                Supprimer
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
