export interface Profile {
  id: string
  phone: string
  name: string
  block: string
  flat: string
  status: 'pending' | 'approved' | 'blocked'
  is_admin: boolean
  created_at: string
  community_id: number | null
  delivery_note: string | null
}

export interface Product {
  id: number
  name: string
  unit: string
  price_paise: number
  image_url: string | null
  active: boolean
  sort_order: number
  category: string
}

export interface Slot {
  id: number
  name: string
  delivery_start: string
  delivery_end: string
  cutoff_time: string
  cutoff_days_before: number
  active: boolean
  sort_order: number
}

export interface SlotClosure {
  slot_id: number
  delivery_date: string
}

export interface OrderItem {
  order_id: number
  product_id: number
  quantity: number
  price_paise: number
}

export interface Order {
  id: number
  user_id: string
  slot_id: number
  delivery_date: string
  status: 'placed' | 'delivered' | 'cancelled'
  paid: boolean
  payment_method: 'cash' | 'upi' | null
  upi_payment_id: number | null
  total_paise: number
  created_at: string
  updated_at: string
  note: string | null
  order_items: OrderItem[]
}

export interface Community {
  id: number
  name: string
  address: string | null
  active: boolean
  sort_order: number
}

export interface ItemRequest {
  id: number
  user_id: string
  item: string
  details: string | null
  status: 'new' | 'added' | 'declined'
  vendor_reply: string | null
  created_at: string
  updated_at: string
}

export interface UpiPayment {
  id: number
  user_id: string
  amount_paise: number
  order_ids: number[]
  status: 'claimed' | 'received' | 'rejected'
  created_at: string
  reviewed_at: string | null
}

export interface PaymentSettings {
  id: number
  upi_id: string | null
  payee_name: string | null
  updated_at: string
}
