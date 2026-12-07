export interface Profile {
  id: string
  phone: string
  name: string
  block: string
  flat: string
  status: 'pending' | 'approved' | 'blocked'
  is_admin: boolean
  created_at: string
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
  total_paise: number
  created_at: string
  updated_at: string
  order_items: OrderItem[]
}
