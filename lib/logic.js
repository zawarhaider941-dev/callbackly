'use strict';
/* CallBackly pure logic — no I/O, fully testable. */

const STATUSES = ['new', 'texted', 'replied', 'booked', 'lost'];

/* Allowed status transitions. booked/lost are terminal-ish (can reopen to replied). */
const TRANSITIONS = {
  new: ['texted', 'replied', 'booked', 'lost'],
  texted: ['replied', 'booked', 'lost'],
  replied: ['booked', 'lost', 'texted'],
  booked: ['lost'],
  lost: ['replied', 'booked'],
};

function canTransition(from, to) {
  if (from === to) return true;
  return (TRANSITIONS[from] || []).includes(to);
}

/* Render {name} {business} {link} style variables. Unknown vars are left as-is
   so a typo is visible instead of silently blank. */
function renderTemplate(template, vars) {
  return String(template == null ? '' : template).replace(/\{(\w+)\}/g, (m, key) =>
    Object.prototype.hasOwnProperty.call(vars || {}, key) && vars[key] != null && vars[key] !== ''
      ? String(vars[key])
      : m
  );
}

/* ROI: missedCallsPerWeek, avgJobValue ($), closeRate (0..1 fraction of
   recovered conversations that book). Assumes text-back reaches the caller
   before a competitor in ~60% of cases (conservative, stated in UI). */
const REACH_RATE = 0.6;
function roiCalc({ missedCallsPerWeek, avgJobValue, closeRate, planPrice = 19 }) {
  const mc = Math.max(0, Number(missedCallsPerWeek) || 0);
  const val = Math.max(0, Number(avgJobValue) || 0);
  const cr = Math.min(1, Math.max(0, Number(closeRate) || 0));
  const missedPerMonth = mc * 4.33;
  const recoveredJobs = missedPerMonth * REACH_RATE * cr;
  const recoveredRevenue = recoveredJobs * val;
  return {
    missedPerMonth: round2(missedPerMonth),
    recoveredJobs: round2(recoveredJobs),
    recoveredRevenue: round2(recoveredRevenue),
    planPrice,
    netGain: round2(recoveredRevenue - planPrice),
    roiMultiple: planPrice > 0 ? round2(recoveredRevenue / planPrice) : 0,
  };
}
function round2(n) { return Math.round(n * 100) / 100; }

const DAY = 24 * 60 * 60 * 1000;

/* Which follow-ups are due for a lead right now?
   - day1: 24h after creation, status still texted/new, not sent yet
   - day3: 72h after creation, status still texted/new, not sent yet
   - review: booked at least 2h ago, review not asked yet
   Opted-out leads NEVER get anything. Booked/lost leads get no day1/day3. */
function dueFollowups(lead, now = Date.now()) {
  if (!lead || lead.optedOut) return [];
  const due = [];
  const age = now - new Date(lead.createdAt).getTime();
  const sent = lead.followupsSent || {};
  const open = lead.status === 'new' || lead.status === 'texted';
  if (open && age >= DAY && !sent.day1) due.push('day1');
  if (open && age >= 3 * DAY && !sent.day3) due.push('day3');
  if (lead.status === 'booked' && !sent.review) {
    const bookedAt = lead.bookedAt ? new Date(lead.bookedAt).getTime() : new Date(lead.createdAt).getTime();
    if (now - bookedAt >= 2 * 60 * 60 * 1000) due.push('review');
  }
  return due;
}

/* STOP handling: exact keyword match per carrier rules (STOP, STOPALL,
   UNSUBSCRIBE, CANCEL, END, QUIT), case-insensitive, trimmed. */
const STOP_WORDS = ['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit'];
function isStopMessage(text) {
  return STOP_WORDS.includes(String(text || '').trim().toLowerCase());
}
function applyInboundReply(lead, text, now = new Date().toISOString()) {
  const next = { ...lead, lastReplyAt: now, lastReply: String(text || '') };
  if (isStopMessage(text)) {
    next.optedOut = true;
    next.optedOutAt = now;
  } else if (lead.status === 'new' || lead.status === 'texted') {
    next.status = 'replied';
  }
  return next;
}

