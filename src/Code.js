// ===== The dashboard page. Reads the saved results only; Check now is the one action that calls a client. =====

function doGet() {
  ownerOnly_();
  return HtmlService.createTemplateFromFile('Index').evaluate().setTitle('JPARAN Monitor')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

// The deployment already lets in only its owner (access MYSELF). This keeps it so if that setting is ever changed.
// Not used in checkAll and sendDailySummary: a timer has no user at the keyboard.
function ownerOnly_() {
  const active = Session.getActiveUser().getEmail();
  if (!active || active !== Session.getEffectiveUser().getEmail()) throw new Error('Only the owner of the monitor can open this.');
}

// Called by the page. Google builds the list of functions a page may call with an older JavaScript reader: after { ...rest },
// [...list] or { a, b } shorthand it lost the functions that follow (seen here and in the CRM). test.js refuses those forms.
function getDashboard() {
  ownerOnly_();
  return dashboard_();
}

function getClient(id) {
  ownerOnly_();
  return detail_(String(id));
}

function checkNow(id) {
  ownerOnly_();
  if (!runCheck_(String(id))) throw new Error('Another check is running. Try again in a minute.');
  return { dashboard: dashboard_(), detail: detail_(String(id)) };
}

function dashboard_() {
  const last = Number(PropertiesService.getScriptProperties().getProperty('LAST_RUN')) || 0, today = day_(new Date());
  const rows = readToday_(today), clients = readClients_().filter(c => c.active);
  const list = clients.map(c => Object.assign(publicClient_(c), { today: counts_(rows[c.client_id]) }));
  return {
    now: Date.now(), last_run: last, stopped: Date.now() - last > STOPPED_AFTER_MS, sheet_url: SpreadsheetApp.getActive().getUrl(), clients: list,
    accounts: unique_(clients.map(c => c.account)).map(a => {
      const of = list.filter(c => c.account === a);
      return { name: a, clients: of.length, prints: of.reduce((n, c) => n + c.today.prints_ok, 0), limit: DOC_LIMITS[a] || 0,
        storage: Math.max(0, ...clients.filter(c => c.account === a).map(c => num_(c.state.storage_used))) };
    })
  };
}

// What the page may see of a client: never its monitor_key
function publicClient_(c) {
  return { id: c.client_id, name: c.name, account: c.account, status: c.status || 'Not checked', reason: c.reason, since: c.status_since,
    last_check: c.last_check, last_ok: c.last_ok, version: c.state.version || '', users: c.state.users || null };
}

function counts_(r) {
  r = r || newDaily_('', '');
  return { checks: r.checks, checks_failed: r.checks_failed, requests: r.requests, avg_ms: r.requests ? Math.round(r.ms_total / r.requests) : 0,
    errors: r.errors, prints_ok: r.prints_ok, prints_failed: r.prints_failed, avg_print_ms: r.prints_ok ? Math.round(r.print_ms / r.prints_ok) : 0 };
}

const HISTORY_DAYS = 30;

function detail_(id) {
  const all = readClients_(), c = all.find(x => x.client_id === id);
  if (!c) throw new Error('This client is no longer in the CLIENTS sheet.');
  // The last rows are enough: one row per client per day
  const byDay = {};
  tail_(SHEETS.DAILY, DAILY_HEADERS, (HISTORY_DAYS + 1) * all.length).filter(r => String(r.client_id) === id).forEach(r => { byDay[r.date] = r; });
  const days = Array.from({ length: HISTORY_DAYS }, (_, i) => day_(new Date(Date.now() - (HISTORY_DAYS - 1 - i) * DAY_MS)));
  // shortcut: looks for events in the last 2,000 rows of EVENTS; read more if a quiet client's old events are ever needed
  const events = tail_(SHEETS.EVENTS, EVENT_HEADERS, 2000).filter(e => String(e.client_id) === id).slice(-20).reverse()
    .map(e => ({ at: String(e.at), type: e.type, detail: e.detail }));
  return Object.assign(publicClient_(c), {
    exec_url: c.exec_url, script_id: String(c.script_id), notes: String(c.notes), schema: c.state.schema || null,
    rows: (c.state.rows && c.state.rows.sheets) || [], health: c.state.health || [], full_day: c.state.full_day || '', events: events,
    days: days.map(d => ({ date: d, counts: byDay[d] ? counts_(byDay[d]) : null }))
  });
}

function tail_(name, heads, n) {
  const sh = sheet_(name), last = sh.getLastRow(), from = Math.max(2, last - n + 1);
  if (last < 2) return [];
  return sh.getRange(from, 1, last - from + 1, heads.length).getValues().map(r => Object.fromEntries(heads.map((h, i) => [h, r[i]])));
}
