import { amountInPence } from './model.js';
import { addDays, saturdayOf, importSchedule, isSingleEmoji, localDate, occurrences, paymentTotals, saveSchedule, setOccurrence } from './payments.js';

const $ = id => document.getElementById(id);
const formatDate = (date, options) => new Date(date + 'T00:00:00Z')
  .toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const monthOf = date => date.slice(0, 7) + '-01';
const monthName = date => formatDate(date, { month: 'long', year: 'numeric' });
const shortDate = date => formatDate(date, { day: 'numeric', month: 'short' });
const defaultIcons = ['🌿', '🧾', '✨', '🌙', '🍃', '💫'];
function billIcon(payment) {
  const seed = [...payment.id].reduce((sum, char) => sum + char.codePointAt(0), 0);
  return payment.icon || defaultIcons[seed % defaultIcons.length];
}
const fullDate = date => formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function setupCalendar({ getState, save, money }) {
  let selectedDate = localDate();
  let month = monthOf(selectedDate);
  let allBills = false;
  let upcomingDate;
  let editingId, selectedOccurrence, scheduleOccurrence;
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
  function button(label, className, handler) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = className;
    control.textContent = label;
    control.onclick = handler;
    return control;
  }
  function renderList(id, items, emptyText) {
    const container = $(id);
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted bill-empty';
      empty.textContent = emptyText;
      container.replaceChildren(empty);
      return;
    }
    const list = document.createElement('ul');
    list.className = 'payment-list';
    for (const item of items) {
      const row = document.createElement('li');
      const name = button('', 'bill-name', event => openSchedule(item, event.currentTarget));
      const icon = document.createElement('span');
      icon.className = 'bill-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = billIcon(item.payment);
      const text = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = item.payment.name;
      const detail = document.createElement('small');
      detail.textContent = shortDate(item.date);
      text.append(title, detail);
      name.append(icon, text);
      const amount = button(money(item.amount), 'bill-amount', event => openOccurrence(item, event.currentTarget));
      amount.setAttribute('aria-label', `Change amount for ${item.payment.name} on ${fullDate(item.date)}, ${money(item.amount)}`);
      if (item.paid || item.estimate) {
        const status = document.createElement('small');
        status.textContent = [item.paid && 'Paid', item.estimate && 'Estimate'].filter(Boolean).join(' · ');
        amount.append(status);
      }
      // Keep a stable focus target when a modal save re-renders the list.
      name.dataset.billControl = JSON.stringify([id, item.payment.id, item.date, 'name']);
      amount.dataset.billControl = JSON.stringify([id, item.payment.id, item.date, 'amount']);
      row.append(name, amount);
      list.append(row);
    }
    container.replaceChildren(list);
  }
  function renderDays(id, days, items, today) {
    const weekly = id === 'upcoming-days';
    const byDate = new Map();
    for (const item of items) {
      if (!byDate.has(item.date)) byDate.set(item.date, []);
      byDate.get(item.date).push(item);
    }
    $(id).replaceChildren(...days.map(date => {
      const bills = byDate.get(date) ?? [];
      const day = button(String(Number(date.slice(8))), 'month-day', () => {
        if (weekly) upcomingDate = upcomingDate === date ? undefined : date;
        else selectedDate = date;
        render();
        [...$(id).querySelectorAll('button')].find(control => control.dataset.date === date)
          ?.focus({ preventScroll: true });
      });
      day.dataset.date = date;
      day.setAttribute('aria-label', `${fullDate(date)}, ${bills.length} ${bills.length === 1 ? 'bill' : 'bills'}`);
      day.setAttribute('aria-pressed', String(date === (weekly ? upcomingDate : selectedDate)));
      if (date === today) day.setAttribute('aria-current', 'date');
      day.classList.toggle('outside-month', !weekly && monthOf(date) !== month);
      const marker = document.createElement('span');
      marker.className = 'day-marker';
      marker.classList.toggle('day-marker-empty', !bills.length);
      marker.setAttribute('aria-hidden', 'true');
      marker.textContent = bills.length ? billIcon(bills[0].payment) : '';
      if (bills.length > 1) marker.textContent += ` +${bills.length - 1}`;
      day.append(marker);
      if (!weekly) return day;

      const column = document.createElement('div');
      const weekday = document.createElement('span');
      weekday.className = 'upcoming-weekday';
      weekday.setAttribute('aria-hidden', 'true');
      weekday.textContent = formatDate(date, { weekday: 'narrow' });
      column.append(weekday, day);
      return column;
    }));
  }
  function render() {
    if (!viewed()) return;
    const today = localDate();
    $('show-upcoming').setAttribute('aria-pressed', String(!allBills));
    $('show-all').setAttribute('aria-pressed', String(allBills));
    $('upcoming-calendar').hidden = allBills;
    $('all-bills-calendar').hidden = !allBills;
    $('bill-history').hidden = !allBills;

    let items, emptyText, date;
    if (allBills) {
      const start = saturdayOf(month);
      const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
      const monthItems = occurrences(payments(), start, days.at(-1));
      $('month-title').textContent = monthName(month);
      renderDays('month-days', days, monthItems, today);
      date = selectedDate;
      items = monthItems.filter(item => item.date === date);
      emptyText = 'No bills on this date.';

      const week = saturdayOf(date);
      const end = addDays(week, 6);
      const { total, outstanding } = paymentTotals(occurrences(payments(), week, end));
      $('bill-week-range').textContent = `${shortDate(week)} – ${shortDate(end)}`;
      $('week-payday').textContent = `Funded by payday on ${fullDate(addDays(week, -1))}`;
      $('week-total').textContent = money(total);
      $('week-outstanding').textContent = money(outstanding);
      renderList('overdue-payments', occurrences(payments(), null, addDays(today, -1), true), 'No overdue bills.');
    } else {
      const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
      const upcoming = occurrences(payments(), today, days.at(-1), true);
      if (!days.includes(upcomingDate)) upcomingDate = undefined;
      $('upcoming-count').textContent = `${upcoming.length} ${upcoming.length === 1 ? 'bill' : 'bills'}`;
      renderDays('upcoming-days', days, upcoming, today);
      date = upcomingDate;
      items = date ? upcoming.filter(item => item.date === date) : upcoming;
      emptyText = date ? 'No upcoming bills on this date.' : 'No unpaid bills due within the next 7 days.';
    }
    $('bills-list-title').textContent = allBills ? 'Bills on this date' : 'Upcoming Bills';
    $('bills-list-date').textContent = date ? fullDate(date) : '';
    renderList('bill-list', items, emptyText);
    $('bill-total-label').textContent = date ? 'Total for this date' : 'Total upcoming';
    $('bill-total-amount').textContent = money(paymentTotals(items).total);
  }
  function showView(focus) {
    const active = viewed();
    $('home-view').hidden = active;
    $('calendar-view').hidden = !active;
    document.title = active ? 'Bills — Balance' : 'Balance — your debt tracker';
    if (active) {
      selectedDate = localDate();
      month = monthOf(selectedDate);
      allBills = false;
      upcomingDate = undefined;
      render();
    }
    if (focus) $(active ? 'calendar-title' : 'open-calendar').focus({ preventScroll: true });
  }
  function browse(offset) {
    const date = new Date(month + 'T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + offset);
    month = date.toISOString().slice(0, 10);
    selectedDate = month === monthOf(localDate()) ? localDate() : month;
    render();
  }
  $('previous-month').onclick = () => browse(-1);
  $('next-month').onclick = () => browse(1);
  $('show-upcoming').onclick = () => {
    allBills = false;
    upcomingDate = undefined;
    render();
  };
  $('show-all').onclick = () => { allBills = true; render(); };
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
  let returnControl;
  function closeBillDialog(id) {
    $(id).close();
    const replacement = [...document.querySelectorAll('[data-bill-control]')]
      .find(control => control.dataset.billControl === returnControl);
    (replacement ?? $('bills-list-title')).focus({ preventScroll: true });
  }
  function openSchedule(item, control) {
    scheduleOccurrence = item;
    returnControl = control?.dataset.billControl;
    const payment = item?.payment;
    editingId = payment?.id;
    $('payment-form').reset();
    $('payment-title').textContent = payment?.name ?? 'Add bill';
    $('toggle-payment-status').hidden = !item;
    if (item) $('toggle-payment-status').textContent = `Mark ${shortDate(item.date)} ${item.paid ? 'unpaid' : 'paid'}`;
    $('payment-icon').value = payment?.icon ?? '';
    $('payment-error').textContent = '';
    $('delete-payment').hidden = !payment;
    $('payment-name').value = payment?.name ?? '';
    $('payment-amount').value = payment ? (payment.amount / 100).toFixed(2) : '';
    $('payment-start').value = payment?.start ?? (allBills ? selectedDate : upcomingDate ?? localDate());
    $('payment-repeat').value = payment?.repeat ?? 'once';
    $('payment-end').value = payment?.end ?? '';
    $('payment-estimate').checked = payment?.estimate ?? false;
    updateEndField();
    $('payment-dialog').showModal();
  }
  $('add-payment').onclick = () => openSchedule();
  $('cancel-payment').onclick = () => $('payment-dialog').close();
  $('toggle-payment-status').onclick = () => {
    const { payment, date, paid } = scheduleOccurrence;
    tryAction('payment-error', () => {
      commit(setOccurrence(getState(), payment.id, date, { paid: !paid }), `Bill marked ${paid ? 'unpaid' : 'paid'}.`);
      closeBillDialog('payment-dialog');
    });
  };
  $('payment-form').onsubmit = event => {
    event.preventDefault();
    tryAction('payment-error', () => {
      const repeat = $('payment-repeat').value;
      if (editingId && !payments().some(p => p.id === editingId)) throw Error('This payment schedule has been deleted.');
      const icon = $('payment-icon').value.trim();
      if (icon && !isSingleEmoji(icon)) throw Error('Choose one emoji using your keyboard.');
      const schedule = {
        id: editingId ?? crypto.randomUUID(),
        name: $('payment-name').value.trim(),
        icon,
        amount: amountInPence($('payment-amount').value),
        estimate: $('payment-estimate').checked,
        start: $('payment-start').value,
        repeat,
        end: repeat === 'once' ? '' : $('payment-end').value
      };
      commit(saveSchedule(getState(), schedule), 'Payment schedule saved.');
      if (!editingId) {
        const today = localDate();
        if (allBills || schedule.start < today || schedule.start > addDays(today, 6)) {
          selectedDate = schedule.start;
          month = monthOf(selectedDate);
          allBills = true;
        } else if (upcomingDate) {
          upcomingDate = schedule.start;
        }
        render();
      }
      closeBillDialog('payment-dialog');
    });
  };
  $('delete-payment').onclick = () => {
    const payment = payments().find(p => p.id === editingId);
    if (!payment || !confirm(`Delete “${payment.name}” and all its occurrences?`)) return;
    tryAction('payment-error', () => {
      commit({ ...getState(), payments: payments().filter(p => p.id !== editingId) }, 'Payment schedule deleted.');
      closeBillDialog('payment-dialog');
    });
  };

  function openOccurrence(item, control) {
    returnControl = control?.dataset.billControl;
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
      closeBillDialog('occurrence-dialog');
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
    $('calendar-title').focus({ preventScroll: true });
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
