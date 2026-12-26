// ===== The 15-minute check: call each client, save the result, email what changed =====

function checkAll() {
  if (runCheck_()) PropertiesService.getScriptProperties().setProperty('LAST_RUN', String(Date.now()));
}

// Checks every active client, or only the one with this client_id (Check now on the page). false = another check is still busy.
function runCheck_(onlyId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return false;
  try {
    const now = new Date();
    const all = readClients_().filter(c => c.active), clients = onlyId ? all.filter(c => c.client_id === onlyId) : all;
    if (onlyId) clients.forEach(c => { c.state.full_day = ''; }); // by hand: rows and sharing too, so a fix shows at once
    const replies = callClients_(clients, now);
    const checked = clients.filter(c => replies[c.client_id]);
    if (checked.length < clients.length) console.warn('Out of time: ' + (clients.length - checked.length) + ' client(s) wait for the next run.');

    const daily = readToday_(day_(now)), events = [];
    checked.forEach(c => applyReply_(c, replies[c.client_id], daily, events, now));
    saveDaily_(daily);
    saveClients_(checked);
    addEvents_(events);
    // The status is saved first. "alerted" is written only after the email went out, so a failed email is tried again next run.
    const changed = checked.filter(needsEmail_);
    if (changed.length) {
      sendMail_(alertSubject_(changed), alertBody_(changed, all));
      changed.forEach(c => { c.alerted = isAlert_(c.status) ? c.status : ''; });
      saveClients_(changed);
    }
    return true;
  } finally {
    lock.releaseLock();
  }
}

// ---------- Calls ----------

// { client_id: { ok, data } or { ok: false, reason } }. Clients not reached before RUN_LIMIT_MS are left out.
function callClients_(clients, now) {
  const started = Date.now(), out = {};
  const inTime = () => Date.now() - started < RUN_LIMIT_MS;
  // Failing clients last: one that hangs slows down only the other failing ones. Then the longest not checked first.
  const list = clients.slice().sort((a, b) => (a.fail_count > 0) - (b.fail_count > 0) || String(a.last_check).localeCompare(String(b.last_check)));
  const ready = list.filter(c => {
    if (/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(c.exec_url)) return true;
    out[c.client_id] = { ok: false, reason: 'exec_url is not an /exec link' }; // the key is sent only to Google
    return false;
  });
  for (let i = 0; i < ready.length && inTime(); i += GROUP_SIZE) {
    const group = ready.slice(i, i + GROUP_SIZE), requests = group.map(c => request_(c, now));
    try {
      UrlFetchApp.fetchAll(requests).forEach((r, k) => { out[group[k].client_id] = readReply_(r); });
    } catch (e) { // one timeout fails the whole group: ask them one by one
      group.forEach((c, k) => {
        if (!inTime()) return;
        try {
          const { url, ...options } = requests[k];
          out[c.client_id] = readReply_(UrlFetchApp.fetch(url, options));
        } catch (err) {
          out[c.client_id] = { ok: false, reason: 'No answer (timeout or connection error)' };
        }
      });
    }
  }
  return out;
}

function request_(c, now) {
  // Once a day, and never while the client is failing. The day is noted before the call, so a slow full check is not repeated.
  const full = c.fail_count === 0 && c.state.full_day !== day_(now) && Number(Utilities.formatDate(now, tz_(), 'H')) >= FULL_CHECK_HOUR;
  if (full) c.state.full_day = day_(now);
  return { url: c.exec_url, method: 'post', contentType: 'application/json', payload: JSON.stringify({ key: c.monitor_key, full: full }),
    muteHttpExceptions: true, timeoutSeconds: full ? FULL_TIMEOUT_S : TIMEOUT_S };
}

// Only the status reply counts as working: Google's own error pages can also arrive with code 200.
function readReply_(res) {
  const code = res.getResponseCode(), text = res.getContentText();
  if (code !== 200) return { ok: false, reason: 'HTTP ' + code + (code === 404 ? ': the /exec link does not exist' : '') };
  let data;
  try { data = JSON.parse(text); } catch (e) {
    return { ok: false, reason: /doPost/.test(text) ? 'The app has no status reply yet (old version)' : 'Google answered with a page, not the status reply' };
  }
  if (!data || data.ok !== true) return { ok: false, reason: 'Key refused: MONITOR_KEY is missing or different in the app' };
  return { ok: true, data: data };
}

