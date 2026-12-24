'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const L = require('../lib/logic');

test('renderTemplate fills name/business/link', () => {
  const out = L.renderTemplate('Hi {name}, {business} here. Review: {link}', { name: 'Sarah', business: 'RapidFlow', link: 'https://g.page/r/x' });
  assert.strictEqual(out, 'Hi Sarah, RapidFlow here. Review: https://g.page/r/x');
});
test('renderTemplate leaves unknown/empty vars visible', () => {
  assert.strictEqual(L.renderTemplate('Hi {name} {oops}', { name: '' }), 'Hi {name} {oops}');
});

test('roiCalc math', () => {
  const r = L.roiCalc({ missedCallsPerWeek: 10, avgJobValue: 350, closeRate: 0.3 });
  assert.strictEqual(r.missedPerMonth, 43.3);
  assert.strictEqual(r.recoveredJobs, 7.79); // 43.3 * 0.6 * 0.3 = 7.794
  assert.ok(Math.abs(r.recoveredRevenue - 2727.9) < 1);
  assert.ok(r.netGain > 2600 && r.roiMultiple > 50);
});
test('roiCalc clamps bad input', () => {
  const r = L.roiCalc({ missedCallsPerWeek: -5, avgJobValue: 'x', closeRate: 9 });
  assert.strictEqual(r.recoveredRevenue, 0);
  assert.strictEqual(r.netGain, -19); // default plan price is Starter $19
});

const now = Date.now();
const lead = (over) => ({ status: 'texted', createdAt: new Date(now).toISOString(), followupsSent: {}, optedOut: false, ...over });

test('day1 due after 24h, not before', () => {
  assert.deepStrictEqual(L.dueFollowups(lead({ createdAt: new Date(now - 23 * 3600e3).toISOString() }), now), []);
  assert.deepStrictEqual(L.dueFollowups(lead({ createdAt: new Date(now - 25 * 3600e3).toISOString() }), now), ['day1']);
});
test('day3 due after 72h when day1 already sent', () => {
  const l = lead({ createdAt: new Date(now - 4 * L.DAY).toISOString(), followupsSent: { day1: true } });
  assert.deepStrictEqual(L.dueFollowups(l, now), ['day3']);
});
test('no follow-ups for replied/booked/lost on day1/day3', () => {
  for (const status of ['replied', 'lost']) {
    assert.deepStrictEqual(L.dueFollowups(lead({ status, createdAt: new Date(now - 5 * L.DAY).toISOString() }), now), []);
  }
});
test('review due 2h after booking, once only', () => {
  const l = lead({ status: 'booked', bookedAt: new Date(now - 3 * 3600e3).toISOString() });
  assert.deepStrictEqual(L.dueFollowups(l, now), ['review']);
  l.followupsSent = { review: true };
  assert.deepStrictEqual(L.dueFollowups(l, now), []);
  const fresh = lead({ status: 'booked', bookedAt: new Date(now - 30 * 60e3).toISOString() });
  assert.deepStrictEqual(L.dueFollowups(fresh, now), []);
});
test('opted out leads never get follow-ups', () => {
  const l = lead({ optedOut: true, createdAt: new Date(now - 10 * L.DAY).toISOString() });
  assert.deepStrictEqual(L.dueFollowups(l, now), []);
});

test('STOP detection is exact keyword, case-insensitive', () => {
  for (const s of ['STOP', ' stop ', 'Unsubscribe', 'QUIT']) assert.ok(L.isStopMessage(s), s);
  for (const s of ['please stop by tomorrow', 'stopping', 'yes']) assert.ok(!L.isStopMessage(s), s);
});
test('applyInboundReply opts out on STOP, moves to replied otherwise', () => {
  const l = lead({});
  const stopped = L.applyInboundReply(l, 'STOP');
  assert.strictEqual(stopped.optedOut, true);
  const replied = L.applyInboundReply(l, 'Yes please, tomorrow works');
  assert.strictEqual(replied.status, 'replied');
  assert.strictEqual(replied.optedOut, false);
  // booked lead replying does not lose booked status
  assert.strictEqual(L.applyInboundReply(lead({ status: 'booked' }), 'thanks!').status, 'booked');
});

