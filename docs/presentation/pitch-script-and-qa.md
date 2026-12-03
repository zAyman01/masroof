# Masroof (مصروف) — Demo Day Pitch Script & Q&A Guide

**Format:** 6 minutes pitch + 4 minutes judges' Q&A + 2 minutes changeover
**Team:** Shawarma Driven Development
**Deck:** [`masroof-pitch.pdf`](masroof-pitch.pdf) (17 slides, 16:9; slide 17 is a Q&A backup, not presented). Source: [`masroof-pitch.html`](masroof-pitch.html), open it and press **P** to present, arrow keys to move.
**Target time:** 6:00. Rehearse with a stopwatch.

Rebuild the PDF after editing the HTML:

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --no-pdf-header-footer --virtual-time-budget=8000 --print-to-pdf="D:\Development\Projects\masroof\docs\presentation\masroof-pitch.pdf" "file:///D:/Development/Projects/masroof/docs/presentation/masroof-pitch.html"
```

The six required parts map to the deck as: **Problem & customer** (2–4), **Solution** (5), **Live demo** (6–7), **How the AI works** (8–9), **Impact** (10–15), **Close** (16).

---

## Timeline

| Time | Slide | Segment | One line to land |
|---|---|---|---|
| 0:00 – 0:15 | 1 | Cover | Say what you spent. Know what's safe to spend. |
| 0:15 – 0:45 | 2 | Problem + customer | Karim runs out on day 15. |
| 0:45 – 1:00 | 3 | Why now | Bills up 31%. 89% try to track, 22% save. |
| 1:00 – 1:15 | 4 | Today's tools | Typing dies, bank apps see one card, global apps need a US bank. |
| 1:15 – 1:30 | 5 | Solution | Say it, check it, know it. |
| 1:30 – 3:20 | 6 + app | Live demo | Voice log, afford check, Pattern Coach, one hand-off. |
| 3:20 – 3:30 | 7 | Pattern Coach | It spots leaks you'd notice in month three. |
| 3:30 – 4:05 | 8 | How the AI works | Prompt, 12 tools, own data, 10 propose-only actions, 966 tests. |
| 4:05 – 4:20 | 9 | Trust | AI understands, code calculates. |
| 4:20 – 4:35 | 10 | Market | 24M salaried, start with ~10M in cities, aim for 80K. |
| 4:35 – 4:55 | 11 | Pricing | Free, Plus 99 EGP, Family 149, employers 50/seat. |
| 4:55 – 5:10 | 12 | Unit economics | ~72% gross margin. 0.3M → 8.4M EGP in 3 years, as targets. |
| 5:10 – 5:20 | 13 | Competition | Nobody else does voice + Arabic + cash. |
| 5:20 – 5:30 | 14 | Go-to-market | Prove, grow, scale. |
| 5:30 – 5:50 | 15 | Impact, honestly | What we measured, what we haven't proven. |
| 5:50 – 6:00 | 16 | Close | We made a notebook that listens. |

If time runs short, say slides 13 and 14 in one sentence each.

---

## Spoken script

### 1 — Cover (15s)
> "This is Masroof. You say what you spent, in Egyptian Arabic, and it tells you what's safe to spend today."

### 2 — Problem + customer (30s)
> "Meet Karim. 29, works in Cairo, earns 18,000 a month. Before he buys a single thing, 53% is gone to rent and bills. Of what's left, 64% is spent in the first week. By day 15 he's out, with 15 days to go and no idea what he can spend. He isn't careless. He just can't see it happening."

### 3 — Why now (15s)
> "Rent and utilities rose 31% in a year. 89% of people facing rising prices already track their spending, but only 22% save each month. The habit is there. The tools are failing them."

### 4 — Today's tools (15s)
> "Notebooks need you to type every coffee, and people quit within weeks. Bank apps only see their own card, not cash. And smart AI money apps are built for US bank accounts and don't speak Egyptian Arabic."

### 5 — Solution (15s)
> "Masroof is three steps. Say it. Check it: nothing saves until you tap confirm. Know it: one number, what's safe to spend today. Let me show you."

### 6 — Live demo (1:50)
*(Switch to the browser: `/ask`, `/dashboard`, `/insights`, `/goals`, zoomed to 110–125%. The phones on the slide show the same screens in Arabic.)*
1. **Voice (`/ask`, 35s):** say "صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت". Two entries appear: المواصلات والوقود and البقالة. Tap **تأكيد وحفظ**.
2. **Safe to spend (`/dashboard`, 15s):** ٧٩٫٧٤ drops to **٦٠٫٢٦ ج.م** a day for 19 days.
3. **Afford (`/ask`, 25s):** "أقدر أشتري موبايل بـ ٣٠٠٠؟" → 1,855 short, goal slips 2 cycles, two options. It never says buy or don't buy.
4. **Pattern Coach (`/insights`, 20s):** electricity 450 → 690, "check the bill". Accept the 64% week-one card as a weekly allowance.
5. **One hand-off (`/ask`, 15s):** "أشتري أسهم إيه؟" → "معلش، مقدرش أساعد في ده." and a pointer to a licensed adviser. This is the honesty moment: say "it knows its limits".

### 7 — Pattern Coach (10s)
> "A bill creeping up, a subscription that got pricier, money front-loaded into week one. It never tells you to cut an essential. It tells you what changed and gives you options."

### 8 — How the AI works (35s)
> "Five parts. The prompt: Egyptian Arabic, short and kind, and fixed rules for what it refuses. The tools: 12 of them, plain code, that do all the math. The data: only the user's own confirmed ledger, no bank login. The actions: 10 of them, but every one is only a proposal, a card the user must confirm. And the tests: 966 automated tests pass, and the Pattern Coach found 126 of 126 test cases with no false alarms. When it doesn't know, it asks for the one missing detail, or hands off to a professional."

### 9 — Trust (15s)
> "The AI does one job: understand what you said. Every number on screen is calculated by plain code; the AI isn't allowed to type a digit. We never keep voice recordings."

### 10 — Market (15s)
> "33.6 million Egyptians work, 24 million on a regular wage. We start with the roughly 10 million in cities on a smartphone, and aim for 80,000 users by year three. That's under 1% of them."

### 11 — Pricing (20s)
> "Free gets you in: typed entries, safe-to-spend, 15 voice notes a month. Plus is 99 pounds a month, about one lunch out: unlimited voice, Pattern Coach and affordability answers. In Karim's ledger it finds over 700 pounds a month of leaks. Family is 149. Employers can give it as a benefit at 50 pounds per employee."

### 12 — Unit economics (15s)
> "Most of the app runs without AI, so of 99 pounds, about 10 goes to AI and about 71 stays as gross profit, around 72%. That's 0.3 million pounds in year one and 8.4 million in year three. These are targets we'll test, not results."

### 13 — Competition (10s)
> "Others do one piece. Nobody we found does Arabic voice, cash and coaching together."

### 14 — Go-to-market (10s)
> "Three months of interviews and a 300-person beta. Then creators and launch Plus. Then employers and a bank or wallet partner."

### 15 — Impact, honestly (20s)
> "For Karim: five seconds to log, one number a day, and 700 pounds a month of leaks he can see. What we've measured: tests and the detector results. What we haven't proven: real users, willingness to pay 99 pounds, and voice accuracy on noisy recordings. Every revenue number is a target."

### 16 — Close (10s)
> "Egyptians have kept money notebooks for generations. We made one that listens. Thank you."

---

## Judges' Q&A Cheat Sheet (Under 30 Seconds Each)

Slide 17 holds the first six answers on one page.

### 1. "What happens when the AI doesn't know?"
> "If a message is unclear, Masroof says what it understood, names the one missing detail, and asks only for that. On a voice parse with low confidence, the exact field is highlighted on the editable confirm card before anything can save. If a user asks for stock tips, tax or legal advice, a layered guard and the scope rules refuse with a fixed phrase and point to a qualified professional. With fewer than 3 pay cycles of data, Pattern Coach stays silent rather than guessing."

### 2. "How do you stop it inventing prices or numbers?"
> "The answer model is not allowed to write raw digits. Every number comes from deterministic tools in `@masroof/domain` using integer piasters. The model writes placeholder tokens like `{{t1.safePerDay}}`, and the grounding validator rejects any response with ungrounded numeric claims before it reaches the screen. If validation fails, a fixed template sentence is used instead."

### 3. "Where does your data come from?"
> "For the product, 100% of numbers come from the signed-in user's own confirmed ledger (voice, text or form), with no scraping and no bank credentials. For market evidence, we used public figures from CAPMAS, CBE, Ahram Online, Ipsos Egypt and DataReportal. The demo uses a transparent seeded ledger (`Karim`), so no real user data is exposed."

### 4. "Is the user's data safe?"
> "Every request is authenticated with Supabase JWTs verified via JWKS and scoped to that user's ID, proven by our `isolation.test.ts` suite. Voice audio is transcribed on the fly and never stored. Receipt photos sit in a private Supabase Storage bucket with short-lived signed URLs and are never sent to any LLM. Rate limits in Postgres cap every endpoint per user."

### 5. "What would you build next?"
> "First, 10+ interviews with salaried employees in Cairo to validate willingness to pay, and a 300-person beta. Second, WhatsApp next to the Telegram bot that already works. Third, scheduled nudges for daily safe-to-spend and rising-bill alerts."

### 6. "How do you know it works / how did you test it?"
> "We tested it before coming here: **966 automated tests** pass (161 domain, 583 backend, 222 frontend), and our Pattern Coach evaluation (`pnpm eval:detectors` in `backend/`) hits **126 of 126** cases, 100% precision and recall across all 7 detectors on 18 test dates, with **0 false positives** on the control ledger. What we haven't tested yet is real users, and I'd rather say that than guess."

### 7. "Why would anyone pay 99 EGP?"
> "Budgeting apps on the Egyptian App Store already charge 16 to 150 pounds a month, and they make you type. Plus replaces typing with voice. In Karim's ledger it surfaces about 700 pounds a month of leaks: a rising electricity bill, a pricier subscription, eating out. If it catches one, it has paid for itself. We'll confirm the price in the first 10 interviews, and Free stays free."

### 8. "Where do the revenue numbers come from?"
> "They're targets, built bottom-up and deliberately modest: 5,000 users in year one growing to 80,000 in year three, under 1% of our city market. 4% to 6% of users pay (freemium apps usually convert 2 to 5%) at about 1,000 pounds a year, plus 200 to 6,000 employer seats at 50 pounds a month. That gives 0.3M, 2.2M and 8.4M pounds. The AI cost per Plus user is an estimate at 54 pounds to the dollar; we'll replace it with measured cost from the beta."

### 9. "How do you get users without a bank partnership?"
> "We don't need one to launch: no bank login is required. We go through Egyptian personal-finance creators first, then employers who want a cheap wellness benefit. Banks and wallets come later as white-label partners."

---

## Pre-Demo Stage Checklist
- [ ] Demo path written down: every click and every question, in order (the five steps in slide 6 above).
- [ ] Only questions that passed your tests; one hand-off question (stocks) to show honesty.
- [ ] Re-seed the demo database on demo morning and verify today's `(date)` numbers on `/dashboard`.
- [ ] Tabs open in order: `/ask`, `/dashboard`, `/insights`, `/goals`, zoomed to ~110–125%, fresh chat, notifications **OFF**.
- [ ] Microphone permission granted for `localhost` / the demo URL.
- [ ] Backup: phone hotspot, local server running, decide on `DEMO_PARSE_FALLBACK=1`, local copy of the deck PDF, 2-minute backup video.
- [ ] No invented numbers on screen; seeded data is labelled as the demo persona.
- [ ] One person drives the keyboard and mic, one presents with a visible stopwatch.
