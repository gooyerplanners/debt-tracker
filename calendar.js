import { amountInPence } from './model.js';
import { addDays, saturdayOf, importSchedule, isSingleEmoji, localDate, occurrences, paymentCategoryTotals, paymentNameKey, paymentTotals, saveSchedule, setOccurrence, sharedPaymentIcons } from './payments.js';

const $ = id => document.getElementById(id);
const formatDate = (date, options) => new Date(date + 'T00:00:00Z')
  .toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const monthOf = date => date.slice(0, 7) + '-01';
const monthName = date => formatDate(date, { month: 'long', year: 'numeric' });
const shortDate = date => formatDate(date, { day: 'numeric', month: 'short' });
const defaultIcons = ['🌿', '🧾', '✨', '🌙', '🍃', '💫', '🪴', '🌻', '🫧', '🪻', '🌈', '🍀'];
const fullDate = date => formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function setupCalendar({ getState, save, money }) {
  let selectedDate = localDate();
  let month = monthOf(selectedDate);
  let allBills = false;
  let upcomingDate;
  let upcomingWeek = 0;
  let emojiPaymentId, openedIcon;
  let iconsByName = new Map();
  let scrollTimer;
  const weekStrip = $('upcoming-days');
  let editingId, selectedOccurrence, scheduleOccurrence;
  const payments = () => getState().payments ?? [];
  const customIcon = payment => iconsByName.get(paymentNameKey(payment.name)) ?? '';
  function billIcon(payment) {
    const seed = [...paymentNameKey(payment.name)].reduce((sum, char) => sum + char.codePointAt(0), 0);
    return customIcon(payment) || defaultIcons[seed % defaultIcons.length];
  }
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
      const icon = button(billIcon(item.payment), 'bill-icon', event => openEmoji(item.payment, event.currentTarget));
      icon.setAttribute('aria-label', `Change emoji for ${item.payment.name}`);
      const text = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = item.payment.name;
      const detail = document.createElement('small');
      detail.textContent = shortDate(item.date);
      text.append(title, detail);
      name.append(text);
      const amount = button(money(item.amount), 'bill-amount', event => openOccurrence(item, event.currentTarget));
      const statuses = [item.paid && 'Paid', item.estimate && 'Estimate'].filter(Boolean);
      const amountDetails = [item.payment.category, ...statuses].filter(Boolean);
      amount.setAttribute('aria-label', [
        `Change amount for ${item.payment.name} on ${fullDate(item.date)}`, money(item.amount), ...amountDetails
      ].join(', '));
      if (item.payment.category) {
        const category = document.createElement('small');
        category.textContent = item.payment.category;
        amount.append(category);
      }
      if (statuses.length) {
        const status = document.createElement('small');
        status.textContent = statuses.join(' · ');
        amount.append(status);
      }
      // Keep a stable focus target when a modal save re-renders the list.
      icon.dataset.billControl = JSON.stringify([id, item.payment.id, item.date, 'emoji']);
      name.dataset.billControl = JSON.stringify([id, item.payment.id, item.date, 'name']);
      amount.dataset.billControl = JSON.stringify([id, item.payment.id, item.date, 'amount']);
      row.append(icon, name, amount);
      list.append(row);
    }
    container.replaceChildren(list);
  }
  function renderDays(container, days, items, today, weekly = false) {
    const byDate = new Map();
    for (const item of items) {
      if (!byDate.has(item.date)) byDate.set(item.date, []);
      byDate.get(item.date).push(item);
    }
    container.replaceChildren(...days.map(date => {
      const bills = byDate.get(date) ?? [];
      const day = button(String(Number(date.slice(8))), 'month-day', () => {
        if (weekly) {
          upcomingDate = upcomingDate === date ? undefined : date;
          container.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
          day.setAttribute('aria-pressed', String(upcomingDate === date));
          renderUpcomingList(localDate());
        } else {
          selectedDate = date;
          render();
          $('month-days').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        }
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
      const representative = bills.find(item => customIcon(item.payment)) ?? bills[0];
      marker.textContent = representative ? billIcon(representative.payment) : '';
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
  const weekStart = (today, index = upcomingWeek) => addDays(saturdayOf(today), index * 7);

  function fillUpcomingWeeks(today) {
    // Keep one page ready ahead of the visible week for the next swipe.
    while (weekStrip.children.length <= upcomingWeek + 1) {
      const start = weekStart(today, weekStrip.children.length);
      const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
      const page = document.createElement('div');
      page.className = 'month-days upcoming-week-page';
      renderDays(page, days, occurrences(payments(), start, days.at(-1)), today, true);
      weekStrip.append(page);
    }
    Array.from(weekStrip.children).forEach((page, index) => { page.inert = index !== upcomingWeek; });
  }
  function renderBillResults(title, date, items, emptyText) {
    $('bills-list-title').textContent = title;
    $('bills-list-date').textContent = date ? fullDate(date) : '';
    renderList('bill-list', items, emptyText);
    const { total, outstanding } = paymentTotals(items);
    $('bill-total-label').textContent = date ? 'Total for this date' : 'Total for this week';
    $('bill-total-amount').textContent = money(total);
    $('bill-outstanding').hidden = allBills;
    $('bill-outstanding-label').textContent = date ? 'Still to pay for this date' : 'Still to pay this week';
    $('bill-outstanding-amount').textContent = money(outstanding);
  }
  function renderCategoryTotals(items, showWeekTotal) {
    $('bill-category-summary').hidden = items.length === 0;
    const rows = paymentCategoryTotals(items);
    if (showWeekTotal && items.length) {
      rows.unshift(['Total for this week', paymentTotals(items).total]);
    }
    $('bill-category-totals').replaceChildren(...rows.map(([category, total]) => {
      const row = document.createElement('div');
      const label = document.createElement('dt');
      label.textContent = category || 'Uncategorised';
      const value = document.createElement('dd');
      value.textContent = money(total);
      row.append(label, value);
      return row;
    }));
  }
  function renderUpcomingList(today) {
    const start = weekStart(today);
    const end = addDays(start, 6);
    const items = occurrences(payments(), start, end);
    if (upcomingDate && (upcomingDate < start || upcomingDate > end)) upcomingDate = undefined;
    $('previous-bill-week').disabled = upcomingWeek === 0;
    $('upcoming-week-title').textContent = `${shortDate(start)} – ${shortDate(end)}`;
    $('upcoming-count').textContent = `${items.length} ${items.length === 1 ? 'bill' : 'bills'}`;
    renderBillResults('Upcoming Bills', upcomingDate,
      upcomingDate ? items.filter(item => item.date === upcomingDate) : items,
      upcomingDate ? 'No bills on this date.' : 'No bills scheduled this week.');
    renderCategoryTotals(items, Boolean(upcomingDate));
  }
  function showUpcomingWeek(index, moveStrip = false) {
    if (index < 0 || index === upcomingWeek) return;
    weekStrip.children[upcomingWeek]?.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    upcomingWeek = index;
    upcomingDate = undefined;
    const today = localDate();
    fillUpcomingWeeks(today);
    if (moveStrip) weekStrip.scrollLeft = upcomingWeek * weekStrip.clientWidth;
    renderUpcomingList(today);
  }
  $('previous-bill-week').onclick = () => {
    showUpcomingWeek(upcomingWeek - 1, true);
    if (upcomingWeek === 0) $('next-bill-week').focus({ preventScroll: true });
  };
  $('next-bill-week').onclick = () => showUpcomingWeek(upcomingWeek + 1, true);
  weekStrip.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (viewed() && !allBills && weekStrip.clientWidth) {
        showUpcomingWeek(Math.round(weekStrip.scrollLeft / weekStrip.clientWidth));
      }
    }, 120);
  }, { passive: true });

  function render() {
    if (!viewed()) return;
    iconsByName = sharedPaymentIcons(payments());
    const today = localDate();
    $('show-upcoming').setAttribute('aria-pressed', String(!allBills));
    $('show-all').setAttribute('aria-pressed', String(allBills));
    $('upcoming-calendar').hidden = allBills;
    $('all-bills-calendar').hidden = !allBills;
    $('bill-history').hidden = !allBills;

    if (allBills) {
      $('bill-category-summary').hidden = true;
      const start = saturdayOf(month);
      const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
      const monthItems = occurrences(payments(), start, days.at(-1));
      $('month-title').textContent = monthName(month);
      renderDays($('month-days'), days, monthItems, today);
      const date = selectedDate;
      renderBillResults('Bills on this date', date, monthItems.filter(item => item.date === date), 'No bills on this date.');

      const week = saturdayOf(date);
      const end = addDays(week, 6);
      const { total, outstanding } = paymentTotals(occurrences(payments(), week, end));
      $('bill-week-range').textContent = `${shortDate(week)} – ${shortDate(end)}`;
      $('week-payday').textContent = `Funded by payday on ${fullDate(addDays(week, -1))}`;
      $('week-total').textContent = money(total);
      $('week-outstanding').textContent = money(outstanding);
      renderList('overdue-payments', occurrences(payments(), null, addDays(today, -1), true), 'No overdue bills.');
    } else {
      clearTimeout(scrollTimer);
      weekStrip.replaceChildren();
      renderUpcomingList(today);
      fillUpcomingWeeks(today);
      weekStrip.scrollLeft = upcomingWeek * weekStrip.clientWidth;
    }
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
      upcomingWeek = 0;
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
    if (allBills) upcomingWeek = 0;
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
    openedIcon = payment ? customIcon(payment) : '';
    $('payment-icon').value = openedIcon;
    $('payment-error').textContent = '';
    $('delete-payment').hidden = !payment;
    $('payment-name').value = payment?.name ?? '';
    $('payment-category').value = payment?.category ?? '';
    const categories = [...new Set(payments().map(p => p.category).filter(Boolean))].sort();
    $('bill-categories').replaceChildren(...categories.map(category => new Option(category)));
    $('payment-amount').value = payment ? (payment.amount / 100).toFixed(2) : '';
    $('payment-start').value = payment?.start ?? (allBills ? selectedDate : upcomingDate ?? (upcomingWeek === 0 ? localDate() : weekStart(localDate())));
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
        category: $('payment-category').value.trim(),
        icon,
        amount: amountInPence($('payment-amount').value),
        estimate: $('payment-estimate').checked,
        start: $('payment-start').value,
        repeat,
        end: repeat === 'once' ? '' : $('payment-end').value
      };
      commit(saveSchedule(getState(), schedule, { iconChanged: icon !== openedIcon }), 'Payment schedule saved.');
      if (!editingId) {
        const today = localDate();
        const start = weekStart(today);
        if (allBills || schedule.start < start || schedule.start > addDays(start, 6)) {
          selectedDate = schedule.start;
          month = monthOf(selectedDate);
          allBills = true;
        } else {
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

  function openEmoji(payment, control) {
    returnControl = control.dataset.billControl;
    emojiPaymentId = payment.id;
    $('bill-emoji-name').textContent = payment.name;
    $('bill-emoji-input').value = customIcon(payment);
    $('bill-emoji-error').textContent = '';
    $('bill-emoji-dialog').showModal();
  }
  $('cancel-bill-emoji').onclick = () => $('bill-emoji-dialog').close();
  $('bill-emoji-form').onsubmit = event => {
    event.preventDefault();
    tryAction('bill-emoji-error', () => {
      const payment = payments().find(p => p.id === emojiPaymentId);
      if (!payment) throw Error('This bill has been deleted.');
      const icon = $('bill-emoji-input').value.trim();
      if (icon && !isSingleEmoji(icon)) throw Error('Choose one emoji using your keyboard.');
      commit(saveSchedule(getState(), { ...payment, icon }), 'Bill emoji saved.');
      closeBillDialog('bill-emoji-dialog');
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