test('status transitions', () => {
  assert.ok(L.canTransition('new', 'texted'));
  assert.ok(L.canTransition('texted', 'replied'));
  assert.ok(L.canTransition('replied', 'booked'));
  assert.ok(L.canTransition('lost', 'booked'));
  assert.ok(!L.canTransition('booked', 'new'));
  assert.ok(!L.canTransition('booked', 'texted'));
  assert.ok(L.canTransition('booked', 'booked'));
});

test('yearly pricing = 2 months free', () => {
  assert.strictEqual(L.yearlyMonthly(19), 15.83);
  assert.strictEqual(L.yearlyMonthly(39), 32.5);
  assert.strictEqual(L.yearlyMonthly(79), 65.83);
  assert.strictEqual(L.yearlyMonthly(0), 0);
});

test('computeStats', () => {
  const leads = [
    { status: 'booked', source: 'missed-call' }, { status: 'replied', source: 'missed-call' },
    { status: 'lost', source: 'manual', optedOut: true },
  ];
  const messages = [{ type: 'missedCall', status: 'queued' }, { type: 'review', status: 'sent' }];
  const s = L.computeStats(leads, messages, 350);
  assert.strictEqual(s.missedCalls, 2);
  assert.strictEqual(s.textsSent, 2);
  assert.strictEqual(s.booked, 1);
  assert.strictEqual(s.reviewsAsked, 1);
  assert.strictEqual(s.estimatedRecoveredRevenue, undefined); // booked x avg is not recovered revenue
});

/* ---- Leakage suite modules ---- */
const quote = (over) => ({ status: 'sent', sentAt: new Date(now).toISOString(), followupsSent: {}, amount: 1000, ...over });
test('quote follow-up due day2/5/10, latest step only', () => {
  assert.deepStrictEqual(L.dueQuoteFollowups(quote({ sentAt: new Date(now - 1 * L.DAY).toISOString() }), now), []);
  assert.deepStrictEqual(L.dueQuoteFollowups(quote({ sentAt: new Date(now - 3 * L.DAY).toISOString() }), now), ['quoteDay2']);
  assert.deepStrictEqual(L.dueQuoteFollowups(quote({ sentAt: new Date(now - 11 * L.DAY).toISOString() }), now), ['quoteDay10']);
  assert.deepStrictEqual(L.dueQuoteFollowups(quote({ status: 'viewed', sentAt: new Date(now - 6 * L.DAY).toISOString(), followupsSent: { quoteDay2: true, quoteDay5: true } }), now), []);
});
test('accepted/declined/expired/opted-out quotes get no follow-ups', () => {
  for (const status of ['accepted', 'declined', 'expired']) {
    assert.deepStrictEqual(L.dueQuoteFollowups(quote({ status, sentAt: new Date(now - 30 * L.DAY).toISOString() }), now), []);
  }
  assert.deepStrictEqual(L.dueQuoteFollowups(quote({ optedOut: true, sentAt: new Date(now - 30 * L.DAY).toISOString() }), now), []);
});
test('quoteStats totals', () => {
  const s = L.quoteStats([
    { status: 'sent', amount: 1000 }, { status: 'viewed', amount: 500.5 },
    { status: 'accepted', amount: 2400 }, { status: 'declined', amount: 900 },
  ]);
  assert.strictEqual(s.openQuoteValue, 1500.5);
  assert.strictEqual(s.recoveredQuoteValue, 2400);
  assert.strictEqual(s.openQuotes, 2);
});

