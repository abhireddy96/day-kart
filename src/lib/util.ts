// Pure helpers shared by the screens. Everything date-related is in India
// Standard Time (UTC+05:30, no daylight saving).

import type { Slot } from './types'

export const IST_OFFSET = '+05:30'

/** "₹1,234" or "₹12.50" from paise. */
export function formatRupees(paise: number): string {
  const rupees = paise / 100
  return '₹' + rupees.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

/** Today's date in IST as YYYY-MM-DD. */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The moment orders close for a slot on a delivery date. */
export function cutoffFor(slot: Pick<Slot, 'cutoff_time' | 'cutoff_days_before'>, deliveryDate: string): Date {
  const day = addDays(deliveryDate, -slot.cutoff_days_before)
  return new Date(`${day}T${slot.cutoff_time.slice(0, 5)}:00${IST_OFFSET}`)
}

/** "6:00 AM" from "06:00:00". */
export function formatTime(t: string): string {
  const [h, m] = t.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}

/** "Today", "Tomorrow" or "Wed 9 Dec". */
export function formatDay(date: string, now: Date = new Date()): string {
  const today = todayIST(now)
  if (date === today) return 'Today'
  if (date === addDays(today, 1)) return 'Tomorrow'
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  })
}

/** Cutoff shown to residents, e.g. "Order by 10:00 PM yesterday". */
export function formatCutoff(cutoff: Date, now: Date = new Date()): string {
  const day = todayIST(cutoff)
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(cutoff).toUpperCase()
  return `${time} ${formatDay(day, now).toLowerCase()}`
}

export interface SlotOption {
  slot: Slot
  date: string
  cutoff: Date
  key: string
}

/**
 * Slots a resident can still order for, soonest first: every active slot on
 * each of the next `days` days whose cutoff has not passed and that is not
 * closed for that day.
 */
export function openSlotOptions(
  slots: Slot[],
  closures: { slot_id: number; delivery_date: string }[],
  now: Date = new Date(),
  days = 3,
): SlotOption[] {
  const today = todayIST(now)
  const closed = new Set(closures.map(c => `${c.slot_id}:${c.delivery_date}`))
  const out: SlotOption[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i)
    for (const slot of slots) {
      if (!slot.active || closed.has(`${slot.id}:${date}`)) continue
      const cutoff = cutoffFor(slot, date)
      if (cutoff.getTime() > now.getTime()) {
        out.push({ slot, date, cutoff, key: `${slot.id}:${date}` })
      }
    }
  }
  return out.sort((a, b) =>
    a.date === b.date ? a.slot.delivery_start.localeCompare(b.slot.delivery_start) : a.date.localeCompare(b.date))
}

/** Sorts flats naturally: "B-2" before "B-10". */
export function compareFlats(a: { block: string; flat: string }, b: { block: string; flat: string }): number {
  const opts = { numeric: true, sensitivity: 'base' } as const
  return a.block.localeCompare(b.block, undefined, opts) || a.flat.localeCompare(b.flat, undefined, opts)
}

/** Groups items by block, blocks and flats in natural order. */
export function groupByBlock<T extends { block: string; flat: string }>(items: T[]): [string, T[]][] {
  const sorted = [...items].sort(compareFlats)
  const groups = new Map<string, T[]>()
  for (const item of sorted) {
    const list = groups.get(item.block) ?? []
    list.push(item)
    groups.set(item.block, list)
  }
  return [...groups.entries()]
}

/** Keeps only digits and the last 10 of them (drops +91 or a leading 0). */
export function normalisePhone(input: string): string {
  return input.replace(/\D/g, '').slice(-10)
}

export function isValidPhone(phone: string): boolean {
  return /^[6-9]\d{9}$/.test(phone)
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin)
}

// Supabase auth needs an email and a password of 6+ characters. We map the
// phone number to an internal address (never emailed) and pad the PIN.
// Override with VITE_LOGIN_EMAIL_DOMAIN if Supabase ever rejects this domain.
const LOGIN_DOMAIN = (import.meta.env?.VITE_LOGIN_EMAIL_DOMAIN as string | undefined) || 'phone.homedeliver.app'