/* Yearly price = 2 months free => 10 x monthly, shown per month. */
function yearlyMonthly(monthly) { return round2((monthly * 10) / 12); }

function computeStats(leads, messages, avgJobValue = 350) {
  const by = (s) => leads.filter((l) => l.status === s).length;
  const booked = by('booked');
  return {
    totalLeads: leads.length,
    missedCalls: leads.filter((l) => l.source === 'missed-call').length,
    textsSent: messages.filter((m) => m.status === 'sent' || m.status === 'queued').length,
    replied: by('replied') + booked,
    booked,
    lost: by('lost'),
    reviewsAsked: messages.filter((m) => m.type === 'review').length,
    optedOut: leads.filter((l) => l.optedOut).length,
  };
}


/* ---------- Pricing: sell cheap, free trial, 5 free calls ----------
   Stats basis: owners report paying $299-599/mo (Podium/Birdeye) and
   $49-79 for single-purpose text-back; top complaint is price + contracts.
   Same bundle, from $19, no contract. limit = missed-call text-backs
   per calendar month; null = unlimited (fair use). */
const PLANS = {
  free:    { id: 'free',    name: 'Free',    price: 0,  textBackLimit: 5,    locations: 1,
             features: ['First 5 missed-call text-backs every month', 'Review link builder', '1 location', 'No card required'] },
  starter: { id: 'starter', name: 'Starter', price: 19, textBackLimit: 100,  locations: 1,
             features: ['100 text-backs/month', 'Quote follow-up', 'Google review requests', 'Month-to-month, cancel anytime'] },
  growth:  { id: 'growth',  name: 'Growth',  price: 39, textBackLimit: 500,  locations: 1,
             features: ['Everything in Starter', '500 text-backs/month', 'Invoice chasing', 'Appointment reminders'] },
  pro:     { id: 'pro',     name: 'Pro',     price: 79, textBackLimit: null, locations: 3,
             features: ['Everything in Growth', 'Unlimited text-backs (fair use)', 'All modules', 'Priority support'] },
};
const TRIAL_DAYS = 14;
const TRIAL_PLAN = 'growth';

function planOf(planId) { return PLANS[planId] || PLANS.free; }

/* Can this plan send one more text-back given this month's usage? */
function planLimitCheck(planId, usedThisMonth) {
  const plan = planOf(planId);
  const used = Math.max(0, Number(usedThisMonth) || 0);
  const limit = plan.textBackLimit;
  const allowed = limit === null || used < limit;
  return {
    allowed, plan: plan.id, planName: plan.name, price: plan.price,
    used, limit, remaining: limit === null ? null : Math.max(0, limit - used),
  };
}

/* Trial state from settings {plan, trialEndsAt, trialUsed}.
   During an active trial the effective plan is Growth; after expiry it
   falls back to the base plan. No card is ever required to start. */
function trialStatus(settings, now = Date.now()) {
  const basePlan = planOf(settings && settings.plan).id;
  const endsAt = settings && settings.trialEndsAt ? new Date(settings.trialEndsAt).getTime() : null;
  const inTrial = Number.isFinite(endsAt) && endsAt > now;
  const trialExpired = Number.isFinite(endsAt) && endsAt <= now;
  return {
    basePlan,
    effectivePlan: inTrial ? TRIAL_PLAN : basePlan,
    inTrial,
    trialExpired,
    trialUsed: !!(settings && settings.trialUsed),
    trialEndsAt: Number.isFinite(endsAt) ? new Date(endsAt).toISOString() : null,
    trialDaysLeft: inTrial ? Math.ceil((endsAt - now) / DAY) : 0,
  };
}

/* Text-backs that count against the monthly limit: missedCall messages
   actually sent or queued in the same calendar month as `now`.
   Demo seed messages never count against a real business's limit. */
function countTextBacksThisMonth(messages, now = Date.now()) {
  const ref = new Date(now);
  return (messages || []).filter((m) => {
    if (!m || m.demo || m.type !== 'missedCall') return false;
    if (m.status !== 'sent' && m.status !== 'queued') return false;
    const at = new Date(m.createdAt);
    return at.getFullYear() === ref.getFullYear() && at.getMonth() === ref.getMonth();
  }).length;
}

