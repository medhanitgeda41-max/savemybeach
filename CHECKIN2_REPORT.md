# Save My Beach: Check-in 2 progress report

**Track:** 1, Environment · **Date:** 10 December 2026 · **Team:** _names_
**Live app:** https://save-my-beach.web.app · **Repository:** _link_

## 1. The problem
On the Al Dhafra coast, visitors often see problems on the beach: a turtle or bird trapped in a net, oil or tar on the sand, an abandoned fishing net, or litter. Most of the time nobody reports them. Visitors don't know whom to call, reporting takes effort, and guards and the municipality hear about problems late or not at all. Small litter stays on the beach because nobody feels responsible for it.

## 2. Our solution
**One photo is enough.** A visitor opens Save My Beach (a web app installed from a link, no app store) and takes a photo. AI decides what it shows:

- **Danger** (trapped animal, oil/tar, ghost net): the nearest on-duty **beach guard is alerted** with the photo and GPS location. If no one answers in 5 minutes, it is escalated to the next guard and the municipality. The visitor earns 50 points when it is solved.
- **Small litter:** the visitor collects it, takes it to the nearest bin and proves it with a second photo. They earn 5–30 points, with anti-cheat checks.
- **Nothing wrong / not a beach photo:** nobody is disturbed.

Points can be exchanged for discounts at partner businesses (100 points = 10% off). The municipality gets a dashboard with response times, a map and data export.

## 3. What is built and working (as of today)
The app is **live and working end to end** at https://save-my-beach.web.app.

**The app and its users:**

| Part | Status |
|---|---|
| Installable app for iPhone and Android, English and Arabic | ✅ Working |
| Photo → AI decision → right flow (danger / litter / fine) | ✅ Working |
| Live alerts from visitor to guard (sound, vibration, notification), escalation after 5 min | ✅ Working, tested on PC + Android |
| Guard app: invite code + PIN, on duty, accept / solve / false report | ✅ Working |
| Litter flow with points and anti-cheat (photo reuse, time window, bin distance, AI check) | ✅ Working |
| Municipality dashboard (stats, map, CSV) and rewards screen | ✅ Working |
| Works offline: reports saved on the phone and sent when back online | ✅ Working (fixed and re-tested today) |

**The AI:**

| Part | Status |
|---|---|
| **Our own AI model** trained on 826 hand-checked photos, running **on the phone** (offline) | ✅ 87% correct type, 89% correct outcome (5-fold cross-validation) |
| **Online AI** (Groq vision model) through our own secure relay; key never in the app | ✅ Working, 9/10 on first test photos; rejects non-beach photos |

## 4. AI: models, data and assumptions (summary)

**Models:**
- **Two levels.** When online, a large vision model (Groq, `qwen/qwen3.8-27b`) classifies the photo. When offline, or if the online model is busy, our own model answers on the phone: MobileNetV2 transfer learning, TensorFlow.js, about 10 MB.
- If the offline model sees danger, the visitor **confirms** before a guard is alerted, to avoid false alarms.

**Data:**
- We reviewed every photo by hand. About two thirds of the animal and oil photos in our first web-collected set were wrong, so we removed them.
- We added free-licensed Wikimedia Commons photos, with every author and licence credited.
- We added "look-alikes" such as rocks and seaweed, which **cut false oil alarms on rocky beaches from 25% to 11%**.
- We added 150 photos of UAE and Gulf beaches.

**What we tried and dropped:** extra litter (TACO) and ghost-net photos made accuracy worse, so we left them out and measured why.

**Assumptions:**
- Visitors photograph the problem close up.
- At least one guard is on duty with the app open.
- The free online AI handles about 3 photos per minute in total, enough for testing. Above that, the phone model answers.

Full details are in `docs/MODEL_CARD.md` in the repository.

## 5. Progress since the start
- Built the full app (visitor, guard, municipality) and put it online with live sync between phones.
- Trained and evaluated our own AI model:
  - First version: 53%, because of wrong labels in the data.
  - After cleaning the data: **87%**.
- Added the online AI with a secure relay, so a drink or headphones are no longer reported as "trapped animal".
- Ran our own end-to-end tests on PC + Android:
  - A danger report reached the guard, was solved in about 3.5 minutes, and the reporter received +50 points.
  - The litter flow awarded +5 points.
- Fixed problems found in testing:
  - App updates not reaching phones
  - Offline reports not being sent
  - The offline model raising false alarms

## 6. Plan to Milestone 3 (15 December)

**Dates:**

| Date | What |
|---|---|
| 11–12 Dec | Final checks; change test codes; register bins; prepare tester kit and consent |
| 13–14 Dec | **Beach test in Al Dhafra** with real people |
| 14–15 Dec | Collect written feedback, edit the recording, submit Milestone 3 |

**Who will test:** at least 2 real people, aiming for 3–4:
- Beachgoers
- A beach guard, lifeguard or beach staff member
- If possible, someone from the municipality or an environmental group

**What we'll collect:**
- A short screen and phone recording of the core flow
- Written feedback from each tester: who they are and how they relate to the problem
- Real beach photos, used to retrain the model

## 7. Risks and how we handle them

| Risk | What we do |
|---|---|
| Weak internet on the beach | Offline AI + reports queued on the phone and sent automatically |
| Online AI free limit (≈3 photos/min) | Automatic fallback to the phone model; paid tier is a fraction of a cent per photo if needed |
| Wrong AI decision | Below 60% confidence the visitor chooses; offline danger needs confirmation; guards can close a false report |
| Guard app closed | Screen stays awake while on duty; escalation after 5 min; push notifications to a closed app are the next step |

## 8. Help we would appreciate
- Contact with **beach guards / lifeguards or the municipality in Al Dhafra** for testing (optional partnership)
- **Partner businesses** in Al Dhafra willing to offer small discounts as rewards