// ---------- One client: counts, status ----------

// Changes c (status, state) and the client's row of today, and adds events
function applyReply_(c, reply, daily, events, now) {
  const row = daily[c.client_id] || (daily[c.client_id] = newDaily_(day_(now), c.client_id));
  const event = (type, detail) => events.push([stamp_(now), c.client_id, type, detail]);
  row.checks++;
  c.last_check = stamp_(now);
  if (reply.ok) {
    addCounts_(row, c.state, reply.data);
    c.last_ok = c.last_check;
    c.fail_count = 0;
    newErrors_(c.state, reply.data).forEach(e => event('App error', 'In ' + e.action + ' (' + e.type + ')'));
    remember_(c.state, reply.data, now);
  } else {
    row.checks_failed++;
    c.fail_count++;
  }
  const next = judge_(c, reply, row, now);
  if (next.status !== c.status) {
    event(next.status, next.reason);
    c.status = next.status;
    c.status_since = c.last_check;
  }
  c.reason = next.reason;
}

// The client sends running totals; the row gets the difference since the last check. The first check is only a starting point.
function addCounts_(row, state, d) {
  const u = d.usage, t = d.totals || {}, first = !state.totals;
  if (!first && u) {
    const same = state.usage && state.usage.since === u.since ? state.usage : {}; // other "since": the client's count restarted
    ['requests', 'ms_total', 'slow'].forEach(k => { row[k] += Math.max(0, num_(u[k]) - num_(same[k])); });
    if (num_(u.ms_max) > num_(same.ms_max)) row.ms_max = Math.max(row.ms_max, num_(u.ms_max)); // a new record, so it happened now
  }
  if (!first) ['errors', 'prints_ok', 'prints_failed', 'print_ms', 'quota_errors'].forEach(k => { row[k] += Math.max(0, num_(t[k]) - num_(state.totals[k])); });
  if (d.users) row.users_signed_in = Math.max(row.users_signed_in, num_(d.users.signed_in_today));
}

function newErrors_(state, d) {
  if (!state.totals) return [];
  return (d.last_errors || []).filter(e => String(e.at) > String(state.error_at || '')).reverse();
}

function remember_(state, d, now) {
  if (state.totals && d.totals && num_(d.totals.quota_errors) > num_(state.totals.quota_errors)) state.quota_at = now.getTime();
  if (d.last_errors && d.last_errors[0]) state.error_at = d.last_errors[0].at;
  else state.error_at = state.error_at || '';
  Object.assign(state, { usage: d.usage || null, totals: d.totals || state.totals || {}, users: d.users || null, version: d.version, schema: d.schema || null, paused: d.paused === true, db_ok: d.db_ok === true });
  if ('rows' in d) Object.assign(state, { rows: d.rows, health: d.health, storage_used: d.storage_used });
}

// The first rule that fits, with its reason (plan section 6.3)
function judge_(c, reply, row, now) {
  const s = c.state, is = (status, reason) => ({ status: status, reason: reason });
  if (!reply.ok) {
    if (c.fail_count >= DOWN_AFTER) return is('Down', reply.reason);
    if (isAlert_(c.status)) return is(c.status, c.reason); // one failed check does not end or change an alert
    return is('Warning', '1 failed check: ' + reply.reason);
  }
  if (!s.db_ok) return is('Error', 'The app answers but cannot read its spreadsheet');
  if (s.quota_at && now.getTime() - s.quota_at < DAY_MS) return is('Error', "Google's daily document limit was reached: printing stops for up to 24 hours");
  if (s.paused) return is('Paused', 'Paused in Settings > Developer');
  const why = [];
  if (s.error_at && now.getTime() - new Date(s.error_at).getTime() < DAY_MS) why.push('unexpected error in the last 24 hours');
  if (row.prints_failed) why.push(row.prints_failed + ' failed print(s) today');
  if (row.requests >= SLOW_MIN_REQUESTS && row.ms_total / row.requests > SLOW_AVERAGE_MS) why.push('slow: ' + (row.ms_total / row.requests / 1000).toFixed(1) + ' s average today');
  ((s.rows && s.rows.sheets) || []).filter(r => r.capacity > 0 && r.used / r.capacity > ROWS_FULL)
    .forEach(r => why.push('sheet ' + r.name + ' is ' + Math.floor(r.used / r.capacity * 100) + '% full'));
  (s.health || []).filter(h => !h.ok).forEach(h => why.push('health check failed: ' + h.label));
  if (s.schema && num_(s.schema.sheets) < num_(s.schema.code)) why.push('needs Settings > Developer > Run updates');
  return why.length ? is('Warning', why.join('; ')) : is('Healthy', '');
}

