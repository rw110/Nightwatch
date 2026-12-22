/**
 * Nightwatch — Newborn Command Center (backend)
 * Google Apps Script, container-bound to a Google Sheet.
 *
 * API model:
 *   GET  <execUrl>?k=KEY                  -> serves the app to that person
 *   GET  <execUrl>?action=ping            -> health check (no token)
 *   GET  <execUrl>?action=export&token=…  -> full data export (json | csv)
 *   POST <execUrl>  body: text/plain JSON -> { token: KEY, rev, ops:[…] }
 *        Applies ops, then returns a fresh snapshot iff the client's rev is stale.
 *        POST with ops:[] is how clients poll; a no-change poll never touches the Sheet.
 *
 * Access: one key per person (p1, p2, care). The caregiver key can log and stop
 * timers and edit its own entries; it cannot change settings, import, or export.
 *
 * Schema v2. All ISO timestamps stored as plain-text strings (columns are
 * formatted '@' in setup() so Sheets never coerces them into Dates).
 */

var SCHEMA_VERSION = 2;
var ROLES = ['p1', 'p2', 'care'];
var SYNC_WINDOW_DAYS = 14; // snapshot horizon; open (endedAt-blank) events are always included

var TABS = {
  events: 'Events',
  growth: 'Growth',
  guide: 'GuideContent',
  settings: 'Settings'
};

var EVENT_COLS = [
  'id', 'schemaVersion', 'type', 'startedAt', 'endedAt', 'quantityMl',
  'side', 'bottleContents', 'diaperKind', 'segmentsJson', 'notes',
  'loggedBy', 'createdAt', 'editedAt', 'deleted', 'clientKey',
  'medName', 'medDose', 'tempC' // v2: always append new columns at the end
];

var GROWTH_COLS = [
  'id', 'date', 'weightKg', 'lengthCm', 'headCm', 'source', 'notes',
  'createdAt', 'editedAt', 'deleted', 'clientKey'
];

var GUIDE_COLS = [
  'key', 'ageStartDays', 'ageEndDays', 'title', 'bodyMarkdown', 'priority', 'sourceSection'
];

var EVENT_PATCH_WHITELIST = [
  'type', 'startedAt', 'endedAt', 'quantityMl', 'side', 'bottleContents',
  'diaperKind', 'segmentsJson', 'notes', 'editedAt', 'deleted',
  'medName', 'medDose', 'tempC'
];

var DEFAULT_SETTINGS = {
  babyName: '',
  dateOfBirth: '',
  dueDate: '',
  volumeUnit: 'ml',   // 'ml' | 'oz'
  weightUnit: 'kg',   // 'kg' | 'lb'
  parent1Name: 'Parent 1',
  parent1Color: '#7fb3ff',
  parent2Name: 'Parent 2',
  parent2Color: '#ffb37f',
  caregiverName: 'Caregiver',
  caregiverColor: '#8fd0b0',
  tempUnit: 'F',      // 'F' | 'C'
  nightStart: '21:00',
  nightEnd: '07:00',
  theme: 'auto'       // 'auto' | 'dark' | 'light'
};

/* ============================== Entry points ============================== */

function doGet(e) {
  e = e || { parameter: {} };
  var action = e.parameter.action || '';
  if (!action) return serveApp_(e.parameter.k);
  if (action === 'ping') {
    return json_({ ok: true, serverTime: isoNow_(), schemaVersion: SCHEMA_VERSION, rev: getRev_() });
  }
  var who = roleFor_(e.parameter.token);
  if (!who) return denied_();
  if (action === 'export') {
    if (who === 'care') return json_({ ok: false, error: 'forbidden' });
    return handleExport_(e);
  }
  return json_({ ok: false, error: 'unknown_action' });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad_json' });
  }
  var who = roleFor_(body.token);
  if (!who) return denied_();

  var ops = body.ops || [];
  var results = [];

  if (ops.length) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return json_({ ok: false, error: 'busy' });
    try {
      for (var i = 0; i < ops.length; i++) {
        var res = applyOp_(ops[i], who);
        results.push(res);
        // A failed write stays on the phone. Stop here so later ops (e.g. an edit
        // to an entry that wasn't created yet) are retried in order, not lost.
        if (res.retry) break;
      }
      bumpRev_();
    } finally {
      lock.releaseLock();
    }
  }

  var rev = getRev_();
  var out = { ok: true, rev: rev, who: who, serverTime: isoNow_(), results: results };
  if (String(body.rev) !== String(rev)) {
    out.snapshot = buildSnapshot_();
  }
  return json_(out);
}

