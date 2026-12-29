# Room Reserve — Product Idea & Specification

> A web platform that lets students book the school's private meeting room for
> online meetings, and tracks the physical room key between the **Bocal**
> (staff office) and the student who has it.

Status: **Phase 1 (MVP) built** · Last updated: 2026-12-11

---

## 1. The problem

The school has one private room students can use for online meetings
(interviews, calls with companies, exams, team meetings). Today there is no
reliable way to know:

- when the room is free,
- who is allowed to use it and for how long,
- who has the key right now, and when it will come back.

This leads to conflicts (two students want the room at the same time), lost
time at the Bocal, and keys that are not returned on time.

## 2. The solution in one sentence

Staff open time windows → students reserve a slot inside those windows (with a
time limit) → the Bocal hands over the key and the platform shows publicly
**"key is with `user_name` until HH:MM"** → the student returns the key → the
room becomes available for the next student.

## Decisions made (2026-12-11)

- **Sign-in: 42 Intra OAuth only**, and only users whose *primary* campus is
  **1337 Benguerir** (matched by name, or exactly with `FT_CAMPUS_ID`).
- **Terminal**: everything a student or the Bocal does can also be done by
  typing commands (`book`, `status`, `key lock`, `key unlock`…), in a terminal
  page and a pop-up terminal on every page.
- **Key wording**: the Bocal **locks** the key to a student when handing it over
  (the room is locked for others) and **unlocks** it when it comes back.
- **Runs in Docker** (PostgreSQL in dev; the full stack in production).
- **Open source**: security is a first-class requirement (see SECURITY.md).
- **Built early from Phase 2** (asked for "smarter, stronger, better management"):
  automatic no-shows, strikes, automatic suspension, a Users page for the Bocal
  and admins, and an append-only activity log of every management action.
  A suspension also releases the student's reserved bookings in that period.
  Staff can manage students; only admins can manage staff or change roles; there
  is always at least one admin.

## 3. Users and roles

| Role | Who | What they can do |
|------|-----|------------------|
| **Student** | Any enrolled student | See availability, book a slot, cancel own booking, see who has the key, see own history |
| **Staff (Bocal)** | Bocal members | Everything a student can + define opening hours, block dates, hand over / receive the key, cancel any booking, mark no-shows, manage strikes |
| **Admin** | 1–2 trusted staff | Everything staff can + manage rooms, change global rules, assign staff role |
| **Public screen** | A TV/tablet near the room or Bocal (no login) | Read-only "now / next" status board |

## 4. Core flow (happy path)

```
 STAFF                    STUDENT                    BOCAL (staff)              PLATFORM
   │                         │                           │                          │
   │ 1. Opens availability   │                           │                          │
   │   (e.g. Mon–Fri 9h–18h) │                           │                          │
   │────────────────────────────────────────────────────────────────────────────────▶│
   │                         │ 2. Picks date + free slot │                          │
   │                         │   (e.g. 14:00 → 14:45)    │                          │
   │                         │──────────────────────────────────────────────────────▶│ booking = CONFIRMED
   │                         │ 3. Goes to Bocal at 14:00 │                          │
   │                         │──────────────────────────▶│ 4. Verifies identity,    │
   │                         │                           │   clicks "Give key"      │
   │                         │                           │─────────────────────────▶│ booking = ACTIVE
   │                         │                           │                          │ key = WITH user_name
   │                         │ 5. Uses the room          │                          │ (shown to everyone)
   │                         │ 6. Returns key at 14:45   │                          │
   │                         │──────────────────────────▶│ 7. Clicks "Key returned" │
   │                         │                           │─────────────────────────▶│ booking = COMPLETED
   │                         │                           │                          │ key = AT BOCAL
```

## 5. Detailed features

### 5.1 Availability (set by staff)

- **Weekly recurring schedule** per room: e.g. Monday 09:00–12:00 and 14:00–18:00.
- **Exceptions** on specific dates:
  - *Closed* (holiday, maintenance, exam day) — with a reason shown to students.
  - *Extra opening* (e.g. a Saturday event).
- **Important rule:** availability must be inside Bocal opening hours, because a
  student must be able to pick up **and return** the key. A booking can never end
  after the Bocal closes.
- If staff close a time that already has bookings, those bookings are cancelled
  and the students are notified.

### 5.2 Booking rules (configurable by admin)

