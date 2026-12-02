const fs = require('fs');
/* Runs parkSpans straight out of the panel, against a day of drives shaped like real ones. */
const src = fs.readFileSync(require('path').join(__dirname, '..', 'custom_components/garage/frontend/garage-panel.js'), 'utf8');
const a = src.indexOf('function parkSpans('), b = src.indexOf('\nfunction parkLabel(');
if (a < 0 || b < 0) { console.log('FAIL parkSpans not found'); process.exit(1); }
eval(src.slice(a, b) + ';global.parkSpans=parkSpans');
const T = s => new Date(s + '-05:00').getTime();
const V = (s, v) => [T(s), v, v === null ? 'unavailable' : String(v)];
const S = (s, st) => [T(s), null, st];
let fails = 0;
const eq = (label, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fails++; console.log('FAIL', label, '\n got ', g, '\n want', w); } else console.log('ok  ', label); };
const audio = [S('2026-12-01T15:00:00','Built-in Speaker'),S('2026-12-01T15:49:08','Bluetooth A2DP'),S('2026-12-01T16:11:08','Built-in Speaker'),
  S('2026-12-01T16:56:48','Bluetooth A2DP'),S('2026-12-01T16:58:45','Bluetooth HFP'),S('2026-12-01T17:07:05','Bluetooth A2DP'),S('2026-12-01T17:26:33','Built-in Speaker'),
  S('2026-12-02T07:49:05','Bluetooth A2DP'),S('2026-12-02T08:11:25','Built-in Speaker')];
const trk = [S('2026-12-01T15:00:00','Work'),S('2026-12-01T15:49:15','not_home'),S('2026-12-01T16:08:57','home'),S('2026-12-01T16:56:47','not_home'),
  S('2026-12-01T17:07:04','home'),S('2026-12-02T07:49:05','not_home'),S('2026-12-02T08:05:43','Work')];
const place = [S('2026-12-02T08:06:53','1 Side Rd\nX'),S('2026-12-02T08:11:25','100 Main St\nX')];
const volt = [V('2026-12-01T15:30:00',null),V('2026-12-01T16:09:52',13.82),V('2026-12-01T16:10:37',13.81),V('2026-12-01T16:10:52',12.94),V('2026-12-01T16:30:00',12.6),
  V('2026-12-01T16:54:52',12.43),V('2026-12-01T16:55:07',13.83),V('2026-12-01T16:55:22',13.81),V('2026-12-01T17:00:22',null),V('2026-12-01T17:08:28',12.06),
  V('2026-12-01T17:43:13',null),V('2026-12-02T07:23:55',13.81),V('2026-12-02T07:30:00',13.8),V('2026-12-02T07:37:00',13.8),V('2026-12-02T07:44:00',13.8),V('2026-12-02T07:51:00',13.8),V('2026-12-02T07:58:00',13.8),V('2026-12-02T08:05:00',13.8),V('2026-12-02T08:09:03',13.93),V('2026-12-02T08:09:31',12.66),V('2026-12-02T08:20:00',12.6)];
const now = T('2026-12-02T14:00:00');
const sp = parkSpans(volt, audio, trk, place, now).filter(s => s[0] !== 'drive').map(s => [s[0], s[3], s[4]]);
eq('three real drives', sp, [['home',null,null],['home',null,null],['Work',null,null]]);
// AirPods in all morning, kept in until 10:00 at a coffee shop: still placed at engine-off
const audio2 = audio.slice(0, -1).concat([S('2026-12-02T10:00:00','Built-in Speaker')]);
eq('earbuds kept in', parkSpans(volt, audio2, trk, place, now).slice(-1)[0][0], 'Work');
// Someone else drove: no Bluetooth that morning
const audio3 = audio.slice(0, -2);
eq('not on Bluetooth', parkSpans(volt, audio3, trk, place, now).slice(-1)[0].slice(0, 1).concat(parkSpans(volt, audio3, trk, place, now).slice(-1)[0][4]), ['unknown','no Bluetooth on the drive']);
// Earbuds on at home while someone else drives: phone never moved
const trk4 = trk.slice(0, 5);
eq('phone stayed put', parkSpans(volt, audio, trk4, place, now).slice(-1)[0][4], 'the phone stayed put');
// Parked somewhere that is not a zone: street from the lookup that lands just after the stop
const trk5 = trk.slice(0, 6);
const last5 = parkSpans(volt, audio, trk5, place, now).slice(-1)[0];
eq('away with street', [last5[0], last5[3]], ['away', '100 Main St']);
// Driving right now
const vLive = volt.slice(0, -2).concat([V('2026-12-02T13:58:00',13.9)]);
eq('driving now', parkSpans(vLive, audio, trk, place, now).slice(-1)[0][0], 'drive');
// The drive arrives in pieces as the dongle hops networks; the last piece starts after the phone reached Work
const vSplit = [V('2026-12-01T07:24:32',13.92),V('2026-12-01T07:25:02',13.81),V('2026-12-01T07:30:02',null),V('2026-12-01T08:01:54',13.74),V('2026-12-01T08:04:09',13.82),
  V('2026-12-01T08:09:09',null),V('2026-12-01T08:10:37',13.82),V('2026-12-01T08:10:54',12.57),V('2026-12-01T08:19:48',null)];
const aSplit = [S('2026-12-01T06:00:00','Built-in Speaker'),S('2026-12-01T07:38:59','Bluetooth A2DP'),S('2026-12-01T08:25:48','Built-in Speaker')];
const tSplit = [S('2026-12-01T06:00:00','home'),S('2026-12-01T07:38:59','not_home'),S('2026-12-01T07:56:29','Work')];
const spSplit = parkSpans(vSplit, aSplit, tSplit, [], T('2026-12-01T12:00:00'));
eq('drive in pieces', spSplit.map(x => x[0]), ['drive', 'Work']);
// A long silence while running is two drives, the first one's stop unheard
const vLong = [V('2026-12-01T07:00:00',13.9),V('2026-12-01T07:05:00',null),V('2026-12-01T09:00:00',13.9),V('2026-12-01T09:05:00',12.6)];
eq('long silence splits', parkSpans(vLong, aSplit, tSplit, [], T('2026-12-01T12:00:00')).filter(x => x[0] === 'drive').length, 2);
// A single low reading mid-drive (seen 12-02: 13.74, 12.85, 13.79) is a dip, not a stop
const vDip = [V('2026-12-02T15:50:01',14.0),V('2026-12-02T16:13:57',13.74),V('2026-12-02T16:14:12',12.85),V('2026-12-02T16:14:26',13.79),V('2026-12-02T16:20:00',13.8),V('2026-12-02T16:20:15',12.6)];
const aDip = [S('2026-12-02T12:00:00','Built-in Speaker'),S('2026-12-02T15:50:14','Bluetooth A2DP')];
const tDip = [S('2026-12-02T12:00:00','Work'),S('2026-12-02T15:51:50','not_home'),S('2026-12-02T16:12:54','home')];
eq('dip is not a stop', parkSpans(vDip, aDip, tDip, [], T('2026-12-02T17:00:00')).map(x => x[0]), ['drive', 'home']);
// Nothing heard: no spans, not a zero
eq('no readings', parkSpans([], [], [], [], now), []);
process.exit(fails ? 1 : 0);