/* ============================== Ops =================================== */

function applyOp_(op, who) {
  try {
    if (who === 'care' && (op.kind === 'setSettings' || op.kind === 'importGuide')) {
      return { opId: op.opId, ok: false, error: 'forbidden' };
    }
    switch (op.kind) {
      case 'createEvent':  return opCreateEvent_(op, who);
      case 'updateEvent':  return opUpdateEvent_(op, who);
      case 'deleteEvent':  return opDeleteEvent_(op, who);
      case 'setSettings':  return opSetSettings_(op);
      case 'importGuide':  return opImportGuide_(op);
      default:
        return { opId: op.opId, ok: false, error: 'unknown_op' };
    }
  } catch (err) {
    return { opId: op.opId, ok: false, retry: true, error: String(err && err.message || err) };
  }
}

function opCreateEvent_(op, who) {
  var ev = op.event || {};
  var sheet = getSheet_(TABS.events);
  // Idempotency: if this clientKey already exists, ack with the existing id.
  var existing = findRowByValue_(sheet, EVENT_COLS.indexOf('clientKey') + 1, ev.clientKey);
  if (existing > 0) {
    var id = sheet.getRange(existing, 1).getValue();
    return { opId: op.opId, ok: true, id: id, deduped: true };
  }
  var row = EVENT_COLS.map(function (c) {
    if (c === 'schemaVersion') return String(SCHEMA_VERSION);
    if (c === 'deleted') return isTrue_(ev.deleted) ? 'TRUE' : 'FALSE';
    if (c === 'loggedBy') return who; // from the key, not from what the phone claims
    var v = ev[c];
    return v === undefined || v === null ? '' : String(v);
  });
  sheet.appendRow(row);
  return { opId: op.opId, ok: true, id: ev.id };
}

function opUpdateEvent_(op, who) {
  var sheet = getSheet_(TABS.events);
  var rowIdx = findRowByValue_(sheet, 1, op.id);
  if (rowIdx < 0) return { opId: op.opId, ok: false, error: 'not_found' };
  var patch = op.patch || {};
  var range = sheet.getRange(rowIdx, 1, 1, EVENT_COLS.length);
  var values = range.getValues()[0];
  var cur = function (col) { return String(values[EVENT_COLS.indexOf(col)]); };

  if (who === 'care' && cur('loggedBy') !== 'care') {
    // Caregiver may stop/adjust a running timer (and undo that shortly after).
    var timer = cur('type') === 'sleep' || cur('type') === 'feed_nurse';
    var fresh = Date.now() - (Date.parse(cur('editedAt')) || 0) < 10 * 60 * 1000;
    if (!timer || isTrue_(patch.deleted) || (cur('endedAt') && !fresh)) {
      return { opId: op.opId, ok: false, error: 'forbidden' };
    }
  }

  // Newest edit wins, by when it was made rather than when it arrived. Stopping
  // a timer that is still running always applies.
  var stopping = !cur('endedAt') && patch.endedAt;
  if (!stopping && (Date.parse(patch.editedAt || '') || Infinity) < (Date.parse(cur('editedAt')) || 0)) {
    return { opId: op.opId, ok: true, id: op.id, stale: true };
  }

  EVENT_PATCH_WHITELIST.forEach(function (col) {
    if (Object.prototype.hasOwnProperty.call(patch, col)) {
      var v = patch[col];
      if (col === 'deleted') v = isTrue_(v) ? 'TRUE' : 'FALSE';
      values[EVENT_COLS.indexOf(col)] = v === null || v === undefined ? '' : String(v);
    }
  });
  if (!Object.prototype.hasOwnProperty.call(patch, 'editedAt')) {
    values[EVENT_COLS.indexOf('editedAt')] = isoNow_();
  }
  range.setValues([values]);
  return { opId: op.opId, ok: true, id: op.id };
}