/* ---------- Leakage suite modules (stats-ranked owner problems) ----------
   Research basis (2026-12-24, 62 owner problem instances):
   reviews 21/25, no-shows 21/25, quote follow-up 21/25,
   missed calls 20/25, overdue invoices 19/25. */

const QUOTE_STATUSES = ['sent', 'viewed', 'accepted', 'declined', 'expired'];
const INVOICE_STATUSES = ['unpaid', 'paid', 'overdue'];
const APPOINTMENT_STATUSES = ['booked', 'confirmed', 'no-show', 'done'];

/* Email-first: email wins when present, else SMS, else no channel.
   Channel is only a label for queueing; sending is never faked. */
function channelFor(contact) {
  if (contact && contact.email) return 'email';
  if (contact && contact.phone) return 'sms';
  return 'none';
}

/* Only the most recent due step is returned, so a record added late
   (or a server that was down) never triggers a burst of old messages.
   The server marks earlier steps as sent when it sends the latest. */
function latestDue(steps, sent, now) {
  const due = steps.filter(([key, at]) => now >= at && !(sent || {})[key]);
  return due.length ? [due[due.length - 1][0]] : [];
}

/* Quote follow-up: day 2 / 5 / 10 after sentAt.
   Accepted, declined or expired quotes NEVER get follow-ups. */
const QUOTE_STEPS = [['quoteDay2', 2], ['quoteDay5', 5], ['quoteDay10', 10]];
function dueQuoteFollowups(quote, now = Date.now()) {
  if (!quote || quote.optedOut) return [];
  if (!['sent', 'viewed'].includes(quote.status)) return [];
  const sentAt = new Date(quote.sentAt).getTime();
  if (!Number.isFinite(sentAt)) return [];
  return latestDue(QUOTE_STEPS.map(([k, d]) => [k, sentAt + d * DAY]), quote.followupsSent, now);
}
function quoteStats(quotes) {
  const sum = (list) => round2(list.reduce((a, q) => a + (Number(q.amount) || 0), 0));
  const open = quotes.filter((q) => ['sent', 'viewed'].includes(q.status));
  const accepted = quotes.filter((q) => q.status === 'accepted');
  return {
    totalQuotes: quotes.length,
    openQuotes: open.length,
    openQuoteValue: sum(open),
    acceptedQuotes: accepted.length,
    recoveredQuoteValue: sum(accepted),
  };
}

/* Invoice chasing: 3 days before due, on due date, 7 and 14 days overdue.
   Paid invoices NEVER get reminders. */
const INVOICE_STEPS = [['invoicePre3', -3], ['invoiceDue', 0], ['invoiceOverdue7', 7], ['invoiceOverdue14', 14]];
function invoiceEffectiveStatus(invoice, now = Date.now()) {
  if (!invoice) return 'unpaid';
  if (invoice.status === 'paid') return 'paid';
  return now > new Date(invoice.dueDate).getTime() ? 'overdue' : 'unpaid';
}
function dueInvoiceReminders(invoice, now = Date.now()) {
  if (!invoice || invoice.optedOut || invoice.status === 'paid') return [];
  const due = new Date(invoice.dueDate).getTime();
  if (!Number.isFinite(due)) return [];
  return latestDue(INVOICE_STEPS.map(([k, d]) => [k, due + d * DAY]), invoice.remindersSent, now);
}
function invoiceStats(invoices, now = Date.now()) {
  const sum = (list) => round2(list.reduce((a, i) => a + (Number(i.amount) || 0), 0));
  const open = invoices.filter((i) => i.status !== 'paid');
  const overdue = open.filter((i) => invoiceEffectiveStatus(i, now) === 'overdue');
  const paid = invoices.filter((i) => i.status === 'paid');
  return {
    totalInvoices: invoices.length,
    outstandingInvoices: open.length,
    outstandingTotal: sum(open),
    overdueInvoices: overdue.length,
    overdueTotal: sum(overdue),
    paidTotal: sum(paid),
  };
}

