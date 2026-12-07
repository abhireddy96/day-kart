// Small inline icons (no icon library, keeps the bundle small).
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement>
const base = (p: P) => ({
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...p,
})

export const BasketIcon = (p: P) => (
  <svg {...base(p)}><path d="M5 10h14l-1.4 8.4a2 2 0 0 1-2 1.6H8.4a2 2 0 0 1-2-1.6L5 10Z" /><path d="M9 10 12 4l3 6" /><path d="M3 10h18" /></svg>
)
export const ReceiptIcon = (p: P) => (
  <svg {...base(p)}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6M9 16h3" /></svg>
)
export const TruckIcon = (p: P) => (
  <svg {...base(p)}><path d="M3 6h11v10H3z" /><path d="M14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></svg>
)
export const UsersIcon = (p: P) => (
  <svg {...base(p)}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2" /><path d="M16 4.6a3 3 0 0 1 0 6" /><path d="M18 14.6c1.7.6 2.8 2.2 3 4.4" /></svg>
)
export const BoxIcon = (p: P) => (
  <svg {...base(p)}><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Z" /><path d="m3 7.5 9 4.5 9-4.5M12 12v9" /></svg>
)
export const ClockIcon = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
)
export const KeyIcon = (p: P) => (
  <svg {...base(p)}><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M16 7l2 2M14 9l2 2" /></svg>
)
export const LogoutIcon = (p: P) => (
  <svg {...base(p)}><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 17l-5-5 5-5M5 12h11" /></svg>
)
export const PhoneIcon = (p: P) => (
  <svg {...base(p)}><path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" /></svg>
)
export const CheckIcon = (p: P) => (
  <svg {...base(p)}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
)
export const RepeatIcon = (p: P) => (
  <svg {...base(p)}><path d="M4 12a8 8 0 0 1 13.7-5.6L20 9" /><path d="M20 4v5h-5" /><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15" /><path d="M4 20v-5h5" /></svg>
)
export const SparkleIcon = (p: P) => (
  <svg {...base(p)}><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><path d="m12 8 1.4 2.6L16 12l-2.6 1.4L12 16l-1.4-2.6L8 12l2.6-1.4L12 8Z" /></svg>
)
export const WhatsAppIcon = (p: P) => (
  <svg {...base(p)}><path d="M4 20l1.3-3.9A8 8 0 1 1 8 18.8L4 20Z" /><path d="M9 9.5c.3 2 2.5 4.2 4.5 4.5l1-1.2 2 .9c-.3 1.2-1.3 1.8-2.4 1.6-3-.5-5.4-2.9-5.9-5.9-.2-1.1.4-2.1 1.6-2.4l.9 2-1.2 1Z" fill="currentColor" stroke="none" /></svg>
)

/** Brand mark: a milk bottle on a rounded green tile. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="120" fill="#0b4ea2" />
      <path d="M196 120h120v40l28 56v196a20 20 0 0 1-20 20H188a20 20 0 0 1-20-20V216l28-56z" fill="#fff" />
      <rect x="168" y="260" width="176" height="80" fill="#f4c95d" />
      <rect x="196" y="96" width="120" height="32" rx="8" fill="#fff" />
    </svg>
  )
}

/** A friendly picture for a product that has no photo yet. */
export function productEmoji(name: string): string {
  const n = name.toLowerCase()
  if (/milk|doodh/.test(n)) return '🥛'
  if (/bread|bun|pav|loaf/.test(n)) return '🍞'
  if (/curd|dahi|yogh?urt|lassi|buttermilk/.test(n)) return '🥣'
  if (/paneer|cheese/.test(n)) return '🧀'
  if (/butter|ghee/.test(n)) return '🧈'
  if (/egg/.test(n)) return '🥚'
  if (/cake|muffin|cookie|biscuit|rusk/.test(n)) return '🧁'
  if (/croissant|puff/.test(n)) return '🥐'
  if (/banana|fruit/.test(n)) return '🍌'
  if (/coconut/.test(n)) return '🥥'
  return '🛒'
}
