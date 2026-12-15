# LifeTraker AI & Database Connection Guide

This document describes the complete Firestore database architecture for **LifeTraker (`gymplaner-e45e0`)** so any external personal AI assistant, script, or automation can accurately read, interpret, and update Workouts, Nutrition, Budget, Split Expenses, Study Logs, Schedules, and User Settings without corrupting data.

---

## 1. Connection & Authentication Details

- **Firebase Project ID:** `gymplaner-e45e0`
- **Firestore Database:** `(default)`
- **Web / REST API Endpoint Base:**
  `https://firestore.googleapis.com/v1/projects/gymplaner-e45e0/databases/(default)/documents`
- **Auth Endpoint (Email/Password -> ID Token + Refresh Token):**
  `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=<FIREBASE_WEB_API_KEY>`

### Choosing an Auth Method for Your Personal AI
1. **Recommended for Automated Agents / Scripts (Server-Side): Firebase Admin SDK (`serviceAccountKey.json`)**
   - In **Firebase Console → Project Settings → Service Accounts**, generate a private key JSON file.
   - Store it outside version control (`GOOGLE_APPLICATION_CREDENTIALS` env var). **Never commit service account keys to Git.**
   - Read/write scoped to your single user document `users/<YOUR_UID>`.
2. **User-Scoped REST Access (Zero Admin Privileges Needed):**
   - Sign in with your app email/password to obtain a `refreshToken` and `localId` (`uid`).
   - Exchange `refreshToken` via `POST https://securetoken.googleapis.com/v1/token?key=<API_KEY>` (`grant_type=refresh_token`) to get a 1-hour `id_token`.
   - Pass `Authorization: Bearer <id_token>` on Firestore REST requests.

---

## 2. CRITICAL Safety Rules for AI Agents

1. **NEVER overwrite `users/{uid}` unmasked!**
   - `users/{uid}` stores **all modules** (`workouts`, `meta`, `food`, `budget`, `study`, etc.) inside one document.
   - When using **Firestore REST**, ALWAYS use `PATCH` with `updateMask.fieldPaths=<field1>&updateMask.fieldPaths=<field2>`.
   - When using **Firebase Admin SDK**, ALWAYS use `.update({ ... })` or `.set({ ... }, { merge: true })`. Never call `.set(partialObject)` without `{ merge: true }`.
2. **Date & Key Conventions (Always Local Calendar Time):**
   - `dateKey`: `YYYY-MM-DD` (e.g. `2026-12-15`)
   - `monthKey`: `YYYY-MM` (e.g. `2026-12`)
   - `dow` (day of week integer): `0 = Sunday`, `1 = Monday`, `2 = Tuesday`, `3 = Wednesday`, `4 = Thursday`, `5 = Friday`, `6 = Saturday`
3. **Never write `undefined` fields.** Use `null`, numbers, strings, booleans, arrays, or maps only.

---

## 3. Complete Firestore Schema (`users/{uid}`)

### A. Workout Tracking & Live Timer

#### 1. `schedule`
Determines which workout split runs on each day:
```json
{
  "fullTime": { "0": 0, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6 },
  "thisWeek": { "2026-12-15": 7 }
}
```
**Resolution formula for date `D` (`dow = D.getDay()`, `dk = YYYY-MM-DD`):**
```text
activeSplitId = schedule.thisWeek[dk] ?? schedule.fullTime[String(dow)] ?? dow
```

#### 2. `workoutPlans`
Map keyed by split ID (`"0"`–`"7"` built-in, plus custom timestamp IDs like `"1734000123456"`):
```json
{
  "1": {
    "id": 1,
    "label": "Chest & Triceps",
    "muscles": [
      {
        "name": "Chest",
        "exercises": ["Barbell Bench Press", "Incline Dumbbell Press", "Cable Chest Fly"]
      }
    ]
  },
  "0": { "id": 0, "label": "Rest Day", "muscles": [] },
  "7": { "id": 7, "label": "Full Body", "muscles": [ ... ] }
}
```

#### 3. `names` (Global Exercise Rename Overrides)
Map from `"<splitId>_<muscleName>_<exerciseIndex>"` -> `"Custom Exercise Name"`:
```json
{
  "1_Chest_0": "Flat Dumbbell Press"
}
```

#### 4. `workouts` (Logged Sets, Reps, Weights, Done State)
Map from `YYYY-MM-DD` -> Exercise Key `ek` -> Entry:
- Standard split exercise key: `"<muscleName>_<index>"` (e.g. `"Chest_0"`)
- Extra routines keys: `"Abs_<index>"`, `"Progressive_<index>"`, `"FullBodyMuscle_<muscleName>_<index>"`
```json
{
  "2026-12-15": {
    "Chest_0": {
      "s": 4,
      "r": 10,
      "w": 60,
      "done": true,
      "customName": "Optional Today-Only Rename"
    }
  }
}
```
- **Volume formula:** `s * r * w` (for `done !== false` exercise entries, ignoring reserved non-exercise keys).
- **Display name resolution:** `workouts[dk][ek].customName ?? names["<splitId>_<muscleName>_<idx>"] ?? workoutPlans[splitId].muscles[m].exercises[idx]`.

