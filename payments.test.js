import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, migrateState, validState } from './model.js';
import { addDays, saturdayOf, importSchedule, occurrences, paymentCategoryTotals, paymentTotals, saveSchedule, setOccurrence, sharedPaymentIcons } from './payments.js';

const schedule = (fields = {}) => ({
  id: 'test-payment', name: 'Example payment', start: '2026-12-31', amount: 1234,
  estimate: true, repeat: 'monthly', end: '', overrides: {}, ...fields
});

test('payday funds the following Saturday to Friday, including across years', () => {
  const periods = [
    ['2026-11-27', '2026-11-28', '2026-12-04'],
    ['2026-12-04', '2026-12-05', '2026-12-11'],
    ['2026-12-11', '2026-12-12', '2026-12-18'],
    ['2026-12-18', '2026-12-19', '2026-12-25'],
    ['2026-12-25', '2026-12-26', '2027-01-01']
  ];
  for (const [payday, start, end] of periods) {
    assert.equal(addDays(start, -1), payday);
    assert.equal(saturdayOf(start), start);
    assert.equal(saturdayOf(end), start);
    assert.equal(addDays(start, 6), end);
    assert.equal(saturdayOf(addDays(end, 1)), addDays(start, 7));
  }
  const fridayPayment = schedule({ start: '2026-12-04', repeat: 'once' });
  assert.equal(occurrences([fridayPayment], '2026-11-28', '2026-12-04').length, 1);
  assert.equal(occurrences([fridayPayment], '2026-12-05', '2026-12-11').length, 0);
});

