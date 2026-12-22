/* Nightwatch logic tests — runs the app file under stubs, exercises pure logic. */
'use strict';
const fs = require('fs');

/* ---- stubs so App.html's module can load without rendering ---- */
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
global.window = {
  NW_BOOT: { execUrl: 'https://example.test/exec' },
  addEventListener() {}, removeEventListener() {}, open() {}, scrollTo() {}
};
global.document = {
  getElementById: () => null,
  addEventListener() {}, removeEventListener() {},
  visibilityState: 'visible',
  documentElement: { className: '' }
};
Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
global.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, rev: '1', results: [] }) });
const hookState = [null, () => {}];
global.React = {
  createElement: () => null,
  Fragment: 'frag',
  useState: v => [v, () => {}],
  useEffect: () => {},
  useReducer: (r, i) => [i, () => {}],
  useRef: v => ({ current: v })
};
global.ReactDOM = { createRoot: () => ({ render() {} }) };

const path = require('path');
const file = [path.join(__dirname, 'App.html'), path.join(__dirname, '..', 'App.html')].find(f => fs.existsSync(f));
const src = fs.readFileSync(file, 'utf8').replace(/^\s*<script>/, '').replace(/<\/script>\s*$/, '');
eval(src);
const NW = global.window.NW;
if (!NW) { console.error('NW test hooks missing'); process.exit(1); }

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); }
}
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name, { got: a, want: b }); }

/* ---- ISO round-trip with offset ---- */
{
  const d = new Date(2026, 6, 11, 3, 40, 12); // local
  const iso = NW.util.toIso(d);
  ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(iso), 'toIso shape has offset: ' + iso);
  eq(NW.util.fromIso(iso), d.getTime(), 'fromIso(toIso(d)) === d');
  // Cross-offset parse: same instant expressed in two offsets
  eq(NW.util.fromIso('2026-07-11T03:40:00-07:00'), NW.util.fromIso('2026-07-11T10:40:00Z'), 'offset parsing normalizes');
}

/* ---- formatting ---- */
{
  eq(NW.util.fmtAgo(30 * 1000), 'now', 'fmtAgo <45s');
  eq(NW.util.fmtAgo(5 * 60 * 1000), '5m', 'fmtAgo minutes');
  eq(NW.util.fmtAgo((2 * 60 + 15) * 60 * 1000), '2h 15m', 'fmtAgo h+m');
  eq(NW.util.fmtDur(14 * 60 * 1000), '14m', 'fmtDur minutes');
  eq(NW.util.fmtDur(125 * 60 * 1000), '2h 5m', 'fmtDur h+m');
  eq(NW.util.fmtTimer(65 * 1000), '1:05', 'fmtTimer m:ss');
  eq(NW.util.fmtTimer(3723 * 1000), '1:02:03', 'fmtTimer h:mm:ss');
  eq(NW.util.fmtVol(120, { volumeUnit: 'ml' }), '120 ml', 'fmtVol ml');
  eq(NW.util.fmtVol(120, { volumeUnit: 'oz' }), '4 oz', 'fmtVol oz whole');
  eq(NW.util.fmtVol(104, { volumeUnit: 'oz' }), '3.5 oz', 'fmtVol oz half');
  eq(NW.util.volInputToMl('4', { volumeUnit: 'oz' }), 118, 'oz input -> ml');
  eq(NW.util.volInputToMl('120', { volumeUnit: 'ml' }), 120, 'ml input -> ml');
}

/* ---- ages: chronological + corrected ---- */
{
  const now = new Date(2026, 6, 11); // Jul 11 2026 local
  const a1 = NW.util.computeAges('2026-06-27', '', now);
  eq(a1.chrono, 14, 'chrono age days');
  ok(!a1.usingCorrected, 'no due date -> chronological');
  const a2 = NW.util.computeAges('2026-06-13', '2026-07-04', now); // born 21d early
  eq(a2.chrono, 28, 'chrono with early birth');
  eq(a2.corrected, 7, 'corrected = chrono - prematurity');
  ok(a2.usingCorrected && a2.matchAge === 7, 'guidance matches on corrected age');
  const a3 = NW.util.computeAges('2026-07-06', '2026-07-01', now); // born late
  ok(!a3.usingCorrected && a3.matchAge === a3.chrono, 'late birth -> chronological');
}

