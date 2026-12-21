/** Works out how far a value moved, in plain code, so the figure can be trusted. Returns null when there is nothing to calculate. */
export type Delta =
  | { kind: 'date'; from: Date; to: Date; days: number; text: string }
  | { kind: 'number'; from: number; to: number; unit: string; percent: number; text: string };

const DATE = /^(\d{1,2}) (january|february|march|april|may|june|july|august|september|october|november|december) (\d{4})$/i;
const NUMBER = /^(\d[\d,]*(?:\.\d+)?)\s*([^\d\s]*)$/; // one figure and at most one word of unit
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function parseDate(value: string): Date | null {
  const [, day, month, year] = value.trim().match(DATE) ?? [];
  if (!day) return null;
  const date = new Date(Date.UTC(Number(year), months.indexOf(month!.toLowerCase()), Number(day)));
  return date.getUTCDate() === Number(day) ? date : null; // refuses 31 February
}

function parseNumber(value: string): { amount: number; unit: string } | null {
  const [, amount, unit = ''] = value.trim().match(NUMBER) ?? [];
  return amount ? { amount: Number(amount.replaceAll(',', '')), unit: unit.trim() } : null;
}

export function describeDelta(before: string | null, after: string | null): Delta | null {
  if (!before || !after) return null;
  const [d1, d2] = [parseDate(before), parseDate(after)];
  if (d1 && d2) {
    const days = Math.round((d2.getTime() - d1.getTime()) / 86_400_000);
    if (!days) return null;
    return { kind: 'date', from: d1, to: d2, days, text: `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ${days > 0 ? 'later' : 'earlier'}` };
  }
  const [n1, n2] = [parseNumber(before), parseNumber(after)];
  if (!n1 || !n2 || n1.unit.toLowerCase() !== n2.unit.toLowerCase() || !n1.amount || n1.amount === n2.amount) return null;
  const change = n2.amount - n1.amount;
  const percent = (change / n1.amount) * 100;
  const size = Math.abs(change).toLocaleString('en-GB', { maximumFractionDigits: 2 });
  const share = Math.abs(percent).toLocaleString('en-GB', { maximumFractionDigits: 1 });
  return { kind: 'number', from: n1.amount, to: n2.amount, unit: n1.unit, percent, text: `${size}${n1.unit ? ` ${n1.unit}` : ''} ${change > 0 ? 'more' : 'less'} (${change > 0 ? '+' : '−'}${share}%)` };
}