test('recurrence starts on the first due date and end dates are inclusive', () => {
  const dates = items => items.map(item => item.date);
  const monthly = schedule({ end: '2027-03-31' });
  assert.deepEqual(dates(occurrences([monthly], '2026-11-01', '2027-04-30')),
    ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  const weekly = schedule({ start: '2026-12-25', repeat: 'weekly', end: '2027-01-01' });
  assert.deepEqual(dates(occurrences([weekly], '2026-12-01', '2027-01-31')), ['2026-12-25', '2027-01-01']);
  assert.deepEqual(dates(occurrences([schedule({ repeat: 'once' })], '2026-12-01', '2027-01-31')), ['2026-12-31']);
});

test('status, amount overrides, and overdue filtering apply per occurrence', () => {
  const previous = { ...initialState(), budgets: [], payments: [schedule()] };
  const next = setOccurrence(previous, 'test-payment', '2026-12-31', { paid: true, amount: 4500 });
  assert.equal(next.balances, previous.balances);
  assert.equal(next.budgets, previous.budgets);
  assert.equal(next.history, previous.history);
  const items = occurrences(next.payments, '2026-12-01', '2027-01-31');
  assert.deepEqual(items.map(({ paid, amount, estimate }) => [paid, amount, estimate]),
    [[true, 4500, false], [false, 1234, true]]);
  assert.deepEqual(paymentTotals(items), { total: 5734, outstanding: 1234 });
  assert.deepEqual(occurrences(next.payments, null, '2027-01-01', true), []);
  const reopened = setOccurrence(next, 'test-payment', '2026-12-31', { paid: false });
  assert.equal(occurrences(reopened.payments, null, '2027-01-01', true)[0].amount, 4500);
  const reset = setOccurrence(reopened, 'test-payment', '2026-12-31', { amount: undefined });
  assert.deepEqual(reset.payments[0].overrides, {});
  const edited = saveSchedule(next, schedule({ start: '2027-01-31' }));
  assert.deepEqual(edited.payments[0].overrides, {});
  assert.throws(() => setOccurrence(next, 'test-payment', '2026-11-30', { paid: true }));
});

test('private import appends independent schedules and backups preserve all data', () => {
  const legacy = { ...initialState(), budgets: [{ id: 'allocation', name: 'Example', icon: '🧾', remaining: 100, allocated: 200 }] };
  legacy.balances.Flex = 5000;
  assert.ok(validState(migrateState(legacy)));
  const existing = saveSchedule(legacy, schedule({ id: 'existing' }));
  const file = { format: 'balance-payment-schedule-v1', payments: [schedule(), schedule({ id: 'separate', icon: '👩‍💻', category: 'Subscriptions' })] };
  const merged = importSchedule(existing, file);
  assert.deepEqual(merged.payments.map(payment => payment.id), ['existing', 'test-payment', 'separate']);
  assert.equal(merged.balances, legacy.balances);
  assert.equal(merged.budgets, legacy.budgets);
  const marked = setOccurrence(merged, 'test-payment', '2026-12-31', { paid: true, amount: 300 });
  const backup = migrateState(JSON.parse(JSON.stringify(marked)));
  assert.ok(validState(backup));
  assert.deepEqual(backup, marked);
  assert.equal(backup.payments[2].icon, '👩‍💻');
  assert.equal(backup.payments[2].category, 'Subscriptions');
  assert.throws(() => saveSchedule(backup, schedule({ category: 42 })));
  assert.throws(() => saveSchedule(backup, schedule({ icon: '🧾✨' })));
  assert.deepEqual(importSchedule(backup, file), backup);
  assert.throws(() => importSchedule(backup, { ...file, payments: [schedule({ start: '2027-02-30' })] }));
});

test('category totals use occurrence amounts for the selected unpaid week', () => {
  const payments = [
    schedule({ id: 'first', category: 'Utilities', start: '2026-12-04', overrides: { '2026-12-04': { paid: false, amount: 4567 } } }),
    schedule({ id: 'second', category: 'Utilities', start: '2026-12-03' }),
    schedule({ id: 'paid', category: 'Utilities', start: '2026-12-04', overrides: { '2026-12-04': { paid: true } } }),
    schedule({ id: 'uncategorised', start: '2026-11-30' }),
    schedule({ id: 'next-week', category: 'Utilities', start: '2026-12-05' })
  ];
  const items = occurrences(payments, '2026-11-28', '2026-12-04', true);
  assert.deepEqual(paymentCategoryTotals(items), [['Utilities', 5801], ['', 1234]]);
  assert.equal(paymentTotals(items).total, 7035);
});

test('changing a bill emoji updates same-name schedules and preserves their occurrences', () => {
  const rent = schedule({ id: 'rent-1', name: 'Example rent', icon: '🏡' });
  const otherDate = schedule({ id: 'rent-2', name: 'example   RENT', repeat: 'once', icon: '🌱',
    overrides: { '2026-12-31': { paid: true, amount: 2100 } } });
  const unrelated = schedule({ id: 'water', name: 'Water', icon: '💧' });
  let state = { ...initialState(), payments: [rent, otherDate, unrelated] };
  assert.equal(sharedPaymentIcons(state.payments).get('example rent'), '🏡');
  state = saveSchedule(state, { ...otherDate, icon: '🏠' });
  assert.deepEqual(state.payments.map(p => p.icon), ['🏠', '🏠', '💧']);
  assert.deepEqual(state.payments[1].overrides, otherDate.overrides);
  state = saveSchedule(state, schedule({ id: 'rent-3', name: 'Example Rent', icon: '' }), { iconChanged: false });
  assert.equal(state.payments[3].icon, '🏠');
  state = saveSchedule(state, schedule({ id: 'rent-4', name: 'Example rent', icon: '🔑' }));
  assert.deepEqual(state.payments.map(p => p.icon), ['🔑', '🔑', '💧', '🔑', '🔑']);
  const laterRent = occurrences(state.payments, '2027-01-01', '2027-01-31').find(item => item.payment.id === rent.id);
  assert.equal(laterRent.payment.icon, '🔑');
  state = saveSchedule(state, { ...state.payments[0], icon: '' });
  assert.deepEqual(state.payments.map(p => p.icon), ['', '', '💧', '', '']);
});