/* ---- night window / theme ---- */
{
  const s = { nightStart: '21:00', nightEnd: '07:00', theme: 'auto' };
  ok(NW.util.computeThemeDark(s, new Date(2026, 0, 1, 3, 0)), '3am is night (wrapping window)');
  ok(NW.util.computeThemeDark(s, new Date(2026, 0, 1, 22, 0)), '10pm is night');
  ok(!NW.util.computeThemeDark(s, new Date(2026, 0, 1, 12, 0)), 'noon is day');
  ok(NW.util.computeThemeDark({ theme: 'dark' }, new Date(2026, 0, 1, 12, 0)), 'manual dark wins');
}

/* ---- segments ---- */
{
  const t0 = Date.parse('2026-07-11T03:00:00Z');
  const segs = [
    { side: 'left', start: '2026-07-11T03:00:00Z', end: '2026-07-11T03:10:00Z' },
    { side: 'right', start: '2026-07-11T03:12:00Z' } // open
  ];
  eq(NW.sumSegments(segs, t0 + 20 * 60000), (10 + 8) * 60000, 'sumSegments closed+live');
  eq(NW.sidePath(segs), 'L→R', 'sidePath');
  const closed = NW.closeOpenSeg(segs, '2026-07-11T03:20:00Z');
  ok(closed[1].end === '2026-07-11T03:20:00Z' && !segs[1].end, 'closeOpenSeg is non-mutating');
}

/* ---- guide parser ---- */
{
  const text = [
    '@@ 0-13 | 1 | Feeding in weeks one and two | Guide §2.3',
    'Newborns typically feed **8–12** times a day.',
    '- Watch for early hunger cues',
    '',
    '@@ 14-60 |  | Sleep shaping basics',
    'Day–night confusion fades by week six.',
    '@@ bad-range | 1 | Broken',
    'x'
  ].join('\n');
  const g = NW.parseGuide(text);
  eq(g.rows.length, 2, 'parseGuide: two valid sections');
  eq(g.rows[0].ageStartDays, 0, 'range start');
  eq(g.rows[0].ageEndDays, 13, 'range end');
  eq(g.rows[0].priority, 1, 'priority parsed');
  eq(g.rows[1].priority, 5, 'priority defaults to 5');
  ok(g.rows[0].key.indexOf('0-13|feeding') === 0, 'stable key: ' + g.rows[0].key);
  ok(g.errors.length >= 1, 'bad header reported');
  const html = NW.mdToHtml(g.rows[0].bodyMarkdown);
  ok(html.indexOf('<strong>8–12</strong>') >= 0 && html.indexOf('<li>') >= 0, 'markdown bold + list render');
  ok(NW.mdToHtml('<script>x</script>').indexOf('<script>') === -1, 'markdown escapes HTML');
}

/* ---- normalize / serialize / patch ---- */
{
  const raw = {
    id: 'e1', type: 'feed_nurse', startedAt: '2026-07-11T03:00:00-07:00', endedAt: '',
    quantityMl: '', side: 'left', segmentsJson: '[{"side":"left","start":"2026-07-11T03:00:00-07:00"}]',
    deleted: 'FALSE', clientKey: 'e1', loggedBy: 'p1'
  };
  const ev = NW.normalizeEvent(raw);
  ok(ev.quantityMl === null && ev.segments.length === 1 && ev.deleted === false, 'normalizeEvent');
  const ser = NW.serializeEvent(ev);
  ok(ser.segmentsJson.indexOf('"side":"left"') > 0 && ser.deleted === 'FALSE', 'serializeEvent');
  const patched = NW.mergePatch(ev, { endedAt: '2026-07-11T03:14:00-07:00', deleted: 'TRUE', quantityMl: '90' });
  ok(patched.endedAt !== '' && patched.deleted === true && patched.quantityMl === 90, 'mergePatch coercions');
  const cleared = NW.mergePatch(patched, { endedAt: '', deleted: 'FALSE' });
  ok(cleared.endedAt === '' && cleared.deleted === false, 'mergePatch clears endedAt (undo stop)');
}