#### 5. `meta` (Session Status, Timer, Body Weight, Mood/Energy)
Map from `YYYY-MM-DD` -> Session Metadata:
```json
{
  "2026-12-15": {
    "status": "Completed",
    "start": "06:15",
    "end": "07:40",
    "bw": "72.5",
    "mood": 85,
    "energy": 90,
    "notes": "Hit new bench PR",
    "timerRunning": false,
    "timerStartedAt": null,
    "timerElapsedSeconds": 5100,
    "autoCheckedIn": true,
    "autoFinishedOnExit": false,
    "arrivedAt": 1765759500000,
    "absEnabled": true,
    "progressiveEnabled": false,
    "fullBodyEnabled": false
  }
}
```
- `status`: `"Completed" | "Partial" | "Skipped"`
- `mood` & `energy`: `0–100` integer scale (`0–20` Stage 1, `21–40` Stage 2, `41–60` Stage 3, `61–80` Stage 4, `81–100` Stage 5).
- Live timer running math: `elapsedSeconds = timerRunning && timerStartedAt ? Math.floor((Date.now() - timerStartedAt) / 1000) : (timerElapsedSeconds || 0)`.

---

### B. Nutrition & Habits (`food` & `dietPlan`)

#### 1. `dietPlan`
Map from weekday `"0"`..`"6"` -> Array of meals:
```json
{
  "1": [
    {
      "meal": "Morning",
      "items": [
        { "id": "m1", "name": "3 Eggs (Boiled/Omelette)", "p": 18 }
      ]
    }
  ]
}
```
(`p` = grams of protein for full portion).

#### 2. `food`
Map from `YYYY-MM-DD` -> Daily intake:
```json
{
  "2026-12-15": {
    "water": 4,
    "sleep": 8,
    "junk": 0,
    "items": {
      "m1": 3,
      "l2": 2
    },
    "custom": {
      "m1": "4 Boiled Eggs"
    }
  }
}
```
- **Protein multiplier rule:** `items[id]` can be `true` (equals `3`) or integer `0..3` -> protein earned = `Math.round(item.p * (val / 3))`.

---

### C. Finance & Liabilities (`budget` & `budgetSettings`)

#### 1. `budgetSettings`
```json
{
  "income": 22400,
  "currency": "₹",
  "categories": [
    { "id": "food", "label": "Food", "emoji": "🍕", "color": "#FF6B6B" }
  ]
}
```

#### 2. `budget`
Map from `YYYY-MM` -> Monthly ledger:
```json
{
  "2026-12": {
    "entries": [
      {
        "id": "1765760000000",
        "category": "food",
        "amount": 180,
        "note": "Chicken & rice",
        "date": "2026-12-15",
        "time": "13:15",
        "timestamp": 1765760000000
      }
    ],
    "extraIncome": [
      { "label": "Freelance", "amount": 5000, "isLoan": false }
    ],
    "debts": [
      { "id": "d1", "type": "loan", "provider": "Friend", "amount": 2000, "paid": 500, "dueDate": "2026-12-30", "status": "unpaid", "note": "" }
    ],
    "lends": [
      { "id": "l1", "person": "Ravi", "amount": 1000, "collected": 0, "status": "unpaid", "note": "" }
    ],
    "rolloverClaimed": false
  }
}
```

---

### D. Study & Career Prep (`study` & `studySettings`)

#### 1. `studySettings`
```json
{
  "dailyTarget": 4,
  "subjects": [
    { "id": "dsa", "label": "DSA", "emoji": "🧠", "color": "#A78BFA" }
  ]
}
```

#### 2. `study`
Map from `YYYY-MM-DD` -> Logged sessions:
```json
{
  "2026-12-15": {
    "sessions": [
      {
        "id": "1765764000000",
        "subjectId": "dsa",
        "hours": 1.5,
        "learned": "Sliding window & two pointers",
        "time": "19:30",
        "timestamp": 1765764000000
      }
    ]
  }
}
```

---

