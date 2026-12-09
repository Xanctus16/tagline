# Tag Line release checklist

Run this before merging anything that changes the site, the database or the payment functions.

## 1. Before you merge
- [ ] The change is on a branch with a pull request, not pushed to `main`.
- [ ] Database changes are saved as a file in `supabase/migrations/` and applied.
- [ ] Every table a Supabase function reads or writes grants the `service_role` role the access it needs.
- [ ] Supabase advisors (security and performance) show no new warnings.

## 2. Signed-out visitor
- [ ] Discover loads, filters work, and event cards show the lowest tier price.
- [ ] Sign-in and sign-up work. Sign-up never grants organizer access.

## 3. Regular user
- [ ] A free ticket can be claimed once. A sold-out free tier is refused.
- [ ] A paid ticket goes to Paystack and returns to My Tickets.
- [ ] My Tickets shows the ticket after payment.

## 4. Organizer
- [ ] Create an event. Tier limits (blank = unlimited) are saved.
- [ ] Payout account saves after verifying the bank account name.
- [ ] Dashboard loads quickly and shows the correct tickets and revenue.

## 5. Admin
- [ ] Admin section appears on every page for admin accounts only.
- [ ] Event approvals work.

## 6. Layout
- [ ] Check dropdowns, buttons and cards on a phone-sized screen.
- [ ] Hard-refresh after a deploy: the site can keep an old stylesheet for a few minutes.

## 7. Money checks (test mode first)
- [ ] A test payment shows the correct split: organizer share and Tag Line's 3%.
- [ ] The Paystack webhook is set to the correct URL for the current mode (test or live).
- [ ] Free event listing: apply migration 20261209010000, deploy start-free-event and refund-listing-fee, redeploy paystack-webhook. Test a free event in Paystack test mode: the fee is charged, the event appears in pending, and rejecting it refunds the fee.
- [ ] Refund policy (terms section 5) reviewed by a lawyer before launch; wording matches request-refund, admin-review-cancellation and the listing-fee refund.
- [ ] Free passes: apply migration 20261209020000 (claim_free_pass). Test as a signed-in user: a free claim works once, a second claim is refused, a paid tier is refused, and a sold-out tier is refused. Redeploy admin-review-cancellation (done in PR). Check a cancelled free event shows EVENT CANCELLED on the ticket and NOT VALID in the scanner.
- [ ] Existing duplicate free passes (QA and test accounts) are left in place. Review them in the dashboard before launch.
- [ ] Event alerts: set VAPID_PUBLIC_KEY in ticket.js, store VAPID_PRIVATE_KEY and VAPID_SUBJECT as secrets, deploy send-event-alerts (verify_jwt off), schedule it daily (POST, service role Bearer), then test one push and one email to a test account.