function opDeleteEvent_(op, who) {
  return opUpdateEvent_({ opId: op.opId, id: op.id, patch: { deleted: 'TRUE', editedAt: op.editedAt || isoNow_() } }, who);
}

function opSetSettings_(op) {
  var entries = op.entries || {};
  var sheet = getSheet_(TABS.settings);
  var data = sheet.getDataRange().getValues(); // [key, value]
  var index = {};
  for (var r = 1; r < data.length; r++) index[String(data[r][0])] = r + 1;
  Object.keys(entries).forEach(function (k) {
    var v = entries[k] === null || entries[k] === undefined ? '' : String(entries[k]);
    if (index[k]) sheet.getRange(index[k], 2).setValue(v);
    else sheet.appendRow([k, v]);
  });
  return { opId: op.opId, ok: true };
}

function opImportGuide_(op) {
  var sheet = getSheet_(TABS.guide);
  var rows = op.rows || [];
  if (op.replaceAll && sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, GUIDE_COLS.length).clearContent();
  }
  if (rows.length) {
    var values = rows.map(function (r) {
      return GUIDE_COLS.map(function (c) {
        var v = r[c];
        return v === undefined || v === null ? '' : String(v);
      });
    });
    sheet.getRange(sheet.getLastRow() + 1, 1, values.length, GUIDE_COLS.length).setValues(values);
  }
  return { opId: op.opId, ok: true, imported: rows.length };
}

/* ============================== Snapshot ================================ */

function buildSnapshot_() {
  var cutoff = Date.now() - SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  var events = readTable_(TABS.events, EVENT_COLS).filter(function (ev) {
    if (!ev.endedAt) return true; // open events always included (timer reconciliation)
    var created = Date.parse(ev.createdAt || ev.startedAt || '') || 0;
    var edited = Date.parse(ev.editedAt || '') || 0;
    var started = Date.parse(ev.startedAt || '') || 0;
    return Math.max(created, edited, started) >= cutoff;
  });
  return {
    windowDays: SYNC_WINDOW_DAYS,
    events: events,
    settings: readSettings_(),
    guide: readTable_(TABS.guide, GUIDE_COLS)
  };
}

function readSettings_() {
  var data = getSheet_(TABS.settings).getDataRange().getValues();
  var out = {};
  for (var r = 1; r < data.length; r++) {
    if (data[r][0] !== '') out[String(data[r][0])] = String(data[r][1]);
  }
  return out;
}

function readTable_(tabName, cols) {
  var sheet = getSheet_(tabName);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, cols.length).getValues();
  return values.map(function (row) {
    var obj = {};
    for (var c = 0; c < cols.length; c++) {
      obj[cols[c]] = row[c] === null || row[c] === undefined ? '' : String(row[c]);
    }
    return obj;
  }).filter(function (obj) { return obj[cols[0]] !== ''; });
}

/* ============================== Export ================================= */

function handleExport_(e) {
  var format = (e.parameter.format || 'json').toLowerCase();
  var events = readTable_(TABS.events, EVENT_COLS);
  var growth = readTable_(TABS.growth, GROWTH_COLS);
  if (format === 'csv') {
    var tab = (e.parameter.tab || 'events').toLowerCase();
    var cols = tab === 'growth' ? GROWTH_COLS : EVENT_COLS;
    var rows = tab === 'growth' ? growth : events;
    var csv = [cols.map(csvCell_).join(',')].concat(
      rows.map(function (r) { return cols.map(function (c) { return csvCell_(r[c]); }).join(','); })
    ).join('\r\n');
    return ContentService.createTextOutput(csv).setMimeType(ContentService.MimeType.CSV)
      .downloadAsFile('nightwatch-' + tab + '.csv');
  }
  return json_({
    ok: true,
    exportedAt: isoNow_(),
    schemaVersion: SCHEMA_VERSION,
    settings: readSettings_(),
    events: events,
    growth: growth,
    guide: readTable_(TABS.guide, GUIDE_COLS)
  });
}

