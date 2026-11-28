import { amountInPence } from './model.js';
import { addDays, saturdayOf, importSchedule, localDate, occurrences, paymentTotals, saveSchedule, setOccurrence } from './payments.js';

const $ = id => document.getElementById(id);
const formatDate = (date, options) => new Date(date + 'T00:00:00Z')
  .toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const shortDate = date => formatDate(date, { day: 'numeric', month: 'short' });
const fullDate = date => formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function setupCalendar({ getState, save, money }) {
  let current = saturdayOf(localDate());
  let week = current;
  let editingId, selectedOccurrence;
  const payments = () => getState().payments ?? [];
  const viewed = () => location.hash === '#calendar';
  const message = text => { $('calendar-message').textContent = text; };
  const commit = (next, status) => {
    if (!save(next)) throw Error('Could not save on this device. Free up browser storage and try again.');
    message(status);
  };
  const tryAction = (errorId, action) => {
    $(errorId).textContent = '';
    try { action(); }
    catch (error) { $(errorId).textContent = error.message; }
  };
  function button(label, handler) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'outline';
    control.textContent = label;
    control.onclick = handler;
    return control;
  }
  function renderList(id, items, emptyText) {
    const container = $(id);
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = emptyText;
      container.replaceChildren(empty);
      return;
    }
    const list = document.createElement('ul');
    list.className = 'payment-list';
    for (const item of items) {
      const row = document.createElement('li');
      const heading = document.createElement('div');
      heading.className = 'payment-row-heading';
      const name = document.createElement('strong');
      name.textContent = item.payment.name;
      const amount = document.createElement('strong');
      amount.textContent = money(item.amount);
      heading.append(name, amount);
      const meta = document.createElement('p');
      meta.className = 'muted';
      const repeat = { once: 'One-off', weekly: 'Weekly', monthly: 'Monthly' }[item.payment.repeat];
      meta.textContent = [fullDate(item.date), repeat, item.paid ? 'Paid' : 'Unpaid', item.estimate && 'Estimate'].filter(Boolean).join(' · ');
      const controls = document.createElement('div');
      controls.className = 'payment-controls';
      const toggle = button(item.paid ? 'Mark unpaid' : 'Mark paid', () => {
        const markingPaid = !item.paid;
        tryAction('calendar-message', () => {
          commit(setOccurrence(getState(), item.payment.id, item.date, { paid: markingPaid }),
            `${item.payment.name} marked ${markingPaid ? 'paid' : 'unpaid'}.`);
          const replacement = [...document.querySelectorAll('#' + id + ' [data-payment-toggle]')]
            .find(control => control.dataset.paymentToggle === toggle.dataset.paymentToggle);
          (replacement ?? $('week-details').querySelector('summary')).focus();
        });
      });
      toggle.dataset.paymentToggle = JSON.stringify([item.payment.id, item.date]);
      controls.append(toggle, button('Edit this amount', () => openOccurrence(item)),
        button(item.payment.repeat === 'once' ? 'Edit payment' : 'Edit schedule', () => openSchedule(item.payment)));
      row.append(heading, meta, controls);
      list.append(row);
    }
    container.replaceChildren(list);
  }
  function render() {
    if (!viewed()) return;
    const today = localDate();
    const newCurrent = saturdayOf(today);
    if (week === current) week = newCurrent;
    current = newCurrent;
    const end = addDays(week, 6);
    const items = occurrences(payments(), week, end);
    const { total, outstanding } = paymentTotals(items);
    const startLabel = week.slice(0, 4) === end.slice(0, 4) ? shortDate(week) :
      formatDate(week, { day: 'numeric', month: 'short', year: 'numeric' });
    $('week-title').textContent = `${startLabel} – ${formatDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    $('week-payday').textContent = `Funded by payday on ${fullDate(addDays(week, -1))}`;
    $('week-total').textContent = money(total);
    $('week-outstanding').textContent = money(outstanding);
    $('week-count').textContent = `(${items.length})`;
    $('current-week').disabled = week === current;
    renderList('week-payments', items, 'No payments this week.');
    renderList('overdue-payments', occurrences(payments(), null, addDays(today, -1), true), 'No overdue payments.');
  }
  function showView(focus) {
    const active = viewed();
    $('home-view').hidden = active;
    $('calendar-view').hidden = !active;
    document.title = active ? 'Payment calendar — Balance' : 'Balance — your debt tracker';
    if (active) {
      week = current = saturdayOf(localDate());
      $('week-details').open = false;
      render();
    }
    if (focus) $(active ? 'calendar-title' : 'open-calendar').focus();
  }
  function browse(start) {
    week = start;
    message('');
    render();
  }
  $('previous-week').onclick = () => browse(addDays(week, -7));
  $('next-week').onclick = () => browse(addDays(week, 7));
  $('current-week').onclick = () => { browse(saturdayOf(localDate())); $('previous-week').focus(); };
  window.addEventListener('hashchange', () => showView(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  window.addEventListener('pageshow', render);

  function updateEndField() {
    const once = $('payment-repeat').value === 'once';
    $('payment-end-field').hidden = once;
    $('payment-end').disabled = once;
    $('payment-end').min = $('payment-start').value || '1000-01-01';
  }
  $('payment-repeat').onchange = updateEndField;
  $('payment-start').onchange = updateEndField;
  function openSchedule(payment) {
    editingId = payment?.id;
    $('payment-form').reset();
    $('payment-title').textContent = payment ? 'Edit payment schedule' : 'Add payment';
    $('payment-error').textContent = '';
    $('delete-payment').hidden = !payment;
    $('payment-name').value = payment?.name ?? '';
    $('payment-amount').value = payment ? (payment.amount / 100).toFixed(2) : '';
    $('payment-start').value = payment?.start ?? (week === current ? localDate() : week);
    $('payment-repeat').value = payment?.repeat ?? 'once';
    $('payment-end').value = payment?.end ?? '';
    $('payment-estimate').checked = payment?.estimate ?? false;
    updateEndField();
    $('payment-dialog').showModal();
  }
  $('add-payment').onclick = () => openSchedule();
  $('cancel-payment').onclick = () => $('payment-dialog').close();
  $('payment-form').onsubmit = event => {
    event.preventDefault();
    tryAction('payment-error', () => {
      const repeat = $('payment-repeat').value;
      if (editingId && !payments().some(p => p.id === editingId)) throw Error('This payment schedule has been deleted.');
      const schedule = {
        id: editingId ?? crypto.randomUUID(),
        name: $('payment-name').value.trim(),
        amount: amountInPence($('payment-amount').value),
        estimate: $('payment-estimate').checked,
        start: $('payment-start').value,
        repeat,
        end: repeat === 'once' ? '' : $('payment-end').value
      };
      commit(saveSchedule(getState(), schedule), 'Payment schedule saved.');
      $('payment-dialog').close();
      if (!editingId) week = saturdayOf(schedule.start);
      $('week-details').open = true;
      render();
      $('week-details').querySelector('summary').focus();
    });
  };
  $('delete-payment').onclick = () => {
    const payment = payments().find(p => p.id === editingId);
    if (!payment || !confirm(`Delete “${payment.name}” and all its occurrences?`)) return;
    tryAction('payment-error', () => {
      commit({ ...getState(), payments: payments().filter(p => p.id !== editingId) }, 'Payment schedule deleted.');
      $('payment-dialog').close();
      $('week-details').querySelector('summary').focus();
    });
  };

  function openOccurrence(item) {
    selectedOccurrence = item;
    $('occurrence-description').textContent = `${item.payment.name} · ${fullDate(item.date)}`;
    $('occurrence-amount').value = (item.amount / 100).toFixed(2);
    $('occurrence-error').textContent = '';
    $('reset-occurrence').hidden = !item.overridden;
    $('occurrence-dialog').showModal();
  }
  function saveOccurrence(readAmount) {
    tryAction('occurrence-error', () => {
      const { payment, date } = selectedOccurrence;
      commit(setOccurrence(getState(), payment.id, date, { amount: readAmount() }), 'Payment amount updated for this date.');
      $('occurrence-dialog').close();
      $('week-details').querySelector('summary').focus();
    });
  }
  $('cancel-occurrence').onclick = () => $('occurrence-dialog').close();
  $('reset-occurrence').onclick = () => saveOccurrence(() => undefined);
  $('occurrence-form').onsubmit = event => {
    event.preventDefault();
    saveOccurrence(() => amountInPence($('occurrence-amount').value));
  };

  const importDialog = $('payment-import-dialog');
  const importInput = $('payment-import-text');
  const importError = $('payment-import-error');
  const maxImportSize = 5_000_000;
  function loadSchedule(text) {
    if (text.length > maxImportSize) throw Error('Payment schedule is too large.');
    let data;
    try { data = JSON.parse(text); }
    catch { throw Error('Enter valid Balance payment schedule JSON.'); }
    const next = importSchedule(getState(), data);
    const count = next.payments.length - payments().length;
    if (count) commit(next, `${count} payment schedule${count === 1 ? '' : 's'} imported.`);
    else message('These payment schedules are already on this device.');
    importInput.value = '';
    importDialog.close();
    $('calendar-title').focus();
  }
  $('import-payments').onclick = () => {
    importError.textContent = '';
    importDialog.showModal();
  };
  $('cancel-payment-import').onclick = () => importDialog.close();
  $('payment-import-form').onsubmit = event => {
    event.preventDefault();
    tryAction('payment-import-error', () => loadSchedule(importInput.value));
  };
  $('choose-payment-file').onclick = () => $('payment-file').click();
  $('payment-file').onchange = async () => {
    const input = $('payment-file');
    const file = input.files[0];
    if (!file) return;
    importError.textContent = '';
    try {
      if (file.size > maxImportSize) throw Error('Payment schedule is too large.');
      const text = await file.text();
      if (importDialog.open) loadSchedule(text);
    } catch (error) {
      importError.textContent = error.message;
    } finally {
      input.value = '';
    }
  };
  showView(false);
  return render;
}
