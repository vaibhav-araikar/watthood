// Sample data for the offline prototype. Never authorize a real booking on a phone.
export const palette = {
  green: '#38E88A', mint: '#92F5BC', bg: '#080D0B', surface: '#101B17',
  card: '#14221B', raised: '#203229', line: '#2B4034', text: '#FFFFFF',
  muted: '#A0B3A8', warn: '#FFD28A', danger: '#FFADA6',
} as const;

export const chargers = [
  { id: 'grove', name: 'Palm Grove', area: 'Bandra West', km: 0.8, plug: 'Type 2', kw: 7.4, paise: 850, type: 'AC' },
  { id: 'bay', name: 'Bay View', area: 'Bandra East', km: 2.1, plug: 'CCS 2', kw: 30, paise: 1400, type: 'DC' },
  { id: 'terrace', name: 'Green Terrace', area: 'Khar West', km: 3.2, plug: 'Type 2', kw: 11, paise: 1000, type: 'AC' },
] as const;
export type Charger = (typeof chargers)[number];
export const filters = ['All', 'Type 2', 'CCS 2', 'Up to ₹10'] as const;
export type Filter = (typeof filters)[number];
export function matches(filter: Filter) {
  return chargers.filter(c => filter === 'All' || c.plug === filter || (filter === 'Up to ₹10' && c.paise <= 1000));
}
export function price(paise: number) {
  if (!Number.isSafeInteger(paise) || paise < 1) throw Error('Invalid sample rate');
  return '₹' + (paise / 100).toFixed(2);
}

// The sample day starts at 09:00 IST. The three time choices are one hour each.
export const slots = [10, 14, 17] as const;
export type Hour = (typeof slots)[number];
export const clock = (hour: number) => (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM');
export type Role = 'driver' | 'host';
export type Status = 'requested' | 'confirmed' | 'cancelled' | 'rejected';
export type Request = { charger: Charger; start: Hour; status: Status; revision: number };
export function active(b: Request | null): boolean {
  return b?.status === 'requested' || b?.status === 'confirmed';
}
export type Action =
  | { kind: 'request'; actor: 'driver'; id: string; start: Hour }
  | { kind: 'accept' | 'reject'; actor: 'host'; revision: number }
  | { kind: 'cancel'; actor: 'driver' | 'host'; revision: number };

export function transition(b: Request | null, action: Action): Request | null {
  if (action.kind === 'request') {
    const charger = chargers.find(c => c.id === action.id);
    if (active(b) || !charger || action.actor !== 'driver' || !slots.includes(action.start)) return b;
    return { charger, start: action.start, status: 'requested', revision: (b?.revision ?? 0) + 1 };
  }
  if (!b || b.revision !== action.revision || !active(b)) return b;
  let status: Status;
  if (action.kind === 'cancel' && (action.actor === 'driver' || (action.actor === 'host' && b.status === 'confirmed'))) {
    status = 'cancelled';
  } else if (action.actor === 'host' && b.status === 'requested' && (action.kind === 'accept' || action.kind === 'reject')) {
    status = action.kind === 'accept' ? 'confirmed' : 'rejected';
  } else return b;
  return { ...b, status, revision: b.revision + 1 };
}

export function canShowGate(b: Request | null, role: Role, nowHour: number) {
  return role === 'driver' && b?.status === 'confirmed' && Number.isFinite(nowHour)
    && slots.includes(b.start) && nowHour >= b.start - 24 && nowHour < b.start + 1;
}