const invoice = (over) => ({ status: 'unpaid', dueDate: new Date(now).toISOString(), remindersSent: {}, amount: 500, ...over });
test('invoice reminders: pre3, due, overdue7, overdue14, latest only', () => {
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ dueDate: new Date(now + 5 * L.DAY).toISOString() }), now), []);
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ dueDate: new Date(now + 2 * L.DAY).toISOString() }), now), ['invoicePre3']);
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ dueDate: new Date(now - 1 * L.DAY).toISOString() }), now), ['invoiceDue']);
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ dueDate: new Date(now - 8 * L.DAY).toISOString() }), now), ['invoiceOverdue7']);
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ dueDate: new Date(now - 20 * L.DAY).toISOString() }), now), ['invoiceOverdue14']);
});
test('paid/opted-out invoices get no reminders; effective status', () => {
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ status: 'paid', dueDate: new Date(now - 30 * L.DAY).toISOString() }), now), []);
  assert.deepStrictEqual(L.dueInvoiceReminders(invoice({ optedOut: true, dueDate: new Date(now - 30 * L.DAY).toISOString() }), now), []);
  assert.strictEqual(L.invoiceEffectiveStatus(invoice({ dueDate: new Date(now - L.DAY).toISOString() }), now), 'overdue');
  assert.strictEqual(L.invoiceEffectiveStatus(invoice({ dueDate: new Date(now + L.DAY).toISOString() }), now), 'unpaid');
  assert.strictEqual(L.invoiceEffectiveStatus(invoice({ status: 'paid', dueDate: new Date(now - L.DAY).toISOString() }), now), 'paid');
});
test('invoiceStats totals', () => {
  const s = L.invoiceStats([
    { status: 'unpaid', amount: 450, dueDate: new Date(now + 2 * L.DAY).toISOString() },
    { status: 'unpaid', amount: 1200, dueDate: new Date(now - 8 * L.DAY).toISOString() },
    { status: 'paid', amount: 700, dueDate: new Date(now - 20 * L.DAY).toISOString() },
  ], now);
  assert.strictEqual(s.outstandingTotal, 1650);
  assert.strictEqual(s.overdueTotal, 1200);
  assert.strictEqual(s.paidTotal, 700);
});

const appt = (over) => ({ status: 'booked', startsAt: new Date(now + 48 * 3600e3).toISOString(), remindersSent: {}, ...over });
test('appointment reminders 24h and 2h, latest only, none when past', () => {
  assert.deepStrictEqual(L.dueAppointmentReminders(appt({}), now), []);
  assert.deepStrictEqual(L.dueAppointmentReminders(appt({ startsAt: new Date(now + 20 * 3600e3).toISOString() }), now), ['appt24']);
  assert.deepStrictEqual(L.dueAppointmentReminders(appt({ startsAt: new Date(now + 1 * 3600e3).toISOString() }), now), ['appt2']);
  assert.deepStrictEqual(L.dueAppointmentReminders(appt({ startsAt: new Date(now - 3600e3).toISOString() }), now), []);
  assert.deepStrictEqual(L.dueAppointmentReminders(appt({ status: 'confirmed', startsAt: new Date(now + 20 * 3600e3).toISOString(), remindersSent: { appt24: true } }), now), []);
});
test('no-show/done/opted-out appointments get no reminders', () => {
  for (const status of ['no-show', 'done']) {
    assert.deepStrictEqual(L.dueAppointmentReminders(appt({ status, startsAt: new Date(now + 3600e3).toISOString() }), now), []);
  }
  assert.deepStrictEqual(L.dueAppointmentReminders(appt({ optedOut: true, startsAt: new Date(now + 3600e3).toISOString() }), now), []);
});
test('appointment CONFIRM reply and STOP', () => {
  assert.strictEqual(L.applyAppointmentReply(appt({}), 'CONFIRM').status, 'confirmed');
  assert.strictEqual(L.applyAppointmentReply(appt({}), 'yes').status, 'confirmed');
  assert.strictEqual(L.applyAppointmentReply(appt({}), 'can we move it?').status, 'booked');
  assert.strictEqual(L.applyAppointmentReply(appt({}), 'STOP').optedOut, true);
});
test('appointmentStats no-show rate', () => {
  const s = L.appointmentStats([
    { status: 'done' }, { status: 'done' }, { status: 'done' }, { status: 'no-show' }, { status: 'booked' },
  ]);
  assert.strictEqual(s.noShowRate, 25);
  assert.strictEqual(L.appointmentStats([]).noShowRate, 0);
});
test('channelFor is email-first', () => {
  assert.strictEqual(L.channelFor({ email: 'a@b.c', phone: '+1555' }), 'email');
  assert.strictEqual(L.channelFor({ phone: '+1555' }), 'sms');
  assert.strictEqual(L.channelFor({}), 'none');
});
test('markStepsSent marks earlier steps too', () => {
  assert.deepStrictEqual(L.markStepsSent({}, L.QUOTE_STEPS, 'quoteDay5'),
    { quoteDay2: true, quoteDay5: true });
});

