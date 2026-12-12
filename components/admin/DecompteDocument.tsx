import Image from 'next/image'
import { formatCHF } from '@/lib/money'
import { SAMPLE_REASON_LABELS, type ConsignmentStatement } from '@/lib/depot-vente'
import type { DeliveryNoteSender } from '@/lib/delivery-note'

// Décompte dépôt-vente : document remis au producteur. Couleurs fixes (papier),
// mise en page A4 partagée avec le bon de livraison. Il ne contient que ce qui
// concerne le producteur : jamais de prix de vente, de marge ni de client.

const longDate = new Intl.DateTimeFormat('fr-CH', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Zurich',
})
const shortDate = new Intl.DateTimeFormat('fr-CH', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})

const cell = 'border-b border-[#E2E8EF] px-2 py-1.5 align-baseline'
const th = 'text-[10px] font-semibold uppercase tracking-[.04em]'

export function DecompteDocument({
  sender,
  producerName,
  discountPercent,
  reference,
  monthLabel,
  periodStart,
  periodEnd,
  dueDate,
  issuedAt,
  statement,
  previousBalanceCents = 0,
}: {
  sender: DeliveryNoteSender
  producerName: string
  discountPercent: number
  reference: string
  monthLabel: string
  periodStart: Date
  periodEnd: Date
  dueDate: Date
  issuedAt: Date
  statement: ConsignmentStatement
  /** Reste à payer sur les décomptes précédents (0 : tout est réglé). */
  previousBalanceCents?: number
}) {
  const { sold, samples } = statement
  const showBottles = sold.some((r) => r.bottlesPerUnit > 1)

  return (
    <article
      className="bon-livraison bg-white text-[#153243]"
      style={{ colorScheme: 'only light', forcedColorAdjust: 'none' } as React.CSSProperties}
    >
      <header className="flex items-start justify-between gap-8">
        <div className="text-[12px] leading-relaxed">
          <p className="text-[13px] font-bold tracking-tight">
            {sender.companyTagline || sender.companyName}
          </p>
          {sender.contactName && <p className="font-medium">{sender.contactName}</p>}
          <p>{sender.companyAddress}</p>
          <p>{sender.companyZipCity}</p>
          {sender.contactPhone && <p className="text-[#4A6278]">Tél. {sender.contactPhone}</p>}
          {sender.contactEmail && <p className="text-[#4A6278]">{sender.contactEmail}</p>}
        </div>
        <Image
          src="/images/facture/logo-drinkcider.png"
          alt={sender.companyName}
          width={180}
          height={86}
          className="h-auto w-[140px] shrink-0 print:w-[125px]"
          priority
          unoptimized
        />
      </header>

      <div className="mt-6 flex justify-end">
        <div className="w-64 text-[12px] leading-relaxed">
          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[.06em] text-[#4A6278]">
            Producteur
          </p>
          <p className="font-semibold">{producerName}</p>
        </div>
      </div>

      <div className="mt-6 flex items-baseline justify-between gap-4 border-b border-[#E2E8EF] pb-1">
        <h1 className="font-display text-[22px] font-semibold">
          Décompte dépôt-vente - {monthLabel}
        </h1>
        <span className="font-mono text-[13px] font-semibold tracking-tight">{reference}</span>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-[#4A6278]">
        <span>
          Période : du {shortDate.format(periodStart)} au {shortDate.format(periodEnd)}
        </span>
        <span>Etabli le {longDate.format(issuedAt)}</span>
        <span className="font-semibold text-[#153243]">
          A payer au plus tard le {shortDate.format(dueDate)}
        </span>
      </div>

      <p className="mt-4 text-[12px] leading-relaxed">
        Bouteilles de votre dépôt vendues et expédiées pendant la période. Le prix d&apos;achat
        correspond au tarif de vente (privé ou professionnel) moins {discountPercent} %. Les
        promotions accordées par {sender.companyName} n&apos;en changent pas le montant.
      </p>

      <h2 className={`mt-5 ${th} text-[#4A6278]`}>Bouteilles vendues</h2>
      {sold.length === 0 ? (
        <p className="mt-2 text-[12px]">Aucune bouteille vendue pendant la période.</p>
      ) : (
        <table className="mt-1.5 w-full border-collapse text-[12px] tabular-nums">
          <thead>
            <tr className={`bg-[#F7F6F0] text-left ${th}`}>
              <th className={`${cell} w-[10%]`}>N° art.</th>
              <th className={cell}>Sorte</th>
              <th className={`${cell} w-[11%]`}>Tarif</th>
              <th className={`${cell} w-[10%] text-right`}>Quantité</th>
              {showBottles && <th className={`${cell} w-[11%] text-right`}>Bouteilles</th>}
              <th className={`${cell} w-[15%] text-right`}>Prix d&apos;achat</th>
              <th className={`${cell} w-[15%] text-right`}>Montant</th>
            </tr>
          </thead>
          <tbody>
            {sold.map((r) => (
              <tr
                key={`${r.productId}-${r.tariff}-${r.purchaseUnitCents}-${r.bottlesPerUnit}`}
                className="break-inside-avoid"
              >
                <td className={`${cell} font-mono text-[11px]`}>{r.articleNumber ?? ''}</td>
                <td className={`${cell} font-medium`}>
                  {r.productName}
                  {r.bottlesPerUnit > 1 && (
                    <span className="text-[#4A6278]"> (carton de {r.bottlesPerUnit})</span>
                  )}
                </td>
                <td className={cell}>{r.tariff}</td>
                <td className={`${cell} text-right`}>{r.quantity}</td>
                {showBottles && <td className={`${cell} text-right`}>{r.bottles}</td>}
                <td className={`${cell} text-right`}>{formatCHF(r.purchaseUnitCents)}</td>
                <td className={`${cell} text-right font-semibold`}>{formatCHF(r.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="mt-4 ml-auto w-[105mm] max-w-full break-inside-avoid text-[12px] tabular-nums">
        <div className="flex justify-between py-1">
          <span>Bouteilles vendues</span>
          <span>{statement.soldBottles}</span>
        </div>
        <div className="flex justify-between border-t-2 border-[#153243] py-1.5 text-[14px] font-bold">
          <span>Total dû pour {monthLabel}</span>
          <span className="whitespace-nowrap">{formatCHF(statement.totalDueCents)}</span>
        </div>
        {previousBalanceCents !== 0 && (
          <>
            <div className="flex justify-between py-1">
              <span>
                {previousBalanceCents > 0
                  ? 'Reste à payer sur les décomptes précédents'
                  : 'Trop versé sur les décomptes précédents'}
              </span>
              <span>{formatCHF(previousBalanceCents)}</span>
            </div>
            <div className="flex justify-between border-t border-[#153243] py-1.5 text-[14px] font-bold">
              <span>Total à payer</span>
              <span className="whitespace-nowrap">
                {formatCHF(statement.totalDueCents + previousBalanceCents)}
              </span>
            </div>
          </>
        )}
      </div>

      {samples.length > 0 && (
        <section className="mt-6 break-inside-avoid">
          <h2 className={`${th} text-[#4A6278]`}>Echantillons (non facturés)</h2>
          <p className="mt-1 text-[11px] text-[#4A6278]">
            Bouteilles sorties de votre stock sans vente : offertes, cadeaux, dégustations et casse.
            Elles sont comptées ici et ne sont pas facturées.
          </p>
          <table className="mt-1.5 w-full border-collapse text-[12px] tabular-nums">
            <thead>
              <tr className={`bg-[#F7F6F0] text-left ${th}`}>
                <th className={`${cell} w-[10%]`}>N° art.</th>
                <th className={cell}>Sorte</th>
                <th className={`${cell} w-[28%]`}>Motif</th>
                <th className={`${cell} w-[13%] text-right`}>Bouteilles</th>
              </tr>
            </thead>
            <tbody>
              {samples.map((r) => (
                <tr key={`${r.productId}-${r.reason}`} className="break-inside-avoid">
                  <td className={`${cell} font-mono text-[11px]`}>{r.articleNumber ?? ''}</td>
                  <td className={cell}>{r.productName}</td>
                  <td className={cell}>{SAMPLE_REASON_LABELS[r.reason]}</td>
                  <td className={`${cell} text-right`}>{r.bottles}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="px-2 pt-2 text-right font-semibold">
                  Total des échantillons
                </td>
                <td className="px-2 pt-2 text-right font-bold">{statement.sampleBottles}</td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      <footer className="mt-auto break-inside-avoid border-t border-[#E2E8EF] pt-1.5 text-[9px] text-[#7A95A5]">
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1">
          <span>
            {sender.companyName} · {sender.companyAddress}, {sender.companyZipCity}
            {sender.contactEmail && ` · ${sender.contactEmail}`}
          </span>
          <span>Réf. {reference}</span>
        </div>
      </footer>
    </article>
  )
}