// ---------- Email ----------

function isAlert_(status) { return status === 'Down' || status === 'Error'; }

function needsEmail_(c) { return isAlert_(c.status) ? c.alerted !== c.status : !!c.alerted; }

function alertSubject_(changed) {
  const bad = changed.filter(c => isAlert_(c.status));
  if (!bad.length) return '[Monitor] Recovered: ' + changed.map(c => c.name).join(', ');
  return '[Monitor] ' + (bad.length === 1 ? bad[0].status + ': ' + bad[0].name : bad.length + ' clients need attention');
}

function alertBody_(changed, clients) {
  const lines = changed.map(c => (isAlert_(c.status) ? c.status.toUpperCase() + ': ' + c.name + ' (' + c.account + ')\n  ' + c.reason
    : 'RECOVERED: ' + c.name + ' (' + c.account + '), now ' + c.status + (c.reason ? '\n  ' + c.reason : '')) + '\n  Last good check: ' + (c.last_ok || 'never') + '\n  ' + c.exec_url);
  [...new Set(changed.filter(c => c.status === 'Down').map(c => c.account))].forEach(a => {
    const all = clients.filter(c => c.account === a);
    if (all.length > 1 && all.every(c => c.status === 'Down')) lines.unshift('All ' + all.length + ' clients of ' + a + ' are down: the account itself, or Google, is the likely cause.');
  });
  return lines.join('\n\n') + '\n\n' + SpreadsheetApp.getActive().getUrl();
}

// Every morning, also when all is well: if this email does not come, the monitor has stopped.
function sendDailySummary() {
  const clients = readClients_().filter(c => c.active), yesterday = day_(new Date(Date.now() - DAY_MS));
  const rows = readToday_(yesterday);
  const healthy = clients.filter(c => c.status === 'Healthy').length;
  const last = Number(PropertiesService.getScriptProperties().getProperty('LAST_RUN')) || 0;
  const lines = [healthy + ' of ' + clients.length + ' clients healthy. Last check: ' + (last ? stamp_(new Date(last)) : 'never') + '.'];
  if (Date.now() - last > STOPPED_AFTER_MS) lines.push('THE 15-MINUTE CHECK IS NOT RUNNING. Open Apps Script > Executions to see why.');
  clients.filter(c => c.status !== 'Healthy').forEach(c => lines.push('- ' + c.name + ': ' + (c.status || 'Not checked') + (c.reason ? ' (' + c.reason + ')' : '')));
  lines.push('', 'Yesterday (' + yesterday + '), request counts are approximate:');
  clients.forEach(c => {
    const r = rows[c.client_id] || newDaily_(yesterday, c.client_id);
    lines.push('- ' + c.name + ': ' + r.requests + ' requests, ' + r.prints_ok + ' prints, ' + r.errors + ' errors, ' + r.checks_failed + ' of ' + r.checks + ' checks failed');
  });
  lines.push('');
  [...new Set(clients.map(c => c.account))].forEach(a => {
    const of = clients.filter(c => c.account === a), prints = of.reduce((n, c) => n + ((rows[c.client_id] || {}).prints_ok || 0), 0);
    const storage = Math.max(0, ...of.map(c => num_(c.state.storage_used))); // the same owner account: every client reports the same number
    lines.push(a + ': ' + prints + ' prints' + (DOC_LIMITS[a] ? ' of ' + DOC_LIMITS[a] + ' documents a day' : '') + (storage ? ', Drive ' + (storage / 1e9).toFixed(1) + ' GB used' : ''));
  });
  sendMail_('[Monitor] Daily: ' + healthy + ' of ' + clients.length + ' healthy', lines.join('\n') + '\n\n' + SpreadsheetApp.getActive().getUrl());
}

function sendMail_(subject, body) {
  MailApp.sendEmail(ALERT_EMAIL || Session.getEffectiveUser().getEmail(), subject, body);
}