export function phoneToEmail(phone: string): string {
  return `${phone}@${LOGIN_DOMAIN}`
}

export function pinToPassword(pin: string): string {
  return `hd-pin-${pin}`
}

/** Link that opens WhatsApp with a message ready to send to an Indian number. */
export function whatsappLink(phone: string, message: string): string {
  return `https://wa.me/91${phone}?text=${encodeURIComponent(message)}`
}

/** Order in which categories are shown; anything else follows alphabetically. */
export const CATEGORY_ORDER = ['Milk', 'Curd', 'Paneer', 'Butter', 'Ghee', 'Bakery', 'Other']

export interface ProductGroup<P> { name: string; category: string; sizes: P[] }

/**
 * Puts pack sizes of the same item together (rows that share a name), and the
 * items under their category. Keeps each list in the given order.
 */
export function groupProducts<P extends { name: string; category?: string | null }>(products: P[]) {
  const byCategory = new Map<string, Map<string, ProductGroup<P>>>()
  for (const p of products) {
    const category = p.category?.trim() || 'Other'
    if (!byCategory.has(category)) byCategory.set(category, new Map())
    const items = byCategory.get(category)!
    const key = p.name.trim().toLowerCase()
    if (!items.has(key)) items.set(key, { name: p.name.trim(), category, sizes: [] })
    items.get(key)!.sizes.push(p)
  }
  const rank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c)
    return i === -1 ? CATEGORY_ORDER.length - 1 : i
  }
  return [...byCategory.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([category, items]) => ({ category, items: [...items.values()] }))
}

/** "Toned milk 500 ml" for lists where the size matters. */
export function productLabel(p?: { name: string; unit: string }) {
  return p ? `${p.name} ${p.unit}` : 'Item'
}

/** A UPI ID such as "name@okaxis" or "9876543210@ybl". */
export function isValidUpiId(id: string): boolean {
  return /^[A-Za-z0-9._-]{2,200}@[A-Za-z][A-Za-z0-9.-]{1,60}$/.test(id.trim())
}

/**
 * Link that opens the phone's UPI app (GPay, PhonePe, Paytm, BHIM…) with the
 * payee and amount filled in. No gateway and no fees: money goes straight to
 * the vendor's account.
 */
export function upiLink(opts: { upiId: string; payeeName?: string | null; amountPaise: number; note?: string }): string {
  const params = new URLSearchParams({ pa: opts.upiId.trim() })
  if (opts.payeeName?.trim()) params.set('pn', opts.payeeName.trim())
  params.set('am', (opts.amountPaise / 100).toFixed(2))
  params.set('cu', 'INR')
  if (opts.note?.trim()) params.set('tn', opts.note.trim().slice(0, 50))
  // UPI apps expect %20 for spaces, not "+".
  return 'upi://pay?' + params.toString().replace(/\+/g, '%20')
}

export type UpiApp = 'gpay' | 'phonepe' | 'paytm'
export const UPI_APPS: { id: UpiApp; name: string }[] = [
  { id: 'gpay', name: 'GPay' },
  { id: 'phonepe', name: 'PhonePe' },
  { id: 'paytm', name: 'Paytm' },
]
const ANDROID_PACKAGE: Record<UpiApp, string> = {
  gpay: 'com.google.android.apps.nbu.paisa.user',
  phonepe: 'com.phonepe.app',
  paytm: 'net.one97.paytm',
}
const IOS_PREFIX: Record<UpiApp, string> = {
  gpay: 'gpay://upi/pay?',
  phonepe: 'phonepe://pay?',
  paytm: 'paytmmp://pay?',
}

// The same payment, opened in one chosen app instead of whichever app the
// phone treats as the default for upi:// links (often WhatsApp).
// Android: an intent link naming the app's package. iOS: the app's own scheme.
export function upiAppLink(link: string, app: UpiApp, platform: 'android' | 'ios'): string {
  const query = link.slice(link.indexOf('?') + 1)
  return platform === 'android'
    ? `intent://pay?${query}#Intent;scheme=upi;package=${ANDROID_PACKAGE[app]};end`
    : IOS_PREFIX[app] + query
}