/* Appointment reminders: 24h and 2h before start.
   No-show/done appointments get nothing; past appointments get nothing. */
const HOUR = 60 * 60 * 1000;
const APPOINTMENT_STEPS = [['appt24', 24], ['appt2', 2]];
function dueAppointmentReminders(appt, now = Date.now()) {
  if (!appt || appt.optedOut) return [];
  if (!['booked', 'confirmed'].includes(appt.status)) return [];
  const start = new Date(appt.startsAt).getTime();
  if (!Number.isFinite(start) || now >= start) return [];
  return latestDue(APPOINTMENT_STEPS.map(([k, h]) => [k, start - h * HOUR]), appt.remindersSent, now);
}
const CONFIRM_WORDS = ['confirm', 'confirmed', 'yes', 'y', 'ok', 'okay'];
function applyAppointmentReply(appt, text, now = new Date().toISOString()) {
  const next = { ...appt, lastReplyAt: now, lastReply: String(text || '') };
  const word = String(text || '').trim().toLowerCase();
  if (isStopMessage(text)) {
    next.optedOut = true;
    next.optedOutAt = now;
  } else if (CONFIRM_WORDS.includes(word) && appt.status === 'booked') {
    next.status = 'confirmed';
    next.confirmedAt = now;
  }
  return next;
}
function appointmentStats(appointments) {
  const by = (s) => appointments.filter((a) => a.status === s).length;
  const finished = by('done') + by('no-show');
  return {
    totalAppointments: appointments.length,
    bookedAppointments: by('booked'),
    confirmedAppointments: by('confirmed'),
    noShows: by('no-show'),
    doneAppointments: by('done'),
    noShowRate: finished ? round2((by('no-show') / finished) * 100) : 0,
  };
}

/* ---------- Revenue Recovery Dashboard summary ----------
   Locked structure (Zawar, 2026-12-24). Two metrics, never mixed:
   - Potential recovery: ESTIMATED amount only.
       amount = round(eligible opportunities x estimated conversion
                      rate x average job value)
     Eligible opportunities (each counted once) =
       missed calls not yet booked
       + quotes awaiting response (sent/viewed)
       + unpaid invoices.
   - Actual recovered: VERIFIED amount only =
       booked leads with a recorded job value > 0
       + invoices recorded as paid, at their recorded amount.
     A delivered/queued SMS, a texted lead, or a booking with no
     recorded value adds $0 to actual recovered. */
const FOLLOWUP_TYPES = ['day1', 'day3',
  'quoteDay2', 'quoteDay5', 'quoteDay10',
  'invoicePre3', 'invoiceDue', 'invoiceOverdue7', 'invoiceOverdue14',
  'appt24', 'appt2'];
