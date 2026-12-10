# Milestone 3 test kit (due 15 December, 23:59 UAE time)

**Milestone 3 is pass or fail.** We need three things:

1. **A working core:** the main thing the app does, working.
2. **At least 2 real people** who tried it themselves, in person or remotely.
3. **A short recording** of the core being used, plus **written feedback from each tester**, saying who they are and how they relate to the problem.

The more testers from Al Dhafra, or people the app is for (beachgoers, guards, municipality), the stronger our evidence.

## Before the test (11–12 Dec)

- [ ] Change `guardInvites` and `adminPin` in `config.js`, then redeploy.
- [ ] One team member is the **guard**: joins with the invite code, sets a PIN, turns **On duty**, and keeps the screen on.
- [ ] At the beach, the guard taps **Add a bin at my location** at 1–2 real bins.
- [ ] Each tester has the app installed (https://save-my-beach.web.app → Add to Home Screen) and has opened it once with internet, so it works offline.
- [ ] A second phone is ready to **record** (or use screen recording).
- [ ] Bring printed consent and feedback forms (below), or share them as a Google Form.
- [ ] Optional props for safe testing: a soft-toy turtle with an old net, a dark stain made with coffee grounds (as "tar"), a few clean bottles and cans.

## Test script (about 10 minutes per tester)

Explain in one sentence: *"If you see a problem on the beach, take one photo and the app does the rest."* Then **let the tester do it alone**: don't help unless they're stuck, and write down where they get stuck.

| # | Task for the tester | What should happen |
|---|---|---|
| 1 | Open the app from the home screen | Home screen, "Smart AI online…" |
| 2 | Photograph a **danger** (turtle-in-net prop, or a "tar" stain) | Danger screen; the guard's phone rings |
| 3 | *(guard)* Accept → go there → mark solved with an after photo | Tester sees "Guard on the way", then "Solved +50" |
| 4 | Photograph **litter** (bottle or can) | Collect screen: choose amount, nearest bin |
| 5 | Take it to the bin, take the **after photo** | Points added (+5 / +15 / +30) |
| 6 | Photograph **clean sand** or rocks | "Looks fine", nobody alerted |
| 7 | *(optional)* Airplane mode, photograph a danger | Asks to confirm, then "Saved on your phone"; sent when back online |
| 8 | Open **Rewards** | Points and partner offers |

## Recording (1–3 minutes)

- **Film:** the tester's phone taking the photo → the AI decision → the guard's phone ringing → accept → solved → points.
- **Don't film faces** unless the person agreed in writing; hands and screens are enough.
- Upload to YouTube (unlisted) or Google Drive and put the link in the submission and the repository README.

## Consent (one line, signed or ticked)

> I agree to test the Save My Beach app and that my written feedback (with my first name and role) and recordings without my face may be used in the team's Tatweer Hackathon submission.
> Name: ____________  Date: ________  Signature / ✓: ____

## Tester feedback form (one per tester)

**About you**
1. First name: ____________
2. Who are you? ☐ Beachgoer / resident ☐ Beach guard / lifeguard ☐ Municipality / government ☐ Environmental group / volunteer ☐ Fisher ☐ Other: ______
3. Where do you live / which beaches do you visit? ____________ (Al Dhafra? ☐ yes ☐ no)
4. How do you relate to the problem? Have you seen trapped animals, oil, nets or litter on the beach? What did you do? ____________

**Using the app** (1 = very hard / bad, 5 = very easy / good)

| | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 5. Reporting a problem with one photo was easy | ☐ | ☐ | ☐ | ☐ | ☐ |
| 6. The AI understood my photo correctly | ☐ | ☐ | ☐ | ☐ | ☐ |
| 7. I understood what happens next (guard coming / collect / fine) | ☐ | ☐ | ☐ | ☐ | ☐ |
| 8. The litter collection + points idea motivates me | ☐ | ☐ | ☐ | ☐ | ☐ |
| 9. *(guards)* The alert told me enough to act | ☐ | ☐ | ☐ | ☐ | ☐ |

10. Did the AI get anything wrong? What? ____________
11. What was confusing or slow? ____________
12. What did you like most? ____________
13. Would you use it on your next beach visit? ☐ Yes ☐ Maybe ☐ No. Why? ____________
14. What one thing should we change or add? ____________

**Team notes (filled in by us):** date / place · tasks completed without help · where they got stuck · AI results (photo → answer, right/wrong)

## After the test

- [ ] Type up each form, with the tester's name, role and relation to the problem.
- [ ] Save the **real beach photos** with what they really show. They become new training data (send them to the AI person).
- [ ] Note any bugs and fix the critical ones before the 19 Dec final.
- [ ] Submit on the dashboard: recording link + feedback + repository link.
