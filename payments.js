const dayMs = 86_400_000;
const iso = date => date.toISOString().slice(0, 10);
const at = date => new Date(date + 'T00:00:00Z');
const dateValid = value => typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(+at(value)) && iso(at(value)) === value;
const amountValid = value => Number.isSafeInteger(value) && value > 0;
const object = value => value && typeof value === 'object' && !Array.isArray(value);

export function isSingleEmoji(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 32 &&
    [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(value)].length === 1 &&
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value);
}

export function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
export const addDays = (date, days) => iso(new Date(+at(date) + days * dayMs));
export const saturdayOf = date => addDays(date, -((at(date).getUTCDay() + 1) % 7));

function monthlyDate(start, offset) {
  const original = at(start);
  const month = new Date(Date.UTC(original.getUTCFullYear(), original.getUTCMonth() + offset, 1));
  const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  month.setUTCDate(Math.min(original.getUTCDate(), last));
  return iso(month);
}
function monthDistance(start, end) {
  return (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(end.slice(5, 7)) - Number(start.slice(5, 7));
}
function occursOn(payment, date) {
  if (date < payment.start || (payment.end && date > payment.end)) return false;
  if (payment.repeat === 'once') return date === payment.start;
  if (payment.repeat === 'weekly') return (+at(date) - +at(payment.start)) % (7 * dayMs) === 0;
  return monthlyDate(payment.start, monthDistance(payment.start, date)) === date;
}
function validSchedule(p) {
  return object(p) && typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 100 &&
    typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 60 &&
    (p.category === undefined || (typeof p.category === 'string' && p.category.length <= 60)) &&
    (p.icon === undefined || p.icon === '' || isSingleEmoji(p.icon)) && amountValid(p.amount) && typeof p.estimate === 'boolean' && dateValid(p.start) &&
    ['once', 'weekly', 'monthly'].includes(p.repeat) &&
    (p.end === '' || (p.repeat !== 'once' && dateValid(p.end) && p.end >= p.start));
}
export function validPayments(payments) {
  return Array.isArray(payments) && new Set(payments.map(p => p?.id)).size === payments.length &&
    payments.every(p => validSchedule(p) && object(p.overrides) &&
      Object.entries(p.overrides).every(([date, entry]) => dateValid(date) && occursOn(p, date) &&
        object(entry) && typeof entry.paid === 'boolean' &&
        (entry.amount === undefined || amountValid(entry.amount))));
}
export const paymentNameKey = name => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-GB');

export function sharedPaymentIcons(payments) {
  const icons = new Map();
  for (const payment of payments) {
    const key = paymentNameKey(payment.name);
    if (payment.icon && !icons.has(key)) icons.set(key, payment.icon);
  }
  return icons;
}

export function saveSchedule(state, schedule, { iconChanged = schedule.icon !== undefined } = {}) {
  if (!validSchedule(schedule)) throw Error('Enter a name, positive amount and valid dates. The end date must be on or after the first due date.');
  const payments = state.payments ?? [];
  const existing = payments.find(p => p.id === schedule.id);
  const overrides = Object.fromEntries(Object.entries(existing?.overrides ?? {})
    .filter(([date]) => occursOn(schedule, date)));
  const nameKey = paymentNameKey(schedule.name);
  const icons = sharedPaymentIcons(payments);
  const icon = iconChanged ? schedule.icon ?? '' :
    icons.get(nameKey) ?? (existing && icons.get(paymentNameKey(existing.name))) ?? '';
  const payment = { ...schedule, icon, overrides };
  const updated = existing ? payments : [...payments, payment];
  return {
    ...state,
    payments: updated.map(p => {
      if (p.id === payment.id) return payment;
      return paymentNameKey(p.name) === nameKey && p.icon !== icon ? { ...p, icon } : p;
    })
  };
}
export function importSchedule(state, file) {
  if (file?.format !== 'balance-payment-schedule-v1' || !validPayments(file.payments)) {
    throw Error('Choose a valid Balance payment schedule file.');
  }
  const payments = state.payments ?? [];
  const ids = new Set(payments.map(p => p.id));
  return { ...state, payments: [...payments, ...file.payments.filter(p => !ids.has(p.id))] };
}
export function setOccurrence(state, id, date, changes) {
  const payments = state.payments ?? [];
  const payment = payments.find(p => p.id === id);
  if (!payment || !dateValid(date) || !occursOn(payment, date)) throw Error('This payment occurrence is no longer scheduled.');
  const override = { paid: false, ...payment.overrides[date], ...changes };
  if (typeof override.paid !== 'boolean' || (override.amount !== undefined && !amountValid(override.amount))) {
    throw Error('Enter a valid payment amount.');
  }
  if (override.amount === undefined) delete override.amount;
  const overrides = { ...payment.overrides };
  if (override.paid || override.amount !== undefined) overrides[date] = override;
  else delete overrides[date];
  return { ...state, payments: payments.map(p => p.id === id ? { ...p, overrides } : p) };
}
export function occurrences(payments, first, last, unpaidOnly = false) {
  const result = [];
  for (const payment of payments) {
    const from = first && first > payment.start ? first : payment.start;
    const to = payment.end && payment.end < last ? payment.end : last;
    if (from > to) continue;
    const append = date => {
      const override = payment.overrides[date];
      if (unpaidOnly && override?.paid) return;
      result.push({ payment, date, paid: override?.paid ?? false, amount: override?.amount ?? payment.amount,
        estimate: payment.estimate && override?.amount === undefined, overridden: override?.amount !== undefined });
    };
    if (payment.repeat === 'once') {
      if (payment.start >= from) append(payment.start);
    } else if (payment.repeat === 'weekly') {
      const offset = Math.ceil((+at(from) - +at(payment.start)) / (7 * dayMs)) * 7;
      const endTime = +at(to);
      for (let time = +at(payment.start) + offset * dayMs; time <= endTime; time += 7 * dayMs) {
        append(iso(new Date(time)));
      }
    } else {
      const finalMonth = monthDistance(payment.start, to);
      for (let month = monthDistance(payment.start, from); month <= finalMonth; month++) {
        const date = monthlyDate(payment.start, month);
        if (date >= from && date <= to) append(date);
      }
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}
export const paymentTotals = items => ({
  total: items.reduce((sum, item) => sum + item.amount, 0),
  outstanding: items.reduce((sum, item) => sum + (item.paid ? 0 : item.amount), 0)
});

export function paymentCategoryTotals(items) {
  const totals = new Map();
  for (const { payment, amount } of items) {
    const category = payment.category?.trim() ?? '';
    totals.set(category, (totals.get(category) ?? 0) + amount);
  }
  return [...totals].sort(([a], [b]) => (a && b ? a.localeCompare(b, 'en-GB') : Number(!a) - Number(!b)));
}
