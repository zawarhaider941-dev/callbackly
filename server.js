'use strict';
/* CallBackly server — zero dependencies. Run: node server.js
   Env: PORT (default 3000), TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
   Without Twilio env vars, messages are stored as "queued (demo mode)". */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib/logic');
const { renderTemplate, dueFollowups, applyInboundReply, canTransition, computeStats, STATUSES } = L;

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DB_PATH = path.join(ROOT, 'data', 'db.json');
const PORT = Number(process.env.PORT) || 3000;

const DEFAULT_TEMPLATES = {
  missedCall: "Hi {name}, sorry we missed your call at {business}! How can we help? Reply here and we will get right back to you. Reply STOP to opt out.",
  day1: "Hi {name}, still need help from {business}? We have openings this week. Reply with what you need and we will book you in.",
  day3: "Hi {name}, last check-in from {business}. Want us to hold a spot for you? Just reply YES and we will sort the rest.",
  review: "Thanks for choosing {business}, {name}! If we did a good job, a quick Google review helps us a lot: {link}",
  quoteDay2: "Hi {name}, {business} here. Just checking you got our quote for ${amount}. Any questions? Reply here and we will sort it out.",
  quoteDay5: "Hi {name}, still thinking about the ${amount} quote from {business}? We can hold a slot this week if you want to go ahead.",
  quoteDay10: "Hi {name}, last check-in on your ${amount} quote from {business}. Want us to keep it open, or should we close it?",
  invoicePre3: "Hi {name}, friendly reminder from {business}: invoice of ${amount} is due on {date}. Thank you!",
  invoiceDue: "Hi {name}, your {business} invoice of ${amount} is due today ({date}). Please let us know if you need anything from us to pay it.",
  invoiceOverdue7: "Hi {name}, your {business} invoice of ${amount} was due on {date} and is now a week overdue. Could you please arrange payment?",
  invoiceOverdue14: "Hi {name}, second reminder: {business} invoice of ${amount} due {date} is two weeks overdue. Please pay or reply so we can agree a date.",
  appt24: "Hi {name}, reminder from {business}: your {service} appointment is tomorrow, {date}. Reply CONFIRM to confirm, or reply here to reschedule.",
  appt2: "Hi {name}, see you soon: {service} at {business} starts {date}. Reply CONFIRM if you are on your way.",
};
const DEFAULT_SETTINGS = {
  businessName: 'RapidFlow Plumbing (demo)',
  phone: '+1 555 010 2233',
  reviewLink: 'https://g.page/r/example/review',
  plan: 'free',
  trialEndsAt: null,
  trialUsed: false,
  avgJobValue: 350,
  conversionRate: 0.25,
};