/* ---- Pricing: cheap plans, 5 free calls, free trial ---- */
test('PLANS match the cheap pricing strategy', () => {
  assert.strictEqual(L.PLANS.free.price, 0);
  assert.strictEqual(L.PLANS.free.textBackLimit, 5);
  assert.strictEqual(L.PLANS.starter.price, 19);
  assert.strictEqual(L.PLANS.starter.textBackLimit, 100);
  assert.strictEqual(L.PLANS.growth.price, 39);
  assert.strictEqual(L.PLANS.growth.textBackLimit, 500);
  assert.strictEqual(L.PLANS.pro.price, 79);
  assert.strictEqual(L.PLANS.pro.textBackLimit, null); // unlimited, fair use
});
test('planLimitCheck free boundary: 5th allowed, 6th blocked', () => {
  assert.strictEqual(L.planLimitCheck('free', 0).allowed, true);
  assert.strictEqual(L.planLimitCheck('free', 4).allowed, true);
  assert.strictEqual(L.planLimitCheck('free', 4).remaining, 1);
  assert.strictEqual(L.planLimitCheck('free', 5).allowed, false);
  assert.strictEqual(L.planLimitCheck('free', 6).allowed, false);
  assert.strictEqual(L.planLimitCheck('free', 5).remaining, 0);
});
test('planLimitCheck starter 100 boundary and pro unlimited', () => {
  assert.strictEqual(L.planLimitCheck('starter', 99).allowed, true);
  assert.strictEqual(L.planLimitCheck('starter', 100).allowed, false);
  assert.strictEqual(L.planLimitCheck('growth', 499).allowed, true);
  assert.strictEqual(L.planLimitCheck('growth', 500).allowed, false);
  const pro = L.planLimitCheck('pro', 100000);
  assert.strictEqual(pro.allowed, true);
  assert.strictEqual(pro.limit, null);
  assert.strictEqual(pro.remaining, null);
  assert.strictEqual(L.planLimitCheck('nonsense', 0).plan, 'free'); // unknown falls back to free
});
test('trialStatus active trial gives Growth, expired falls back', () => {
  const active = L.trialStatus({ plan: 'free', trialUsed: true, trialEndsAt: new Date(now + 13.5 * L.DAY).toISOString() }, now);
  assert.strictEqual(active.inTrial, true);
  assert.strictEqual(active.effectivePlan, 'growth');
  assert.strictEqual(active.trialDaysLeft, 14);
  const expired = L.trialStatus({ plan: 'starter', trialUsed: true, trialEndsAt: new Date(now - L.DAY).toISOString() }, now);
  assert.strictEqual(expired.inTrial, false);
  assert.strictEqual(expired.trialExpired, true);
  assert.strictEqual(expired.effectivePlan, 'starter');
  assert.strictEqual(expired.trialDaysLeft, 0);
  const none = L.trialStatus({ plan: 'free' }, now);
  assert.strictEqual(none.inTrial, false);
  assert.strictEqual(none.effectivePlan, 'free');
  assert.strictEqual(none.trialUsed, false);
});
test('countTextBacksThisMonth counts only this month, sent/queued, non-demo', () => {
  const ref = new Date(2026, 11, 15, 12); // 15 Dec 2026 local
  const msg = (over) => ({ type: 'missedCall', status: 'queued', createdAt: new Date(2026, 11, 2).toISOString(), ...over });
  const messages = [
    msg({}), msg({ status: 'sent' }),
    msg({ createdAt: new Date(2026, 10, 30).toISOString() }), // last month
    msg({ createdAt: new Date(2027, 0, 1).toISOString() }),   // next month
    msg({ type: 'review' }), msg({ type: 'day1' }),
    msg({ status: 'skipped' }),
    msg({ demo: true }), // seed data never counts
  ];
  assert.strictEqual(L.countTextBacksThisMonth(messages, ref.getTime()), 2);
  assert.strictEqual(L.countTextBacksThisMonth([], ref.getTime()), 0);
});

