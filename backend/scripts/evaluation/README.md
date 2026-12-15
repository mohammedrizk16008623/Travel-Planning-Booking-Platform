# Final evaluation data (SP1 Seed List)

These scripts prepare every row of the Seed List in
`SP1_Final_Evaluation_Student_Pack.xlsx`, restore it afterwards, and
re-create the rows that expire.

| Script | Purpose |
| --- | --- |
| `seed.cjs --date D` | Seeds every row for the evaluation date D. |
| `reset.cjs --date D --yes` | Empties the evaluation database (keeps the reference data and indexes) and seeds again. |
| `reapply.cjs` | Re-creates the expiring rows: U4's lock, the F5 hold and today's exchange rates. `--session` sets up S1. |

The same commands are available as `npm run eval:seed`, `eval:reset` and
`eval:reapply` (from `backend/`; pass arguments after `--`).

## Requirements

1. **A dedicated database.** `reset.cjs` deletes every document outside the
   reference collections, and several scenarios count results (11 "Luxor"
   posts, 11 or more accounts and reviews). Point `MONGODB_URI` in
   `backend/.env` at a database used only for the evaluation, for example
   `.../swp_evaluation`.
2. **`backend/.env`** with `JWT_SECRET`, Stripe **test** keys
   (`STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET` from `stripe listen`),
   `FXRATES_API_KEY`, and `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` for
   the admin account A1. Keep `PAYMENTS_RECOVERY_ENABLED` at `true`.
3. **The backend running** against that database (`npm run start:dev`).
   The scripts call its HTTP API (`EVAL_API_URL`, default
   `http://localhost:3000`).

The Stripe CLI is not needed for seeding. The seed confirms each payment
with Stripe's test card and delivers Stripe's own
`payment_intent.succeeded` event to the webhook, signed with
`STRIPE_WEBHOOK_SECRET`. During the evaluation, run
`stripe listen --forward-to localhost:3000/api/payments/webhook` as the
pack requires.

## Timeline

| When | Command |
| --- | --- |
| Any day before | `node scripts/evaluation/seed.cjs --date D` (trial run; check the summary) |
| Morning of D | `node scripts/evaluation/reset.cjs --date D --yes` |
| Before opening the browsers | `node scripts/evaluation/reapply.cjs` (U4 lock, F5 hold, FX rates) |
| Then | Log in one browser session per role (traveller U1, admin A1, airline moderator M1, hotel moderator M3). |
| Right before ACC-S06 | Log in as U2 in a browser, then `reapply.cjs --session` |
| Right before FLT-S08 | `reapply.cjs --hold` (the hold lasts 10 minutes) |
| Right before ACC-S03 | `reapply.cjs --lock` (the lock lasts 15 minutes) |
| After the evaluation | `reset.cjs --date D --yes` |

Each account has only one active session. `reapply.cjs --fx` logs in as U1
(I5 is U1's), so run it before logging U1 in in the browser; `--lock`,
`--hold` and `--session` do not log in as U1 or U2. Logging in elsewhere
(another browser, Swagger) ends the browser session of that account.

## Output

`output/` is git-ignored.

- `output/accounts.md`: every account with its password, the
  live-creation data (NEW-MOD, ACC-S01, AL3/H3), notes for the evaluator
  (F7 local and UTC times, the EMPTY route) and every booking with its
  Stripe PaymentIntent. Give this file to the evaluator.
- `output/test-files/`: `valid.jpg`, `valid.png`, `doc.pdf`, `big.jpg`
  (over 5 MB), six valid images, airline logos and hotel photos (IMG).
- `output/seed-state.json`: the ids of everything that was created.

The seed ends with checks against the Seed List and prints any that fail.

## How the rows are created

Most rows go through the backend's own API, as the frontend would create
them: providers, moderators, flights, rooms, bookings, payments,
cancellations, reviews, itineraries, posts, comments, likes and reports.
The database is written directly only where no API exists:

- the reference rows
- the admin and traveller accounts
- moving already-paid bookings into the past
- H4's policy and rooms (H4 has no moderator, and only an assigned
  moderator can add rooms)

Only the accounts the Seed List names are created: A1, U1-U7 and M1-M5
(13 accounts). No extra accounts or records outside the Seed List are
added, apart from what its rows need (the stays behind RV1's reviews, and
the likes and comments behind the P4-P14 scores).

## Decisions on ambiguous rows

1. **Luxor (REF, F1, F2, I1, H4).** The repository's reference seed had
   no Luxor and no LXR. The official sheet now has both, but with
   different case: the city is `luxor`, while the LXR airport row says
   city `Luxor`. The rows are stored exactly as published. City lookups
   from airports now ignore case (`airportsInCity`, flight snapshots), and
   the reference check compares without case.
