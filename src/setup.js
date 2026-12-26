// ===== Run from the Apps Script editor =====

// Run once, and again after a change of CHECK_MINUTES or SUMMARY_HOUR. Makes the sheets (existing ones are kept) and the two timers.
function setup() {
  ownerOnly_();
  const ss = SpreadsheetApp.getActive();
  const make = (name, heads, text) => {
    if (ss.getSheetByName(name)) return;
    const sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, heads.length).setValues([heads]).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    text.forEach(h => sh.getRange(2, heads.indexOf(h) + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@'));
    if (heads.indexOf('active') >= 0) sh.getRange(2, heads.indexOf('active') + 1, sh.getMaxRows() - 1, 1).insertCheckboxes();
  };
  const clientHeads = CLIENT_INPUT.concat(CLIENT_STATE);
  make(SHEETS.CLIENTS, clientHeads, clientHeads.filter(h => h !== 'active' && h !== 'fail_count'));
  make(SHEETS.DAILY, DAILY_HEADERS, ['date', 'client_id']);
  make(SHEETS.EVENTS, EVENT_HEADERS, EVENT_HEADERS);

  ScriptApp.getProjectTriggers().filter(t => ['checkAll', 'sendDailySummary'].indexOf(t.getHandlerFunction()) >= 0).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkAll').timeBased().everyMinutes(CHECK_MINUTES).create();
  ScriptApp.newTrigger('sendDailySummary').timeBased().everyDays(1).atHour(SUMMARY_HOUR).create();
  console.log('Ready: check every ' + CHECK_MINUTES + ' minutes, daily email after ' + SUMMARY_HOUR + ':00. Fill in the CLIENTS sheet (run newKey for each monitor_key).');
}

// A new random key for one client: the same text goes in CLIENTS > monitor_key and in the client's Script Property MONITOR_KEY
function newKey() {
  ownerOnly_();
  console.log((Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
}