| Setting | Suggested default | Why |
|---------|-------------------|-----|
| Slot granularity | 15 min | Clean calendar, easy to read |
| Minimum duration | 15 min | |
| **Maximum duration** | 60 min | The "limit time" — fair sharing |
| Max total minutes per student per day | 60 min | Stops one student taking the whole day |
| Max active (future) bookings per student | 2 | Stops hoarding slots |
| Booking horizon | 7 days ahead | Fair for everyone, plans stay realistic |
| Minimum notice | 0 min (can book "now" if free) | Useful for urgent calls |
| Buffer between bookings | 5 min | Time to return / hand over the key |
| Pickup grace period | 10 min | After this, booking becomes a **no-show** and the slot is freed. For a slot booked after it started, it runs from the booking time, and at least this much of the slot must be left |
| Cancel deadline | Any time before start | Cancelling early frees the slot for others. After the start, only staff can cancel |

### 5.3 Booking lifecycle (state machine)

```
               student/staff cancels
   CONFIRMED ───────────────────────────▶ CANCELLED
       │
       │ key not picked up within grace period
       ├────────────────────────────────▶ NO_SHOW   (+1 strike)
       │
       │ Bocal clicks "Give key"
       ▼
     ACTIVE ──── Bocal clicks "Key returned" (on time) ───▶ COMPLETED
       │
       │ end time passed, key not returned
       ▼
    OVERDUE ──── Bocal clicks "Key returned" (late) ──────▶ COMPLETED (+1 strike)
```

- **Early return:** if a student returns the key early, the booking is completed
  and the remaining time becomes free again for others.
- **Extend:** a student with an ACTIVE booking can extend it if the next slot is
  free and the max-duration / daily limits still allow it.

### 5.4 Key tracking (the unique part of this project)

- Each room has a **key** with a status: `AT_BOCAL`, `WITH_STUDENT`, `LOST`.
- When the key is with a student, **everyone** sees:
  > 🔑 Key is with **jdoe** since 14:02 — due back at 14:45
- If overdue, the status turns red:
  > 🔑 Key is with **jdoe** — ⚠️ 12 min overdue
- Only staff can change the key status (a student cannot mark the key as
  returned by themselves — the Bocal must physically receive it).
- When handing over, the staff screen shows the student's **photo + login** so
  the Bocal can verify identity quickly.
- Every key movement is written to an **audit log** (who gave it, to whom, when,
  who received it back, when). This log can never be edited or deleted.
- Staff can only "Give key" for a booking that starts within the next few
  minutes (e.g. 5 min early) or is in progress — not hours ahead.
- The key cannot be given to a second student while it is still out.

### 5.5 Fairness and penalties (strikes)

- A **strike** is added for: no-show, late key return (beyond a tolerance, e.g. 5 min).
- **Decision (Dec 2026):** a no-show or a late key return also **suspends booking
  right away for 30 days** by default. Admins set each length separately on the
  Rules page (0 = strike only, max 365).
- Strikes expire after 30 days.
- At **3 active strikes** → booking suspended for 30 days (configurable). When both
  rules apply, the longer suspension wins.
- A suspended student cannot book (web or terminal); their reserved bookings,
  including one that started but whose key was not picked up, are released.
- Staff can remove a strike manually (e.g. valid excuse).
- Students see their own strikes and the reason for each one.

### 5.6 Notifications

| When | To whom |
|------|---------|
| Booking confirmed / cancelled | Student |
| 15 min before start: "Go get the key at the Bocal" | Student |
| 5 min before end: "Please return the key" | Student |
| Key overdue | Student + Staff |
| Staff cancelled your booking (closure) | Student |

Channel for MVP: **in-app + email**. Later: Slack / Discord, depending on what
the school uses.

### 5.7 Pages

**Student**
- `/` — Today's status: is the room free now? who has the key? next bookings.
- `/book` — Calendar (day / week view) with free slots inside staff availability.
- `/my-bookings` — Upcoming + past bookings, cancel button, strikes.

**Staff (Bocal)**
- `/staff` — **Bocal desk view**: list of today's bookings with big
  "Give key" / "Key returned" buttons, current key holder, overdue alerts.
- `/staff/availability` — Weekly schedule editor + exceptions.
- `/staff/bookings` — Search / filter all bookings, cancel, mark no-show.
- `/staff/users` — Strikes, suspensions.
- `/staff/logs` — Key audit log, exportable to CSV.

**Admin**
- `/admin/rooms`, `/admin/settings`, `/admin/roles`.

**Public**
- `/board` — Full-screen status board for a TV: room status, key holder, now/next.

### 5.8 Statistics (nice for the school administration)

- Room usage rate per day / week.
- Peak hours.
- No-show rate and late return rate.
- Most active students (visible to staff only).

## 6. Edge cases to handle

1. **Two students click the same slot at the same moment** → the database must
   guarantee only one booking wins (no double booking, ever).
2. Student does not show up → slot freed after the grace period, strike added.
3. Student is late returning the key → OVERDUE, notifications, strike.
4. Student returns early → remaining time released.
5. Staff closes a day that already has bookings → bookings cancelled + students notified.
6. Rules change (e.g. max duration 60 → 45) → applies only to **new** bookings.
7. Key lost → staff marks `LOST`, all future bookings for the room are paused
   until the key is found or replaced.