function recoverySummary(data, settings = {}, now = Date.now()) {
  const leads = (data && data.leads) || [];
  const messages = (data && data.messages) || [];
  const quotes = (data && data.quotes) || [];
  const invoices = (data && data.invoices) || [];
  const appointments = (data && data.appointments) || [];
  const avgJobValue = Math.max(0, Number(settings.avgJobValue) || 350);
  const rawRate = settings.conversionRate === undefined || settings.conversionRate === null
    ? 0.25 : Number(settings.conversionRate);
  const conversionRate = Number.isFinite(rawRate) ? Math.min(1, Math.max(0, rawRate)) : 0.25;
  const sum = (list, f) => round2(list.reduce((a, r) => a + (Number(f(r)) || 0), 0));
  const sentLike = (m) => m.status === 'sent' || m.status === 'queued';

  const missed = leads.filter((l) => l.source === 'missed-call');
  const missedLast30 = missed.filter((l) => {
    const at = new Date(l.createdAt).getTime();
    return Number.isFinite(at) && at >= now - 30 * DAY && at <= now;
  }).length;

  const awaiting = quotes.filter((q) => ['sent', 'viewed'].includes(q.status));
  const unpaid = invoices.filter((i) => i.status !== 'paid');
  const overdue = unpaid.filter((i) => invoiceEffectiveStatus(i, now) === 'overdue');

  const leadsRecontacted = leads.filter((l) => ['texted', 'replied', 'booked'].includes(l.status)).length;
  const followupsSent = messages.filter((m) => FOLLOWUP_TYPES.includes(m.type) && sentLike(m)).length;

  const upcomingUnconfirmed = appointments.filter((a) =>
    a.status === 'booked' && new Date(a.startsAt).getTime() > now).length;
  const noShows = appointments.filter((a) => a.status === 'no-show').length;
  const reviewsRequested = messages.filter((m) => m.type === 'review' && sentLike(m)).length;

  /* Potential recovery (estimate only). */
  const missedNotBooked = missed.filter((l) => l.status !== 'booked').length;
  const eligibleOpportunities = missedNotBooked + awaiting.length + unpaid.length;
  const potentialAmount = Math.round(eligibleOpportunities * conversionRate * avgJobValue);

  /* Actual recovered (verified only). Texted/replied leads and
     bookings without a recorded value contribute $0. */
  const booked = leads.filter((l) => l.status === 'booked');
  const leadValue = (l) => Number(l.jobValue ?? l.value ?? l.amount) || 0;
  const verifiedBookingLeads = booked.filter((l) => leadValue(l) > 0);
  const verifiedBookingRevenue = sum(verifiedBookingLeads, leadValue);
  const paidInvoices = invoices.filter((i) => i.status === 'paid');
  const verifiedPaymentRevenue = sum(paidInvoices, (i) => i.amount);
  const actualAmount = round2(verifiedBookingRevenue + verifiedPaymentRevenue);

  return {
    missedCalls: { total: missed.length, last30Days: missedLast30 },
    quotesAwaitingResponse: { count: awaiting.length, totalValue: sum(awaiting, (q) => q.amount) },
    unpaidInvoices: {
      count: unpaid.length, totalOutstanding: sum(unpaid, (i) => i.amount),
      overdueCount: overdue.length, overdueTotal: sum(overdue, (i) => i.amount),
    },
    customersRecontacted: {
      total: leadsRecontacted + followupsSent, leadsRecontacted, followupsSent,
    },
    appointmentsAtRisk: { upcomingUnconfirmed, noShows },
    reviewsRequested,
    potentialRecovery: {
      amount: potentialAmount,
      label: 'estimate',
      isEstimate: true,
      eligibleOpportunities,
      eligibleBreakdown: {
        missedCallsNotBooked: missedNotBooked,
        quotesAwaitingResponse: awaiting.length,
        unpaidInvoices: unpaid.length,
      },
      conversionRate,
      avgJobValue,
      formula: 'Eligible opportunities x estimated conversion rate x average job value',
      note: 'Illustrative estimate, not actual recovered revenue.',
    },
    actualRecovered: {
      amount: actualAmount,
      verifiedBookings: verifiedBookingLeads.length,
      verifiedPayments: paidInvoices.length,
      verifiedBookingRevenue,
      verifiedPaymentRevenue,
      basis: 'Verified bookings with a recorded job value + payments received (invoices recorded as paid). A delivered text is not recovered revenue.',
    },
  };
}

/* Mark every step up to and including `key` as sent (burst prevention). */
function markStepsSent(sent, steps, key) {
  const out = { ...(sent || {}) };
  for (const [k] of steps) { out[k] = true; if (k === key) break; }
  return out;
}

module.exports = {
  STATUSES, TRANSITIONS, canTransition, renderTemplate, roiCalc, REACH_RATE,
  dueFollowups, isStopMessage, applyInboundReply, yearlyMonthly, computeStats, DAY,
  QUOTE_STATUSES, INVOICE_STATUSES, APPOINTMENT_STATUSES, channelFor,
  QUOTE_STEPS, dueQuoteFollowups, quoteStats,
  INVOICE_STEPS, invoiceEffectiveStatus, dueInvoiceReminders, invoiceStats,
  APPOINTMENT_STEPS, dueAppointmentReminders, applyAppointmentReply, appointmentStats,
  markStepsSent, FOLLOWUP_TYPES, recoverySummary,
  PLANS, TRIAL_DAYS, TRIAL_PLAN, planOf, planLimitCheck, trialStatus, countTextBacksThisMonth,
};
