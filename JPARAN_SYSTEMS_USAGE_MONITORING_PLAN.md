# JPARAN SYSTEMS: Central Usage Monitoring

**Status:** Version 2, revised 2026-12-26 after checking `CRM SYSTEM V1`, `PO-MONITORING` and Google's current documentation. Approved 2026-12-26. Phase 0 done on the DEV copy (results in section 9). Phase 1 written in `CRM SYSTEM V1` (R53, R54). Phase 2 written in this folder (`src/`, check with `node test.js`), runs in the Google project "JPARAN Monitor"; the DEV copy is connected and Healthy (2026-12-26). Phase 3 (the page) deployed and working. Phase 4 started: TestClient, JPRINT and ETRON already run R54; each still needs its key and its row in CLIENTS.
**Platform:** Google Apps Script + Google Sheets
**User:** the JPARAN SYSTEMS administrator only

---

## 1. Goal

One private page that answers, for every client web app:

1. Is it working right now?
2. How much is it used, how fast is it, and how many PDFs and errors?
3. Is a Google limit or a full sheet about to stop it?

It **emails the administrator when an app goes down**, so nobody has to be watching the page. If the monitor itself fails, the client apps keep working.

**Not included:** client-facing pages, viewing client data, editing or deploying client apps from the monitor, live per-request monitoring.

---

## 2. What changed from version 1, and why

| Version 1 | Version 2 | Why |
|---|---|---|
| Each client pushes a heartbeat to a central receiver every 15 minutes | **The monitor calls each client's `/exec` link** every 15 minutes | See 2.1. This is the main change |
| HMAC signatures, timestamps, nonces, replay detection, retries, idempotency keys | One random read-only key per client | These protected a public receiver that accepts writes. There is no longer a receiver |
| A missing heartbeat means "Offline / Unknown" | A failed check means the web app did not answer | The check uses the same link the users open |
| Alerts are only listed on the dashboard | Email on Down and Recovered, plus a short daily summary | A page nobody has open cannot warn anyone |
| 9 sheets, retention jobs | 3 sheets, no retention job | One daily row per client is about 5,500 rows a year for 15 clients |
| 8 dashboard sections | 1 page plus a client detail panel | Enough for the questions in section 1 |
| "Quota usage" per Workspace account, undefined | Two account figures: prints today against 1,500, and Drive storage | These are the limits this CRM is likely to reach, and both can be measured |
| Not covered | Sheet rows left, sharing check, pending schema update | The CRM already computes these. Each one can stop or expose a client |

### 2.1 Why the monitor calls the clients

- **Pushing needs new Google permissions in every client copy.** The CRM uses neither `UrlFetchApp` nor triggers today. Adding them requires the owner to authorize each copy again by hand. Google states that a web app running as its owner may not be able to ask for that authorization, so a client's app could fail until it is done.
- **Pushing needs a trigger in every client copy.** All of them would run as the same owner and share that account's daily trigger time (6 hours on Workspace).
- **A heartbeat does not prove the web app works.** A trigger can keep running while the deployment is broken or archived.
- **It works across Google accounts.** The monitor needs only a link and a key.

The version 1 rule "Refresh must not contact every client" still holds. A timer does the checks; Refresh only reads saved results.

---

## 3. What the current code means for the design

| Finding | Consequence |
|---|---|
| Every signed-in action passes through `apiCall()` in `src/Code.js` | Requests and durations are counted in one place. No need to edit each module |
| `apiCall()` uses `run_()` twice per action (session check, then the function) | Do not count requests in `run_()`: they would be doubled |
| `run_()` catches unexpected errors and returns a normal response | Google's own Executions page will not mark these as failed. The CRM must count them itself |
| `AppError` is used for normal messages such as "Wrong email or password" | Do not count `AppError` as a system error |
| `quotaError_()` turns Google's document limit into an `AppError` | Count it inside `renderPdf_()`, or the most important limit stays invisible |
| Every PDF of every document type goes through `renderPdf_()` | One place to count prints, failures and duration |
| PDF file names contain the customer name and are written to the log | Never send log lines or raw error messages to the monitor |
| Clients under the same owner account share its limits (`clients.json` currently has 3 deployed copies and 2 logins) | The 30 simultaneous executions and the daily limits are per account, so the page groups clients by account. Checks must run a few at a time |
| `getHealth_()` and `getSheetRows_()` already exist in `src/Settings.js` | Reuse them for the daily check |
| `PO-MONITORING` has the same `apiCall()` / `run_()` design | The same small module can be added there later |

---

## 4. Architecture

