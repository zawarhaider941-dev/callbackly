# CallBackly

**CallBackly helps plumbers and HVAC businesses recover revenue lost through missed calls, forgotten follow-ups, unpaid invoices and missed appointments.**

CallBackly is revenue recovery software (not SMS automation) for local service businesses, in target order: plumbers, HVAC contractors, electricians, dentists, salons. The objective is not selling software; it is helping business owners identify and recover their lost revenue. It is a revenue-recovery suite built from ranked owner-problem research (62 problem instances collected 2026-12-24, scored out of 25): Google reviews never arrive (21), appointment no-shows (21), quote follow-up never happens (21), missed calls on the job (20), overdue invoices never chased (19). One dashboard runs all five follow-ups: missed-call text-back, quote follow-up, invoice chasing, appointment reminders, and review requests.

## Why businesses pay for this

A missed call is usually a lost job: most callers don't leave voicemail, they call the next business on Google. One recovered plumbing or HVAC job ($300+) can pay for months of the subscription. GoHighLevel starts at $97/month, owners report paying **$299–$599/month** to Podium/Birdeye for reviews and messaging, usually locked into contracts, and dedicated text-back tools start around $29/month. Their top complaint is price plus contracts. CallBackly sells the same bundle cheap: **free for the first 5 missed calls every month, then from $19/month, no contract, no card required**.

## Pricing (built into the product, enforced in code)

| Plan | Monthly | Yearly (2 months free) | Text-backs/month | Includes |
|---|---|---|---|---|
| Free | $0 forever | $0 | 5 | First 5 missed-call text-backs every month, review link builder, 1 location, no card required |
| Starter | $19 | $16/mo | 100 | Quote follow-up, Google review requests, lead inbox, month-to-month, cancel anytime |
| Growth | $39 | $33/mo | 500 | Everything in Starter + invoice chasing, appointment reminders |
| Pro | $79 | $66/mo | Unlimited (fair use) | All modules, priority support |

**14-day free trial of Growth, no card required.** Revenue recovery from $19/month, no contract.

Plan limits are enforced by the server, not just copy: when the monthly text-back limit is reached (Free = 5), missed calls are still recorded as leads but no text is sent, and the API/dashboard say so with an upgrade note. Usage resets each calendar month. Demo seed messages never count against the limit.

## Features

- **Landing page** with pricing toggle (monthly/yearly) and a live ROI calculator (labelled estimate)
- **Revenue Recovery Dashboard** (hero feature, locked structure): Revenue Overview with 4 big numbers from recorded data — missed calls, quotes unanswered, unpaid invoices ($ outstanding), customers re-contacted — then two separate cards that are never mixed: **ESTIMATED POTENTIAL RECOVERY** (estimate only, formula shown) and **ACTUAL RECOVERED (VERIFIED)** (verified bookings + payments received only). Also appointments at risk and reviews requested. Served by `GET /api/recovery-summary`
- **Dashboard**: stats (missed calls, texts, replies, booked, reviews asked), lead inbox with status pipeline (new → texted → replied → booked / lost), manual lead entry, missed-call simulator
- **Message templates** with `{name}` `{business}` `{link}` variables
- **Review link builder**: paste a Google review link, get a copyable request message and a printable counter card
- **Missed-call webhook** compatible with Twilio voice status callbacks (form fields `From`, `To`, `CallStatus`) and plain JSON
- **Inbound SMS webhook** with automatic STOP opt-out handling
- **Quote follow-up**: quotes list (sent/viewed/accepted/declined/expired), automatic day 2 / 5 / 10 follow-ups, open quote value and accepted value stats; accepted/declined stops follow-ups
- **Invoice chasing**: invoices list (unpaid/paid/overdue), reminders 3 days before due, on due date, 7 and 14 days overdue; outstanding and overdue totals; paid stops reminders
- **Appointment reminders**: appointments list (booked/confirmed/no-show/done), 24h and 2h reminders, CONFIRM reply handling (dashboard API and inbound SMS webhook), no-show rate stat
- **Email-first messaging**: where an email exists the message queues on the email channel; SMS sends via Twilio when configured. Sending is never faked — queued messages say why
- **Unified follow-up engine**: one hourly sweep (and `POST /api/run-followups`) processes leads, quotes, invoices and appointments, respecting global opt-out by phone/email; only the most recent due step sends, so late records never burst old messages
- **Demo mode**: without Twilio credentials everything works with sample data and messages are stored as `queued (demo mode)` — nothing is faked as sent

## Quick start

Requires Node.js 18+ (uses built-in `fetch`). No `npm install` — zero dependencies.

```bash
node server.js
# open http://localhost:3000        (landing page)
# open http://localhost:3000/app.html (dashboard, demo data)
```

Run the tests:

```bash
node --test
```

Data is stored in `data/db.json` (created with demo seed data on first run, gitignored).

## Going live with real SMS (Twilio)

1. Create a Twilio account and buy a phone number with SMS + voice.
2. Copy `.env.example` values into your environment: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`.
3. In Twilio, set the number's voice status callback to `https://your-domain/api/webhook/missed-call` and the messaging webhook to `https://your-domain/api/webhook/sms`.
4. **US A2P 10DLC registration is required** before sending business texts at scale in the US: register your brand and campaign in Twilio (takes days, small fees). See `docs/COMPLIANCE.md`.
5. Restart the server. The demo banner disappears and real texts send.

