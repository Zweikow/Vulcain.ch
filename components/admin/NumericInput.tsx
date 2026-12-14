'use client'

import { useEffect, useRef, useState } from 'react'
import { formatScaledInput, parseScaledInput } from '@/lib/money'

/**
 * Champs numériques de l'admin. Une seule règle pour tous : on tape le nombre
 * tel qu'on le dit (« 57 », « 57.50 », « 57,5 », « 1'200 »), en francs pour un
 * montant, en % pour un taux. Jamais de centimes à saisir.
 *
 * Pourquoi pas `<input type="number">` : selon le navigateur et la langue, la
 * virgule y est refusée ou effacée, la molette de la souris change la valeur
 * en passant dessus, et un champ dont la valeur est reformatée à chaque frappe
 * (ex. « 5.00 » dès qu'on tape 5) fait atterrir le chiffre suivant après la
 * virgule. Ici le champ est un texte libre au clavier numérique, et le
 * contenu se sélectionne à la prise de focus : taper remplace la valeur.
 */

type BaseProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'step'
>

/** Garde chiffres, un séparateur décimal (virgule lue comme point), un signe moins en tête. */
function sanitize(raw: string, decimals: boolean, allowNegative: boolean): string {
  let s = raw.replace(/[\s'’  ]/g, '').replace(/,/g, '.')
  const negative = allowNegative && s.startsWith('-')
  s = s.replace(decimals ? /[^\d.]/g : /\D/g, '')
  if (decimals) {
    const dot = s.indexOf('.')
    if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '')
  }
  return (negative ? '-' : '') + s
}

function selectOnFocus(
  e: React.FocusEvent<HTMLInputElement>,
  onFocus?: React.FocusEventHandler<HTMLInputElement>
) {
  e.target.select()
  onFocus?.(e)
}

/**
 * Remplace `<input type="number">` dans un formulaire qui garde la saisie en
 * texte (état `string`, ou champ non contrôlé lu à l'envoi). Le texte transmis
 * à `onChange` est déjà nettoyé : seulement des chiffres et, avec `decimals`,
 * un point (la virgule tapée devient un point). `parseFloat` / `parseInt` /
 * `chfInputToCents` le lisent donc sans surprise.
 */
export function NumericInput({
  value,
  defaultValue,
  onChange,
  decimals = false,
  allowNegative = false,
  onFocus,
  ...props
}: BaseProps & {
  value?: string | number
  defaultValue?: string | number
  onChange?: React.ChangeEventHandler<HTMLInputElement>
  /** Accepte un séparateur décimal (montants, degré d'alcool). */
  decimals?: boolean
  allowNegative?: boolean
}) {
  return (
    <input
      {...props}
      type="text"
      inputMode={decimals ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={value}
      defaultValue={defaultValue}
      onFocus={(e) => selectOnFocus(e, onFocus)}
      onChange={(e) => {
        const clean = sanitize(e.target.value, decimals, allowNegative)
        if (clean !== e.target.value) e.target.value = clean
        onChange?.(e)
      }}
    />
  )
}

type ScaledProps = BaseProps & {
  /**
   * Valeur en unités entières stockées (centimes pour un montant), ou null si
   * vide. Sans `onValueChange`, sert de valeur initiale (champ non contrôlé).
   */
  value: number | null
  /** Appelé à chaque frappe avec la valeur lue (null si vide ou illisible). */
  onValueChange?: (value: number | null) => void
  /** Chiffres après la virgule à l'écran : 2 pour CHF, 1 pour la TVA, 0 pour un entier. */
  decimals: number
  /**
   * Nom du champ envoyé avec le formulaire. La valeur envoyée est en unités
   * stockées (ex. centimes) : l'action serveur ne change pas.
   */
  name?: string
  /** Valeur reprise quand on quitte un champ laissé vide (sinon il reste vide). */
  emptyFallback?: number | null
  allowNegative?: boolean
  /**
   * Arrondi appliqué en quittant le champ (pas pendant la frappe) : par
   * exemple `roundToFiveCents` pour un prix au 5 centimes près.
   */
  roundOnBlur?: (value: number) => number
}

/**
 * Champ dont la valeur stockée est un entier, saisie à l'échelle humaine :
 * on tape « 10 » ou « 10.50 » CHF, le composant renvoie 1000 ou 1050
 * centimes. Le texte tapé n'est jamais réécrit pendant la frappe ; il est mis
 * au propre (« 10.00 ») en quittant le champ.
 */
export function ScaledNumberInput({
  value,
  onValueChange,
  decimals,
  name,
  emptyFallback = null,
  allowNegative = false,
  roundOnBlur,
  onFocus,
  onBlur,
  ...props
}: ScaledProps) {
  const show = (v: number | null) => (v === null ? '' : formatScaledInput(v, decimals))
  const [draft, setDraft] = useState(() => show(value))
  const [current, setCurrent] = useState<number | null>(value)
  const focused = useRef(false)
  const [blurCount, setBlurCount] = useState(0)

  // Valeur changée par le parent (ex. tarif pro recalculé) : on l'affiche,
  // sauf pendant la frappe pour ne pas déplacer le curseur. Relu aussi en
  // quittant le champ, au cas où le parent a refusé la saisie (ex. quantité 0).
  useEffect(() => {
    if (!onValueChange || focused.current) return
    setCurrent(value)
    setDraft(show(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, decimals, blurCount])

  return (
    <>
      <input
        {...props}
        type="text"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={draft}
        onFocus={(e) => {
          focused.current = true
          selectOnFocus(e, onFocus)
        }}
        onChange={(e) => {
          const clean = sanitize(e.target.value, decimals > 0, allowNegative)
          setDraft(clean)
          const parsed = parseScaledInput(clean, decimals)
          setCurrent(parsed)
          onValueChange?.(parsed)
        }}
        onBlur={(e) => {
          focused.current = false
          const typed = current === null ? emptyFallback : current
          const final = typed !== null && roundOnBlur ? roundOnBlur(typed) : typed
          if (final !== current) {
            setCurrent(final)
            onValueChange?.(final)
          }
          setDraft(show(final))
          setBlurCount((n) => n + 1)
          onBlur?.(e)
        }}
      />
      {name && <input type="hidden" name={name} value={current ?? ''} />}
    </>
  )
}

/** Montant en CHF saisi en francs (« 57 », « 57.50 », « 57,5 »), stocké en centimes. */
export function MoneyInput(props: Omit<ScaledProps, 'decimals'>) {
  return <ScaledNumberInput {...props} decimals={2} />
}