```text
        ADMINISTRATOR
        |           ^
   opens page     email: Down / Recovered / daily summary
        v           |
  +--------------------------------+
  |  MONITOR (own Google account)  |
  |  Dashboard page  <- Sheet      |
  |  15-minute timer -> Sheet      |
  +--------------------------------+
        |  HTTPS POST + key, 5 clients at a time
        v
  /exec Client A    /exec Client B    /exec Client C ...
        |                 |                 |
     counters kept inside each client's own script
```

**Where the monitor runs.** Owner's choice (2026-12-26): `jonathan@jparan.com` (Google Workspace). This is also the production account that owns the client copies. **Known limit:** if that account is suspended or reaches its email or trigger limit, the monitor stops with it and no Down email is sent. The missing daily summary is then the only sign. The checks also use the same 30 simultaneous executions as the clients. Because the monitor needs only links and keys, it can move to another account later without changing any client.

**Access.** Deployed with `executeAs: USER_DEPLOYING` and `access: MYSELF`. Google then allows only the deploying account to open the page, so no login screen is needed. The administrator must be signed in to that account. The monitor's sheet holds the client keys and must not be shared.

---

## 5. Client side: one small file, `src/Monitor.js`

### 5.1 The status endpoint

Add `doPost(e)`. The CRM has none today. The monitor sends:

```json
{ "key": "<this client's key>", "full": false }
```

The key travels in the POST body, never in the URL. Apps Script does not document any way to read request headers. If `MONITOR_KEY` is not set or does not match, the endpoint returns `{ "ok": false }` and does nothing else.

A normal reply:

```json
{
  "ok": true,
  "app": "crm",
  "version": "R52",
  "schema": { "sheets": 3, "code": 3 },
  "paused": false,
  "db_ok": true,
  "users": { "active": 3, "limit": 3, "signed_in_today": 2 },
  "usage": { "since": "x7k2", "requests": 412, "ms_total": 618000, "ms_max": 9100, "slow": 3 },
  "totals": { "prints_ok": 97, "prints_failed": 1, "print_ms": 1067000, "quota_errors": 0, "errors": 2 },
  "last_errors": [{ "at": "2026-12-26T01:14:00.000Z", "action": "saveDoc", "type": "TypeError" }]
}
```

