// Local check of the monitor on in-memory sheets, with a fake clock and fake clients. Run from the project folder:  node test.js
const fs = require('fs'), vm = require('vm'), src = process.argv[2] || 'src';
let clock = Date.parse('2026-12-26T02:00:00Z'); // 10:00 in Manila
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
const manila = d => new Date(d.getTime() + 8 * 3600e3).toISOString();
const sheets = {}, props = {}, mails = [], triggers = [];
let mailFails = false, active = 'me@x.com', locked = false;
function fakeSheet() {
  const data = []; let max = 1000;
  const cell = (r, c) => (data[r - 1] || [])[c - 1] ?? '';
  const sh = {
    data, setFrozenRows() {}, getMaxRows: () => max, insertRowsAfter: (r, n) => { max += n; },
    getLastRow: () => { let n = data.length; while (n && !(data[n - 1] || []).some(v => v !== '' && v !== undefined)) n--; return n; },
    getDataRange: () => sh.getRange(1, 1, Math.max(1, sh.getLastRow()), Math.max(...data.map(r => (r || []).length))),
    getRange: (r, c, nr = 1, nc = 1) => {
      if (r + nr - 1 > max) throw new Error('outside the sheet');
      const g = { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(r + i, c + j))),
        setValues: v => { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('size'); v.forEach((row, i) => row.forEach((x, j) => { (data[r - 1 + i] = data[r - 1 + i] || [])[c - 1 + j] = x; })); return g; },
        setFontWeight: () => g, setBackground: () => g, setFontColor: () => g, setNumberFormat: () => g, insertCheckboxes: () => g };
      return g;
    }
  };
  return sh;
}
const res = (code, text) => ({ getResponseCode: () => code, getContentText: () => text });
let answer = {}, calls = []; // url -> function(body) that returns a response or throws
const fetchOne = r => { const b = JSON.parse(r.payload); calls.push({ url: r.url, body: b, timeout: r.timeoutSeconds }); return answer[r.url](b, r); };
const trigger = fn => { const t = { getHandlerFunction: () => fn }, b = { timeBased: () => b, everyMinutes: () => b, everyDays: () => b, atHour: () => b, create: () => { triggers.push(t); } }; return b; };
const ctx = {
  console: { log() {}, warn() {}, error() {} }, Date: FakeDate,
  SpreadsheetApp: { getActive: () => ({ getUrl: () => 'SHEET-URL', getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = fakeSheet()) }) },
  Session: { getScriptTimeZone: () => 'Asia/Manila', getEffectiveUser: () => ({ getEmail: () => 'me@x.com' }), getActiveUser: () => ({ getEmail: () => active }) },
  Utilities: { getUuid: () => require('crypto').randomUUID(), formatDate: (d, tz, f) => { const s = manila(d); return f === 'H' ? String(Number(s.slice(11, 13))) : f === 'yyyy-MM-dd' ? s.slice(0, 10) : s.slice(0, 16).replace('T', ' '); } },
  LockService: { getScriptLock: () => ({ tryLock: () => !locked, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  MailApp: { sendEmail: (to, subject, body) => { if (mailFails) throw new Error('mail'); if (/SHEET-URL|key-/.test(body) || !/Dashboard: https/.test(body)) throw new Error('FAILED: email links to the page, never to the sheet or a key'); mails.push({ to, subject, body }); } },
  ScriptApp: { getProjectTriggers: () => triggers.slice(), deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: trigger },
  UrlFetchApp: { fetchAll: list => list.map(fetchOne), fetch: (url, o) => fetchOne({ ...o, url }) }
};
vm.createContext(ctx);
for (const f of ['Config.js', 'Db.js', 'Check.js', 'Code.js', 'setup.js']) vm.runInContext(fs.readFileSync(src + '/' + f, 'utf8'), ctx, { filename: f });
const get = e => vm.runInContext(e, ctx);
const check = (label, ok, extra) => { if (!ok) throw new Error('FAILED: ' + label + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); };

for (const f of fs.readdirSync(src).filter(f => f.endsWith('.js'))) { // see getDashboard in Code.js
  const t = fs.readFileSync(src + '/' + f, 'utf8').replace(/\/\/.*$/gm, '');
  check(f + ': no { ...rest }, [...list] or { a, b } shorthand', !/[{[,]\s*\.\.\.\w+\s*[}\]]|\[\s*\.\.\.|\b(const|let|var)\s*\{|[({=:]\s*\{\s*\w+\s*(,\s*\w+\s*)*\}/.test(t));
}
ctx.setup(); ctx.setup();
check('setup: sheets made, two timers even when run twice', Object.keys(sheets).join() === 'CLIENTS,DAILY,EVENTS' && triggers.length === 2);
const heads = get('CLIENT_INPUT.concat(CLIENT_STATE)'), url = n => 'https://script.google.com/macros/s/' + n + '/exec';
const add = (id, account = 'PROD-1', u = url(id)) => { const r = heads.map(() => ''); Object.assign(r, [id, 'Client ' + id, account, u, '', 'key-' + id, true, '']); sheets.CLIENTS.data.push(r); };
const client = id => Object.fromEntries(heads.map((h, i) => [h, sheets.CLIENTS.data.find(r => r[0] === id)[i]]));
const today = (id, d = manila(new Date(clock)).slice(0, 10)) => { const rows = sheets.DAILY.data.slice(1).filter(r => r[0] === d && r[1] === id); check('one daily row for ' + id, rows.length === 1, rows); return Object.fromEntries(get('DAILY_HEADERS').map((h, i) => [h, rows[0][i]])); };
// The reply of src/Monitor.js in CRM SYSTEM V1
const app = {};
const fresh = () => ({ ok: true, app: 'crm', version: 'R54', schema: { sheets: 3, code: 3 }, paused: false, db_ok: true, users: { active: 3, limit: 3, signed_in_today: 2 },
  usage: { since: 'aaa', requests: 100, ms_total: 100000, ms_max: 9000, slow: 1 }, totals: { prints_ok: 10, prints_failed: 0, print_ms: 90000, quota_errors: 0, errors: 0 }, last_errors: [] });
const good = id => (app[id] = app[id] || fresh(), b => (b.key === 'key-' + id ? res(200, JSON.stringify(b.full ? { ...app[id], rows: { sheets: [{ name: 'CUSTOMERS', used: 10, capacity: 1499 }] }, health: [{ label: 'Spreadsheet not shared', ok: true }], storage_used: 5e9 } : app[id])) : res(200, '{"ok":false}')));
const run = () => { clock += 15 * 60e3; calls = []; mails.length = 0; ctx.checkAll(); };

['A', 'B'].forEach(id => { add(id); answer[url(id)] = good(id); });
run();
check('first check: healthy, old totals are only a starting point, no email', client('A').status === 'Healthy' && today('A').requests === 0 && today('A').prints_ok === 0 && !mails.length, client('A'));
check('full check once a day, with more time', calls.every(c => c.body.full && c.timeout === 60));
Object.assign(app.A.usage, { requests: 112, ms_total: 118000, slow: 2 }); app.A.totals.prints_ok = 13;
run();
let t = today('A');
check('counts: only the difference', t.requests === 12 && t.ms_total === 18000 && t.slow === 1 && t.prints_ok === 3 && t.ms_max === 0 && t.checks === 2 && !calls[0].body.full, t);
app.A.usage = { since: 'bbb', requests: 4, ms_total: 4000, ms_max: 1500, slow: 0 };
run();
check('counts: a restarted count is added from zero, never negative', today('A').requests === 16 && today('A').ms_max === 1500);
app.A.usage.requests = 3; run(); app.A.usage = null; run();
check('counts: a lower or empty count changes nothing', today('A').requests === 16);

const broken = { 'timeout': () => { throw new Error('Timeout'); }, 'Google page with code 200': () => res(200, '<html>Sorry</html>'), 'HTTP 404': () => res(404, '<html>'), 'wrong key': () => res(200, '{"ok":false}'), 'array': () => res(200, '[]') };
for (const [name, fn] of Object.entries(broken)) {
  answer[url('A')] = fn;
  run();
  check(name + ': one failure is a warning without email, the other client is still checked', client('A').status === 'Warning' && /1 failed check/.test(client('A').reason) && client('B').status === 'Healthy' && !mails.length, client('A'));
  run();
  check(name + ': two failures = Down and one email', client('A').status === 'Down' && mails.length === 1 && /Down: Client A/.test(mails[0].subject) && mails[0].to === 'me@x.com', mails);
  check(name + ': no key in the email', !/key-A/.test(mails[0].body));
  run();
  check(name + ': no second email', client('A').status === 'Down' && !mails.length);
  answer[url('A')] = good('A');
  run();
  check(name + ': one Recovered email', client('A').status === 'Healthy' && mails.length === 1 && /Recovered: Client A/.test(mails[0].subject));
}
answer[url('A')] = () => res(200, 'Script function not found: doPost'); run();
check('old version is named', /old version/.test(client('A').reason)); answer[url('A')] = good('A'); run();

mailFails = true; answer[url('A')] = broken.timeout; run(); clock += 15 * 60e3; let threw = false; try { ctx.checkAll(); } catch (e) { threw = true; }
check('email failed: the status is saved', threw && client('A').status === 'Down' && client('A').alerted === '');
mailFails = false; run();
check('email failed: sent at the next check', mails.length === 1 && client('A').alerted === 'Down'); answer[url('A')] = good('A'); run();

answer[url('A')] = answer[url('B')] = broken.timeout; run(); run();
check('all clients of an account down: one email that says so', mails.length === 1 && /All 2 clients of PROD-1 are down/.test(mails[0].body), mails);
answer[url('A')] = good('A'); answer[url('B')] = good('B'); run();

app.A.db_ok = false; run();
check('database unreadable = Error + email', client('A').status === 'Error' && mails.length === 1);
answer[url('A')] = broken.timeout; run(); check('one failed check does not end an Error', client('A').status === 'Error' && !mails.length);
answer[url('A')] = good('A'); app.A.db_ok = true; run(); check('Error over: one email', mails.length === 1 && client('A').alerted === '');
app.A.totals.quota_errors = 1; app.A.totals.prints_failed = 1; run();
check('document limit = Error for 24 hours', client('A').status === 'Error' && /document limit/.test(client('A').reason) && today('A').quota_errors === 1);
clock += 25 * 3600e3; run(); check('... then over', client('A').status === 'Healthy', client('A'));
app.A.paused = true; run(); check('paused', client('A').status === 'Paused' && !mails.length); app.A.paused = false; run();

app.A.totals.errors = 1; app.A.last_errors = [{ at: new Date(clock).toISOString(), action: 'saveDoc', type: 'TypeError' }];
run(); const ev = () => sheets.EVENTS.data.filter(r => r[2] === 'App error');
check('app error: warning, one event, no email', client('A').status === 'Warning' && ev().length === 1 && /In saveDoc \(TypeError\)/.test(ev()[0][3]) && !mails.length);
run(); check('app error: not recorded twice', ev().length === 1);
clock += 25 * 3600e3; app.A.schema.sheets = 2; run(); check('schema update pending = warning', /Run updates/.test(client('A').reason)); app.A.schema.sheets = 3;

add('BAD', 'PROD-1', 'https://evil.example.com/exec'); run();
check('the key is sent only to a Google /exec link', !calls.some(c => /evil/.test(c.url)) && /not an \/exec link/.test(client('BAD').reason));
sheets.CLIENTS.data.pop();
sheets.CLIENTS.data[2][heads.indexOf('active')] = false; run();
check('inactive client is not called', !calls.some(c => c.url === url('B'))); sheets.CLIENTS.data[2][heads.indexOf('active')] = true;

const realB = answer[url('B')]; // you insert a row while the check runs
answer[url('B')] = b => { if (!sheets.CLIENTS.data.some(r => r[0] === 'NEW')) sheets.CLIENTS.data.splice(1, 0, Object.assign(heads.map(() => ''), ['NEW', 'New', 'PROD-1', url('NEW'), '', 'key-NEW', true, ''])); return realB(b); };
answer[url('NEW')] = good('NEW'); run();
check('row inserted during a check: results stay with their client', client('NEW').status === '' && client('B').state_json.length > 10 && client('A').name === 'Client A'); answer[url('B')] = realB;

for (let i = 0; i < 47; i++) { add('X' + i, 'PROD-2'); answer[url('X' + i)] = () => { clock += 20e3; throw new Error('Timeout'); }; }
const t0 = clock; run();
check('50 clients, 47 hanging: stops before the 6-minute limit, healthy ones are checked', clock - t0 - 15 * 60e3 < 5.5 * 60e3 && client('A').status !== 'Down' && client('A').last_check > '2026-12-28', (clock - t0) / 60e3);
sheets.CLIENTS.data.length = 4;

clock = Date.parse('2026-12-31T23:10:00Z'); mails.length = 0; ctx.sendDailySummary(); // 07:10 on Jan 1
check('daily email: warns when the check stopped', mails.length === 1 && /NOT RUNNING/.test(mails[0].body));
run(); mails.length = 0; ctx.sendDailySummary();
check('daily email: counts per account', !/NOT RUNNING/.test(mails[0].body) && /PROD-1: 0 prints of 1500 documents a day, Drive 5.0 GB used/.test(mails[0].body), mails[0]);

// ---------- The page ----------
let p = ctx.getDashboard();
check('page: clients with counts of today, one box per account, never a key', p.clients.length === 3 && !p.stopped && p.clients.every(c => 'requests' in c.today) && p.accounts[0].limit === 1500 && !/key-/.test(JSON.stringify(p)), p);
let d = ctx.getClient('A');
check('page: 30 days, days without a check are empty', d.days.length === 30 && d.days[29].date === '2027-01-01' && d.days[29].counts.checks > 0 && d.days[10].counts === null && d.events.length > 0 && d.events.length <= 20 &&
  d.events[0].at >= d.events[1].at && d.rows[0].name === 'CUSTOMERS' && !/key-/.test(JSON.stringify(d)), d);
const lastRun = props.LAST_RUN; calls = []; mails.length = 0; clock += 60e3;
const now = ctx.checkNow('A');
check('check now: only that client, in full, and the timer is not marked as run', calls.length === 1 && calls[0].body.full && props.LAST_RUN === lastRun && now.detail.last_check === client('A').last_check && now.dashboard.clients.length === 3);
locked = true; let busy = ''; try { ctx.checkNow('A'); } catch (e) { busy = e.message; } locked = false;
check('check now: says when another check is busy', /Another check/.test(busy));
let gone = ''; try { ctx.getClient('ZZ'); } catch (e) { gone = e.message; } check('page: removed client', /no longer/.test(gone));
clock += 46 * 60e3; check('page: says when the timer stopped', ctx.getDashboard().stopped === true);
for (active of ['', 'other@x.com']) for (const f of ['doGet', 'getDashboard', 'getClient', 'checkNow', 'setup', 'newKey']) {
  let m = ''; try { ctx[f]('A'); } catch (e) { m = e.message; } check(f + ' refuses anyone but the owner', /Only the owner/.test(m), m);
}
active = 'me@x.com';
if (process.env.PAGE_DATA) fs.writeFileSync(process.env.PAGE_DATA, JSON.stringify({ dashboard: ctx.getDashboard(), detail: ctx.getClient('A') })); // for a look at the page
for (let i = 0; i < 18000; i++) sheets.DAILY.data.splice(1, 0, ['2025-01-01', 'OLD' + (i % 50), ...Array(12).fill(1)]);
sheets.DAILY.insertRowsAfter(1, 20000);
check('page: a year of rows does not change today', ctx.getDashboard().clients.find(c => c.id === 'A').today.checks === p.clients.find(c => c.id === 'A').today.checks + 1);

ctx.sheets = sheets; sheets.CLIENTS.data.push(sheets.CLIENTS.data[1].slice()); let dup = ''; try { ctx.checkAll(); } catch (e) { dup = e.message; }
check('a client_id used twice is refused', /used twice/.test(dup));
console.log('monitor: checks, counts, status, email, daily summary, page OK');