/* ---- reducer: enqueue -> optimistic; merge -> pending overlay; ack ---- */
{
  const r = NW.reducer, S0 = Object.assign({}, NW.initialState, { phase: 'main', token: 't' });
  const evA = NW.serializeEvent(NW.normalizeEvent({
    id: 'a1', type: 'feed_bottle', startedAt: '2026-07-11T03:40:00-07:00',
    endedAt: '2026-07-11T03:40:00-07:00', quantityMl: 120, clientKey: 'a1', loggedBy: 'p1'
  }));
  const S1 = r(S0, { type: 'ENQUEUE', ops: [{ kind: 'createEvent', opId: 'op1', event: evA }], snack: { msg: 'x' } });
  ok(S1.events.a1 && S1.events.a1.quantityMl === 120 && S1.queue.length === 1, 'optimistic create applied + queued');

  // Server snapshot that does NOT yet contain a1 (write still pending): overlay keeps it.
  const snap = { events: [NW.serializeEvent(NW.normalizeEvent({ id: 'srv1', type: 'diaper', diaperKind: 'wet', startedAt: '2026-07-11T02:00:00-07:00', endedAt: '2026-07-11T02:00:00-07:00', clientKey: 'srv1' }))], settings: { babyName: 'Theo' }, guide: [] };
  const S2 = r(S1, { type: 'MERGE', rev: '100', snapshot: snap });
  ok(S2.events.a1 && S2.events.srv1 && S2.settings.babyName === 'Theo', 'merge overlays pending create on snapshot');

  const S3 = r(S2, { type: 'QUEUE_ACK', opIds: ['op1'] });
  eq(S3.queue.length, 0, 'ack drains queue');

  // Pending update survives a merge
  const S4 = r(S3, { type: 'ENQUEUE', ops: [{ kind: 'updateEvent', opId: 'op2', id: 'srv1', patch: { diaperKind: 'mixed' } }], snack: null });
  const S5 = r(S4, { type: 'MERGE', rev: '101', snapshot: snap });
  eq(S5.events.srv1.diaperKind, 'mixed', 'pending edit wins over snapshot until flushed');

  // Soft delete + undo inverse
  const S6 = r(S5, { type: 'ENQUEUE', ops: [{ kind: 'deleteEvent', opId: 'op3', id: 'srv1' }], snack: null });
  ok(S6.events.srv1.deleted === true, 'optimistic soft delete');
  const S7 = r(S6, { type: 'APPLY_LOCAL_ONLY', ops: [{ kind: 'updateEvent', id: 'srv1', patch: { deleted: 'FALSE' } }] });
  ok(S7.events.srv1.deleted === false, 'undo restores locally');
}

