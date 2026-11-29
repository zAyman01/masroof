# Research, Business, and Validation

**Strength key:** Strong = official or primary source · Medium = credible secondary source · Weak = old or single source · Unproven = a hypothesis we must test.

## Evidence

| # | Evidence | Source | Strength |
|---|---|---|---|
| 1 | Annual inflation was 12.8% in September 2026, with food prices rising. | Egyptian Streets, citing CAPMAS (Oct 2026) | Medium |
| 2 | Urban services inflation hit 27.5% (June 2026), driven by rents, Hajj and Umrah, and restaurants. | Daily News Egypt via Zawya, CBE data | Medium |
| 3 | Housing, water, electricity, gas, and fuel rose 31.1% year on year, mostly from rents. | Al Manassa, citing CAPMAS (Aug 2026) | Medium |
| 4 | Household electricity tariffs rose about 16% for higher brackets (Apr 2026) and about 12% for others (Aug 2026). | Ahram Online; Reuters via Zawya | Medium |
| 5 | 89% of people acting against rising prices say they track their spending. | Ipsos Spotlight Egypt, Jul 2026 | [VERIFY wording] |
| 6 | 26% feel confident managing money; 60% plan monthly; 22% save monthly. | Ipsos Spotlight Egypt, 2024 | Weak (older) |

**What it suggests:** fixed costs are rising, and people already try to track and plan by hand. Voice capture and pattern detection close that gap.

## Counter-evidence to address

- We have **no first-party data**. That people quit tracking because it's tedious, or that they would pay, is **Unproven** until we run interviews.
- Rising bills are mostly outside the user's control. The coach states what changed and never implies blame or invents a cause.
- Manual and voice entry give us less data than a bank-connected app. Our counter: entry takes seconds and works for cash and for multiple banks.
- Seasonal patterns need a year of data, so the demo compares against trailing averages.

## Interviews (before the pitch)

Interview 8–10 salaried employees. Ask about specific past events and never pitch the app.

1. Do you track your spending? How? If you stopped, why?
2. Do you know what you can spend per day until payday?
3. Tell me about the last time you ran short before payday. What did you do?
4. Do you know your total fixed monthly costs? Which bills went up this year?
5. Do you spend more in the days right after payday?
6. Do you have a subscription you forgot about or stopped using?
7. Would you speak your expenses to an app if it saved typing?
8. Would you pay a small monthly fee? What would make it worth it?

Record counts per question in anonymized notes. **Never** collect passwords, OTPs, card numbers, or statements.

## Kill and pivot criteria

- If fewer than 3 of 8–10 interviewees ran short before payday or stopped tracking, rethink the persona (for example, freelancers).
- If voice accuracy on the 15-sentence test is too low to keep the confirm card quick, make the form and text path primary and keep voice as a highlight. Set the threshold on Day 1.
- If the detectors can't reproduce the seeded patterns by the end of Day 2, cut to the 3 core detectors.

## Competitors (from public descriptions, not hands-on testing)

| Player | Strength | Gap for us |
|---|---|---|
| Fawry, Sahl, Flash | Bill payment, reminders, history, prepaid electricity trends (Sahl) | Focused on payments; no cross-category patterns |
| Money Manager, Wallet by BudgetBakers | Established expense trackers | Manual entry; not Egyptian-Arabic voice |
| Monarch, Copilot, Cleo, Finpilot | AI assistants, anomaly alerts, forecasts | Depend on bank connections in other markets |
| Klivvr K•ai, Kiwe | Egyptian fintech with spending insights | [VERIFY] |

**Position:** voice-first multi-expense capture in Egyptian Arabic, plus a fixed-vs-variable pattern coach whose numbers come from code, with no bank connection needed. In the pitch, say "we did not find one", not "there is none".

## Business model (hypotheses)

| Element | Proposal |
|---|---|
| Target | Salaried employees in Egyptian cities, paid monthly |
| Revenue | Freemium. Free: manual entry, dashboard, safe-to-spend. Paid: unlimited voice, full Pattern Coach, goal coach. [VERIFY with interviews] |
| Partner pilot | A bank, wallet, or telco offers Masroof as a customer tool. Unproven |
| Unit cost | voice_entries × cost_per_audio_call + agent_messages × cost_per_message + storage. Report the **measured** cost and never invent a price. |
| Go-to-market | Egyptian personal-finance creators, employee benefit programs, alumni groups |
| Roadmap | Bank or InstaPay sync via CBE-licensed access, dispute help, household sharing, mobile app |

## Risks

| Risk | Mitigation |
|---|---|
| Egyptian-Arabic voice accuracy is unknown | Day 1 test, confirm card, text fallback |
| False or annoying findings | Minimum 3 cycles, confidence levels, dismiss and snooze, control fixture |
| Findings read as blame | Say what changed, not why; options with trade-offs; essentials excluded from cuts |
| Seen as "just another tracker" | Lead with voice, safe-to-spend, and the Pattern Coach; show measured results |
| API limits or latency during the demo | Cache demo audio results; pre-record a backup take |
| Agent invents a number | Placeholders + validator (SPEC §7) |
| Scope creep | Cut line in PLAN |
| Personal data exposure | Fictional seed data, audio never stored, masked photos |

## Verify before the pitch

- [ ] Mentors accept custom code (record who confirmed)
- [ ] Judging criteria and pitch length
- [ ] Gemini accuracy on Egyptian Arabic (Day 1), free-tier limits, pricing
- [ ] Exact wording of the Ipsos July 2026 figure
- [ ] Whether Klivvr K•ai and Kiwe already do this
- [ ] Interview results recorded
- [ ] All demo photos fully masked

## Sources

Egyptian Streets (inflation, Sep 2026) · Zawya (urban inflation, Jun 2026) · Al Manassa (inflation and power bills, Aug 2026) · Ahram Online (electricity tariffs, Aug 2026) · Ipsos Views on Inflation (Jul 2026) · Ipsos Money and Finance (2024) · myfawry, Sahl, and Flash app listings · Enterprise: apps reshaping how we manage money · Egypt open banking overview · Gemini API audio understanding · OpenRouter audio inputs · MDN Web Speech API