function csvCell_(v) {
  var s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/* ============================ Setup / migrate =========================== */

/**
 * Run once from the script editor after pasting the files.
 * Creates tabs + headers, seeds default settings, creates one private
 * key per person. Get the links from the "Nightwatch" menu in the Sheet.
 */
function setup() {
  ensureTab_(TABS.events, EVENT_COLS);
  ensureTab_(TABS.growth, GROWTH_COLS);
  ensureTab_(TABS.guide, GUIDE_COLS);

  var settings = ensureTab_(TABS.settings, ['key', 'value']);
  var existing = readSettings_();
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    if (!(k in existing)) settings.appendRow([k, DEFAULT_SETTINGS[k]]);
  });

  var props = PropertiesService.getScriptProperties();
  ROLES.forEach(function (r) {
    if (!props.getProperty('KEY_' + r)) props.setProperty('KEY_' + r, newKey_());
  });
  migrate();
  return 'Setup complete. Next: deploy, open the web app URL once, then use Nightwatch > Show personal links.';
}

/**
 * Applies sequential schema migrations. Safe to run any time; keyed on the
 * DATA_VERSION script property. New versions: add a case, bump SCHEMA_VERSION.
 */
function migrate() {
  var props = PropertiesService.getScriptProperties();
  var from = Number(props.getProperty('DATA_VERSION') || '0');
  while (from < SCHEMA_VERSION) {
    var to = from + 1;
    switch (to) {
      case 1:
        // v1 baseline: guarantee all tabs and any later-added header columns exist.
        ensureTab_(TABS.events, EVENT_COLS);
        ensureTab_(TABS.growth, GROWTH_COLS);
        ensureTab_(TABS.guide, GUIDE_COLS);
        ensureTab_(TABS.settings, ['key', 'value']);
        break;
      case 2:
        // v2: med/temperature columns, plus a repair. v1 stored every new entry as
        // deleted. Entries never touched after creation can't have been deleted on
        // purpose, so restore those; leave edited ones alone.
        var sh = ensureTab_(TABS.events, EVENT_COLS);
        var n = sh.getLastRow() - 1;
        if (n > 0) {
          var rng = sh.getRange(2, 1, n, EVENT_COLS.length);
          var vals = rng.getValues();
          var iD = EVENT_COLS.indexOf('deleted'), iC = EVENT_COLS.indexOf('createdAt'), iE = EVENT_COLS.indexOf('editedAt');
          vals.forEach(function (v) {
            if (isTrue_(v[iD]) && String(v[iC]) === String(v[iE])) v[iD] = 'FALSE';
          });
          rng.setValues(vals);
        }
        break;
      default:
        throw new Error('No migration defined for schema v' + to);
    }
    props.setProperty('DATA_VERSION', String(to));
    from = to;
  }
  bumpRev_();
  Logger.log('Schema at v' + from);
  return 'Schema at v' + from;
}

function ensureTab_(name, cols) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  var width = Math.max(cols.length, 1);
  var header = sheet.getRange(1, 1, 1, width).getValues()[0];
  // Append any missing columns to the end without disturbing existing data.
  var have = {};
  header.forEach(function (hName) { if (hName !== '') have[hName] = true; });
  var next = header.filter(function (hName) { return hName !== ''; }).length;
  cols.forEach(function (c) {
    if (!have[c]) sheet.getRange(1, next++ + 1).setValue(c);
  });
  sheet.getRange(1, 1, 1, Math.max(next, 1)).setFontWeight('bold');
  sheet.setFrozenRows(1);
  // Plain-text format everywhere: keeps ISO strings and numerics untouched by Sheets.
  sheet.getRange(1, 1, sheet.getMaxRows(), Math.max(next, 1)).setNumberFormat('@');
  return sheet;
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Nightwatch')
    .addItem('Show personal links', 'showLinks')
    .addItem('Replace caregiver link (turns off the old one)', 'replaceCaregiverLink')
    .addItem('Run setup / repair', 'menuSetup')
    .addToUi();
}