/* ---- Revenue Recovery Dashboard summary ---- */
test('recoverySummary counts the 5 owner questions from recorded data', () => {
  const iso = (ms) => new Date(now + ms).toISOString();
  const s = L.recoverySummary({
    leads: [
      { status: 'booked', source: 'missed-call', createdAt: iso(-2 * L.DAY), jobValue: 800 },
      { status: 'booked', source: 'missed-call', createdAt: iso(-40 * L.DAY) },
      { status: 'texted', source: 'missed-call', createdAt: iso(-1 * L.DAY) },
      { status: 'new', source: 'manual', createdAt: iso(-1 * L.DAY) },
    ],
    messages: [
      { type: 'missedCall', status: 'queued' },
      { type: 'day1', status: 'sent' }, { type: 'quoteDay2', status: 'queued' },
      { type: 'invoiceDue', status: 'queued', invoiceId: 'inv-paid' },
      { type: 'review', status: 'queued' }, { type: 'review', status: 'skipped' },
    ],
    quotes: [
      { status: 'sent', amount: 1000 }, { status: 'viewed', amount: 500 },
      { status: 'accepted', amount: 2400 },
    ],
    invoices: [
      { id: 'inv-open', status: 'unpaid', amount: 450, dueDate: iso(2 * L.DAY) },
      { id: 'inv-over', status: 'unpaid', amount: 1200, dueDate: iso(-8 * L.DAY) },
      { id: 'inv-paid', status: 'paid', amount: 700, dueDate: iso(-20 * L.DAY), remindersSent: { invoicePre3: true } },
      { id: 'inv-paid-unchased', status: 'paid', amount: 300, dueDate: iso(-20 * L.DAY), remindersSent: {} },
    ],
    appointments: [
      { status: 'booked', startsAt: iso(20 * 3600e3) },
      { status: 'confirmed', startsAt: iso(3 * L.DAY) },
      { status: 'booked', startsAt: iso(-1 * L.DAY) },
      { status: 'no-show', startsAt: iso(-2 * L.DAY) },
    ],
  }, { avgJobValue: 350 }, now);
  assert.deepStrictEqual(s.missedCalls, { total: 3, last30Days: 2 });
  assert.deepStrictEqual(s.quotesAwaitingResponse, { count: 2, totalValue: 1500 });
  assert.strictEqual(s.unpaidInvoices.count, 2);
  assert.strictEqual(s.unpaidInvoices.totalOutstanding, 1650);
  assert.strictEqual(s.unpaidInvoices.overdueCount, 1);
  assert.strictEqual(s.unpaidInvoices.overdueTotal, 1200);
  assert.deepStrictEqual(s.customersRecontacted, { total: 6, leadsRecontacted: 3, followupsSent: 3 });
  assert.deepStrictEqual(s.appointmentsAtRisk, { upcomingUnconfirmed: 1, noShows: 1 });
  assert.strictEqual(s.reviewsRequested, 1);
});

test('recoverySummary potential recovery: opportunities x conversion x avg job value', () => {
  const s = L.recoverySummary({
    leads: [
      { status: 'booked', source: 'missed-call', createdAt: new Date(now).toISOString(), jobValue: 800 },
      { status: 'texted', source: 'missed-call', createdAt: new Date(now).toISOString() },
      { status: 'new', source: 'missed-call', createdAt: new Date(now).toISOString() },
      { status: 'replied', source: 'manual', createdAt: new Date(now).toISOString() },
    ],
    messages: [{ type: 'missedCall', status: 'sent' }],
    quotes: [{ status: 'sent', amount: 1000 }, { status: 'viewed', amount: 500 }, { status: 'accepted', amount: 2400 }],
    invoices: [
      { id: 'a', status: 'unpaid', amount: 450, dueDate: new Date(now).toISOString() },
      { id: 'b', status: 'paid', amount: 700, dueDate: new Date(now).toISOString() },
    ],
    appointments: [],
  }, { avgJobValue: 350, conversionRate: 0.25 }, now);
  const p = s.potentialRecovery;
  // eligible = 2 missed not booked + 2 quotes awaiting + 1 unpaid invoice = 5
  assert.strictEqual(p.eligibleOpportunities, 5);
  assert.deepStrictEqual(p.eligibleBreakdown, { missedCallsNotBooked: 2, quotesAwaitingResponse: 2, unpaidInvoices: 1 });
  assert.strictEqual(p.amount, Math.round(5 * 0.25 * 350)); // 438
  assert.strictEqual(p.label, 'estimate');
  assert.strictEqual(p.isEstimate, true);
  assert.strictEqual(p.conversionRate, 0.25);
  assert.strictEqual(p.avgJobValue, 350);
  assert.strictEqual(p.formula, 'Eligible opportunities x estimated conversion rate x average job value');
  assert.strictEqual(p.note, 'Illustrative estimate, not actual recovered revenue.');
  assert.strictEqual(s.potentialRevenueRecovered, undefined); // old blended field gone
});

