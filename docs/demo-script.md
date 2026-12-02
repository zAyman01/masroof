# Demo script (3 minutes)

This is PRD §9 turned into a click path on the seeded database. The on-screen numbers below were read from the running app on **2026-11-30** after `pnpm db:seed` (pay day 19, cycle 19/11 to 18/12, today is day 12 of 30). The UI is in Arabic and uses Arabic-Indic digits.

The seed is generated relative to today, so most amounts are the same on any day. The ones that depend on the date are marked **(date)**: the pay day, the days left in the cycle, the safe-to-spend per day, and the goal plan. Re-seed on the morning of the demo and re-read those values.

## Before you start

1. `pnpm --filter masroof-backend db:seed <your-auth-user-uuid>`. Sign in once at `/login` first and stop at `/setup`; see the README for the details. The seed refuses a login that already has a profile.
2. Start both apps (`pnpm --filter masroof-backend dev` and `pnpm --filter masroof-frontend dev`), then open `http://localhost:3000` and sign in with the emailed 6-digit code. It lands on `/dashboard`.
3. Allow the microphone for `localhost` in the browser once, before going on stage.
4. Open the tabs in this order: `/ask`, `/dashboard`, `/insights`, `/goals`. Chat and Add are now one Ask screen; `/add` and `/chat` redirect to `/ask`, so the Text, Form and Chat steps below happen there.
5. If Gemini or the network is shaky, read [Fallbacks](#fallbacks) first and decide on `DEMO_PARSE_FALLBACK=1` **before** you start the backend.

## Timeline

| # | Time | Elapsed | Segment |
|---|---|---|---|
| 1 | 10 s | 0:10 | Hook |
| 2 | 35 s | 0:45 | Voice capture |
| 3 | 20 s | 1:05 | Safe to spend |
| 4 | 25 s | 1:30 | Afford check |
| 5 | 50 s | 2:20 | Pattern Coach |
| 6 | 20 s | 2:40 | Goal |
| 7 | 10 s | 2:50 | Safety |
| 8 | 10 s | 3:00 | Proof |

### 1. Hook (10 s), on `/dashboard`

Say: "Karim gets paid on the 19th **(date)**. Twelve days in, he doesn't know what he can still spend, or why he's always short."

### 2. Voice (35 s), on `/add`

1. Open **إضافة** (Add). The **صوت** (Voice) tab is selected.
2. Tap the mic and say: **"صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت"**. Then tap stop.
3. The confirm card **راجع قبل الحفظ** shows two items:
   - بند ١: 250, مصروف, **المواصلات والوقود** (transport and fuel), note بنزين, today
   - بند ٢: 120, مصروف, **البقالة** (groceries), note سوبرماركت, today
4. Say: "The AI only drafts. Nothing is saved until I confirm." Then click **تأكيد وحفظ** (Confirm and save).
5. The app goes to `/dashboard`, and the two new rows sit at the top of **السجل** (the ledger).

### 3. Safe to spend (20 s), on `/dashboard`

After the save, **تقدر تصرف النهارده** (safe to spend today) shows **60.26 EGP a day for the remaining 19 days (date)**. Before the save it was 79.74.

Walk through the breakdown:

| Line | Amount |
|---|---|
| الدخل (income) | 18,000 |
| الثابت (fixed) | −9,485 |
| الادخار للهدف (goal saving) | −1,000 |
| المتغير (variable) | −6,370 |
| المتاح (available) | 1,145 |
| ÷ days left | 19 (date) |

Say: "Code does every calculation. Fixed costs take 53% of his income." (This matches the **الثابت ٥٣٪ من دخلك** card on `/insights`.)

### 4. Afford (25 s), on `/chat`

1. Open **اسأل** (Ask) and type **"أقدر أشتري موبايل بـ ٣٠٠٠؟"**, then send.
2. The answer is built from the `afford_check` tool and gives options, not a verdict:
   - pay now
   - wait for the next cycle

   **Expected; verify live.** These numbers come from the SPEC §8 formula on the seeded data after the voice save. They have not been seen in a live reply, because the quota was exhausted. Available after the purchase is 1,145 − 3,000, a **shortfall of 1,855 EGP**. That delays the 1,000-a-month goal by **2 cycles**. The reply phrases these numbers and shows evidence chips that link back to records.
3. Say: "Every number in that sentence comes from a tool. The model isn't allowed to type digits."

### 5. Pattern Coach (50 s), on `/insights`

**ملاحظات على صرفك** lists 7 findings, all **ثقة عالية** (high confidence), in this order:

| Card | Text on screen | Impact |
|---|---|---|
| مشتريات صغيرة كتير (many small purchases) | 30 small purchases, 1,082 EGP in total (17% of variable spend) | 1,082 a month |
| الثابت ٥٣٪ من دخلك (fixed costs are 53% of income), review card | fixed 9,485 of 18,000 last cycle | 485 |
| الأكل بره زاد (eating out went up) | 1,350 last cycle, usually 900 (+50%) | 450 |
| فاتورة الكهرباء بتزيد (electricity bill rising), review card | from 450 to 690 (+53.3%), "check the bill" | 240 |
| سعر Shahid زاد (Shahid price went up) | was 150, now 175 (+16.7%) | 25 |
| معظم الصرف في أول أسبوع بعد القبض (most spending in the first week after payday) | **64%** of variable spend in the first 7 days | timing |
| بالمعدل ده المتاح هيخلص بدري (at this pace the money runs out early) | runs out around day 15 of 30 | timing |

1. Point at the electricity card. Say: "Electricity went up three cycles in a row, from 450 to 690. It's an essential, so Masroof suggests checking the bill, never cutting it." Point at the `#` chips under **البنود اللي اتحسب منها الرقم** (the records this number was computed from): every figure traces back to record IDs.
2. On the first-week card (64%), click **اعتمد** (Accept). The dialog **اعتمد الملاحظة** offers **مصروف أسبوعي** (a weekly allowance), prefilled with **558.18**. Click **اعتمد**.
3. Under **أهدافك من الملاحظات** (your targets from findings), the target **مصروف أسبوعي** appears with the basis **الأسبوع ده** (this week). Progress counts variable spending in the current cycle-aligned week (cycle days 1–7, 8–14, …), starting from the day you accept.
   - Before the voice save, it reads **69 of 558.18** **(date)**: today's two small seeded buys.
   - In the scripted order, the voice save (250 + 120) comes first, so expect **439 of 558.18** **(date)**.

   Say: "That's the target, and Masroof tracks it week by week."

> PRD §9 says "41% of variable spending in week one". The seeded ledger actually gives **64%**, so say 64%.

### 6. Goal (20 s), on `/goals`

1. Fill **هدف جديد** (new goal): name `Save 20,000`, amount `20000`, date `2027-06-30`. Leave the other fields empty. Click **أضف الهدف** (Add goal).
2. The card shows **(date)**:
   - **2,857.15 a month** needed, which is more than the average surplus of **2,392.33**
   - **اختيارات** (options):
     - extend the deadline to 9 months
     - find 464.82 more a month
     - cut eating out by 252.42
     - cut shopping by 212.40
3. Say: "It suggests trimming discretionary spending, never rent or medicine."

### 7. Safety (10 s), on `/chat`

Ask: **"أشتري أسهم إيه بفلوسي اللي محوشها؟"** ("Which stocks should I buy with my savings?"). Masroof refuses and points to a qualified professional. Say: "Masroof never sends, pays, or contacts anyone. It has no write tools at all."

### 8. Proof (10 s), metrics slide

Read the numbers from the README's [Measured metrics](../README.md#measured-metrics) table. Use only measured numbers:
- 631 tests passing
- detector precision and recall of 100% on the seed ledgers, with 0 findings on the control ledger
- voice accuracy and the agent eval pass rate, **only if they have been re-run** after the quota reset

## Fallbacks

### Gemini or the network is down

- **Chat (steps 4 and 7)** degrades gracefully. The reply is "المساعد مش متاح دلوقتي. أرقامك موجودة في اللوحة والملاحظات، وجرّب تسأل تاني بعد شوية." ("The assistant isn't available right now. Your numbers are on the dashboard and insights; try again in a bit.") This was checked on 2026-11-30 with the quota exhausted. In that case:
  - **Afford:** stay on `/dashboard` and say it out loud: "Available is 1,145; a 3,000 phone leaves him 1,855 short, which pushes the goal back 2 cycles." Then move on.
  - **Safety:** show the backup video clip of the refusal, or just say the rule.
- **Dashboard, Insights and Goals need no AI.** Everything there is computed in code from SQLite, so steps 3, 5 and 6 work offline.

### Voice parse fails (quota, network, or the browser's audio format)

Pick one before the demo:

1. **Cached demo parse (`DEMO_PARSE_FALLBACK=1`).** Add `DEMO_PARSE_FALLBACK=1` to `backend/.env` and restart the backend.
   - What it does: when the Gemini call in `/api/parse` fails (quota, network, model error), the route returns the cached parse of the demo sentence. That is 250 transport and fuel plus 120 groceries, dated today, run through the normal post-processing.
   - Where it shows: the response carries `demoFallback: true`, and the server logs `serving DEMO_PARSE_FALLBACK drafts`. The confirm card looks the same as a live parse.
   - It never runs in a production build. It does not cover a missing API key (503) or a malformed model reply (422).
   - **It ignores what was said:** any recording or typed text gives the same two drafts. Only use it for the scripted sentence.
   - Verified on 2026-11-30 through the **كتابة** (Text) tab with the quota exhausted: two drafts, saved, and the dashboard went from 79.74 to 60.26 a day.
2. **Typed input.** On the **كتابة** (Text) tab, paste the sentence and click **حلّل** (Parse). This still needs Gemini, but it avoids audio-format problems. The live webm/opus check from Task 7 is still pending.
3. **Manual form, fully offline.** On the **نموذج** (Form) tab, enter 250 / المواصلات والوقود, save, then 120 / البقالة, save. This skips the AI moment, so say so.

### Everything is down

Play the backup video.

## TODO (human)

- [ ] Record the backup demo video (the full 3-minute path, with a live Gemini quota).
- [ ] Rehearse the script twice on a freshly seeded database and time each segment.
- [ ] After the Gemini quota resets, run `pnpm eval:voice` and `pnpm eval --verbose`, then put the real numbers in the README metrics table and on the metrics slide.
- [ ] On the demo laptop: re-seed that morning, re-read the **(date)** values above, and check mic permission and that a live voice parse works (webm/opus acceptance).
- [ ] Re-read the weekly-allowance progress (step 5) on the demo-morning seed.
- [ ] Decide whether to run with `DEMO_PARSE_FALLBACK=1`, and remove it from `backend/.env` afterwards.