- `db_ok` comes from one read of the Users sheet. That read also gives the user figures.
- `full: true` is sent once a day. It adds `rows` (sheet rows used and available), `health` (label and pass/fail only) and `storage_used` (bytes in the owner account's Drive). A part that could not be read is `null`. `usage` is also `null` until the first counted request.
- **Never sent:** customer names, document numbers, amounts, user emails, file names, raw error messages, stack traces. `getHealth_()` returns emails in its `detail` field, so that field must be removed.

### 5.2 Counting

| What | Where it is counted | Where it is kept |
|---|---|---|
| Requests, duration, slow requests | around the function call in `apiCall()` | `CacheService` (fast, 6-hour life, renewed on each write) |
| Unexpected errors | the `console.error(e)` branch of `run_()` | Script Properties |
| Prints: successful, failed, quota reached, duration | `renderPdf_()` | Script Properties |

- The monitor saves the last values and stores the **difference**. A new `since` value means the cache was cleared, so counting restarts from zero.
- Request counts are **approximate**. Two requests finishing together can count as one, and a cleared cache loses up to 15 minutes. Locking would make them exact, but would slow down saves for users. The page labels them "approx."
- `last_errors` keeps the 10 newest entries, well under the 9 KB limit per property.
- Every counting call is wrapped in `try/catch`. A counting failure must never affect a save or a print.

### 5.3 Other client changes

- `Config.js`: add `APP_VERSION`, using the existing release numbers (R52, R53...), raised at each release.
- `setupNewClient()`: add `MONITOR_KEY` to the properties it clears. A copied spreadsheet would otherwise keep the original's key.
- `test-server.js`: tests for the wrong key, a missing key, no personal data in the reply, a failing counter not breaking a request, and no double counting.
- `docs/PRODUCTION.md`: add "register in the monitor" to the new client checklist.

**No new Google permissions are expected**, because the CRM already uses Sheets and Drive. Phase 0 confirms this on the DEV copy before any client is touched.

---

## 6. Monitor side

### 6.1 The 15-minute check

1. Take a lock, so two runs cannot overlap.
2. Read the active clients.
3. Call them with `UrlFetchApp.fetchAll`, **5 at a time**, with a 20-second timeout (60 seconds for the daily full check, which took up to 16 seconds in Phase 0). Calling all of them at once would use up many of the 30 simultaneous executions their users share.
4. Accept only a valid JSON reply with `ok: true`. Google error pages can arrive as ordinary web pages, so the HTTP code alone is not enough.
5. Save the latest state and add the differences to today's row, in one batch write.
6. Compare each status with the previous one, record the changes and send email.

A group in which one call times out is asked again one by one, because Google fails the whole group. Otherwise the next run is the retry. No new call starts after 4 minutes.

### 6.2 Data: 3 sheets

**CLIENTS**: one row per app.

`client_id` | `name` | `account` (e.g. PROD-1) | `exec_url` | `script_id` | `monitor_key` | `active` | `notes` | `status` | `reason` | `status_since` | `last_check` | `last_ok` | `fail_count` | `alerted` (the status last emailed) | `state_json` (last reply)

**DAILY**: one row per client per day.

`date` | `client_id` | `checks` | `checks_failed` | `requests` | `ms_total` | `ms_max` | `slow` | `errors` | `prints_ok` | `prints_failed` | `print_ms` | `quota_errors` | `users_signed_in`

**EVENTS**: one row per status change or new error.

`at` | `client_id` | `type` | `detail`

Thresholds are constants in `Config.js`. An `ACCOUNTS` sheet is not needed until accounts have different limits.

### 6.3 Status rules

The first matching rule applies. The page always shows the reason next to the status.

| Status | Rule |
|---|---|
| Not checked | Registered, no check has run yet |
| Down | 2 checks in a row failed (no answer, wrong reply or key refused) |
| Error | The app answers but `db_ok` is false, or Google's document limit was reached in the last 24 hours |
| Paused | The client is paused in Settings > Developer |
| Warning | 1 failed check; a new unexpected error in the last 24 hours; a failed print today; average request above 5 s today; a sheet more than 90% full; a file shared with someone; schema update pending |
| Healthy | None of the above |

If the timer has not finished a run for 45 minutes, the page shows a banner: **"Monitor is not running. Statuses below are old."**

### 6.4 Email

- **Down** and **Error**: one email when it starts and one when it ends, never repeated in between.
- Several clients changing in the same run go into **one** email. If every client of an account fails together, the email says the account is the likely cause.
- **Daily summary at about 7 AM**: number healthy, any warnings, prints and storage. If this email does not arrive, the monitor itself has stopped.

### 6.5 The page

- **Top:** last check time, Refresh button, monitor-not-running banner.
- **Cards:** Healthy, Warning, Down / Error, Requests today, Errors today, Prints today.
- **Accounts:** clients, prints today out of 1,500, Drive storage used.
- **Clients table:** name, account, status and reason, last check, requests, average time, errors, prints, users (2 of 3), version. Search and sort. Problems are listed first.
- **Client detail:** 30-day chart of requests, errors and prints; uptime %; sheet rows left; recent errors; **Check now**; link to the project's Executions page in Google.

Refresh reads the sheets only. If it fails, the old data stays on screen, marked as old. **Check now** contacts one client.

---

## 7. What can and cannot be measured

| Metric | Quality |
|---|---|
| App answers, database opens | Measured every 15 minutes. Shorter outages can be missed |
| Requests, average time | Approximate (section 5.2). Server time only, not the user's internet |
| Prints, unexpected errors | Measured by the CRM |
| Prints against the daily document limit | Estimate. It is not confirmed that each print counts toward the limit (`testDocQuota` was made to find out). Google resets 24 hours after the first use, not at midnight |
| Drive storage | Reported by Google for the owner account |
| Executions stopped at 6 minutes | **Not counted.** The script is stopped before it can record anything. See Later |
| Simultaneous executions | **Not available.** Do not show a number |
| Overall "Workspace quota used" | **Does not exist.** Do not show a percentage |

### Google limits used in this plan

Checked 2026-12-26 at https://developers.google.com/apps-script/guides/services/quotas. Google can change them without notice.

| Limit | Gmail | Workspace |
|---|---|---|
| Documents created per day | 250 | 1,500 |
| URL Fetch calls per day | 20,000 | 100,000 |
| Trigger run time per day | 90 min | 6 hours |
| Simultaneous executions per user | 30 | 30 |
| Run time per execution | 6 min | 6 min |
| Properties reads/writes per day | 50,000 | 500,000 |
| Email recipients per day | 100 | 1,500 |

**Expected timer use:** 96 runs a day at an estimated 20 seconds each is about 32 minutes for 15 clients. The Workspace limit is 6 hours. The real figure is measured in Phase 2.

---

## 8. Security

- The key only allows reading the counters in 5.1. If one leaks, no client data is exposed. Replace it in the client's Script Properties and in the CLIENTS sheet.
- Use a different random key of at least 32 characters for each client. Never put keys in GitHub, URLs or logs.
- The page inserts all client-supplied values as text, never as HTML.
- Monitor code goes in its own private repository. The sheet with links and keys stays out of it.
- Backup: a weekly copy of the monitor sheet in the same account. Losing it loses history only; clients are not affected.

### Fix in the CRM first (separate from monitoring): done in code as R53, still open in deployed copies until they are updated

Setup and test functions in `src/setup.js` have names without a final underscore, for example `testDocQuota`, `setupFirstAdminPassword` and `setupNewClient`. Google keeps only names ending in `_` private from the web page. Since the CRM page opens for anyone with the link, a visitor **without a login** could call these from the browser console. `testDocQuota` is the serious one: a few runs could use up the day's document limit and stop printing for **every** client on the account.

`testDocQuota` is removed. The other setup functions now run only for the script owner.

---

## 9. Build steps

| Phase | Work | Done when |
|---|---|---|
| **0. Prove it** | On the DEV copy: add a minimal `doPost`, deploy, and call it from another Google account | JSON comes back, no new authorization is requested, and reply time and counting time are measured |
| **1. CRM side** | `Monitor.js`, the hooks in 5.2, the changes in 5.3 | Tests pass. Actions and prints in DEV change the counters. Added time per request is under 150 ms |
| **2. Checks and email** | Monitor project, 3 sheets, timer, status rules, email | Archiving the DEV deployment produces one Down email within about 30 minutes, and restoring it produces one Recovered email |
| **3. Page** | Section 6.5 | All clients and reasons are visible on one page, and Refresh takes under 3 seconds |
| **4. Rollout** | One pilot client for a week, then the rest with `tools/deploy-clients.js` | Every active client is Healthy or has a known reason |

Alerts come before the page because they are useful on their own.

### Phase 0 results (2026-12-26, DEV copy, called without any Google login)

| Question | Result |
|---|---|
| Does `doPost` return JSON through the `/exec` link? | Yes, HTTP 200 |
| Is a new authorization needed? | No. The sheet, Drive storage and health checks all ran with the existing permissions |
| Wrong key | Refused, `{ "ok": false }`, 1.5 s |
| Does the normal login page still load? | Yes |
| Link to a deployment that does not exist | HTTP 404 with an HTML page, so it counts as a failed check |
| Counting one request (cache read + write) | About 70 ms on one call, 130 ms on another. The target was raised from 100 to 150 ms |
| One Script Properties read + write | About 60 to 240 ms. Fine for prints and errors, too slow for every request |
| Reading the Users sheet | 0.5 to 1.4 s |
| Sheet rows + health check | 5 to 8 s, so once a day only |
| 5 calls at the same time | All succeeded, 9 to 16 s each with every test included |

Not tested: a call from Apps Script itself (`UrlFetchApp`), and a client copy on the Workspace account. Both are checked in Phases 2 and 4. The probe was removed afterwards and the DEV code was confirmed identical to before.

### Files

| Project | New | Changed |
|---|---|---|
| CRM SYSTEM V1 | `src/Monitor.js` | `src/Code.js` (`apiCall`, `run_`), `src/DocTemplates.js` (`renderPdf_`), `src/Config.js`, `src/setup.js`, `test-server.js`, `docs/PRODUCTION.md`, `docs/APP_STATUS.md` |
| USAGE MONITORING | `src/appsscript.json`, `Config.js`, `Db.js`, `Check.js` (timer, status, email), `setup.js`; `Code.js` (page data), `Index.html`, `Scripts.html`, `Styles.html`; `test.js` (local only) | none |

### Tests

1. Correct key, wrong key, no key set.
2. The reply contains no email, customer name, document number or file name.
3. A counter failure does not stop a save or a print.
4. One action counts as one request. A normal validation message is not an error.
5. Reaching the document limit is reported as a quota error.
6. Timeout, HTML error page, invalid JSON: each is a failed check.
7. One failure gives Warning, two give Down, then Recovered, with exactly one email each.
8. A cleared cache never produces a negative or double count.
9. All clients of one account fail: one email.
10. The timer is stopped: the banner appears after 45 minutes.
11. A client added from a copied spreadsheet does not keep the old key.
12. The page with 50 clients and one year of daily rows stays under 3 seconds.

---

## 10. Later, only if needed

- **Google's own execution records** (`processes.list` in the Apps Script API). These could show runs stopped at 6 minutes. It needs a separate Google Cloud project and permissions per account, and the documentation does not say whether anonymous web app runs are included.
- **PO-MONITORING:** add the same `Monitor.js`. It has no paused state, user limit or template printing, so those fields are left out.
- **A faster check** (every 5 minutes), if 15 to 30 minutes to detect an outage is too slow.
- **Another database:** not needed at this size.

---

## 11. Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| 1 | Monitor calls the clients, instead of clients pushing | **Approved** |
| 2 | Google account that hosts the monitor | **Decided: `jonathan@jparan.com`** (see section 4 for the known limit) |
| 3 | Email address that receives alerts | One you read on your phone |
| 4 | Check interval | 15 minutes |
| 5 | Fix the public setup functions first | Yes, before the monitoring work |
| 6 | Tell clients that technical usage counts are collected | Yes, one line in the contract |

**No client copy is changed before the Phase 4 pilot.**
