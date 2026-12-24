'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let settings = {}, templates = {};

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'block';
  setTimeout(() => { t.style.display = 'none'; }, 3400);
}
async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

/* Tabs */
document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab.dataset.panel));
}));

/* Revenue Recovery Dashboard (locked structure): Revenue Overview
   with 4 big numbers, then two separate cards that are never mixed:
   ESTIMATED POTENTIAL RECOVERY (estimate only) and ACTUAL RECOVERED
   (verified bookings + payments only). A delivered text is not
   recovered revenue. */
async function loadRecovery() {
  const { summary: s, demoMode } = await api('/api/recovery-summary');
  const p = s.potentialRecovery;
  const a = s.actualRecovered;
  $('recoveryDemoTag').style.display = demoMode ? 'inline-block' : 'none';
  const cards = [
    [s.missedCalls.total, `Missed calls · ${s.missedCalls.last30Days} in the last 30 days`],
    [s.quotesAwaitingResponse.count, `Quotes unanswered · $${s.quotesAwaitingResponse.totalValue.toLocaleString()} waiting`],
    ['$' + s.unpaidInvoices.totalOutstanding.toLocaleString(), `Unpaid invoices · ${s.unpaidInvoices.count} invoices`],
    [s.customersRecontacted.total, `Customers re-contacted · ${s.customersRecontacted.leadsRecontacted} leads + ${s.customersRecontacted.followupsSent} follow-ups`],
  ];
  $('recoveryStats').innerHTML = cards.map(([n, l]) =>
    `<div class="stat"><div class="n" style="font-size:2.2rem">${n}</div><div class="l">${l}</div></div>`).join('');
  $('potentialRecoveryAmount').textContent = '$' + p.amount.toLocaleString();
  $('potentialRecoveryFormula').textContent =
    `Formula: ${p.formula} = ${p.eligibleOpportunities} eligible opportunities ` +
    `(${p.eligibleBreakdown.missedCallsNotBooked} missed calls not yet booked + ` +
    `${p.eligibleBreakdown.quotesAwaitingResponse} quotes unanswered + ` +
    `${p.eligibleBreakdown.unpaidInvoices} unpaid invoices) x ` +
    `${Math.round(p.conversionRate * 100)}% x $${p.avgJobValue.toLocaleString()}. ` +
    `Change the rate and job value in Settings.`;
  $('actualRecoveredAmount').textContent = '$' + a.amount.toLocaleString();
  $('actualRecoveredBasis').textContent =
    `${a.verifiedBookings} verified booking${a.verifiedBookings === 1 ? '' : 's'} ` +
    `($${a.verifiedBookingRevenue.toLocaleString()}) + ${a.verifiedPayments} payment${a.verifiedPayments === 1 ? '' : 's'} received ` +
    `($${a.verifiedPaymentRevenue.toLocaleString()}). Verified bookings + payments received only. ` +
    `A delivered text is not recovered revenue.`;
  $('recoveryBasis').textContent =
    `Appointments at risk: ${s.appointmentsAtRisk.upcomingUnconfirmed} upcoming unconfirmed, ${s.appointmentsAtRisk.noShows} no-shows. ` +
    `Reviews requested: ${s.reviewsRequested}.` +
    (demoMode ? ' Illustrative data — sample numbers, not actual business results.' : '');
}

