# CallBackly Compliance Notes

These rules protect the business, its customers, and the phone number. Breaking them can get numbers blocked by carriers and listings penalized by Google.

## SMS consent

- CallBackly texts people **who called the business first**. The missed call is the contact initiation; the text-back is a direct response to it. This is the consent basis of the product.
- Never upload purchased or scraped phone lists. Never text people who have not contacted the business.
- The first text identifies the business and includes opt-out language ("Reply STOP to opt out").
- Keep messages relevant: the missed call, the follow-ups about that enquiry, and one review request after a booked job. No unrelated promotions on this channel.

## STOP handling

- Keywords honored instantly: `STOP`, `STOPALL`, `UNSUBSCRIBE`, `CANCEL`, `END`, `QUIT` (case-insensitive).
- An opted-out number is never messaged again — follow-ups and review requests included. This is enforced in code (`dueFollowups` and the webhook check `optedOut`), not by policy alone.
- Do not argue with, delay, or "win back" an opt-out.

## US A2P 10DLC registration

Business texting from a standard US number (10DLC) requires registration:

1. Register the **brand** (the business) with The Campaign Registry via Twilio.
2. Register the **campaign** (use case: customer care / missed-call response), with sample messages matching the templates.
3. Attach the phone number to the campaign.
4. Expect vetting to take days and small one-time + monthly fees. Unregistered traffic gets filtered or blocked by carriers.

Until registration is complete, keep the product in demo mode. Do not send production SMS from an unregistered number.

## Google review policy

- Ask **every** booked customer the same way, with the same message. CallBackly does this by design.
- **Never review-gate**: do not ask "were you happy?" first and only send the review link to happy customers. Google prohibits selectively soliciting positive reviews.
- **Never pay or reward** for reviews (no discounts, gifts, or entries in exchange for a review).
- Never write reviews for your own business, buy reviews, or ask staff/family to review.
- Respond to negative reviews politely and factually instead of trying to suppress them.

## Data handling

- Customer names/numbers are stored only to run the service (lead inbox, follow-ups). The MVP stores them in `data/db.json` on the server — back it up, restrict access, and move to a proper database with authentication before onboarding many businesses.
- The dashboard has **no login in this MVP** (demo mode). Do not expose a production deployment publicly until authentication is added.
- Delete a customer's data on request.

## Not legal advice

This document summarizes common carrier and platform rules for product design. Before charging customers, confirm current Twilio/carrier requirements and local law (TCPA in the US) for your exact setup.