/* ---- computeToday: feeds, sides, diapers, sleep incl. overnight ---- */
{
  const day = new Date(2026, 6, 11); // local midnight Jul 11
  const dayStart = day.getTime();
  const now = dayStart + 10 * 3600 * 1000; // 10:00 local
  const iso = ms => NW.util.toIso(new Date(ms));
  const events = [
    // overnight sleep 22:30 -> 04:30 (6h stretch, 4.5h of it today)
    NW.normalizeEvent({ id: 's1', type: 'sleep', startedAt: iso(dayStart - 1.5 * 3600e3), endedAt: iso(dayStart + 4.5 * 3600e3), clientKey: 's1' }),
    // nap 08:00 -> open (2h so far)
    NW.normalizeEvent({ id: 's2', type: 'sleep', startedAt: iso(dayStart + 8 * 3600e3), endedAt: '', clientKey: 's2' }),
    // nurse 05:00, L 10m then R 8m
    NW.normalizeEvent({
      id: 'n1', type: 'feed_nurse', startedAt: iso(dayStart + 5 * 3600e3), endedAt: iso(dayStart + 5 * 3600e3 + 18 * 60e3),
      segmentsJson: JSON.stringify([
        { side: 'left', start: iso(dayStart + 5 * 3600e3), end: iso(dayStart + 5 * 3600e3 + 10 * 60e3) },
        { side: 'right', start: iso(dayStart + 5 * 3600e3 + 10 * 60e3), end: iso(dayStart + 5 * 3600e3 + 18 * 60e3) }
      ]), clientKey: 'n1'
    }),
    // bottle 120ml 07:00
    NW.normalizeEvent({ id: 'b1', type: 'feed_bottle', quantityMl: 120, startedAt: iso(dayStart + 7 * 3600e3), endedAt: iso(dayStart + 7 * 3600e3), clientKey: 'b1' }),
    // diapers
    NW.normalizeEvent({ id: 'd1', type: 'diaper', diaperKind: 'wet', startedAt: iso(dayStart + 6 * 3600e3), endedAt: iso(dayStart + 6 * 3600e3), clientKey: 'd1' }),
    NW.normalizeEvent({ id: 'd2', type: 'diaper', diaperKind: 'dirty', startedAt: iso(dayStart + 9 * 3600e3), endedAt: iso(dayStart + 9 * 3600e3), clientKey: 'd2' }),
    // deleted event must be ignored
    NW.normalizeEvent({ id: 'x1', type: 'feed_bottle', quantityMl: 999, startedAt: iso(dayStart + 1 * 3600e3), endedAt: iso(dayStart + 1 * 3600e3), deleted: 'TRUE', clientKey: 'x1' }),
    // yesterday's bottle must not count
    NW.normalizeEvent({ id: 'y1', type: 'feed_bottle', quantityMl: 100, startedAt: iso(dayStart - 5 * 3600e3), endedAt: iso(dayStart - 5 * 3600e3), clientKey: 'y1' })
  ];
  const t = NW.computeToday(events, now, dayStart);
  eq(t.feeds, 2, 'feeds counted (nurse + bottle, today only, no deleted)');
  eq(t.bottleMl, 120, 'bottle volume');
  eq(Math.round(t.nurseL / 60000), 10, 'nurse minutes left');
  eq(Math.round(t.nurseR / 60000), 8, 'nurse minutes right');
  eq(t.diapers.total, 2, 'diaper count');
  eq(t.diapers.wet, 1, 'wet diapers');
  eq(Math.round(t.sleepMs / 3600e3 * 10) / 10, 6.5, 'sleep clipped to today (4.5h overnight + 2h open nap)');
  eq(Math.round(t.longestMs / 3600e3 * 10) / 10, 6, 'longest stretch uses full overnight duration');
  eq(t.sleepBlocks.length, 2, 'two sleep blocks on timeline');
  ok(t.sleepBlocks[1].open === true, 'open nap marked');
  eq(t.feedTicks.length, 2, 'feed ticks');
}

/* ---- v2: corrections, presets, temperature ---- */
{
  const s = NW.buildSegments('2026-07-11T03:00:00-07:00', 'right', 5, 10);
  ok(s.length === 2 && s[0].side === 'right' && NW.sumSegments(s, 0) === 15 * 60000, 'buildSegments order + total');
  eq(NW.volPresets(1, { volumeUnit: 'ml' })[0], 5, 'day-1 presets start small');
  eq(NW.volPresets(1, { volumeUnit: 'oz' }).map(m => NW.util.fmtVol(m, { volumeUnit: 'oz' })), ['0.25 oz', '0.5 oz', '0.75 oz', '1 oz'], 'oz presets display cleanly');
  ok(NW.isFever(NW.tempInputToC('100.4', { tempUnit: 'F' })), '100.4F is a fever');
  ok(!NW.isFever(NW.tempInputToC('100.3', { tempUnit: 'F' })), '100.3F is not');
  eq(NW.tempInputToC('38', { tempUnit: 'F' }), null, 'Celsius typed as Fahrenheit is refused');
  eq(NW.normalizeEvent({ id: 'z', deleted: 'true' }).deleted, true, 'deleted tolerates lowercase');
}

/* ---- datetime-local round trip ---- */
{
  const iso = NW.util.inputToIso('2026-07-11T03:40');
  const back = NW.util.isoToInput(iso);
  eq(back, '2026-07-11T03:40', 'datetime-local round trip');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