8. Previous student is still in the room (OVERDUE) when the next booking starts →
   the next student sees a clear warning; staff sees an alert.
9. Suspended student tries to book → clear message with suspension end date.
10. Time zones / daylight saving time → all times stored in UTC, displayed in the
    school's local time zone.
11. Bocal forgets to click "Key returned" → staff can correct the return time
    afterwards (with the correction recorded in the audit log).

## 7. Authentication

- **42 Intra OAuth** only — gives the `user_name` (login), photo and campus; no
  passwords to store.
- Only active users whose **primary campus is 1337 Benguerir** can sign in.
- Roles: 42 staff accounts and `STAFF_LOGINS` become Staff, `ADMIN_LOGINS`
  become Admin; admins can change roles with the `role` terminal command.

## 8. Privacy and security

- Public pages show only the **login** (user_name), never full name, email, or phone.
- Audit logs are visible to staff only.
- All actions check the user's role **on the server** (never trust the UI only).
- HTTPS only, secure session cookies, rate limiting on booking endpoints.
- Data retention: booking history older than one school year can be anonymised.

## 9. Data model (first draft)

```
User            id, login (unique), display_name, email, avatar_url, role,
                suspended_until, created_at
Room            id, name, location, is_active
RoomKey         id, room_id, label, status (AT_BOCAL | WITH_STUDENT | LOST),
                holder_user_id?, held_since?
AvailabilityRule       id, room_id, weekday, start_time, end_time,
                       valid_from?, valid_until?
AvailabilityException  id, room_id, date, start_time?, end_time?,
                       type (CLOSED | OPEN), reason
Booking         id, room_id, user_id, start_at, end_at,
                status (CONFIRMED | ACTIVE | OVERDUE | COMPLETED | CANCELLED | NO_SHOW),
                created_at, cancelled_at?, cancelled_by?, cancel_reason?
KeyEvent        id, key_id, booking_id?, action (GIVEN | RETURNED | LOST | FOUND | CORRECTED),
                student_id?, staff_id, at, note   -- append-only audit log
Strike          id, user_id, booking_id?, reason (NO_SHOW | LATE_RETURN | MANUAL),
                created_at, expires_at, removed_by?, removed_at?
Setting         key, value (JSON), updated_by, updated_at
Notification    id, user_id, type, payload, read_at?, created_at
```

## 10. Recommended tech stack

| Layer | Choice | Why |
|-------|--------|-----|
| Framework | **Next.js (App Router) + TypeScript** | One codebase for frontend + backend, easy to deploy |
| UI | Tailwind CSS + shadcn/ui | Fast, clean, accessible components |
| Database | **PostgreSQL** | Exclusion constraints make double booking impossible at the DB level |
| ORM | Prisma | Typed queries, migrations |
| Auth | Auth.js (NextAuth) with 42 OAuth provider (or credentials) | Ready-made 42 provider |
| Validation | Zod | Same schemas on client and server |
| Background jobs | Cron route / worker (every minute) | No-show and overdue transitions, reminders |
| Email | Nodemailer (SMTP) or Resend | Notifications |
| Tests | Vitest (unit) + Playwright (end-to-end) | |
| Dev / deploy | Docker Compose | Same setup on every machine and on the school server |

## 11. Roadmap

**Phase 1 — MVP (what we show the school first)**
- Login (42 OAuth or email), roles.
- Staff weekly availability + closures.
- Student booking with limits (max duration, daily limit, horizon).
- Bocal desk: give key / receive key.
- Public "who has the key" status on the home page.
- Audit log.

**Phase 2**
- No-show + overdue automation, strikes and suspensions.
- Email notifications and reminders.
- Extend / early return.
- Public `/board` TV screen.

**Phase 3**
- Multiple rooms.
- Statistics dashboard + CSV export.
- Slack / Discord notifications.
- QR code handover (staff scans a QR code on the student's phone instead of searching the booking).
- Multi-language UI.

## 12. Open questions (to decide with the school)

1. ~~Is the school part of the 42 network?~~ **Yes — 1337 Benguerir, 42 Intra login.**
2. How many rooms / keys today? Will more rooms be added later?
3. Exact limits: max duration, daily limit, how far ahead students can book?
4. What are the Bocal opening hours?
5. Should some bookings need staff **approval** (e.g. longer than 1 hour), or is everything automatic?
6. Which notification channel do students actually read (email, Slack, Discord)?
7. Where will it be hosted (school server, cloud)? Who maintains it after we deliver it?
8. UI language(s): English, French, Arabic?
9. Penalty policy: does the school agree with strikes and suspensions?