test('recoverySummary actual recovered: verified bookings + payments only, texted adds 0', () => {
  const s = L.recoverySummary({
    leads: [
      { status: 'booked', source: 'missed-call', createdAt: new Date(now).toISOString(), jobValue: 800 },
      { status: 'booked', source: 'missed-call', createdAt: new Date(now).toISOString() },        // no recorded value: $0 actual
      { status: 'booked', source: 'missed-call', createdAt: new Date(now).toISOString(), value: 0 },
      { status: 'texted', source: 'missed-call', createdAt: new Date(now).toISOString(), jobValue: 9999 },
      { status: 'replied', source: 'missed-call', createdAt: new Date(now).toISOString(), jobValue: 9999 },
    ],
    messages: [{ type: 'missedCall', status: 'sent' }, { type: 'day1', status: 'sent' }],
    quotes: [{ status: 'accepted', amount: 2400 }],
    invoices: [
      { id: 'a', status: 'paid', amount: 700, dueDate: new Date(now).toISOString(), remindersSent: { invoiceDue: true } },
      { id: 'b', status: 'paid', amount: 300, dueDate: new Date(now).toISOString(), remindersSent: {} }, // paid counts, chased or not
      { id: 'c', status: 'unpaid', amount: 450, dueDate: new Date(now).toISOString() },
    ],
    appointments: [],
  }, { avgJobValue: 350 }, now);
  const a = s.actualRecovered;
  assert.strictEqual(a.amount, 1800); // 800 verified booking + 700 + 300 payments received
  assert.strictEqual(a.verifiedBookings, 1);
  assert.strictEqual(a.verifiedPayments, 2);
  assert.strictEqual(a.verifiedBookingRevenue, 800);
  assert.strictEqual(a.verifiedPaymentRevenue, 1000);
  assert.ok(/delivered text is not recovered revenue/i.test(a.basis));
  // A texted-only business has actual recovered of exactly $0.
  const t = L.recoverySummary({
    leads: [{ status: 'texted', source: 'missed-call', createdAt: new Date(now).toISOString() }],
    messages: [{ type: 'missedCall', status: 'sent' }],
  }, {}, now);
  assert.strictEqual(t.actualRecovered.amount, 0);
  assert.ok(t.potentialRecovery.amount > 0); // potential stays a separate estimate
});

test('recoverySummary empty data is all zeros, defaults applied, still labelled estimate', () => {
  const s = L.recoverySummary({}, {}, now);
  assert.strictEqual(s.missedCalls.total, 0);
  assert.strictEqual(s.potentialRecovery.amount, 0);
  assert.strictEqual(s.potentialRecovery.eligibleOpportunities, 0);
  assert.strictEqual(s.potentialRecovery.label, 'estimate');
  assert.strictEqual(s.potentialRecovery.conversionRate, 0.25); // default
  assert.strictEqual(s.potentialRecovery.avgJobValue, 350);     // default
  assert.strictEqual(s.actualRecovered.amount, 0);
  assert.strictEqual(s.actualRecovered.verifiedBookings, 0);
  assert.strictEqual(s.actualRecovered.verifiedPayments, 0);
});
