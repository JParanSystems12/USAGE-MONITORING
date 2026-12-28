// ===== Settings of the central monitor (JPARAN_SYSTEMS_USAGE_MONITORING_PLAN.md) =====

const SHEETS = { CLIENTS: 'CLIENTS', DAILY: 'DAILY', EVENTS: 'EVENTS' };

// CLIENTS: you fill in the first group, the monitor writes the second group
const CLIENT_INPUT = ['client_id', 'name', 'account', 'exec_url', 'script_id', 'monitor_key', 'active', 'notes'];
const CLIENT_STATE = ['status', 'reason', 'status_since', 'last_check', 'last_ok', 'fail_count', 'alerted', 'state_json'];
const DAILY_HEADERS = ['date', 'client_id', 'checks', 'checks_failed', 'requests', 'ms_total', 'ms_max', 'slow', 'errors',
  'prints_ok', 'prints_failed', 'print_ms', 'quota_errors', 'users_signed_in'];
const EVENT_HEADERS = ['at', 'client_id', 'type', 'detail'];

const ALERT_EMAIL = ''; // '' = the Google account that runs the monitor
// Emails link to the page, never to the spreadsheet: Gmail shows a Sheets link like an attached file, and that file holds the keys
const DASHBOARD_URL = 'https://script.google.com/macros/s/AKfycbxrYNrK6onCxIUtNFG9ud8ZePzpCkX3o15uzXSa5veiaUDd-SN42Y-2Id9o3lSo7-Kn2Q/exec';
const CHECK_MINUTES = 15;   // 1, 5, 10, 15 or 30; run setup again after a change
const STOPPED_AFTER_MS = 3 * CHECK_MINUTES * 60000; // no run for this long = the monitor itself has stopped
const SUMMARY_HOUR = 7;     // daily email between 7 and 8 AM
const FULL_CHECK_HOUR = 6;  // the slow daily check (sheet rows, sharing, storage) runs at the first check after this hour

const GROUP_SIZE = 5;         // clients called at the same time: they share 30 simultaneous executions with their users
const TIMEOUT_S = 20;
const FULL_TIMEOUT_S = 60;
const RUN_LIMIT_MS = 4 * 60 * 1000; // no new call after this (Google stops a run at 6 minutes); the rest wait for the next run

const DOWN_AFTER = 2;         // failed checks in a row
const DAY_MS = 24 * 60 * 60 * 1000;
const SLOW_AVERAGE_MS = 5000; // average request today
const SLOW_MIN_REQUESTS = 10; // fewer requests than this say nothing about speed
const ROWS_FULL = 0.9;

// New documents a day per owner account (each print makes one). An account not listed shows its prints without a limit.
const DOC_LIMITS = { 'PROD-1': 1500, 'DEV-GMAIL': 250 };