2. **RV1 reviewers.** "Different users/dates" with only seven travellers:
   the 11 reviews come from U2, U3, U4, U6 and U7 (two stays each, on
   different dates) and one from U5. U1 is left out because HB1 must stay
   unreviewed. Reviews stay visible when their author is suspended and
   show "Deleted user" after a deactivation, so the count stays at 11.
3. **P4-P14 authors: ask the TA.** The row asks for 11 posts "by
   different users", but the Seed List names seven travellers and only
   travellers can write posts. The posts are spread over U1, U2, U3, U4,
   U6 and U7 (U6's one post is its "published post"). U5 is left out
   because a deactivated account's posts are hidden. H4 has no moderator,
   as the pack allows.
4. **Past rows.** F6/FB6, HB1, the RV1 stays, FB7 and HB3 are placed
   before the day of seeding, so they are also in the past on D. Each was
   booked and paid for future dates first, then moved back. HB1 checks
   out 4 days before the seeding day.
5. **Expired holds (FB7, HB3).** The backend's own sweeps expire them.
   That releases the seats and rooms and cancels their PaymentIntents.
6. **Refund amounts.** FB3 refunds 500 and HB4 refunds 450 only when
   cancelled on D, which falls in the 3-day tier (50%). On any day 7 or
   more days before, the result is 100%.
7. **I4 = 4,500 EGP.** The budget is entries + activity costs + intercity
   transport (bookings are counted separately). I4 has exactly the five
   listed amounts and one activity.
8. **Search set (P4-P14).** Keyword search matches title, tags and author
   name, not the body, so "Luxor" is in each title. No other post or
   author mentions Luxor. With the popular sort, ties are broken by
   publish date, so P14 (newer) ranks before P13.
9. **NOT1.** The schedule-change notification comes from M1 moving F4
   from 10:00 to 10:30 on D+5. The confirmation and refund notifications
   come from U1's real bookings and FB2's cancellation.
10. **LOG1.** The audit log holds the six moderator creations and U3's
    suspension, all done through the admin API.
11. **FX1 / FXF.** Rates are cached on the day the backend fetches them.
    Run `reapply.cjs` on D to cache that day's rates. A failure only shows
    when the cache is not from today. For FXF, set
    `FXRATES_API_URL=https://fxrates.invalid/latest`, restart the backend,
    then run `reapply.cjs --fx-stale` (stale rates are used and marked) or
    `--fx-clear` (rates unavailable). Restore the URL and run
    `reapply.cjs --fx` afterwards.
12. **Re-apply rows** (U4 lock, HOLD-F5, S1) are created through the real
    login and booking APIs, except S1. S1 marks U2's real browser session
    as idle for 31 minutes.
13. **HOLD-F5** belongs to U7 (the Seed List names no owner), so U1's
    bookings and browser session are not touched. HB3, the expired hotel
    hold, also belongs to U7.
14. **Optional features (BON-\*).** Only needed if the team claims them.
    - BON-CHG (FLT-27): `F4-ALT` (NL403, CAI to DXB on D+6) is on F4's
      route, airline and cabins and costs more. Moving FB1 or FB3 to it shows
      the card payment for the difference; moving back shows the refund.
    - BON-MAIL (ACC-02, ACC-07, GEN-01-B): point `SMTP_URL` and
      `GEN_SMTP_URL` at the test inbox and set `SMTP_TEST_INBOX`. Every email
      then arrives there, whatever made-up address the account uses. With
      `SMTP_URL` set, a live registration (ACC-S01) must be verified with the
      emailed code before it can log in; leave `SMTP_URL` and `SMTP_FROM`
      empty if the team does not claim it.
    - BON-AN (BON-01): the seeded bookings already give every provider
      revenue for the last 30 days.
15. **Images.** Set `UPLOADS_STORAGE=database` before seeding when more than
    one computer, or a deployed copy, uses the database. With `disk`, the
    photos exist only on the computer whose backend ran the seed.
16. **Deployment bonus.** The pack runs the whole evaluation on the
    deployed version if this bonus is claimed. On Vercel, uploaded images
    (activities, posts, logos, hotel photos) are not kept between
    requests, and webhooks must reach the deployed backend.
17. **Rows with nothing to seed.** CFG is configuration: EGP is the only
    platform currency, the Stripe test keys and the FX key sit in
    `backend/.env` only, and `stripe listen` runs during the evaluation.
    REN1 to REN3 are explained, page by page, in
    [docs/rendering.md](../../../docs/rendering.md). BUILD is
    [docs/next-build.txt](../../../docs/next-build.txt); run `npm run build`
    again in `frontend/` if the evaluated commit is newer than that file.