### E. Profile, Theme & Customization Fields on `users/{uid}`
- `profileInfo`: `{ name, resume, customLifeNotes, targetRoles, preferredLocations, workTypes, experienceLevel, dailyProteinTarget, dailyWaterTarget, dailySleepTarget }`
- `activeTheme`: `"pixel-blue" | "cyber-lime" | "emerald-fit" | "ocean-breeze" | "amethyst-dream" | "sunset-gold" | "neon-crimson" | "stealth-mono"`
- `moodEnergyConfig`: `{ mood: Stage[5], energy: Stage[5] }`
- `statusResponses`: Custom feedback messages per status (`Completed` / `Partial` / `Skipped`)
- `splitCategories`, `splitGroupsJoinedV2`, `splitGroupActiveV2`
- `reminders` (`Array<{ enabled, time: "HH:mm", message }>`) & `timezone` (used by Cloud Function `dispatchScheduledReminders` in `functions/index.js`)
- Subcollection `users/{uid}/subscriptions/{subId}`: FCM/Web Push tokens

---

### F. Shared Expense Groups Collection (`splitGroups/{groupId}`)
```json
{
  "name": "Flatmates",
  "password": "group-passcode",
  "members": ["Ashok", "Rahul"],
  "expenses": [
    {
      "id": "e1",
      "title": "Groceries",
      "amount": 1200,
      "category": "groceries",
      "paidBy": "Ashok",
      "splitWith": ["Ashok", "Rahul"],
      "date": "2026-12-15",
      "note": "Weekly veggies"
    }
  ],
  "createdAt": 1765000000000
}
```

---

## 4. Python Helper Snippet for External AI Tools

```python
# pip install firebase-admin
import datetime
import firebase_admin
from firebase_admin import credentials, firestore

cred = credentials.Certificate("serviceAccountKey.json")  # Keep outside Git!
firebase_admin.initialize_app(cred)
db = firestore.client()

UID = "<YOUR_FIREBASE_UID>"
user_ref = db.collection("users").document(UID)

# 1. Read complete user snapshot safely
snap = user_ref.get().to_dict() or {}
today = datetime.date.today()
today_key = today.strftime("%Y-%m-%d")
dow = (today.weekday() + 1) % 7  # Convert Python Mon=0..Sun=6 to JS Sun=0..Sat=6

schedule = snap.get("schedule", {})
split_id = schedule.get("thisWeek", {}).get(today_key)
if split_id is None:
    split_id = schedule.get("fullTime", {}).get(str(dow), dow)

plans = snap.get("workoutPlans", {})
today_plan = plans.get(str(split_id)) if isinstance(plans, dict) else None
print("Today's Plan:", today_plan)

# 2. Safe partial write (NEVER overwrites diet, budget, study, etc.)
user_ref.set({
    "meta": {
        today_key: {
            "notes": "Logged via personal AI assistant"
        }
    }
}, merge=True)
```

---

## 5. Copy-Paste System Prompt for Any Personal AI Assistant

```text
You are connected to my LifeTraker Firestore database on Firebase project `gymplaner-e45e0`, document `users/<MY_UID>` (plus shared groups in `splitGroups/{groupId}`).

Rules you MUST follow whenever reading or writing my database:
1. Date keys use local calendar format `YYYY-MM-DD`, budget months use `YYYY-MM`, and weekdays use `0=Sunday .. 6=Saturday`.
2. To find my active workout plan for a date, check `schedule.thisWeek[YYYY-MM-DD] ?? schedule.fullTime[String(dow)] ?? dow`, then look up that split ID inside `workoutPlans`.
3. Logged exercises sit inside `workouts[YYYY-MM-DD]` keyed by `<MuscleName>_<index>`, `Abs_<index>`, `Progressive_<index>`, or `FullBodyMuscle_<MuscleName>_<index>` with `{ s: sets, r: repsOrSeconds, w: weightKgOrLevel, done: true|false|null, customName?: string }`. Volume = s * r * w.
4. Daily workout status, start/end timestamps (`HH:MM`), timer state (`timerRunning`, `timerStartedAt`, `timerElapsedSeconds`), bodyweight (`bw`), mood (`0-100`), energy (`0-100`), and notes live in `meta[YYYY-MM-DD]`.
5. Diet intake lives in `food[YYYY-MM-DD]` (`water`, `sleep`, `junk`, `items[id]` scored `0..3` where `3` or `true` = 100% protein from `dietPlan[String(dow)]`).
6. Monthly expenses live in `budget[YYYY-MM]` (`entries`, `extraIncome`, `debts`, `lends`) using currency `budgetSettings.currency` and base income `budgetSettings.income`.
7. Study logs live in `study[YYYY-MM-DD].sessions` (`subjectId`, `hours`, `learned`, `time`), mapped to subjects and `dailyTarget` in `studySettings`.
8. CRITICAL WRITE RULE: Always merge (`set(..., merge: true)` / `update()` / REST `PATCH` with `updateMask.fieldPaths`) so untouched fields in `users/<MY_UID>` are NEVER deleted or overwritten.
```
