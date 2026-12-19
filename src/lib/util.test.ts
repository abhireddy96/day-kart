import { describe, expect, it } from 'vitest'
import type { Slot } from './types'
import {
  addDays, cutoffFor, formatRupees, formatTime, groupByBlock, groupProducts, isValidPhone, normalisePhone,
  isValidUpiId, openSlotOptions, todayIST, upiAppLink, upiLink,
} from './util'

const morning: Slot = {
  id: 1, name: 'Morning', delivery_start: '06:00:00', delivery_end: '07:30:00',
  cutoff_time: '22:00:00', cutoff_days_before: 1, active: true, sort_order: 1,
}
const evening: Slot = {
  id: 2, name: 'Evening', delivery_start: '17:00:00', delivery_end: '18:30:00',
  cutoff_time: '13:00:00', cutoff_days_before: 0, active: true, sort_order: 2,
}
// 9:00 PM IST on 7 Dec 2026
const at9pm = new Date('2026-12-07T21:00:00+05:30')

describe('dates in IST', () => {
  it('uses the Indian date even when UTC is still the previous day', () => {
    expect(todayIST(new Date('2026-12-07T19:00:00Z'))).toBe('2026-12-08') // 00:30 IST
  })
  it('adds days across month ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('puts the morning cutoff at 10 PM the night before', () => {
    expect(cutoffFor(morning, '2026-12-08').toISOString()).toBe('2026-12-07T16:30:00.000Z')
  })
  it('puts the evening cutoff at 1 PM the same day', () => {
    expect(cutoffFor(evening, '2026-12-08').toISOString()).toBe('2026-12-08T07:30:00.000Z')
  })
})

describe('openSlotOptions', () => {
  it('at 9 PM offers tomorrow morning first and hides today', () => {
    const keys = openSlotOptions([morning, evening], [], at9pm).map(o => o.key)
    expect(keys).toEqual(['1:2026-12-08', '2:2026-12-08', '1:2026-12-09', '2:2026-12-09'])
  })
  it('after 10 PM tomorrow morning is closed', () => {
    const keys = openSlotOptions([morning, evening], [], new Date('2026-12-07T22:01:00+05:30')).map(o => o.key)
    expect(keys[0]).toBe('2:2026-12-08')
  })
  it('skips holiday closures and inactive slots', () => {
    const keys = openSlotOptions(
      [morning, { ...evening, active: false }],
      [{ slot_id: 1, delivery_date: '2026-12-08' }],
      at9pm,
    ).map(o => o.key)
    expect(keys).toEqual(['1:2026-12-09'])
  })
})

describe('formatting', () => {
  it('formats rupees from paise', () => {
    expect(formatRupees(2900)).toBe('₹29')
    expect(formatRupees(123450)).toBe('₹1,234.50')
  })
  it('formats 12-hour times', () => {
    expect(formatTime('06:00:00')).toBe('6:00 AM')
    expect(formatTime('17:30')).toBe('5:30 PM')
    expect(formatTime('00:15')).toBe('12:15 AM')
  })
})

describe('phone numbers', () => {
  it('normalises +91 and spaces', () => {
    expect(normalisePhone('+91 98765 43210')).toBe('9876543210')
    expect(isValidPhone('9876543210')).toBe(true)
    expect(isValidPhone('1234567890')).toBe(false)
  })
})

describe('groupByBlock', () => {
  it('sorts blocks and flats naturally', () => {
    const groups = groupByBlock([
      { block: 'B', flat: '10' }, { block: 'A', flat: '2' }, { block: 'B', flat: '2' }, { block: 'A', flat: '11' },
    ])
    expect(groups.map(([b, l]) => [b, l.map(x => x.flat)])).toEqual([['A', ['2', '11']], ['B', ['2', '10']]])
  })
})

describe('groupProducts', () => {
  it('puts sizes of one item together under its category, milk first', () => {
    const groups = groupProducts([
      { id: 1, name: 'Ghee jar', unit: '200 ml', category: 'Ghee' },
      { id: 2, name: 'Toned milk', unit: '500 ml', category: 'Milk' },
      { id: 3, name: 'Toned milk ', unit: '1 L', category: 'Milk' },
      { id: 4, name: 'Rusk', unit: '200 g', category: '' },
    ])
    expect(groups.map(g => g.category)).toEqual(['Milk', 'Ghee', 'Other'])
    expect(groups[0].items).toHaveLength(1)
    expect(groups[0].items[0].sizes.map(s => s.id)).toEqual([2, 3])
  })
})

describe('UPI', () => {
  it('builds a pay link with amount in rupees', () => {
    expect(upiLink({ upiId: 'daykart@okaxis', payeeName: 'Day Kart', amountPaise: 10850, note: 'Day Kart B-204' }))
      .toBe('upi://pay?pa=daykart%40okaxis&pn=Day%20Kart&am=108.50&cu=INR&tn=Day%20Kart%20B-204')
  })
  it('leaves out an empty payee name and note', () => {
    expect(upiLink({ upiId: ' 9876543210@ybl ', amountPaise: 2900 })).toBe('upi://pay?pa=9876543210%40ybl&am=29.00&cu=INR')
  })
  it('opens a chosen UPI app', () => {
    const link = 'upi://pay?pa=daykart%40okaxis&am=58.00&cu=INR'
    expect(upiAppLink(link, 'phonepe', 'android'))
      .toBe('intent://pay?pa=daykart%40okaxis&am=58.00&cu=INR#Intent;scheme=upi;package=com.phonepe.app;end')
    expect(upiAppLink(link, 'gpay', 'ios')).toBe('gpay://upi/pay?pa=daykart%40okaxis&am=58.00&cu=INR')
    expect(upiAppLink(link, 'paytm', 'ios')).toBe('paytmmp://pay?pa=daykart%40okaxis&am=58.00&cu=INR')
  })
  it('checks UPI IDs', () => {
    expect(isValidUpiId('9876543210@ybl')).toBe(true)
    expect(isValidUpiId('ravi.dairy@oksbi')).toBe(true)
    expect(isValidUpiId('ravi dairy@oksbi')).toBe(false)
    expect(isValidUpiId('9876543210')).toBe(false)
    expect(isValidUpiId('@ybl')).toBe(false)
  })
})
