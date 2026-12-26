// ===== The monitor's own spreadsheet: CLIENTS, DAILY, EVENTS =====

function tz_() { return Session.getScriptTimeZone(); }
function day_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }
function stamp_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd HH:mm'); }
function num_(v) { return Number(v) || 0; }
function unique_(list) { return Array.from(new Set(list)); }

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Sheet ' + name + ' is missing. Run setup.');
  return sh;
}

function readClients_() {
  const heads = CLIENT_INPUT.concat(CLIENT_STATE);
  const rows = sheet_(SHEETS.CLIENTS).getDataRange().getValues().slice(1)
    .map(r => Object.fromEntries(heads.map((h, i) => [h, r[i]]))).filter(c => String(c.client_id).trim());
  const seen = new Set();
  return rows.map(c => {
    ['client_id', 'name', 'account', 'exec_url', 'monitor_key'].forEach(h => { c[h] = String(c[h]).trim(); });
    if (seen.has(c.client_id)) throw new Error('CLIENTS: client_id ' + c.client_id + ' is used twice.');
    seen.add(c.client_id);
    c.active = c.active === true;
    c.fail_count = num_(c.fail_count);
    try { c.state = JSON.parse(c.state_json || '{}'); } catch (e) { c.state = {}; }
    return c;
  });
}

// Rows are found again by client_id, so a row you added or moved during the check is safe
function saveClients_(list) {
  const sh = sheet_(SHEETS.CLIENTS), last = sh.getLastRow();
  if (last < 2 || !list.length) return;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]).trim());
  const range = sh.getRange(2, CLIENT_INPUT.length + 1, last - 1, CLIENT_STATE.length), values = range.getValues();
  list.forEach(c => {
    const i = ids.indexOf(c.client_id);
    if (i < 0) return;
    c.state_json = JSON.stringify(c.state);
    values[i] = CLIENT_STATE.map(h => c[h]);
  });
  range.setValues(values);
}

function newDaily_(date, id) {
  return DAILY_HEADERS.reduce((o, h) => { o[h] = h === 'date' ? date : h === 'client_id' ? id : 0; return o; }, {});
}

// { client_id: row } of one recent day. _row = its sheet row.
// shortcut: reads the last 1,000 rows only, enough for 2 days of 500 clients.
function readToday_(date) {
  const sh = sheet_(SHEETS.DAILY), last = sh.getLastRow(), from = Math.max(2, last - 999), out = {};
  if (last < 2) return out;
  sh.getRange(from, 1, last - from + 1, DAILY_HEADERS.length).getValues().forEach((r, i) => {
    if (String(r[0]) === date) out[r[1]] = Object.assign(Object.fromEntries(DAILY_HEADERS.map((h, k) => [h, r[k]])), { _row: from + i });
  });
  return out;
}

function saveDaily_(daily) {
  const sh = sheet_(SHEETS.DAILY), values = o => DAILY_HEADERS.map(h => o[h]), rows = Object.values(daily);
  const old = rows.filter(o => o._row).sort((a, b) => a._row - b._row), add = rows.filter(o => !o._row);
  // rows of one day are next to each other: one write per unbroken block
  for (let i = 0; i < old.length;) {
    let j = i + 1;
    while (j < old.length && old[j]._row === old[j - 1]._row + 1) j++;
    sh.getRange(old[i]._row, 1, j - i, DAILY_HEADERS.length).setValues(old.slice(i, j).map(values));
    i = j;
  }
  append_(sh, add.map(values));
}

function addEvents_(events) { append_(sheet_(SHEETS.EVENTS), events); }

function append_(sh, rows) {
  if (!rows.length) return;
  const at = sh.getLastRow() + 1, missing = at + rows.length - 1 - sh.getMaxRows();
  if (missing > 0) sh.insertRowsAfter(sh.getMaxRows(), missing + 500);
  sh.getRange(at, 1, rows.length, rows[0].length).setValues(rows);
}