function seedDb() {
  const now = Date.now();
  const h = 3600e3, d = 24 * h;
  const mk = (id, name, phone, status, ageMs, extra = {}) => ({
    id, name, phone, source: 'missed-call', status,
    createdAt: new Date(now - ageMs).toISOString(),
    followupsSent: {}, optedOut: false, demo: true, ...extra,
  });
  const leads = [
    mk('demo1', 'Sarah Mitchell', '+1 555 014 8821', 'booked', 2 * d, { bookedAt: new Date(now - 5 * h).toISOString(), followupsSent: { day1: true } }),
    mk('demo2', 'James Carter', '+1 555 014 3390', 'replied', 1 * d + 3 * h, { lastReply: 'Water heater is leaking, can you come tomorrow?' }),
    mk('demo3', 'Priya Nair', '+1 555 014 7712', 'texted', 4 * d),
    mk('demo4', 'Tom Becker', '+1 555 014 5560', 'texted', 26 * h),
    mk('demo5', 'Lucia Gomez', '+1 555 014 9024', 'new', 20 * 60e3),
    mk('demo6', 'Dan Whitfield', '+1 555 014 1187', 'lost', 6 * d, { followupsSent: { day1: true, day3: true } }),
    mk('demo7', 'Emma Wilson', '+1 555 014 6645', 'booked', 9 * d, { bookedAt: new Date(now - 8 * d).toISOString(), followupsSent: { day1: true, review: true } }),
  ];
  const messages = leads.slice(0, 6).map((l, i) => ({
    id: 'msg' + (i + 1), leadId: l.id, type: 'missedCall', channel: 'sms', status: 'queued',
    body: renderTemplate(DEFAULT_TEMPLATES.missedCall, { name: l.name.split(' ')[0], business: DEFAULT_SETTINGS.businessName, link: DEFAULT_SETTINGS.reviewLink }),
    createdAt: l.createdAt, demo: true,
  }));
  messages.push({ id: 'msg7', leadId: 'demo7', type: 'review', channel: 'sms', status: 'queued', body: renderTemplate(DEFAULT_TEMPLATES.review, { name: 'Emma', business: DEFAULT_SETTINGS.businessName, link: DEFAULT_SETTINGS.reviewLink }), createdAt: new Date(now - 8 * d).toISOString(), demo: true });
  const iso = (ms) => new Date(now + ms).toISOString();
  const quotes = [
    { id: 'qdemo1', customerName: 'Mike Alvarez', email: 'mike@example.com', phone: '+1 555 014 2210', amount: 2400, sentAt: iso(-6 * d), status: 'viewed', followupsSent: { quoteDay2: true }, optedOut: false, demo: true },
    { id: 'qdemo2', customerName: 'Greenfield Cafe', email: 'owner@greenfield.example', phone: '', amount: 850, sentAt: iso(-1 * d), status: 'sent', followupsSent: {}, optedOut: false, demo: true },
    { id: 'qdemo3', customerName: 'Ruth Coleman', email: '', phone: '+1 555 014 9033', amount: 1600, sentAt: iso(-12 * d), status: 'accepted', acceptedAt: iso(-9 * d), followupsSent: { quoteDay2: true }, optedOut: false, demo: true },
  ];
  const invoices = [
    { id: 'idemo1', customerName: 'Harbor Dental', email: 'billing@harbor.example', phone: '', amount: 1200, dueDate: iso(-8 * d), status: 'unpaid', remindersSent: { invoicePre3: true, invoiceDue: true }, optedOut: false, demo: true },
    { id: 'idemo2', customerName: 'Sam Ortiz', email: '', phone: '+1 555 014 7781', amount: 450, dueDate: iso(2 * d), status: 'unpaid', remindersSent: {}, optedOut: false, demo: true },
    { id: 'idemo3', customerName: 'Lena Fischer', email: 'lena@example.com', phone: '', amount: 700, dueDate: iso(-20 * d), status: 'paid', paidAt: iso(-18 * d), remindersSent: { invoicePre3: true }, optedOut: false, demo: true },
  ];
  const appointments = [
    { id: 'ademo1', customerName: 'Chris Doyle', service: 'Water heater service', startsAt: iso(20 * h), phone: '+1 555 014 3319', email: '', status: 'booked', remindersSent: {}, optedOut: false, demo: true },
    { id: 'ademo2', customerName: 'Ana Ruiz', service: 'Drain inspection', startsAt: iso(3 * d), phone: '', email: 'ana@example.com', status: 'confirmed', confirmedAt: iso(-1 * d), remindersSent: {}, optedOut: false, demo: true },
    { id: 'ademo3', customerName: 'Paul Grant', service: 'Leak repair', startsAt: iso(-2 * d), phone: '+1 555 014 5526', email: '', status: 'no-show', remindersSent: { appt24: true, appt2: true }, optedOut: false, demo: true },
    { id: 'ademo4', customerName: 'Mia Chen', service: 'Pipe replacement', startsAt: iso(-4 * d), phone: '+1 555 014 6640', email: '', status: 'done', remindersSent: { appt24: true, appt2: true }, optedOut: false, demo: true },
  ];
  return { settings: { ...DEFAULT_SETTINGS }, templates: { ...DEFAULT_TEMPLATES }, leads, messages, quotes, invoices, appointments };
}

function loadDb() {
  try {
    const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    db.settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) };
    db.templates = { ...DEFAULT_TEMPLATES, ...(db.templates || {}) };
    for (const k of ['leads', 'messages', 'quotes', 'invoices', 'appointments']) if (!Array.isArray(db[k])) db[k] = [];
    return db;
  } catch {
    const db = seedDb();
    saveDb(db);
    return db;
  }
}
function saveDb(db) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_PATH);
}
let db = loadDb();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
/* Compare numbers by last 10 digits so +1 555 014 4242 matches +15550144242. */
const samePhone = (a, b) => {
  const da = String(a || '').replace(/\D/g, '').slice(-10);
  const dbDigits = String(b || '').replace(/\D/g, '').slice(-10);
  return da.length === 10 && da === dbDigits;
};
/* Current plan + usage snapshot. Effective plan is Growth during the
   14-day free trial; usage counts this calendar month's text-backs. */