function showLinks() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('EXEC_URL');
  var ui = SpreadsheetApp.getUi();
  if (!props.getProperty('KEY_p1')) return ui.alert('Run setup first (Nightwatch > Run setup / repair).');
  if (!url) return ui.alert('Deploy the web app and open its /exec URL once, then come back here.');
  var s = readSettings_();
  var names = { p1: s.parent1Name, p2: s.parent2Name, care: s.caregiverName };
  var body = ROLES.map(function (r) {
    return '<p style="font:14px sans-serif;margin:12px 0 4px">' + esc_(names[r]) + '</p>' +
      '<textarea readonly onclick="this.select()" style="width:100%;height:58px">' +
      esc_(url + '?k=' + props.getProperty('KEY_' + r)) + '</textarea>';
  }).join('');
  ui.showModalDialog(HtmlService.createHtmlOutput(body).setWidth(460).setHeight(330), 'Personal links');
}

/** Also usable for a lost phone: replaceKey_('p1') from the editor. */
function replaceCaregiverLink() {
  replaceKey_('care');
  showLinks();
}

function replaceKey_(role) {
  PropertiesService.getScriptProperties().setProperty('KEY_' + role, newKey_());
}

function newKey_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
}

function esc_(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function menuSetup() {
  var msg = setup();
  SpreadsheetApp.getUi().alert('Nightwatch\n\n' + msg);
}

/* ============================== Helpers ================================ */

function serveApp_(key) {
  var url = ScriptApp.getService().getUrl();
  if (/\/exec$/.test(url || '')) PropertiesService.getScriptProperties().setProperty('EXEC_URL', url);
  var who = roleFor_(key);
  // Send the data with the page: an iPhone that kept nothing still opens populated.
  var boot = { execUrl: url, key: who ? key : '', who: who };
  if (who) { boot.rev = getRev_(); boot.snapshot = buildSnapshot_(); }
  var t = HtmlService.createTemplateFromFile('Index');
  t.boot = JSON.stringify(boot).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
  var out = t.evaluate()
    .setTitle('Nightwatch')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
  return out;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** Which person a key belongs to: 'p1' | 'p2' | 'care' | ''. */
function roleFor_(key) {
  if (!key) return '';
  var props = PropertiesService.getScriptProperties();
  for (var i = 0; i < ROLES.length; i++) {
    if (props.getProperty('KEY_' + ROLES[i]) === String(key)) return ROLES[i];
  }
  return '';
}

function denied_() {
  var ready = PropertiesService.getScriptProperties().getProperty('KEY_p1');
  return json_({ ok: false, error: ready ? 'bad_token' : 'not_setup' });
}

function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

function getSheet_(name) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error('Missing tab "' + name + '" — run setup()');
  return sheet;
}

/** Find the 1-based row whose cell in `col` equals `value` exactly; -1 if absent. */
function findRowByValue_(sheet, col, value) {
  if (value === undefined || value === null || value === '') return -1;
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var finder = sheet.getRange(2, col, last - 1, 1)
    .createTextFinder(String(value))
    .matchEntireCell(true);
  var cell = finder.findNext();
  return cell ? cell.getRow() : -1;
}

function getRev_() {
  return PropertiesService.getScriptProperties().getProperty('DATA_REV') || '0';
}

function bumpRev_() {
  PropertiesService.getScriptProperties().setProperty('DATA_REV', String(Date.now()));
}

function isoNow_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