Secrets are read from environment variables only — never commit them.

## Deployment (free / cheap)

Any host that runs a long-lived Node process works: a $5 VPS, Railway, Render, Fly.io, or a home server behind a tunnel for demos. Set `PORT` if your host requires it. Note: `data/db.json` is a single-file store — fine for an MVP and early customers; move to Postgres/SQLite before scaling to many businesses.

## API

| Endpoint | Description |
|---|---|
| `GET /api/leads` · `POST /api/leads` | List / add leads |
| `PATCH /api/leads/:id` | Change status (validated transitions), name, notes |
| `GET/PUT /api/templates` | Message templates |
| `GET/PUT /api/settings` | Business name, phone, review link, plan |
| `GET /api/stats` | Dashboard statistics, incl. plan, usedThisMonth, limit, trial days left |
| `GET /api/recovery-summary` | Revenue Recovery Dashboard: missed calls, quotes unanswered, unpaid invoices, customers re-contacted, appointments at risk, reviews requested, `potentialRecovery` (labelled estimate) and `actualRecovered` (verified only), never mixed |
| `POST /api/webhook/missed-call` | Twilio form fields or JSON `{phone, name}` |
| `POST /api/webhook/sms` | Inbound SMS (STOP handling, replies) |
| `GET/POST /api/quotes` · `PATCH/DELETE /api/quotes/:id` | Quote follow-up module |
| `GET/POST /api/invoices` · `PATCH/DELETE /api/invoices/:id` | Invoice chasing module (status auto-shows overdue) |
| `GET/POST /api/appointments` · `PATCH/DELETE /api/appointments/:id` | Appointment reminders module |
| `POST /api/appointments/:id/reply` | Confirm/opt-out reply handling `{text}` |
| `POST /api/run-followups` | Run all due actions across every module now |
| `POST /api/start-trial` | Start the 14-day free Growth trial (once, no card) |

## Positioning rules

CallBackly helps plumbers and HVAC businesses recover revenue lost through missed calls, forgotten follow-ups, unpaid invoices and missed appointments. It is **revenue recovery software**, not SMS automation, and not just a cheap $19/month tool: the Revenue Recovery Dashboard shows owners their missed calls, unanswered quotes, unpaid invoices and re-contacted customers, with estimated potential recovery and verified actual recovered kept strictly separate. The objective is not selling software; it is helping business owners identify and recover their lost revenue.

### The 5 non-negotiable rules

1. No fake statistics.
2. No guaranteed revenue claims.
3. ROI calculator clearly labelled as an estimate.
4. Competitor pricing always based on current verified pricing.
5. SMS delivery, compliance and operating costs tested before product launch.

- Sourced market stats used on the landing page: 69% of missed calls got no callback within 48 hours (Quo, 16.7M missed calls, 2026); 59% of small businesses have invoices overdue 30+ days, average $17.7K owed (Intuit QuickBooks 2026 Late Payments Report).
- **Potential vs actual, never mixed.** *Potential recovery* is an estimated amount only: `eligible opportunities × estimated conversion rate × average job value`, where eligible opportunities = missed calls not yet booked + quotes awaiting response + unpaid invoices (each counted once). Conversion rate (default 25%) and average job value (default $350) are editable in Settings. It is labelled "Illustrative estimate, not actual recovered revenue."
- *Actual recovered* is a verified amount only: booked leads with a recorded job value > 0, plus invoices recorded as paid at their recorded amount. **SMS delivered ≠ recovered revenue.** A texted/replied lead, or a booking with no recorded value, adds $0 to actual recovered.
- **Self-built, not white-label.** CallBackly is our own codebase: zero platform cost and full control over features and pricing. SMS runs through Twilio when live; no automation platform takes a cut or sets the limits.

### Launch order and first milestone

Working product first, then real-world testing, then paid launch. A beautiful dashboard alone is not product validation: SMS delivery, compliance and operating costs must be tested with real businesses before charging.

**First milestone: first real customer.** Give the first 5 plumbers/HVAC businesses a free pilot and test the product on their actual calls and follow-ups. Measure: how many missed calls were recovered, how many customers replied, how many quotes were accepted, and how many payments were actually received. Muse builds the product; real customers prove its value. That is the difference between a software project and a real business.

## Honest status

This is an **MVP**. It has no customers and no revenue yet, and this README invents none. Real SMS requires a Twilio account, a purchased number, and US A2P 10DLC registration. Billing (Stripe) and login/auth are not wired up — plan limits and the free trial are enforced in-app, but until billing is wired the trial/plan state is demo-grade (upgrade buttons say so honestly and never fake a checkout); collecting payment and adding auth are required before charging or exposing a real dashboard. Email messages queue with a channel label until an email provider is connected; they are not sent and never shown as sent. The printable review card shows the short link in large type; a scannable QR must be generated from the final link (we never print a fake QR).

## Docs

- `docs/SALES-PLAYBOOK.md` — who to pitch, outreach scripts, first 10 customers plan
- `docs/COMPLIANCE.md` — SMS consent, STOP rules, A2P 10DLC, Google review policy

## License

MIT © 2026 Zawar Haider