function planInfo(now = Date.now()) {
  const trial = L.trialStatus(db.settings, now);
  const usedThisMonth = L.countTextBacksThisMonth(db.messages, now);
  const check = L.planLimitCheck(trial.effectivePlan, usedThisMonth);
  return {
    plan: trial.effectivePlan, basePlan: trial.basePlan,
    planName: check.planName, price: check.price,
    usedThisMonth, limit: check.limit, remaining: check.remaining,
    inTrial: trial.inTrial, trialExpired: trial.trialExpired,
    trialUsed: trial.trialUsed, trialEndsAt: trial.trialEndsAt,
    trialDaysLeft: trial.trialDaysLeft,
  };
}
const twilioConfigured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);

async function sendSms(to, body) {
  if (!twilioConfigured()) return { status: 'queued', note: 'queued (demo mode): set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM to send real SMS' };
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: body }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return { status: 'sent', sid: data.sid };
}

const firstName = (name) => (name || 'there').split(' ')[0];
const fmtDate = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtAmount = (n) => Number(n || 0).toLocaleString('en-US');

/* Opt-out is global: a STOP from a phone number (or an opted-out record
   with the same email) blocks every module, forever. */
function isOptedOut(contact) {
  const email = String((contact && contact.email) || '').toLowerCase();
  const pools = [db.leads, db.quotes, db.invoices, db.appointments];
  return pools.some((pool) => pool.some((r) => r.optedOut && (
    (contact.phone && r.phone && samePhone(r.phone, contact.phone)) ||
    (email && String(r.email || '').toLowerCase() === email)
  )));
}

/* Email-first. Email is queued with channel label until an email provider
   is configured (never faked as sent). SMS sends via Twilio when env vars
   exist, else queues in demo mode exactly like before. */
async function messageContact(contact, type, vars = {}, ref = {}) {
  const body = renderTemplate(db.templates[type] || '', {
    name: firstName(contact.name || contact.customerName),
    business: db.settings.businessName,
    link: db.settings.reviewLink,
    amount: fmtAmount(vars.amount),
    date: vars.date ? fmtDate(vars.date) : '',
    service: vars.service || '',
  });
  const channel = L.channelFor(contact);
  let result;
  if (channel === 'email') result = { status: 'queued', note: 'queued (email): no email provider configured yet' };
  else if (channel === 'sms') result = await sendSms(contact.phone, body);
  else result = { status: 'skipped', note: 'no email or phone on record' };
  const msg = { id: uid(), ...ref, type, channel, body, status: result.status, createdAt: new Date().toISOString() };
  db.messages.push(msg);
  return { msg, note: result.note || null };
}

async function messageLead(lead, type) {
  const out = await messageContact(lead, type, {}, { leadId: lead.id });
  lead.lastContactAt = out.msg.createdAt;
  return out;
}

async function runFollowups() {
  const actions = [];
  const push = (module, record, type, out) => actions.push({
    module, id: record.id, name: record.name || record.customerName, type,
    channel: out.msg.channel, status: out.msg.status, note: out.note,
  });
  for (const lead of db.leads) {
    for (const type of dueFollowups(lead)) {
      const out = await messageLead(lead, type);
      lead.followupsSent = { ...(lead.followupsSent || {}), [type]: true };
      push('leads', lead, type, out);
    }
  }
  for (const quote of db.quotes) {
    if (isOptedOut(quote)) continue;
    for (const type of L.dueQuoteFollowups(quote)) {
      const out = await messageContact(quote, type, { amount: quote.amount }, { quoteId: quote.id });
      quote.followupsSent = L.markStepsSent(quote.followupsSent, L.QUOTE_STEPS, type);
      push('quotes', quote, type, out);
    }
  }
  for (const invoice of db.invoices) {
    if (isOptedOut(invoice)) continue;
    for (const type of L.dueInvoiceReminders(invoice)) {
      const out = await messageContact(invoice, type, { amount: invoice.amount, date: invoice.dueDate }, { invoiceId: invoice.id });
      invoice.remindersSent = L.markStepsSent(invoice.remindersSent, L.INVOICE_STEPS, type);
      push('invoices', invoice, type, out);
    }
  }
  for (const appt of db.appointments) {
    if (isOptedOut(appt)) continue;
    for (const type of L.dueAppointmentReminders(appt)) {
      const out = await messageContact(appt, type, { date: appt.startsAt, service: appt.service }, { appointmentId: appt.id });
      appt.remindersSent = L.markStepsSent(appt.remindersSent, L.APPOINTMENT_STEPS, type);
      push('appointments', appt, type, out);
    }
  }
  saveDb(db);
  return actions;
}

