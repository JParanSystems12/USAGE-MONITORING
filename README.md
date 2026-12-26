# JPARAN Monitor

Google Apps Script app bound to its own Google Sheet. Every 15 minutes it calls the `/exec` link of each client web app, saves its status and usage, and emails when an app goes down or recovers.

- **How to add a client, fix a problem, update: `GUIDE.md`**
- Plan, rules and decisions: `JPARAN_SYSTEMS_USAGE_MONITORING_PLAN.md`
- Client side: `src/Monitor.js` in the CRM project
- Test: `node test.js`
- Send to Google: `clasp --user prod push`

The dashboard: Deploy > New deployment > Web app, execute as Me, access Only myself. After a code change: Deploy > Manage deployments > Edit > New version.

First time: run `setup` in the Apps Script editor, then add one row per client in the CLIENTS sheet. Run `newKey` for each `monitor_key` and put the same key in the client's Script Property `MONITOR_KEY`. Keys never go in this repository.