async function loadStats() {
  const { stats, demoMode } = await api('/api/stats');
  loadRecovery().catch((e) => toast(e.message));
  $('demoBanner').style.display = demoMode ? 'block' : 'none';
  const cards = [
    [stats.missedCalls, 'Missed calls caught'],
    [stats.textsSent, 'Texts sent'],
    [stats.replied, 'Replies'],
    [stats.booked, 'Jobs booked'],
    [stats.reviewsAsked, 'Reviews asked'],
    ['$' + (stats.openQuoteValue || 0).toLocaleString(), 'Open quote value'],
    ['$' + (stats.recoveredQuoteValue || 0).toLocaleString(), 'Quotes accepted'],
    ['$' + (stats.outstandingTotal || 0).toLocaleString(), 'Invoices outstanding'],
    ['$' + (stats.overdueTotal || 0).toLocaleString(), 'Invoices overdue'],
    [(stats.noShowRate || 0) + '%', 'No-show rate'],
  ];
  $('stats').innerHTML = cards.map(([n, l]) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
  renderPlanCard(stats);
}


/* Plan card: current plan, monthly text-back usage, trial state.
   Upgrade buttons are honest: billing is not wired yet, no fake checkout. */
function renderPlanCard(stats) {
  const limit = stats.limit;
  const used = stats.usedThisMonth || 0;
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const usageText = limit === null || limit === undefined
    ? `${used} text-backs this month (unlimited, fair use)`
    : `${used} of ${limit} text-backs used this month${used >= limit ? ' — limit reached, new missed calls are recorded but not texted' : ''}`;
  const trialText = stats.inTrial
    ? `<span class="pill booked">Growth trial: ${stats.trialDaysLeft} day${stats.trialDaysLeft === 1 ? '' : 's'} left</span>`
    : (stats.trialExpired ? '<span class="hint">Free trial ended. You are back on your base plan.</span>' : '');
  $('planCard').innerHTML = `
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;align-items:center">
      <div>
        <h3 style="margin:0">Plan: ${esc(stats.planName || 'Free')}${stats.price ? ` — $${stats.price}/month` : ' — $0 forever'}</h3>
        <p class="hint" style="margin:6px 0 0">${usageText} ${trialText}</p>
        ${limit ? `<div style="background:var(--line);border-radius:99px;height:10px;margin-top:10px;min-width:240px"><div style="background:var(--green);height:10px;border-radius:99px;width:${pct}%"></div></div>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${!stats.inTrial && !stats.trialUsed ? '<button class="btn small" id="startTrial">Start 14-day free Growth trial</button>' : ''}
        <button class="btn small ghost" data-upgrade="Starter ($19/mo)">Upgrade to Starter $19</button>
        <button class="btn small ghost" data-upgrade="Growth ($39/mo)">Growth $39</button>
        <button class="btn small ghost" data-upgrade="Pro ($79/mo)">Pro $79</button>
      </div>
    </div>
    <p class="hint" style="margin-top:10px">Free plan includes your first 5 missed-call text-backs every month, no card required. No contract on any plan.</p>`;
  const trialBtn = $('startTrial');
  if (trialBtn) trialBtn.addEventListener('click', async () => {
    try {
      const r = await api('/api/start-trial', { method: 'POST', body: '{}' });
      toast(`Growth trial started. ${r.planInfo.trialDaysLeft} days left, no card required.`);
      await loadStats();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-upgrade]').forEach((b) => b.addEventListener('click', () =>
    toast(`Billing is not wired yet (demo mode), so ${b.dataset.upgrade} cannot be bought here yet. No charge was made.`)));
}

async function loadLeads() {
  const { leads } = await api('/api/leads');
  const statuses = ['new', 'texted', 'replied', 'booked', 'lost'];
  $('leadsBody').innerHTML = leads.map((l) => `
    <tr>
      <td><strong>${esc(l.name)}</strong>${l.demo ? ' <span class="hint">(demo)</span>' : ''}<br><span class="hint">${new Date(l.createdAt).toLocaleString()}</span></td>
      <td>${esc(l.phone)}</td>
      <td>${esc(l.source)}</td>
      <td><span class="pill ${l.status}">${l.status}</span>${l.optedOut ? ' <span class="pill optout">opted out</span>' : ''}</td>
      <td>${esc(l.lastReply || l.notes || '—')}</td>
      <td><select data-lead="${l.id}" ${l.optedOut ? 'disabled' : ''}>
        ${statuses.map((s) => `<option value="${s}" ${s === l.status ? 'selected' : ''}>${s}</option>`).join('')}
      </select></td>
    </tr>`).join('') || '<tr><td colspan="6">No leads yet. Simulate a missed call to see it work.</td></tr>';
  document.querySelectorAll('select[data-lead]').forEach((sel) => sel.addEventListener('change', async () => {
    try {
      await api('/api/leads/' + sel.dataset.lead, { method: 'PATCH', body: JSON.stringify({ status: sel.value }) });
      toast('Lead moved to ' + sel.value);
      await Promise.all([loadLeads(), loadStats()]);
    } catch (e) { toast(e.message); loadLeads(); }
  }));
}

$('addLead').addEventListener('click', async () => {
  const name = $('newName').value.trim(), phone = $('newPhone').value.trim();
  if (!phone) return toast('Phone is required');
  await api('/api/leads', { method: 'POST', body: JSON.stringify({ name, phone }) });
  $('newName').value = ''; $('newPhone').value = '';
  toast('Lead added'); await Promise.all([loadLeads(), loadStats()]);
});

$('simCall').addEventListener('click', async () => {
  const phone = $('simPhone').value.trim() || '+1 555 014 0000';
  const r = await api('/api/webhook/missed-call', { method: 'POST', body: JSON.stringify({ phone, name: 'Demo Caller', CallStatus: 'no-answer' }) });
  toast(r.texted ? `Missed call caught. Text ${r.messageStatus}. (${r.usedThisMonth}/${r.limit === null ? 'unlimited' : r.limit} this month)` : (r.note || 'Lead is opted out. No text sent.'));
  await Promise.all([loadLeads(), loadStats()]);
});

$('runFollowups').addEventListener('click', async () => {
  const r = await api('/api/run-followups', { method: 'POST', body: '{}' });
  $('followupResult').textContent = r.count === 0
    ? 'Nobody is due a follow-up right now.'
    : r.actions.map((a) => `${a.module} · ${a.name}: ${a.type} via ${a.channel} (${a.status})`).join(' · ');
  await Promise.all([loadLeads(), loadStats(), loadQuotes(), loadInvoices(), loadAppointments()]);
});

async function loadTemplates() {
  ({ templates } = await api('/api/templates'));
  for (const k of ['missedCall', 'day1', 'day3', 'review', 'quoteDay2', 'quoteDay5', 'quoteDay10', 'invoicePre3', 'invoiceDue', 'invoiceOverdue7', 'invoiceOverdue14', 'appt24', 'appt2']) $('tpl-' + k).value = templates[k] || '';
  renderReviewMsg();
}
$('saveTemplates').addEventListener('click', async () => {
  const body = {};
  for (const k of ['missedCall', 'day1', 'day3', 'review', 'quoteDay2', 'quoteDay5', 'quoteDay10', 'invoicePre3', 'invoiceDue', 'invoiceOverdue7', 'invoiceOverdue14', 'appt24', 'appt2']) body[k] = $('tpl-' + k).value;
  await api('/api/templates', { method: 'PUT', body: JSON.stringify(body) });
  templates = body; renderReviewMsg(); toast('Templates saved');
});

function renderReviewMsg() {
  const link = $('reviewLink').value.trim() || settings.reviewLink || '';
  const tpl = templates.review || '';
  $('reviewMsg').value = tpl.replace('{name}', 'Alex').replace('{business}', settings.businessName || 'your business').replace('{link}', link);
  $('cardBiz').textContent = settings.businessName || 'Your Business';
  $('cardLink').textContent = link || 'your review link';
}
$('reviewLink').addEventListener('input', renderReviewMsg);
$('copyReview').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('reviewMsg').value).catch(() => $('reviewMsg').select());
  toast('Review message copied');
});
$('saveReviewLink').addEventListener('click', async () => {
  const reviewLink = $('reviewLink').value.trim();
  if (!reviewLink) return toast('Paste your review link first');
  await api('/api/settings', { method: 'PUT', body: JSON.stringify({ reviewLink }) });
  settings.reviewLink = reviewLink; $('set-reviewLink').value = reviewLink;
  renderReviewMsg(); toast('Review link saved');
});

async function loadSettings() {
  const r = await api('/api/settings');
  settings = r.settings;
  $('bizName').textContent = settings.businessName;
  $('set-businessName').value = settings.businessName || '';
  $('set-phone').value = settings.phone || '';
  $('set-reviewLink').value = settings.reviewLink || '';
  $('reviewLink').value = settings.reviewLink || '';
  $('set-avgJobValue').value = settings.avgJobValue || 350;
  $('set-conversionRate').value = Math.round((settings.conversionRate ?? 0.25) * 100);
  $('set-plan').value = settings.plan || 'free';
  $('twilioState').textContent = r.twilioConfigured
    ? 'Twilio is connected. Real SMS sending is ON.'
    : 'Twilio is not connected. Messages are stored as queued (demo mode). Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM to go live.';
  renderReviewMsg();
}
$('saveSettings').addEventListener('click', async () => {
  await api('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({
      businessName: $('set-businessName').value.trim(),
      phone: $('set-phone').value.trim(),
      reviewLink: $('set-reviewLink').value.trim(),
      avgJobValue: Number($('set-avgJobValue').value),
      conversionRate: Math.min(100, Math.max(0, Number($('set-conversionRate').value) || 0)) / 100,
      plan: $('set-plan').value,
    }),
  });
  toast('Settings saved'); await loadSettings(); await loadStats();
});


/* ---- Leakage suite: quotes / invoices / appointments ---- */
const money = (n) => '$' + Number(n || 0).toLocaleString();
const contactOf = (r) => esc(r.email || r.phone || '—') + (r.email ? ' <span class="hint">(email first)</span>' : '');
function statusSelect(mod, r, statuses) {
  return `<select data-mod="${mod}" data-id="${r.id}" ${r.optedOut ? 'disabled' : ''}>
    ${statuses.map((st) => `<option value="${st}" ${st === r.status ? 'selected' : ''}>${st}</option>`).join('')}
  </select>`;
}
function bindStatusSelects() {
  document.querySelectorAll('select[data-mod]').forEach((sel) => {
    if (sel.dataset.bound) return; sel.dataset.bound = '1';
    sel.addEventListener('change', async () => {
      try {
        await api(`/api/${sel.dataset.mod}/${sel.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ status: sel.value }) });
        toast('Moved to ' + sel.value);
        await Promise.all([loadQuotes(), loadInvoices(), loadAppointments(), loadStats()]);
      } catch (e) { toast(e.message); }
    });
  });
}
async function loadQuotes() {
  const { quotes } = await api('/api/quotes');
  $('quotesBody').innerHTML = quotes.map((q) => `<tr>
    <td><strong>${esc(q.customerName)}</strong>${q.demo ? ' <span class="hint">(demo)</span>' : ''}</td>
    <td>${money(q.amount)}</td><td>${new Date(q.sentAt).toLocaleDateString()}</td>
    <td>${contactOf(q)}</td>
    <td><span class="pill ${q.status}">${q.status}</span>${q.optedOut ? ' <span class="pill optout">opted out</span>' : ''}</td>
    <td>${statusSelect('quotes', q, ['sent', 'viewed', 'accepted', 'declined', 'expired'])}</td></tr>`).join('')
    || '<tr><td colspan="6">No quotes yet.</td></tr>';
  bindStatusSelects();
}
async function loadInvoices() {
  const { invoices } = await api('/api/invoices');
  $('invoicesBody').innerHTML = invoices.map((i) => `<tr>
    <td><strong>${esc(i.customerName)}</strong>${i.demo ? ' <span class="hint">(demo)</span>' : ''}</td>
    <td>${money(i.amount)}</td><td>${new Date(i.dueDate).toLocaleDateString()}</td>
    <td>${contactOf(i)}</td>
    <td><span class="pill ${i.status}">${i.status}</span>${i.optedOut ? ' <span class="pill optout">opted out</span>' : ''}</td>
    <td>${statusSelect('invoices', i, ['unpaid', 'paid', 'overdue'])}</td></tr>`).join('')
    || '<tr><td colspan="6">No invoices yet.</td></tr>';
  bindStatusSelects();
}
async function loadAppointments() {
  const { appointments } = await api('/api/appointments');
  $('appointmentsBody').innerHTML = appointments.map((a) => `<tr>
    <td><strong>${esc(a.customerName)}</strong>${a.demo ? ' <span class="hint">(demo)</span>' : ''}</td>
    <td>${esc(a.service || '—')}</td><td>${new Date(a.startsAt).toLocaleString()}</td>
    <td>${contactOf(a)}</td>
    <td><span class="pill ${a.status}">${a.status}</span>${a.optedOut ? ' <span class="pill optout">opted out</span>' : ''}</td>
    <td>${statusSelect('appointments', a, ['booked', 'confirmed', 'no-show', 'done'])}</td></tr>`).join('')
    || '<tr><td colspan="6">No appointments yet.</td></tr>';
  bindStatusSelects();
}
$('addQuote').addEventListener('click', async () => {
  try {
    await api('/api/quotes', { method: 'POST', body: JSON.stringify({
      customerName: $('q-name').value.trim(), amount: Number($('q-amount').value),
      email: $('q-email').value.trim(), phone: $('q-phone').value.trim(),
    }) });
    toast('Quote added. Day 2/5/10 follow-ups armed.');
    await Promise.all([loadQuotes(), loadStats()]);
  } catch (e) { toast(e.message); }
});
$('addInvoice').addEventListener('click', async () => {
  try {
    await api('/api/invoices', { method: 'POST', body: JSON.stringify({
      customerName: $('i-name').value.trim(), amount: Number($('i-amount').value),
      dueDate: $('i-due').value ? new Date($('i-due').value).toISOString() : '',
      email: $('i-email').value.trim(), phone: $('i-phone').value.trim(),
    }) });
    toast('Invoice added. Reminders armed.');
    await Promise.all([loadInvoices(), loadStats()]);
  } catch (e) { toast(e.message); }
});
$('addAppointment').addEventListener('click', async () => {
  try {
    await api('/api/appointments', { method: 'POST', body: JSON.stringify({
      customerName: $('a-name').value.trim(), service: $('a-service').value.trim(),
      startsAt: $('a-when').value ? new Date($('a-when').value).toISOString() : '',
      email: $('a-email').value.trim(), phone: $('a-phone').value.trim(),
    }) });
    toast('Appointment added. 24h/2h reminders armed.');
    await Promise.all([loadAppointments(), loadStats()]);
  } catch (e) { toast(e.message); }
});

Promise.all([loadStats(), loadLeads(), loadQuotes(), loadInvoices(), loadAppointments(), loadTemplates(), loadSettings()]).catch((e) => toast(e.message));