/* ---------- HTTP plumbing ---------- */
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
async function parseBody(req) {
  const raw = await readBody(req);
  const type = req.headers['content-type'] || '';
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
  return true;
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;

  if (p === '/api/leads' && method === 'GET') return sendJson(res, 200, { leads: db.leads });
  if (p === '/api/leads' && method === 'POST') {
    const b = await parseBody(req);
    if (!b.phone) return sendJson(res, 400, { error: 'phone is required' });
    const lead = {
      id: uid(), name: b.name || 'Unknown caller', phone: b.phone,
      source: b.source || 'manual', status: 'new', createdAt: new Date().toISOString(),
      followupsSent: {}, optedOut: false, notes: b.notes || '',
    };
    db.leads.unshift(lead); saveDb(db);
    return sendJson(res, 201, { lead });
  }
  const leadMatch = p.match(/^\/api\/leads\/([\w-]+)$/);
  if (leadMatch && method === 'PATCH') {
    const lead = db.leads.find((l) => l.id === leadMatch[1]);
    if (!lead) return sendJson(res, 404, { error: 'lead not found' });
    const b = await parseBody(req);
    if (b.status) {
      if (!STATUSES.includes(b.status)) return sendJson(res, 400, { error: 'invalid status' });
      if (!canTransition(lead.status, b.status)) return sendJson(res, 409, { error: `cannot move ${lead.status} -> ${b.status}` });
      lead.status = b.status;
      if (b.status === 'booked') lead.bookedAt = new Date().toISOString();
    }
    if (typeof b.name === 'string') lead.name = b.name;
    if (typeof b.notes === 'string') lead.notes = b.notes;
    saveDb(db);
    return sendJson(res, 200, { lead });
  }
  /* ---- Leakage suite CRUD: quotes / invoices / appointments ---- */
  const MODULES = {
    quotes: { statuses: L.QUOTE_STATUSES, required: ['customerName', 'amount'], dateField: 'sentAt', sentField: 'followupsSent' },
    invoices: { statuses: L.INVOICE_STATUSES, required: ['customerName', 'amount', 'dueDate'], dateField: 'dueDate', sentField: 'remindersSent' },
    appointments: { statuses: L.APPOINTMENT_STATUSES, required: ['customerName', 'startsAt'], dateField: 'startsAt', sentField: 'remindersSent' },
  };
  const modMatch = p.match(/^\/api\/(quotes|invoices|appointments)(?:\/([\w-]+))?(\/reply)?$/);
  if (modMatch) {
    const [, mod, id, reply] = modMatch;
    const cfg = MODULES[mod];
    const list = db[mod];
    const view = (r) => (mod === 'invoices' ? { ...r, status: L.invoiceEffectiveStatus(r) } : r);
    if (!id && method === 'GET') return sendJson(res, 200, { [mod]: list.map(view) });
    if (!id && method === 'POST') {
      const b = await parseBody(req);
      for (const f of cfg.required) if (b[f] === undefined || b[f] === '') return sendJson(res, 400, { error: `${f} is required` });
      if (!b.email && !b.phone) return sendJson(res, 400, { error: 'email or phone is required' });
      const record = {
        id: uid(), customerName: b.customerName, email: b.email || '', phone: b.phone || '',
        amount: Number(b.amount) || 0, service: b.service || '',
        status: b.status && cfg.statuses.includes(b.status) ? b.status : cfg.statuses[0],
        [cfg.sentField]: {}, optedOut: false, createdAt: new Date().toISOString(),
      };
      record[cfg.dateField] = b[cfg.dateField] || new Date().toISOString();
      if (mod === 'quotes' && record.status === 'accepted') record.acceptedAt = new Date().toISOString();
      if (mod === 'invoices' && record.status === 'paid') record.paidAt = new Date().toISOString();
      list.unshift(record); saveDb(db);
      return sendJson(res, 201, { record: view(record) });
    }
    const record = list.find((r) => r.id === id);
    if (!record) return sendJson(res, 404, { error: `${mod.slice(0, -1)} not found` });
    if (reply && method === 'POST') {
      if (mod !== 'appointments') return sendJson(res, 404, { error: 'not found' });
      const b = await parseBody(req);
      Object.assign(record, L.applyAppointmentReply(record, b.text || b.Body || ''));
      saveDb(db);
      return sendJson(res, 200, { record, optedOut: !!record.optedOut });
    }
    if (method === 'PATCH') {
      const b = await parseBody(req);
      if (b.status) {
        if (!cfg.statuses.includes(b.status)) return sendJson(res, 400, { error: 'invalid status' });
        record.status = b.status;
        if (mod === 'quotes' && b.status === 'accepted') record.acceptedAt = new Date().toISOString();
        if (mod === 'invoices' && b.status === 'paid') record.paidAt = new Date().toISOString();
        if (mod === 'appointments' && b.status === 'confirmed') record.confirmedAt = new Date().toISOString();
      }
      for (const f of ['customerName', 'email', 'phone', 'service', cfg.dateField]) if (typeof b[f] === 'string') record[f] = b[f];
      if (Number(b.amount) >= 0 && b.amount !== undefined) record.amount = Number(b.amount);
      saveDb(db);
      return sendJson(res, 200, { record: view(record) });
    }
    if (method === 'DELETE') {
      db[mod] = list.filter((r) => r.id !== id); saveDb(db);
      return sendJson(res, 200, { deleted: id });
    }
    return sendJson(res, 405, { error: 'method not allowed' });
  }

  if (p === '/api/templates' && method === 'GET') return sendJson(res, 200, { templates: db.templates });
  if (p === '/api/templates' && method === 'PUT') {
    const b = await parseBody(req);
    for (const k of Object.keys(DEFAULT_TEMPLATES)) if (typeof b[k] === 'string') db.templates[k] = b[k];
    saveDb(db);
    return sendJson(res, 200, { templates: db.templates });
  }
  if (p === '/api/settings' && method === 'GET') return sendJson(res, 200, { settings: db.settings, planInfo: planInfo(), twilioConfigured: twilioConfigured() });
  if (p === '/api/settings' && method === 'PUT') {
    const b = await parseBody(req);
    if (typeof b.plan === 'string' && !L.PLANS[b.plan]) return sendJson(res, 400, { error: 'invalid plan' });
    for (const k of ['businessName', 'phone', 'reviewLink', 'plan']) if (typeof b[k] === 'string') db.settings[k] = b[k];
    if (Number(b.avgJobValue) > 0) db.settings.avgJobValue = Number(b.avgJobValue);
    if (b.conversionRate !== undefined && Number.isFinite(Number(b.conversionRate)) && Number(b.conversionRate) >= 0 && Number(b.conversionRate) <= 1) db.settings.conversionRate = Number(b.conversionRate);
    saveDb(db);
    return sendJson(res, 200, { settings: db.settings, planInfo: planInfo() });
  }
  /* 14-day free trial of Growth, no card required, once per business. */
  if (p === '/api/start-trial' && method === 'POST') {
    if (db.settings.trialUsed) return sendJson(res, 409, { error: 'free trial already used', planInfo: planInfo() });
    db.settings.trialUsed = true;
    db.settings.trialEndsAt = new Date(Date.now() + L.TRIAL_DAYS * L.DAY).toISOString();
    saveDb(db);
    return sendJson(res, 200, { started: true, settings: db.settings, planInfo: planInfo() });
  }
  if (p === '/api/stats' && method === 'GET') {
    return sendJson(res, 200, {
      stats: {
        ...computeStats(db.leads, db.messages, db.settings.avgJobValue),
        ...L.quoteStats(db.quotes), ...L.invoiceStats(db.invoices), ...L.appointmentStats(db.appointments),
        ...planInfo(),
      },
      demoMode: !twilioConfigured(),
    });
  }
  /* Revenue Recovery Dashboard: recorded counts, estimated potential
     recovery and verified actual recovered, never mixed
     (see lib/logic.js recoverySummary for the definitions). */
  if (p === '/api/recovery-summary' && method === 'GET') {
    return sendJson(res, 200, { summary: L.recoverySummary(db, db.settings), demoMode: !twilioConfigured() });
  }
  if (p === '/api/messages' && method === 'GET') return sendJson(res, 200, { messages: db.messages.slice(-100) });

  /* Twilio voice webhook (form fields From/To/CallStatus) or JSON {phone,name}.
     Point a Twilio number's voice status callback here; on no-answer/busy/failed
     we create the lead and text back within seconds. */
  if (p === '/api/webhook/missed-call' && method === 'POST') {
    const b = await parseBody(req);
    const phone = b.From || b.phone;
    const callStatus = (b.CallStatus || b.callStatus || 'no-answer').toLowerCase();
    if (!phone) return sendJson(res, 400, { error: 'From/phone is required' });
    if (!['no-answer', 'busy', 'failed', 'canceled'].includes(callStatus)) {
      return sendJson(res, 200, { ignored: true, reason: `call status ${callStatus} is not a missed call` });
    }
    /* Opt-out is by phone number, forever — check before anything else. */
    const optedOutLead = db.leads.find((l) => l.optedOut && samePhone(l.phone, phone));
    if (optedOutLead) return sendJson(res, 200, { lead: optedOutLead, texted: false, reason: 'opted out' });
    let lead = db.leads.find((l) => samePhone(l.phone, phone) && ['new', 'texted', 'replied'].includes(l.status));
    if (!lead) {
      lead = { id: uid(), name: b.name || b.CallerName || 'Unknown caller', phone, source: 'missed-call', status: 'new', createdAt: new Date().toISOString(), followupsSent: {}, optedOut: false };
      db.leads.unshift(lead);
    }
    /* Plan limit: the lead is always recorded, but beyond the monthly
       text-back limit (Free = 5) no text is sent. */
    const info = planInfo();
    const check = L.planLimitCheck(info.plan, info.usedThisMonth);
    if (!check.allowed) {
      lead.limitBlockedAt = new Date().toISOString();
      saveDb(db);
      return sendJson(res, 200, {
        lead, texted: false, reason: 'limit reached', limitReached: true,
        plan: info.plan, planName: info.planName,
        usedThisMonth: info.usedThisMonth, limit: info.limit,
        note: `${info.planName} plan limit reached (${info.usedThisMonth}/${info.limit} text-backs this month). Lead recorded, no text sent. Upgrade to Starter ($19/mo) or start the 14-day free Growth trial to keep texting.`,
      });
    }
    const { msg, note } = await messageLead(lead, 'missedCall');
    if (lead.status === 'new') lead.status = 'texted';
    saveDb(db);
    const after = planInfo();
    return sendJson(res, 200, { lead, texted: true, messageStatus: msg.status, note, plan: after.plan, usedThisMonth: after.usedThisMonth, limit: after.limit, remaining: after.remaining });
  }

  /* Twilio inbound SMS webhook: handles STOP and replies. */
  if (p === '/api/webhook/sms' && method === 'POST') {
    const b = await parseBody(req);
    const phone = b.From || b.phone;
    const text = b.Body || b.body || '';
    const lead = db.leads.find((l) => samePhone(l.phone, phone));
    const appt = db.appointments.find((a) => a.phone && samePhone(a.phone, phone) && ['booked', 'confirmed'].includes(a.status));
    if (!lead && !appt) return sendJson(res, 200, { ignored: true, reason: 'unknown number' });
    if (lead) Object.assign(lead, applyInboundReply(lead, text));
    if (appt) Object.assign(appt, L.applyAppointmentReply(appt, text));
    saveDb(db);
    return sendJson(res, 200, { lead: lead || null, appointment: appt || null, optedOut: !!((lead && lead.optedOut) || (appt && appt.optedOut)) });
  }

  if (p === '/api/run-followups' && method === 'POST') {
    const actions = await runFollowups();
    return sendJson(res, 200, { actions, count: actions.length, demoMode: !twilioConfigured() });
  }
  return sendJson(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (serveStatic(req, res, url.pathname)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: String(err.message || err) });
  }
});

/* Hourly follow-up sweep while the server runs. */
setInterval(() => { runFollowups().catch((e) => console.error('followups', e)); }, 60 * 60 * 1000).unref();

if (require.main === module) {
  server.listen(PORT, () => console.log(`CallBackly running at http://localhost:${PORT}  (demo mode: ${!twilioConfigured()})`));
}
module.exports = { server };
