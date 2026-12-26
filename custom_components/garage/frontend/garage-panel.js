/* Garage: Home Assistant sidebar panel.
 *
 * One vehicle page: a picture of the vehicle with a dot on each part of it that needs
 * something, the maintenance map as a road, every item ranked by urgency, live stat tiles,
 * and the log. Each item opens a sheet that IS the guide: interval, parts, fluid, torque.
 *
 * Plain web component, no build step. Data comes from the integration's websocket API
 * (garage/get, garage/add, garage/update, garage/delete, garage/set_profile). Personal
 * things (the picture, which sensors feed the tiles, hotspot positions) come from the
 * vehicle's settings on the share, never from this file.
 */
(function () {
'use strict';
var VERSION = '0.28.0';

// A day's fuel: the airflow (MAF) figure when the dongle has it. The gauge figure is a
// difference of two tank readings that slosh by a litre or two, which over a 14-mile day
// produced 10 to 46 mpg; the airflow sum is what the economy tile already trusts.
function dayGal(d) { return d && d.gal_maf != null ? d.gal_maf : (d ? d.gal : null); }
function dayMpg(d) {
  if (d && d.gal_maf != null) return d.gal_maf > 0.1 && d.mi_maf > 5 ? d.mi_maf / d.gal_maf : null;
  return d ? d.mpg : null;
}
var TAG = 'garage-panel-' + VERSION.replace(/\./g, '-');
if (customElements.get(TAG)) return;

var CSS = [
':host{--ground:#F1F4F8;--card:#FFFFFF;--card2:#F3F5F9;--track:#E5E9F0;--edge:rgba(16,24,40,.06);--ink:#101623;--ink2:#4B5667;--ink3:#626C7C;',
'  --cav:#46617E;--over:#C2410C;--soon:#F59F00;--soonink:#9A5800;--ok:#2B8A3E;--hatch:rgba(98,108,124,.30);--scrim:rgba(10,14,22,.32);',
'  --shadow:0 1px 2px rgba(16,24,40,.04),0 12px 32px -16px rgba(16,24,40,.16);--imgbg:#E8EDF3;',
'  display:block;position:relative;height:calc(100dvh - var(--g-top,0px));overflow:hidden;background:var(--ground);color:var(--ink);',
'  font-family:Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:13px;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;color-scheme:light}',
':host([dark]){--ground:#0A0E18;--card:#131925;--card2:#1A2130;--track:#242C3B;--edge:rgba(255,255,255,.06);--ink:#EDF1F7;--ink2:#AEB7C6;--ink3:#8F99AA;',
'  --cav:#8EA9C6;--over:#FF8A5B;--soon:#FFC048;--soonink:#FFC048;--ok:#51CF66;--hatch:rgba(143,153,170,.32);--scrim:rgba(0,0,0,.55);--shadow:0 0 0 1px rgba(255,255,255,.02);--imgbg:#0B0F16;color-scheme:dark}',
'*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}',
'button,input,select,textarea{font:inherit;color:inherit}',
'button{border:0;background:none;padding:0;cursor:pointer}',
'[hidden]{display:none!important}',
'.scroll{position:absolute;inset:0 0 0 var(--house-l,0px);overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}',
'.app{max-width:560px;margin:0 auto;padding:max(18px,env(safe-area-inset-top,0px)) 16px calc(var(--house-b,0px) + 32px)}',
'.cols{display:flex;flex-direction:column;gap:16px}',
'.col{display:contents}',
'.hero{order:1}.list.lead{order:2}.tires{order:3}#tiles{order:4}.roadcard{order:5}.list{order:6}.logcard{order:7}',
'@media (min-width:1060px){.app{max-width:1160px}.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:start}.col{display:flex;flex-direction:column;gap:16px;min-width:0}#tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}',
'.title{padding:2px 4px 18px}',
'.odobtn{position:relative;height:30px;padding:0 12px;margin-left:4px;border-radius:15px;background:var(--cav);color:#fff;font-size:12.5px;font-weight:650}',
':host([dark]) .odobtn{color:#0A0E18}',
'.odobtn::after{content:"";position:absolute;inset:-7px -4px}',
'.odoin{display:flex;align-items:baseline;gap:8px;height:76px;padding:0 18px;border-radius:20px;background:var(--card2);border:2px solid var(--cav);margin:6px 0 8px}',
'.odoin input{flex:1;min-width:0;height:72px;border:0;background:none;font-size:40px;font-weight:250;letter-spacing:-.03em;outline:none}',
'.odoin span{font-size:16px;font-weight:600;color:var(--ink3)}',
'.odonote{font-size:12.5px;font-weight:500;color:var(--ink2);margin:0 2px 16px}',
'.title h1{margin:0;font-size:34px;font-weight:650;letter-spacing:-.03em}',
'.odo{display:inline-flex;align-items:center;gap:6px;margin-top:4px;font-size:15px;font-weight:500;color:var(--ink2)}',
'.live{width:8px;height:8px;border-radius:50%;background:var(--ok)}',
'.live.off{background:var(--track)}',
'.banner{padding:12px 14px;border-radius:18px;background:color-mix(in srgb,var(--over) 14%,var(--card));color:var(--over);font-weight:600;font-size:14px}',
'.card{position:relative;background:var(--card);border:1px solid var(--edge);border-radius:28px;padding:20px;box-shadow:var(--shadow)}',
'.hd{display:flex;align-items:center;gap:10px;min-height:32px}',
'.ico{flex:none;width:32px;height:32px;border-radius:12px;display:grid;place-items:center;color:var(--cav);background:color-mix(in srgb,var(--cav) 14%,transparent)}',
'.t{font-size:15px;font-weight:600}',
'.chip{margin-left:auto;height:28px;padding:0 11px;border-radius:14px;background:var(--card2);display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;color:var(--ink2);white-space:nowrap}',
'button.chip{cursor:pointer}',
/* hero */
'.hero{padding:0;overflow:hidden}',
/* The pictures are transparent; the tile behind them follows the theme, never a fixed dark box. */
'.garage{position:relative;aspect-ratio:3/2;background:var(--imgbg)}',
'.garage img{display:block;width:100%;height:100%;object-fit:cover}',
'.garage .noimg{position:absolute;inset:0;display:grid;place-items:center;color:var(--ink3)}',
'.hs{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;display:grid;place-items:center;border-radius:50%}',
'.hs i{position:relative;width:16px;height:16px;border-radius:50%;border:2.5px solid #fff;background:var(--c)}',
'.hs.over i{--c:var(--over);box-shadow:0 0 0 4px color-mix(in srgb,var(--over) 30%,transparent);animation:pulse 2.2s ease-out infinite}',
'.hs.soon i{--c:var(--soon);box-shadow:0 0 0 4px color-mix(in srgb,var(--soon) 30%,transparent)}',
'.hs.nolog i{background:repeating-linear-gradient(45deg,#9AA4B2 0 2px,#fff 2px 4px)}',
'.hs.ok i{--c:var(--cav)}',
'.hs.sel i{transform:scale(1.35);border-color:#FFD43B}',
'.hs b{position:absolute;top:2px;right:2px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#101623;color:#fff;font-size:10px;font-weight:700;display:grid;place-items:center}',
'@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--over) 55%,transparent)}100%{box-shadow:0 0 0 12px transparent}}',
'.herobody{padding:18px 20px 20px;display:flex;flex-direction:column;gap:16px}',
'.bignum{display:flex;align-items:baseline;gap:10px 22px;flex-wrap:wrap}',
'.bn{display:flex;align-items:baseline;gap:8px}',
'.bn.minor .n{font-size:40px;font-weight:250;letter-spacing:-.04em}',
'.pill{position:absolute;left:0;top:0;visibility:hidden;height:26px;padding:0 10px 0 8px;border-radius:13px;background:rgba(16,22,35,.82);color:#fff;font-size:11.5px;font-weight:650;display:flex;align-items:center;gap:6px;white-space:nowrap}',
'.pill i{width:7px;height:7px;border-radius:50%;background:#9AA4B2}.pill.over i{background:#FF8A5B}.pill.soon i{background:#FFC048}.pill.ok i{background:#8EA9C6}',
'.bignum .n{font-size:64px;font-weight:200;letter-spacing:-.05em;line-height:.85}',
'.bignum .l{font-size:15px;font-weight:600;color:var(--ink2)}',
'.c-over{color:var(--over)}.c-soon{color:var(--soonink)}.c-ok{color:var(--cav)}.c-nolog{color:var(--ink3)}',
'.chips{display:flex;flex-wrap:wrap;gap:8px}',
'.ichip{display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 12px 0 5px;border-radius:18px;background:var(--card2);font-size:13px;font-weight:600}',
'.nb{flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:11.5px;font-weight:700}',
'.nb.over{background:var(--over);color:#fff}',
'.nb.soon{background:var(--soon);color:#2B1600}',
'.nb.ok{background:var(--card);color:var(--ink);border:2px solid var(--track)}',
'.nb.nolog{background:repeating-linear-gradient(45deg,var(--hatch) 0 2px,transparent 2px 5px);color:var(--ink2);border:1.5px dashed var(--ink3)}',
'.nb.plain{background:var(--card2);color:var(--ink2);width:22px;height:22px;font-size:11px}',
'.pri{height:56px;border-radius:28px;background:var(--cav);color:#fff;font-size:15px;font-weight:650;display:flex;align-items:center;justify-content:center;gap:8px;width:100%}',
':host([dark]) .pri{color:#0A0E18}',
'.pri.done{background:var(--ok)}',
'.pri[disabled]{opacity:.45;cursor:default}',
'.sec{height:56px;padding:0 22px;border-radius:28px;background:var(--card2);font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center}',
'.sec.danger{color:var(--over)}',
'.sec.armed{background:var(--over);color:#fff}',
/* road */
'.road{position:relative;height:150px;margin:12px 6px 0}',
'.stk{position:absolute;bottom:62px;width:24px;margin-left:-12px;display:flex;flex-direction:column-reverse;align-items:center;gap:8px}',
'.stk.on::before{content:"";position:absolute;inset:-4px;border-radius:16px;background:color-mix(in srgb,var(--cav) 14%,transparent)}',
'.stk button{position:relative}',
'.stk button::after{content:"";position:absolute;inset:-4px -8px}',
'.plusn{width:24px;height:18px;border-radius:9px;background:var(--track);font-size:10.5px;font-weight:700;color:var(--ink2)}',
'.stop{padding:12px 14px;border-radius:18px;background:var(--card2);display:flex;flex-direction:column;gap:10px}',
'.stop .sh{display:flex;align-items:baseline;gap:4px 8px;flex-wrap:wrap}.stop .sh b{font-size:13px;font-weight:650}.stop .sh span{font-size:12px;font-weight:600;color:var(--ink3)}',
'.schips{display:flex;flex-wrap:wrap;gap:6px}',
'.schips .ichip{height:32px;padding:0 10px 0 4px;gap:6px;background:var(--card);font-size:12.5px}.schips .nb{width:22px;height:22px;font-size:11px}',
'.nlt{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink3);margin-right:4px}',
'.nologrow .chip{margin-left:auto}',
'.stk button{display:block}',
'.lane{position:absolute;left:0;right:0;bottom:50px;height:6px;border-radius:3px;background:repeating-linear-gradient(90deg,var(--track) 0 10px,transparent 10px 16px)}',
'.lane i{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:var(--ink)}',
'.tick{position:absolute;bottom:22px;transform:translateX(-50%);font-size:11px;font-weight:600;color:var(--ink3)}',
'.now{position:absolute;bottom:41px;width:34px;margin-left:-17px;color:var(--cav)}',
'.visit{display:grid;grid-template-columns:64px minmax(0,1fr);gap:10px;align-items:start;padding-top:10px;border-top:1px solid var(--track)}',
'.visit .when b{display:block;font-size:14px;font-weight:650;line-height:1.25}.visit .when span{display:block;font-size:11.5px;font-weight:600;color:var(--ink3)}',
'.unk{margin:0;font-size:12.5px;line-height:1.45;color:var(--ink2)}',
'.vsep{display:block;width:14px;height:2px;border-radius:1px;background:var(--ink3);opacity:.7;margin:-3px 0}',
'.lane.blind{background:repeating-linear-gradient(45deg,var(--hatch) 0 3px,transparent 3px 7px);height:10px;bottom:48px}',
'.fold{display:flex;align-items:center;gap:8px}.fold .goodrow{flex:1;min-width:0}.fold .goodrow svg{margin-left:auto}',
'.cu{flex:none;height:44px;padding:0 14px;border-radius:22px;background:var(--card2);font-size:13px;font-weight:650;color:var(--ink2)}',
'.emptylog{display:flex;flex-direction:column;gap:4px;align-items:center;text-align:center;padding:18px;border-radius:16px;border:1.5px dashed var(--track)}.emptylog b{font-size:14px;font-weight:650}.emptylog span{font-size:12.5px;color:var(--ink3)}',
'.nologrow{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:14px;padding-top:14px;border-top:1px solid var(--track)}',
'.q{width:24px;height:24px;display:grid;place-items:center;color:var(--ink3)}',
/* list */
'.grp{display:flex;align-items:center;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink3);padding:14px 4px 4px}',
'.grp button{margin-left:auto;height:30px;padding:0 10px;border-radius:15px;background:var(--card2);font-size:12px;letter-spacing:0;text-transform:none;color:var(--ink2)}',
'.row{display:grid;grid-template-columns:24px 92px minmax(0,1fr) 84px;align-items:center;gap:12px;height:52px;padding:0 4px;width:100%;text-align:left}',
'.row .nm{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
'.bar{position:relative;height:8px;border-radius:4px;background:var(--track);overflow:hidden}',
'.bar i{position:absolute;left:0;top:0;bottom:0;border-radius:4px}',
'.bar i.over{background:var(--over)}.bar i.soon{background:var(--soon)}.bar i.ok{background:var(--cav)}',
'.bar i.nolog{background:repeating-linear-gradient(45deg,var(--hatch) 0 3px,transparent 3px 7px)}',
'.val{text-align:right;font-size:16px;font-weight:500;letter-spacing:-.01em}',
'.val small{display:block;font-size:11px;font-weight:600;color:var(--ink3);letter-spacing:0}',
'.val.over{color:var(--over)}.val.soon{color:var(--soonink)}.val.nolog{color:var(--ink3)}',
'.val.nl{font-size:12px;font-weight:600;color:var(--ink3)}',
'.row.nolog{height:44px}',
'.goodrow{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;margin:2px 0 4px;padding:10px 14px;border-radius:18px;background:var(--card2);text-align:left}',
'.goodrow .gt{display:flex;flex-direction:column;gap:3px;min-width:0}.goodrow .gt b{font-size:14px;font-weight:650}.goodrow .gt span{font-size:12px;font-weight:600;color:var(--ink3)}',
'.stackn{margin-left:auto;display:flex;flex:none}.stackn .nb{width:22px;height:22px;font-size:10.5px;margin-left:-6px}.stackn .nb:first-child{margin-left:0}',
'.nb.plus{background:var(--track);color:var(--ink2)}',
'.goodrow svg{flex:none;color:var(--ink3);transition:transform .2s}.goodrow[aria-expanded="true"] svg{transform:rotate(180deg)}',
/* tiles */
'.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
'.deadrow{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:12px 14px;border-radius:20px;background:var(--card);border:1px solid var(--edge)}',
'.deadrow[hidden]{display:none}',
'.deadrow .dc{height:30px;padding:0 12px;border-radius:15px;font-size:12.5px;font-weight:600;color:var(--ink2);background:repeating-linear-gradient(135deg,var(--hatch) 0 2px,transparent 2px 6px);border:1.5px dashed var(--ink3)}',
'.tile{display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:24px;min-height:150px}',
'.tile .num{font-size:30px;font-weight:300;letter-spacing:-.035em;line-height:1}',
'.tile .num small{font-size:.5em;font-weight:500;color:var(--ink2);margin-left:2px;letter-spacing:0}',
'.tl{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--ink2)}',
'.tl svg{color:var(--cav)}',
'.tl .age{margin-left:auto;font-size:11px;color:var(--ink3);font-weight:600}',
'.gfx{margin-top:auto}',
'.meter{position:relative;height:10px;border-radius:5px;background:var(--track)}',
'.meter .band{position:absolute;top:0;bottom:0;border-radius:5px}',
'.meter .mk{position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:var(--card);border:3px solid var(--ink)}',
'.tank{position:relative;height:30px;border-radius:10px;background:var(--track);overflow:hidden}',
'.tank i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,color-mix(in srgb,var(--cav) 70%,transparent),var(--cav))}',
'.tank b{position:absolute;top:6px;bottom:6px;width:1.5px;background:color-mix(in srgb,var(--card) 70%,transparent)}',
'.tires{--floor:#DCD5CB;--tire:#2A2D31;--tireline:rgba(255,255,255,.14)}:host([dark]) .tires{--floor:#2A3343;--tire:#3A3F47;--tireline:rgba(255,255,255,.13)}',
'.tires .tcg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}',
'.tires .tc{position:relative;display:block;height:96px;border-radius:20px;overflow:hidden;background:var(--card2);text-align:left}',
'.tires .tc.low{background:color-mix(in srgb,var(--soon) 20%,var(--card2));box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--soon) 60%,transparent)}',
'.tires .tc.flat{background:color-mix(in srgb,var(--over) 16%,var(--card2));box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--over) 55%,transparent)}',
'.tires .tc .pl{position:absolute;left:0;right:0;top:7px;border-top:1.5px dashed color-mix(in srgb,var(--ink3) 45%,transparent)}',
'.tires .tc.miss .pl{display:none}',
'.tires .tc .fl{position:absolute;left:0;right:0;bottom:0;height:4px;background:var(--floor)}',
'.tires .tc .tb{position:absolute;bottom:2px;line-height:0}.tires .tc.l .tb{left:-36px}.tires .tc.r .tb{right:-36px}',
'.tires .tc .tx{position:absolute;top:22px}.tires .tc.l .tx{right:14px;text-align:right}.tires .tc.r .tx{left:14px}',
'.tires .pos{display:block;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3);font-weight:600}',
'.tires .psi{display:block;margin-top:3px;font-size:36px;font-weight:300;line-height:1;letter-spacing:-.04em}',
'.tires .psi small{font-size:12px;color:var(--ink3);font-weight:500;letter-spacing:0;margin-left:2px}',
'.tires .psi.low{color:var(--soonink)}.tires .psi.flat{color:var(--over)}.tires .psi.miss{color:var(--ink3);opacity:.6}',
'.warnchip{margin-left:auto;height:28px;padding:0 11px;border-radius:14px;display:inline-flex;align-items:center;font-size:12.5px;font-weight:600;color:var(--soonink);background:color-mix(in srgb,var(--soon) 16%,transparent)}',
'.warnchip.over{color:var(--over);background:color-mix(in srgb,var(--over) 14%,transparent)}',
'.hdnote{margin-left:auto;font-size:13px;color:var(--ink3)}',
'.ttabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:4px;border-radius:999px;background:var(--card2);margin-top:14px}',
'.ttabs button{height:38px;border-radius:999px;font-weight:500;font-size:14px;color:var(--ink2)}',
'.ttabs button[aria-selected="true"]{background:var(--cav);color:#fff;font-weight:650}:host([dark]) .ttabs button[aria-selected="true"]{color:#0A0E18}',
'.ttabs button.low[aria-selected="true"]{background:var(--soon);color:#1A1203}.ttabs button.low{color:var(--soonink)}',
'.tbig{display:flex;align-items:baseline;gap:8px;margin-top:18px}',
'.tbig .n{font-size:64px;font-weight:300;line-height:1;letter-spacing:-.04em}.tbig .n.low{color:var(--soonink)}.tbig .n.flat{color:var(--over)}',
'.tbig .u{font-size:16px;color:var(--ink3)}',
'.tchart{margin-top:16px}.tchart svg{display:block;width:100%;height:auto}',
'.tleg{display:flex;align-items:center;gap:14px;font-size:12px;color:var(--ink3);margin-top:6px}.tleg span{display:flex;align-items:center;gap:6px}.tleg i{width:14px;height:3px;border-radius:2px}',
'.trows{margin-top:16px;background:var(--card2);border-radius:20px;padding:4px 16px}',
'.trows div{display:flex;justify-content:space-between;padding:12px 0;font-size:15px}.trows div+div{border-top:1px solid var(--track)}.trows span:first-child{color:var(--ink2)}',
'.hatchbox{height:30px;border-radius:10px;background:repeating-linear-gradient(45deg,var(--hatch) 0 3px,transparent 3px 8px)}',
'.mini{font-size:11px;font-weight:600;color:var(--ink3)}',
/* log */
'.entry{display:grid;grid-template-columns:118px minmax(0,1fr);align-items:center;gap:10px;min-height:56px;padding:10px 4px;width:100%;text-align:left;border-top:1px solid var(--track)}',
'.entry:first-of-type{border-top:0}',
'.entry .d{display:flex;flex-direction:column;gap:2px}.entry .d b{font-size:13.5px;font-weight:650}.entry .d > span{font-size:11.5px;font-weight:600;color:var(--ink3)}',
'.tag{height:24px;padding:0 9px;border-radius:12px;background:var(--card2);font-size:12px;font-weight:600;color:var(--ink2);display:inline-flex;align-items:center}',
'.entry .its{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end}',
'.edited{font-size:10px;font-weight:700;color:var(--ink3);margin-left:4px}',
'.hdbtn{margin-left:auto;height:32px;padding:0 12px;border-radius:16px;background:var(--card2);font-weight:600;font-size:13px;color:var(--ink2);display:inline-flex;align-items:center;gap:6px;position:relative}',
'.hdbtn::after{content:"";position:absolute;inset:-6px -4px}',
'.hdbtn[disabled]{opacity:.5}',
'.more{width:100%;height:44px;margin-top:6px;border-radius:22px;background:var(--card2);font-weight:600;color:var(--ink2)}',
/* sheets */
'.scrim{position:absolute;inset:0;background:var(--scrim);opacity:0;transition:opacity .2s}',
'.scrim.on{opacity:1}',
'.sheet{position:absolute;left:0;right:0;bottom:0;max-height:92%;display:flex;flex-direction:column;background:var(--card);border-radius:30px 30px 0 0;box-shadow:0 -20px 60px -20px rgba(0,0,0,.4);transform:translateY(100%);transition:transform .28s cubic-bezier(.2,.8,.2,1)}',
'.sheet.on{transform:none}',
'@media (min-width:700px){.sheet{left:50%;width:560px;margin-left:-280px}}',
'.sheet .in{overflow-y:auto;padding:10px 20px calc(24px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:16px}',
'.sheet .in > *{flex:none}',
'.grab{width:40px;height:5px;border-radius:3px;background:var(--track);margin:0 auto}',
'.shd{display:flex;align-items:center;gap:10px}',
'.shd .t{font-size:20px;font-weight:650;letter-spacing:-.02em}',
'.shd .x{margin-left:auto;width:44px;height:44px;border-radius:22px;display:grid;place-items:center;background:var(--card2);color:var(--ink2);flex:none}',
'.shd .nb{width:30px;height:30px;font-size:13px}',
'.facts{display:flex;flex-wrap:wrap;gap:8px}',
'.spec{min-height:32px;padding:6px 12px;border-radius:16px;background:var(--card2);display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--ink2)}',
'.spec b{color:var(--ink);font-weight:650}',
'.notes{margin:0;padding:0 4px;list-style:none;display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--ink2)}',
'.seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;padding:4px;border-radius:24px;background:var(--card2)}',
'.seg button{height:42px;border-radius:20px;font-weight:600;font-size:13px;color:var(--ink2)}',
'.seg button[aria-pressed="true"]{background:var(--card);color:var(--ink);box-shadow:var(--shadow)}',
'.chart{position:relative;height:150px}',
'.bars{position:absolute;left:0;right:0;top:0;bottom:20px;display:flex;align-items:flex-end;gap:5px}',
'.bars i{flex:1;max-width:28px;border-radius:6px 6px 3px 3px;background:color-mix(in srgb,var(--cav) 55%,transparent);min-height:3px}',
'.bars i.cur.over{background:var(--over)}.bars i.cur.soon{background:var(--soon)}.bars i.cur.ok{background:var(--cav)}',
'.line{position:absolute;left:0;right:0;border-top:2px dashed var(--ink3);opacity:.7}',
'.line b{position:absolute;right:0;top:-19px;font-size:11px;font-weight:700;color:var(--ink3)}',
'.chartx{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:space-between;font-size:10.5px;font-weight:600;color:var(--ink3)}',
'.btns{display:grid;grid-template-columns:1fr auto;gap:10px}',
'.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
'.fld{display:flex;flex-direction:column;gap:4px;padding:10px 14px;border-radius:18px;background:var(--card2)}',
'.fld.wide{grid-column:1/-1}',
'.fld label{font-size:11.5px;font-weight:600;color:var(--ink3)}',
'.fld input,.fld textarea{font-size:16px;font-weight:600;background:none;border:0;padding:0;outline:none;width:100%;min-width:0;resize:none}',
'.pick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}',
'.it{position:relative;min-height:74px;padding:6px 2px;border-radius:18px;background:var(--card2);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:12px;font-weight:600;color:var(--ink2);border:2px solid transparent;text-align:center}',
'.it .nb{width:26px;height:26px;background:var(--card);color:var(--ink);border:2px solid var(--track)}',
'.it.over .nb{border-color:var(--over)}.it.soon .nb{border-color:var(--soon)}.it.nolog .nb{border:1.5px dashed var(--ink3)}',
'.it[aria-pressed="true"]{border-color:var(--cav);background:color-mix(in srgb,var(--cav) 14%,var(--card2));color:var(--ink)}',
'.it[aria-pressed="true"] .nb{background:var(--cav);border-color:var(--cav);color:#fff}',
':host([dark]) .it[aria-pressed="true"] .nb{color:#0A0E18}',
'.err{color:var(--over);font-weight:600;font-size:13px;padding:0 4px}',
'.dvmini{display:flex;gap:4px;align-items:flex-end;height:34px}.dvmini i{flex:1;max-width:28px;border-radius:4px;background:var(--cav)}',
'.dvtop{display:flex;align-items:center;gap:18px}.dvh{font-size:17px;font-weight:650}.dvs{font-size:14px;color:var(--ink2);margin-top:4px}',
'.dvbars{display:flex;gap:8px;align-items:flex-end;height:112px}',
'.dvbars button{flex:1;min-width:0;max-width:80px;height:100%;padding:0;border:0;background:none;color:inherit;font:inherit;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;cursor:pointer}',
'.dvbars b{font-size:13px;font-weight:650}.dvbars i{width:100%;border-radius:6px;background:var(--cav)}.dvbars .mini{white-space:nowrap}',
'.dvbox{background:var(--card2);border-radius:20px;padding:16px}.dvbox .eyebrow{margin-bottom:12px}',
'.dvcof{display:flex;align-items:center;gap:12px}.dvcof>b{font-size:34px;font-weight:300;line-height:1}.dvcof span{font-size:13px;color:var(--ink2)}',
'.dvdots{display:flex;gap:6px;margin-bottom:6px}.dvdots i{width:12px;height:12px;border-radius:50%;background:var(--ok);box-sizing:border-box}.dvdots .spill{background:none;border:2px solid var(--over)}',
'.dvrow{display:grid;grid-template-columns:64px 1fr 30px;gap:10px;align-items:center;font-size:14px;font-weight:600}.dvrow+.dvrow{margin-top:12px}.dvrow>span:first-child{overflow-wrap:anywhere}.dvrow b{font-size:16px;font-weight:650;text-align:right}',
'.dvtrack{height:12px;border-radius:6px;background:var(--track);overflow:hidden}.dvtrack i{display:block;height:100%;border-radius:6px;background:var(--cav);opacity:.5}.dvrow.me .dvtrack i{opacity:1}',
'.eyebrow{font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink3)}',
'.cuv{display:flex;flex-direction:column;gap:8px}',
'.visits{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px}',
'.visits button{flex:none;height:36px;padding:0 12px;border-radius:18px;background:var(--card2);border:2px solid transparent;font-size:12.5px;font-weight:600;color:var(--ink2)}',
'.visits button[aria-pressed="true"]{border-color:var(--cav);background:color-mix(in srgb,var(--cav) 14%,var(--card2));color:var(--ink)}',
'.cus{display:flex;flex-direction:column;gap:10px}',
/* .cu is also the Catch up button (height:44px): a sheet row must not inherit it */
'.cus .cu{height:auto;padding:14px;border-radius:20px;background:var(--card2);display:flex;flex-direction:column;gap:12px}',
'.cuh{display:flex;align-items:center;gap:10px}',
'.cuh .nb{width:26px;height:26px}',
'.nb.sel{background:var(--cav);color:#fff}:host([dark]) .nb.sel{color:#0A0E18}',
'.cut{display:flex;flex-direction:column;min-width:0}.cut b{font-size:14px;font-weight:650}.cut span{font-size:11.5px;font-weight:600;color:var(--ink3)}',
'.seg.sm{margin-left:auto;flex:none;padding:3px;border-radius:19px;background:var(--card)}',
'.seg.sm button{height:36px;padding:0 12px;border-radius:16px;font-size:12.5px}',
'.seg.sm button[aria-pressed="true"]{background:var(--cav);color:#fff;box-shadow:none}:host([dark]) .seg.sm button[aria-pressed="true"]{color:#0A0E18}',
'.seg.sm button[data-m="unsure"][aria-pressed="true"]{background:var(--ink2);color:var(--card)}',
'.cus .cu .fld{background:var(--card)}',
'.acts{display:flex;flex-direction:column;gap:8px}',
'.act{display:grid;grid-template-columns:minmax(0,1fr) 210px;align-items:center;gap:10px;font-size:13px;font-weight:600;padding-left:4px}',
'.act .seg button{height:36px}',
/* full map */
'.poster{display:flex;align-items:flex-end;gap:6px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;padding:8px 2px 4px;scroll-snap-type:x proximity}',
'.pc{flex:none;width:34px;display:flex;flex-direction:column;align-items:center;gap:4px;scroll-snap-align:center}',
'.pc .stack{display:flex;flex-direction:column-reverse;gap:3px}',
'.pc .sev{font-size:10px;font-weight:700;color:var(--over);min-height:14px;text-align:center;line-height:1.2}',
'.pc .mk{font-size:10.5px;font-weight:700;color:var(--ink3);padding-top:4px;border-top:2px solid var(--track);width:100%;text-align:center}',
'.pc.past{opacity:.45}',
'.pc.here .mk{color:var(--cav);border-top-color:var(--cav)}',
'.pn{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:10.5px;font-weight:700;border:2px solid var(--ink3);color:var(--ink)}',
'.pn.insp{border-color:var(--soon);color:var(--soonink)}',
'.pn.done{background:var(--ok);border-color:var(--ok);color:#fff}',
'.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;font-weight:600;color:var(--ink2);align-items:center}',
'.legend span{display:inline-flex;align-items:center;gap:6px}',
'.toast{position:absolute;left:50%;bottom:calc(var(--house-b,0px) + 20px);transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:10px 10px 10px 18px;border-radius:24px;background:var(--ink);color:var(--card);font-weight:600;box-shadow:var(--shadow);z-index:5}',
'.toast button{height:36px;padding:0 14px;border-radius:18px;background:color-mix(in srgb,var(--card) 18%,transparent);color:var(--card);font-weight:700}',
/* tile sheets */
'.tile{position:relative}.tile .tl{padding-right:16px}',
'.tilebtn{position:absolute;inset:0;border-radius:inherit;z-index:1}',
'.tilebtn:focus-visible{outline:2px solid var(--cav);outline-offset:2px}',
'.tilebtn svg{position:absolute;top:18px;right:12px;color:var(--ink3)}',
'.pkdays{display:grid;gap:4px}.pkdays+.tleg{flex-wrap:wrap;row-gap:6px;margin-top:10px}',
'.pkday{display:grid;grid-template-columns:44px 1fr 64px;align-items:center;gap:8px;width:100%;min-height:36px;padding:0 4px;border-radius:10px;text-align:left}',
'.pkday:hover{background:var(--card2)}.pkday[aria-disabled="true"]{cursor:default}.pkday svg{display:block;width:100%;height:14px}',
'.pkday .l{font-size:12px;font-weight:600;color:var(--ink3)}.pkday .m{text-align:right;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}.pkday .m small{font-size:11px;font-weight:500;color:var(--ink3)}',
'.dnav{margin-bottom:12px}.dnav button:disabled{opacity:.35}',
'.gchart{margin:0}.gchart svg{display:block;width:100%;height:auto;touch-action:pan-y;user-select:none;-webkit-user-select:none}',
'.ploader{height:196px;border-radius:16px;background:var(--card2)}',
'.rel{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:8px 14px;border-radius:18px;background:var(--card2);text-align:left}',
'.rel .nb{width:26px;height:26px;font-size:12px}.rel .stackn .nb{margin-left:-6px;box-shadow:0 0 0 2px var(--card2)}.rel .stackn .nb:first-child{margin-left:0}',
'.rel .rt{display:flex;flex-direction:column;gap:2px;min-width:0}.rel .rt b{font-size:14px;font-weight:650}.rel .rt span{font-size:12px;font-weight:600;color:var(--ink3)}',
'.rel > svg{margin-left:auto;color:var(--ink3);flex:none}',
'.hlink{display:flex;align-items:center;justify-content:center;gap:6px;height:44px;width:100%;font-size:14px;font-weight:600;color:var(--cav)}',
'.lamp{flex:none;width:28px;height:28px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 8px color-mix(in srgb,var(--ok) 18%,transparent)}.lamp.on{background:var(--over);box-shadow:0 0 0 8px color-mix(in srgb,var(--over) 20%,transparent)}',
'.obars{display:flex;flex-direction:column;gap:14px}.obar{display:flex;flex-direction:column;gap:8px}',
'.obar .ol{display:flex;justify-content:space-between;font-size:13px;font-weight:600}.obar .ol span:first-child{color:var(--ink2)}',
'.obar .tr{position:relative;height:16px;border-radius:8px;background:var(--track);overflow:hidden}.obar .tr i{position:absolute;left:0;top:0;bottom:0;border-radius:8px}',
'.okchip{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 14px;border-radius:16px;font-size:14px;font-weight:600;color:var(--ok);background:color-mix(in srgb,var(--ok) 12%,transparent);align-self:flex-start}',
'.okchip.soon{color:var(--soonink);background:color-mix(in srgb,var(--soon) 16%,transparent)}',
'.sheet .tbig{margin-top:0}.sheet .trows{margin-top:0}',
/* v0.14 hours vehicles (a jet ski): hour-meter hero, season strip, dual-bar service rows */
'.hhero .herobody{display:flex;align-items:flex-end;justify-content:space-between;gap:12px}.season{order:2}',
'.hhero .herobody{flex-direction:row}.hmeter{display:flex;flex-direction:column;gap:6px;min-width:0}.hmeter b{font-size:52px;font-weight:300;letter-spacing:-.04em;line-height:1}.hmeter b small{font-size:18px;font-weight:500;color:var(--ink2);margin-left:4px;letter-spacing:0}',
'.hhero .hb{display:flex;gap:8px;flex:none}.hhero .hb button{height:44px;padding:0 16px;border-radius:22px;font-size:14px;font-weight:650;display:inline-flex;align-items:center;gap:6px;background:var(--card2);color:var(--ink)}',
'.hhero .hb button.go{background:var(--ink);color:var(--ground)}.hhero .hb svg{width:16px;height:16px}',
'.season .sh{display:flex;justify-content:space-between;align-items:baseline}.season .sh b{font-size:15px;font-weight:650;color:var(--cav)}.season .sh b.warn{color:var(--soonink)}',
'.season svg{display:block;width:100%;height:auto;margin-top:10px}',
'.hrow{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:10px 4px;text-align:left;border-top:1px solid var(--track)}',
'.hrow:first-of-type{border-top:0}.hrow .nm{display:flex;flex-direction:column;min-width:0;flex:1}.hrow .nm b{font-size:15px;font-weight:650}',
'.hbars{display:flex;flex-direction:column;gap:4px;margin-top:7px;max-width:170px}.hbars span{position:relative;height:5px;border-radius:3px;background:var(--track);overflow:hidden}',
'.hbars i{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:var(--track)}.hbars i.lead{background:var(--cav)}.hbars i.lead.soon{background:var(--soon)}.hbars i.lead.over{background:var(--over)}',
'.hrow .hv{margin-left:auto;text-align:right;font-size:20px;font-weight:400;letter-spacing:-.02em;white-space:nowrap}.hrow .hv small{display:block;font-size:11px;font-weight:650;letter-spacing:.04em;text-transform:uppercase;color:var(--ink3)}',
'.hrow .hv.over{color:var(--over)}.hrow .hv.soon{color:var(--soonink)}',
'.hbig{display:flex;flex-direction:column;gap:16px;margin:4px 0 18px}.hbig .obar .ol span:last-child{color:var(--ink)}',
'.hbig .foot{display:flex;justify-content:space-between;font-size:11.5px;font-weight:600;color:var(--ink3)}',
/* receipts */
'.rslot{display:flex;gap:10px;overflow-x:auto;padding:2px 2px 6px;margin-bottom:12px}',
'.rthumb{flex:none;width:72px;height:96px;border-radius:12px;background:var(--card2);overflow:hidden;display:grid;place-items:center;color:var(--ink3);box-shadow:0 1px 3px rgba(16,24,40,.18)}',
'.rthumb img{width:100%;height:100%;object-fit:cover;display:block}.rthumb b{font-size:11px;font-weight:700}',
'.radd{flex:1;min-width:150px;min-height:96px;display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:18px;border:2px dashed var(--ink3);color:var(--cav);font-size:15px;font-weight:650;cursor:pointer;position:relative}',
'.radd.sm{flex:none;min-width:72px;width:72px;justify-content:center;padding:0;border-radius:12px}',
'.radd input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}',
'.radd .ri{flex:none;width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:color-mix(in srgb,var(--cav) 14%,transparent)}',
'.radd.busy{opacity:.55;pointer-events:none}',
'.rmark{flex:none;width:26px;height:26px;border-radius:9px;display:inline-grid;place-items:center;background:color-mix(in srgb,var(--cav) 14%,transparent);color:var(--cav);margin-left:4px}',
'.rview img{display:block;width:100%;height:auto;border-radius:14px;background:var(--card2)}',
].join('\n');

var I = {
  chev: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  gear: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><path d="M6 8v8M12 8v8M18 8v4H6"/></svg>',
  drop: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/></svg>',
  pin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
  tire: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke-width="1.8"/><circle cx="10" cy="10" r="3.2" stroke-width="1.6"/></svg>',
  down: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  odo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 14l4-5"/></svg>',
  plus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  map: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18h18M7 18l3-12M17 18l-3-12M12 7v2M12 12v2"/></svg>',
  list: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>',
  log: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3h8l4 4v14H4V3z"/><path d="M8 11h8M8 15h6"/></svg>',
  q: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9.2 9a3 3 0 1 1 4 2.8c-.8.4-1.2 1-1.2 1.8V15M12 18.5v.5"/></svg>',
  truck: '<svg width="34" height="20" viewBox="0 0 24 14" fill="currentColor" aria-hidden="true"><path d="M1 10V7.5l2-.6L5.2 3h5.6l1.4 3H23v4z"/><circle cx="6" cy="11" r="2.4" fill="var(--card)" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="11" r="2.4" fill="var(--card)" stroke="currentColor" stroke-width="1.6"/></svg>',
  car: '<svg width="34" height="20" viewBox="0 0 24 14" fill="currentColor" aria-hidden="true"><path d="M1 10V7.8l1.6-.9 3.6-.6L8.6 3.4h7.2l3.4 3 2.6.6L23 8.4V10z"/><circle cx="6" cy="11" r="2.4" fill="var(--card)" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="11" r="2.4" fill="var(--card)" stroke="currentColor" stroke-width="1.6"/></svg>',
  fuel: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M4 10h11M15 8l3 2v7a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>',
  batt: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="7" width="18" height="12" rx="2"/><path d="M7 7V5M17 7V5M7 13h3M15.5 11.5v3M14 13h3"/></svg>',
  trim: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 12h16M12 4v16"/><circle cx="9" cy="12" r="2.5" fill="currentColor"/></svg>',
  flag: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  gauge: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l3.5-5.5"/></svg>',
  engine: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h2V8h4V6h4v2h2l2 2h2v6h-2l-2 2H8l-2-2H4z"/></svg>',
  receipt: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/></svg>',
  camera: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 13V9M10 3h4"/></svg>',
  cal: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  temp: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/></svg>'
};

var RANK = { over: 0, soon: 1, nolog: 2, ok: 3 };
/* Every tile kind: its sheet title and icon. A kind without a _ts_<kind> sheet fails the tests. */
var DRV_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M3.4 10.6c5.5-1.6 11.7-1.6 17.2 0M10.6 13.9 8.6 20.2M13.4 13.9l2 6.3"/></svg>';
var TT = { fuel: ['Fuel', I.fuel], economy: ['Economy', I.gauge], battery: ['Battery', I.batt], codes: ['Engine', I.engine],
  trim: ['Fuel trim', I.trim], pace: ['Pace', I.odo], since_clear: ['Engine', I.flag], coolant: ['Coolant', I.temp],
  trans: ['Transmission', I.gear], oil: ['Oil', I.drop], parked: ['Parked', I.pin],
  driving: ['Driving', DRV_ICON] };
/* A drive's bar: 50 is the floor (a rough drive), 100 the full height. */
function dvh(score, px) { return Math.max(4, Math.round((score - 50) / 50 * px)); }
var GROUPS = [['over', 'Overdue'], ['soon', 'Soon'], ['nolog', 'No record'], ['ok', 'Good']];

/* Toyota TRD Off-Road 16": six gunmetal spokes, a machined bar and split arrowhead on each,
   dark pockets, silver lip and cap. Drawn once around (0,0) in the tire's units; colours are
   the wheel's own, the same in both themes. */
var TRD_WHEEL = (function () {
  var f = function (n) { return Math.round(n * 10) / 10; }, TAU = Math.PI * 2;
  var Q = function (r, a) { return f(r * Math.sin(a)) + ' ' + f(-r * Math.cos(a)); };
  var S = function (r, a, o) { return f(r * Math.sin(a) + o * Math.cos(a)) + ' ' + f(-r * Math.cos(a) + o * Math.sin(a)); };
  var poly = function (p) { return 'M' + p.join(' L') + ' Z '; };
  var g = '', s = '', d = '';
  for (var i = 0; i < 6; i++) {
    var a = i / 6 * TAU;
    g += poly([S(4.6, a, -2.4), S(9.2, a, -2.2), Q(14.2, a - 0.42), Q(14.2, a - 0.08), S(11.4, a, 0), Q(14.2, a + 0.08), Q(14.2, a + 0.42), S(9.2, a, 2.2), S(4.6, a, 2.4)]);
    s += poly([S(5.4, a, -0.9), S(9.6, a, -0.9), S(9.6, a, 0.9), S(5.4, a, 0.9)]);
    s += poly([Q(9.4, a), Q(14.1, a + 0.36), Q(14.1, a + 0.22), Q(11.2, a + 0.02), Q(11.2, a - 0.02), Q(14.1, a - 0.22), Q(14.1, a - 0.36)]);
    d += poly([Q(11.6, a), Q(14.0, a + 0.07), Q(14.0, a - 0.07)]);
  }
  return '<circle r="15.6" fill="#0F1114"/><circle r="14.9" fill="none" stroke="#9AA2AB" stroke-width="1.3"/><circle r="13.9" fill="none" stroke="#2E3338" stroke-width=".7"/>' +
    '<path d="' + g + '" fill="#4B5159"/><path d="' + s + '" fill="#BCC3CB"/><path d="' + d + '" fill="#2A2E33"/>' +
    '<circle r="5.2" fill="#4B5159" stroke="#2A2E33" stroke-width=".6"/><circle r="2.7" fill="#C9CFD6"/><circle r="1.1" fill="#7A8594"/>';
})();

/* Kona N Line 18": ten slim gunmetal spokes twisted into a pinwheel, each forking near the
   rim, a machined bright edge down one side, dark pockets, thin lip and a small cap. */
var CAR_WHEEL = (function () {
  var f = function (n) { return Math.round(n * 10) / 10; }, TAU = Math.PI * 2;
  var Q = function (r, a) { return f(r * Math.sin(a)) + ' ' + f(-r * Math.cos(a)); };
  var poly = function (p) { return 'M' + p.join(' L') + ' Z '; };
  var g = '', s = '';
  for (var i = 0; i < 10; i++) {
    var a = i / 10 * TAU, t = 0.4, m = a + t * 0.5;
    g += poly([Q(4.6, a - 0.22), Q(4.6, a + 0.22), Q(9.6, m + 0.13), Q(14.4, a + t + 0.2), Q(14.4, a + t + 0.06),
      Q(11.8, m + 0.06), Q(14.4, a + t - 0.04), Q(14.4, a + t - 0.17), Q(9.6, m - 0.13)]);
    s += poly([Q(5.2, a + 0.1), Q(5.2, a + 0.19), Q(9.6, m + 0.12), Q(14.2, a + t + 0.19), Q(14.2, a + t + 0.12), Q(9.6, m + 0.05)]);
  }
  var lug = '';
  for (var j = 0; j < 5; j++) lug += '<circle cx="' + f(3.1 * Math.sin(j / 5 * TAU)) + '" cy="' + f(-3.1 * Math.cos(j / 5 * TAU)) + '" r=".45" fill="#23272C"/>';
  return '<circle r="15.6" fill="#141619"/><circle r="15" fill="none" stroke="#8F979F" stroke-width="1.1"/><circle r="14.3" fill="#1C1F23"/>' +
    '<path d="' + g + '" fill="#555C65"/><path d="' + s + '" fill="#C3C9D0"/>' +
    '<circle r="4.9" fill="#555C65" stroke="#2A2E33" stroke-width=".5"/>' + lug + '<circle r="1.8" fill="#C9CFD6"/><circle r=".8" fill="#6F7884"/>';
})();


function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function fmt(n) { return n == null ? '—' : Math.round(Number(n)).toLocaleString('en-US'); }
function k(n) { return n % 1000 === 0 ? (n / 1000) + 'k' : fmt(n); }
/* The schedule's unit, set at the top of every render: whole miles, or engine hours to a
   tenth (a jet ski's hour meter reads 42.6). du() is a reading, dk() an interval with its unit. */
var UNIT = 'mi';
function du(n) {
  if (n == null) return '—';
  if (UNIT !== 'h') return fmt(n);
  return (Math.round(Number(n) * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });
}
function dk(n) { return UNIT === 'h' ? du(n) + ' h' : k(n); }
function ul() { return UNIT === 'h' ? 'h' : 'mi'; }
function pd(s) { var p = String(s || '').split('-'); return p.length === 3 ? new Date(+p[0], +p[1] - 1, +p[2]) : null; }
function dshort(s) { var d = pd(s); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'; }
/* A date within ~10 months reads as "Dec 8"; further out the day is noise and the year is the point. */
function dmonth(s) {
  var d = pd(s);
  if (!d) return '';
  var far = (d.getTime() - Date.now()) / 86400000 > 300;
  return d.toLocaleDateString('en-US', far ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });
}
/* Seconds since HA last heard the entity (last_reported moves on a repeat of the same value). */
function fresh(st, sec) {
  if (!st) return false;
  var t = new Date(st.last_reported || st.last_updated).getTime();
  return isFinite(t) && Date.now() - t < (sec || 180) * 1000;
}
/* "Jun 12 ’26": a log date on one line at phone width. */
function dyear(s) { var d = pd(s); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ’' + String(d.getFullYear()).slice(2) : '—'; }
/* The LOCAL day an instant fell on: "2026-12-06T00:14Z" is Dec 5 in Virginia, and slicing the
   ISO string reads it as Dec 6. */
function dlocal(iso) { var d = new Date(iso); return isFinite(d.getTime()) ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : ''; }
function hm(ms) { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
function hdur(sec) { var m = Math.round(sec / 60); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
/* The card saw the day from its start (its first reading within the first hour). A day it began
   part-way through does not know the morning: its miles are a floor, and none is not zero. */
function dwhole(x) { var a = pd(x.d); return !!a && x.from != null && x.from * 1000 <= a.getTime() + 3600000; }
function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function ago(iso) {
  if (!iso) return '';
  var m = (Date.now() - new Date(iso).getTime()) / 60000;
  if (!(m >= 0)) return '';
  if (m < 2) return 'now';
  if (m < 60) return Math.round(m) + 'm';
  if (m < 48 * 60) return Math.round(m / 60) + 'h';
  return Math.round(m / 1440) + 'd';
}
function num(st) {
  if (!st || st.state === 'unavailable' || st.state === 'unknown' || st.state === '') return null;
  var v = parseFloat(st.state);
  return isFinite(v) ? v : null;
}

/* Where the vehicle is parked. The dongle says WHEN the engine stopped but not where; the phone
   says where, but only about itself. The phone stands in for the vehicle only on a drive it was
   on: Bluetooth audio (the stereo or earbuds) while the engine ran, AND the phone itself moved.
   The place is read at the engine stopping, not when Bluetooth drops, because earbuds can stay
   in long after the walk away. Anything that cannot be shown is 'unknown', never a guess.
   Rows are [ms, number|null, state]. Spans are [place, from, to, street|null, why|null], place
   being 'drive', 'home', a zone name, 'away' or 'unknown'. */
function parkSpans(volt, audio, trk, place, now) {
  var Q = 10 * 60000, LAG = 5 * 60000;
  volt = volt || []; audio = audio || []; trk = trk || []; place = place || [];
  var ok = function (s) { return s != null && s !== 'unavailable' && s !== 'unknown' && s !== ''; };
  var at = function (rows, t) { var s = null; for (var i = 0; i < rows.length && rows[i][0] <= t; i++) s = rows[i][2]; return s; };
  /* A geofence and the street lookup both trail the stop by a minute or two. */
  var zoneAt = function (t) {
    var s = at(trk, t);
    if (s === 'not_home') for (var i = 0; i < trk.length; i++) if (trk[i][0] > t && trk[i][0] <= t + LAG && ok(trk[i][2]) && trk[i][2] !== 'not_home') return trk[i][2];
    return s;
  };
  var streetAt = function (t) {
    var s = at(place, t);
    for (var i = 0; i < place.length; i++) if (place[i][0] > t && place[i][0] <= t + LAG && ok(place[i][2])) { s = place[i][2]; break; }
    return ok(s) ? String(s).split('\n')[0] : null;
  };
  var runs = [];
  for (var i = 0; i < volt.length; i++) {
    if (volt[i][1] === null || volt[i][1] < 13.0) continue;
    var run = { a: volt[i][0], b: volt[i][0], stop: null, back: null, next: null, live: false };
    while (i + 1 < volt.length) {
      var n1 = volt[i + 1], n2 = volt[i + 2];
      if (n1[1] !== null && n1[1] >= 13.0 && n1[0] - run.b <= Q) { run.b = volt[++i][0]; continue; }
      /* One low reading between two running ones is a dip (a fan, a window motor), not a stop. */
      if (n1[1] !== null && n2 && n2[1] !== null && n2[1] >= 13.0 && n2[0] - run.b <= 90000) { i += 2; run.b = volt[i][0]; continue; }
      break;
    }
    var nx = volt[i + 1];
    if (nx && nx[1] !== null && nx[0] - run.b <= Q) run.stop = nx[0];          // heard it stop
    else if (!nx && now - run.b <= Q) run.live = true;                          // still running
    else for (var j = i + 1; j < volt.length; j++) if (volt[j][1] !== null) {  // went quiet running
      if (volt[j][1] < 13.0) run.back = volt[j][0]; else run.next = volt[j][0];
      break;
    }
    /* Quiet while running and back still running, nothing heard parked between: one drive,
       whose pieces arrive as the dongle hops networks. Past 45 minutes, call it two. */
    var pv = runs[runs.length - 1];
    if (pv && pv.next === run.a && run.a - pv.b <= 45 * 60000) { pv.b = run.b; pv.stop = run.stop; pv.back = run.back; pv.next = run.next; pv.live = run.live; }
    else runs.push(run);
  }
  var spans = [];
  runs.forEach(function (r, k) {
    /* A drive whose stop went unheard lasts until the dongle is heard again. */
    var end = r.stop || r.back || r.b, upto = runs[k + 1] ? runs[k + 1].a : now;
    var hi = r.stop || r.back || r.next || now;
    spans.push(['drive', r.a, r.live ? now : end, null, null]);
    if (r.live) return;
    var bt = false, btEnd = null;
    for (var m = 0; m < audio.length; m++) {
      var t0 = audio[m][0], t1 = audio[m + 1] ? audio[m + 1][0] : now;
      if (/bluetooth|carplay/i.test(audio[m][2] || '') && t0 <= hi && t1 >= r.a) { bt = true; btEnd = t1; }
    }
    var moved = false;
    for (var n = 1; n < trk.length; n++) if (trk[n][0] >= r.a - Q && trk[n][0] <= hi + Q && trk[n][2] !== trk[n - 1][2]) { moved = true; break; }
    /* Heard it stop; else the dongle's first word afterwards; else, last resort, Bluetooth dropping. */
    var anchor = r.stop || r.back || (bt ? Math.min(btEnd, r.next || now) : null);
    var p = 'unknown', street = null, why = null;
    if (!bt) why = 'no Bluetooth on the drive';
    else if (!moved) why = 'the phone stayed put';
    else if (!anchor) why = 'the stop was not heard';
    else {
      var z = zoneAt(anchor);
      if (!ok(z)) why = 'the phone had no location';
      else if (z === 'not_home') { p = 'away'; street = streetAt(anchor); }
      else p = z;
    }
    spans.push([p, end, upto, street, why]);
  });
  return spans;
}
function parkLabel(p) { return p === 'home' ? 'Home' : p === 'away' ? 'Away' : p === 'unknown' ? 'Unknown' : p === 'drive' ? 'Driving' : p; }
/* Home full, any other zone (Work) a step lighter, away lighter still, unknown hatched. */
function parkFill(p, hid) {
  return p === 'home' ? 'var(--cav)' : p === 'away' ? 'color-mix(in srgb,var(--cav) 30%,var(--track))' : p === 'unknown' ? 'url(#' + hid + ')' :
    p === 'drive' ? 'var(--ink3)' : 'color-mix(in srgb,var(--cav) 62%,var(--track))';
}
function parkHatch(hid) {
  return '<defs><pattern id="' + hid + '" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--track)"/><rect width="2.5" height="6" fill="var(--hatch)"/></pattern></defs>';
}

class GaragePanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._data = null;
    this._zone = null;
    this._sheet = null;
    this._img = null;
    this._imgFor = null;
    this._lastKnown = {};
    this._showAll = false;
    this._armed = null;
    this._err = '';
    /* Which vehicle: ?vehicle=<name or id> wins (the dashboard links that way), then the last one picked. */
    this._entry = null;
    try { this._entry = new URLSearchParams(location.search).get('vehicle') || localStorage.getItem('garage.vehicle'); } catch (e) { this._entry = null; }
  }

  set hass(h) {
    var first = !this._hass;
    this._hass = h;
    var dark = !!(h.themes && h.themes.darkMode);
    if (dark !== this.hasAttribute('dark')) { this.toggleAttribute('dark', dark); if (!first) this._loadImage(); }
    if (first) { this._mount(); this._load(); return; }
    var v = this._data && this._data.vehicle;
    if (!v) return;
    var src = h.states[v.odometer_entity];
    var sig = src ? src.state : '';
    if (sig !== this._odoSig) { this._odoSig = sig; this._soon(); }
    var tc = (this._data.settings && this._data.settings.tires) || {};
    var tsig = Object.keys(tc.psi || {}).map(function (k) { var x = h.states[tc.psi[k]]; return x ? x.state : ''; }).join('|');
    if (tsig !== this._tireSig) { var had = this._tireSig != null; this._tireSig = tsig; if (had) this._soon(); }
    var run = this._running();
    if (run !== this._runSig) { this._runSig = run; this._render(); return; }
    this._paintTiles();
  }
  get hass() { return this._hass; }
  set narrow(n) { this._narrow = n; if (this._root) this._render(); }
  set panel(p) { this._panel = p; }

  connectedCallback() {
    var self = this;
    requestAnimationFrame(function () {
      var top = self.getBoundingClientRect().top;
      self.style.setProperty('--g-top', Math.max(0, Math.round(top)) + 'px');
    });
    if (!this._poll) this._poll = setInterval(function () { if (!document.hidden) self._load(); }, 60000);
    /* HA keeps the panel element between visits, so a second tap from the dashboard
       (the Kona after the Tacoma) arrives as a navigation, not a new element. */
    if (!this._onNav) {
      this._onNav = function () { self._fromUrl(); };
      window.addEventListener('location-changed', this._onNav);
    }
    this._fromUrl();
    if (this._root) this._houseBar();
  }

  _fromUrl() {
    var want = null;
    try { want = new URLSearchParams(location.search).get('vehicle'); } catch (e) { want = null; }
    if (!want || !this._hass) return;
    var vs = (this._data && this._data.vehicles) || [];
    var hit = vs.find(function (x) { return x.entry_id === want || String(x.name).toLowerCase() === want.toLowerCase(); });
    var cur = this._data && this._data.vehicle;
    if (cur && hit && hit.entry_id === cur.entry_id) return;
    this._entry = hit ? hit.entry_id : want;
    this._zone = null; this._showAll = false;
    if (this._sheet) this._close();
    this._load();
  }
  disconnectedCallback() {
    clearInterval(this._poll); this._poll = null;
    if (this._onNav) { window.removeEventListener('location-changed', this._onNav); this._onNav = null; }
    if (this._bar) { this._bar.remove(); this._bar = null; }
  }

  _mount() {
    /* @font-face is ignored inside a shadow root, so the font is linked from the page. */
    if (!document.getElementById('garage-font')) {
      var l = document.createElement('link');
      l.id = 'garage-font'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Geist:wght@200..700&display=swap';
      document.head.appendChild(l);
    }
    this.shadowRoot.innerHTML = '<style>' + CSS + '</style><div class="scroll"><div class="app" id="root"></div></div><div id="sheetwrap"></div><div id="toastwrap"></div>';
    this._root = this.shadowRoot.getElementById('root');
    this._sw = this.shadowRoot.getElementById('sheetwrap');
    this._tw = this.shadowRoot.getElementById('toastwrap');
    var self = this;
    this.shadowRoot.addEventListener('click', function (e) { self._click(e); });
    this.shadowRoot.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.dataset && t.dataset.rfor) self._uploadReceipt(t);
    });
    this._bindScrub();
    if (window.ResizeObserver) new ResizeObserver(function () { self._layoutPills(); }).observe(this._root);
  }

  _soon() {
    var self = this;
    clearTimeout(this._soonT);
    this._soonT = setTimeout(function () { self._load(); }, 2500);
  }

  async _load() {
    try {
      var entry = this._entry || (this._data && this._data.vehicle ? this._data.vehicle.entry_id : undefined);
      var msg = { type: 'garage/get' };
      if (entry) msg.entry_id = entry;
      var d;
      try { d = await this._hass.callWS(msg); } catch (e) {
        if (!entry) throw e;
        this._entry = null;                       // a remembered vehicle that is gone: fall back to the first
        d = await this._hass.callWS({ type: 'garage/get' });
      }
      this._data = d;
      this._err = '';
    } catch (e) {
      this._err = (e && e.message) || 'Garage did not answer.';
    }
    this._render();
    this._loadImage();
    this._loadLastKnown();
    this._loadPark();
    this._loadMotion();
  }

  async _loadImage() {
    var v = this._data && this._data.vehicle;
    /* Dark theme asks for the night drawing; the server falls back to the day one. */
    var key = v && (v.entry_id + (this.hasAttribute('dark') ? ':night' : ''));
    if (!v || this._imgFor === key) return;
    this._imgFor = key;
    this._img = null;
    try {
      var r = await this._hass.fetchWithAuth('/api/garage/' + v.entry_id + '/image' + (key.slice(-6) === ':night' ? '?night=1' : ''));
      if (!r.ok || this._imgFor !== key) { this._render(); return; }
      var url = URL.createObjectURL(await r.blob());
      if (this._imgFor !== key) return;   // switched vehicles or theme while it loaded
      this._img = url;
      this._render();
    } catch (e) { /* no picture is fine */ }
  }

  /* A sensor that is asleep with the vehicle: show its last real reading with its age,
     never a zero and never a blank that looks like one. */
  async _loadLastKnown() {
    var ents = this._tileEntities().filter(function (id) { return num(this._hass.states[id]) === null; }, this);
    ents = ents.filter(function (id) { return !this._lastKnown[id]; }, this);
    if (!ents.length) return;
    var start = new Date(Date.now() - 10 * 86400000).toISOString();
    var end = new Date().toISOString();
    try {
      var res = await this._hass.callApi('GET', 'history/period/' + start + '?filter_entity_id=' + ents.join(',') +
        '&end_time=' + encodeURIComponent(end) + '&minimal_response&no_attributes');
      (res || []).forEach(function (series) {
        for (var i = series.length - 1; i >= 0; i--) {
          var v = parseFloat(series[i].state);
          if (isFinite(v)) {
            var id = series[0].entity_id;
            this._lastKnown[id] = { v: v, at: series[i].last_changed || series[i].last_updated };
            break;
          }
        }
      }, this);
      this._paintTiles();
    } catch (e) { /* tiles stay hatched */ }
  }

  async _loadPark() {
    var v = this._data && this._data.vehicle;
    var t = ((this._data && this._data.settings && this._data.settings.tiles) || []).filter(function (x) { return x.kind === 'parked'; })[0];
    if (!v || !v.battery_entity || !t || !t.phone || !t.audio) { this._parkNow = null; return; }
    try {
      var h = await this._hist([v.battery_entity, t.audio, t.phone, t.place], 8);
      var sp = parkSpans(h[v.battery_entity], h[t.audio], h[t.phone], t.place ? h[t.place] : [], Date.now())
        .filter(function (x) { return x[0] !== 'drive'; });
      this._parkNow = sp[sp.length - 1] || false;      // false: read, and no stop this week
      this._paintTiles();
    } catch (e) { /* the tile stays hatched */ }
  }


  _tileEntities() {
    var s = (this._data && this._data.settings) || {};
    var out = [];
    (s.tiles || []).forEach(function (t) {
      if (t.entity) out.push(t.entity);
      (t.entities || []).forEach(function (e) { out.push(e); });
      [t.mil, t.count, t.since].forEach(function (e) { if (e) out.push(e); });
    });
    return out;
  }

  /* Is the engine running? WiCAN holds every ECU reading at its last value after shutdown, and
     its ecu_online flag stays "on" while the dongle sleeps, so neither can say. The dongle's own
     supply voltage can: above 13 V is the alternator, and it is only believed while fresh. */
  _running() {
    var v = this._data && this._data.vehicle;
    if (!v || !this._hass) return false;
    if (v.battery_entity) {
      var b = this._hass.states[v.battery_entity], bv = num(b);
      return bv !== null && bv >= 13.0 && fresh(b);
    }
    return num(this._hass.states[v.odometer_entity]) !== null && fresh(this._hass.states[v.odometer_entity]);
  }

  _reading(id) {
    var st = this._hass.states[id];
    var v = num(st);
    var veh = this._data && this._data.vehicle;
    /* The dongle's own sensors are live while it is awake; ECU readings only while the engine runs. */
    var live = veh && id === veh.battery_entity ? fresh(st) : this._running();
    if (v !== null) return { v: v, unit: st.attributes.unit_of_measurement, live: live, at: st.last_updated };
    var lk = this._lastKnown[id];
    if (lk) return { v: lk.v, unit: st && st.attributes.unit_of_measurement, live: false, at: lk.at };
    return null;
  }

  /* ------------------------------------------------------------------ render */
  _render() {
    if (!this._root) return;
    var d = this._data;
    this._houseBar();
    if (!d) {
      this._root.innerHTML = (this._err ? '<div class="banner">' + esc(this._err) + '</div>' : '');
      return;
    }
    if (!d.vehicle) {
      this._root.innerHTML = '<div class="title"><h1>Garage</h1></div><div class="card">Add a vehicle under Settings → Devices &amp; services → Garage.</div>';
      return;
    }
    var v = d.vehicle;
    UNIT = (v.schedule && v.schedule.unit) || 'mi';
    var src = this._hass.states[v.odometer_entity];
    var live = this._running();
    /* The stored date first: a Home Assistant restart re-stamps last_updated, and a truck
       that has sat for three days would read as parked since the restart. */
    var asOf = v.odometer_as_of || (src && num(src) !== null ? src.last_updated : null);
    var html = '';
    if (UNIT === 'h') {
      /* Engine hours, typed off the gauge: the hero carries the reading, so the title is just the name. */
      html += '<div class="title"><h1>' + esc(v.name) + '</h1></div>';
    } else if (v.odometer_entity) {
      html += '<div class="title"><h1>' + esc(v.name) + '</h1><div class="odo">' + I.odo + (v.odometer == null ? 'No odometer reading yet' : fmt(v.odometer) + ' mi') +
        '<span class="live' + (live ? '' : ' off') + '" title="' + (live ? 'Running' : 'Parked') + '"></span>' +
        (!live && asOf ? '<span class="mini">parked ' + esc(ago(asOf)) + '</span>' : '') + '</div></div>';
    } else {
      /* No sensor: the mileage is whatever was last typed in (or logged), dated, never a guess. */
      html += '<div class="title"><h1>' + esc(v.name) + '</h1><div class="odo">' + I.odo + (v.odometer == null ? 'No mileage yet' : fmt(v.odometer) + ' mi') +
        (v.odometer != null && v.odometer_as_of ? '<span class="mini">as of ' + esc(dmonth(String(v.odometer_as_of).slice(0, 10))) + '</span>' : '') +
        '<button class="odobtn" data-act="odo">' + (v.odometer == null ? 'Add mileage' : 'Update') + '</button></div></div>';
    }
    if (this._err) html += '<div class="banner">' + esc(this._err) + '</div>';
    if (v.error) html += '<div class="banner">' + esc(v.error) + '</div>';
    else if (v.storage && v.storage.mounted === false) html += '<div class="banner">The garage folder isn\'t mounted, so nothing can be logged right now.</div>';
    if (UNIT === 'h') {
      html += '<div class="cols"><div class="col">' + this._hhero(v) + this._season(v) + '</div><div class="col">' +
        this._hlist(v) + this._logCard(d.log || []) + '</div></div>';
    } else {
      html += '<div class="cols"><div class="col">' + this._hero(v) + this._tiresCard(v) + this._tiles() + this._road(v) + '</div><div class="col">' +
        this._list(v) + this._logCard(d.log || []) + '</div></div>';
    }
    var y = this.shadowRoot.querySelector('.scroll').scrollTop;
    this._root.innerHTML = html;
    this.shadowRoot.querySelector('.scroll').scrollTop = y;
    this._paintTiles();
    this._layoutPills();
    if (this._sheet && (this._sheet.kind === 'item' || this._sheet.kind === 'poster' || this._sheet.kind === 'tire')) this._renderSheet(true);
  }

  /* The house bar: Home, one tab per vehicle, Apps. A tab's badge is that vehicle's overdue
     count. HA sets narrow before the first garage/get answers: no data yet is just no tabs. */
  _houseBar() {
    if (!this.isConnected || !window.PurdyHouse) return;
    var self = this, d = this._data, vs = (d && d.vehicles) || [], dark = this.hasAttribute('dark');
    var o = {
      root: this.shadowRoot, hass: this._hass, dark: dark, accent: dark ? '#8EA9C6' : '#46617E', surface: dark ? '#131925' : '#FFFFFF', z: 20,
      current: d && d.vehicle && d.vehicle.entry_id,
      tabs: vs.map(function (x) {
        var over = (x.summary || {}).over;
        var ic = x.unit === 'h' ? 'waves' : /tacoma|tundra|f-?\d50|silverado|sierra|ram|ranger|frontier|truck|pickup/i.test(x.name + ' ' + (x.model || '')) ? 'car-pickup' : 'car-side';
        return { key: x.entry_id, label: x.name, icon: 'mdi:' + ic, badge: over || '' };
      }),
      onTab: function (k) { self._veh(k); },
      onHA: function () { self.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true })); }
    };
    if (this._bar) this._bar.update(o); else this._bar = window.PurdyHouse.bar(o);
  }

  _veh(id) {
    if (this._data && this._data.vehicle && this._data.vehicle.entry_id === id) {
      if (this._sheet) this._close();
      this.shadowRoot.querySelector('.scroll').scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    this._entry = id;
    try { localStorage.setItem('garage.vehicle', id); } catch (e2) { /* per-device nicety only */ }
    this._zone = null; this._showAll = false; this._showGood = false; this._showNolog = false; this._stop = null;
    if (this._sheet) this._close();
    this._load();
  }

  _items() { return (this._data.vehicle.items || []).slice(); }
  _item(n) { return this._items().find(function (s) { return s.n === n; }); }
  _sched(n) { return this._data.vehicle.schedule.items.find(function (s) { return s.n === n; }); }

  _hero(v) {
    var s = v.summary || {};
    var hs = (this._data.settings && this._data.settings.hotspots) || {};
    var zones = v.schedule.zones || {};
    var items = this._items();
    var sel = this._zone;
    var spots = '', pills = '';
    var self = this;
    Object.keys(zones).forEach(function (z) {
      var pos = hs[z];
      if (!pos || !self._img) return;
      var its = items.filter(function (i) { return i.zone === z; });
      if (!its.length) return;
      var worst = its.reduce(function (a, b) { return RANK[b.status] < RANK[a] ? b.status : a; }, 'ok');
      var due = its.filter(function (i) { return i.status !== 'ok'; }).length;
      /* A dot for every zone made the good and the never-logged ones unreadable noise: only
         what needs doing (or the zone you picked) is marked on the picture. */
      if (worst !== 'over' && worst !== 'soon' && sel !== z) return;
      spots += '<button class="hs ' + worst + (sel === z ? ' sel' : '') + '" style="left:' + pos[0] + '%;top:' + pos[1] + '%" data-act="zone" data-z="' + esc(z) +
        '" aria-pressed="' + (sel === z) + '" aria-label="' + esc(zones[z]) + ', ' + due + ' need attention"><i></i></button>';
      /* Only what needs doing is named on the photo (plus the one you picked); a name on every dot is a parts diagram. */
      if (worst === 'over' || worst === 'soon' || sel === z) {
        pills += '<button class="pill ' + worst + '" data-act="zone" data-z="' + esc(z) + '" data-x="' + pos[0] + '" data-y="' + pos[1] + '" tabindex="-1" aria-hidden="true"><i></i>' +
          esc(zones[z]) + (due > 1 ? ' · ' + due : '') + '</button>';
      }
    });
    var pair = function (n, l, c, minor) { return '<span class="bn' + (minor ? ' minor' : '') + '"><span class="n ' + c + '">' + esc(n) + '</span><span class="l">' + esc(l) + '</span></span>'; };
    var byRank = function (a, b) { return RANK[a.status] - RANK[b.status] || (a.remaining == null ? 0 : a.remaining) - (b.remaining == null ? 0 : b.remaining); };
    var big, chips;
    var fresh0 = this._fresh0();
    if (sel && zones[sel]) {
      var its = items.filter(function (i) { return i.zone === sel; }).sort(byRank);
      var due = its.filter(function (i) { return i.status !== 'ok'; });
      big = pair(due.length, zones[sel], due.length ? 'c-' + due[0].status : 'c-ok');
      chips = its;
    } else if (s.over || s.soon) {
      big = (s.over ? pair(s.over, 'overdue', 'c-over') : '') + (s.soon ? pair(s.soon, 'soon', 'c-soon', !!s.over) : '');
      /* No chips: the map's next visits and the list already name these, a third time is noise. */
      chips = [];
    } else if (fresh0) {
      /* Nothing has a record yet (a new vehicle): not "all good", and not "6,750 mi to Plugs"
         either, which only means plugs are the first item whose due point is known. */
      big = pair(s.nolog, 'never logged', 'c-nolog');
      chips = [];
    } else {
      big = pair(s.next ? fmt(s.next.remaining) : '—', s.next ? 'mi to ' + s.next.short : 'all good', 'c-ok');
      chips = [];
    }
    var chipHtml = chips.map(function (i) {
      return '<button class="ichip" data-act="item" data-n="' + i.n + '"><span class="nb ' + i.status + '">' + i.n + '</span>' + esc(i.short) + '</button>';
    }).join('');
    var pic = this._img ? '<img src="' + this._img + '" alt="' + esc(v.name) + '">' : '<div class="noimg">' + this._glyph() + '</div>';
    return '<section class="card hero"><div class="garage">' + pic + spots + pills + '</div><div class="herobody">' +
      '<div class="bignum">' + big + '</div>' +
      (chipHtml ? '<div class="chips">' + chipHtml + '</div>' : '') +
      (!sel && fresh0
        ? '<div class="btns" style="grid-template-columns:1fr 1fr"><button class="pri" data-act="catchup">Catch up</button><button class="sec" data-act="log">' + I.plus + 'Log service</button></div>'
        : '<button class="pri" data-act="log">' + I.plus + 'Log service</button>') + '</div></section>';
  }

  /* ------------------------------------------------------------------ hours (jet ski)
     No dongle and no road: the hero is the picture and the hour meter, typed off the gauge. */
  _hhero(v) {
    var pic = this._img ? '<img src="' + this._img + '" alt="' + esc(v.name) + '">' : '<div class="noimg">' + this._glyph() + '</div>';
    var h = v.odometer;
    return '<section class="card hero hhero"><div class="garage">' + pic + '</div><div class="herobody">' +
      '<div class="hmeter"><span class="eyebrow">Hour meter</span><b>' + (h == null ? '—' : esc(du(h)) + '<small>h</small>') + '</b>' +
      (h != null && v.odometer_as_of ? '<span class="mini">as of ' + esc(dmonth(String(v.odometer_as_of).slice(0, 10))) + '</span>' : '') + '</div>' +
      '<div class="hb"><button data-act="odo" aria-label="Log hours">' + I.plus + 'Hours</button><button class="go" data-act="log">Log</button></div></div></section>';
  }

  /* The year as a strip: the months it is on the water (settings "season", default May–September),
     a tick where it was last winterized, and today. Out of season it reads Stored once winterized. */
  _season(v) {
    var se = (this._data.settings && this._data.settings.season) || [5, 9];
    var a = Math.max(1, Math.min(12, +se[0] || 5)), b = Math.max(a, Math.min(12, +se[1] || 9));
    var now = new Date(), m = now.getMonth() + 1;
    var w = this._items().find(function (i) { return i.id === 'winterize'; });
    var wd = w && w.last_date ? pd(w.last_date) : null;
    var fresh = wd && (now - wd) < 330 * 86400000;
    var inSeason = m >= a && m <= b;
    var word = inSeason ? 'On the water' : fresh ? 'Stored' : 'Not winterized';
    var W = 354, cx = function (mo) { return 15 + (mo - 1) * (W - 30) / 11; };
    var svg = '<svg viewBox="0 0 354 58" role="img" aria-label="Season ' + a + ' to ' + b + (fresh ? ', winterized ' + esc(dshort(w.last_date)) : '') + '">' +
      '<rect x="0" y="18" width="354" height="12" rx="6" fill="var(--track)"/>' +
      '<rect x="' + (cx(a) - 12).toFixed(1) + '" y="18" width="' + (cx(b) - cx(a) + 24).toFixed(1) + '" height="12" rx="6" fill="color-mix(in srgb,var(--cav) 55%,transparent)"/>';
    if (fresh) {
      var wx = cx(wd.getMonth() + 1);
      svg += '<circle cx="' + wx.toFixed(1) + '" cy="24" r="7" fill="var(--cav)"/><path d="M' + (wx - 3.5).toFixed(1) + ' 24l2.5 2.5 4.5-5" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    var tx = cx(m);
    svg += '<line x1="' + tx.toFixed(1) + '" y1="8" x2="' + tx.toFixed(1) + '" y2="40" stroke="var(--ink)" stroke-width="2"/><circle cx="' + tx.toFixed(1) + '" cy="8" r="3" fill="var(--ink)"/>';
    'JFMAMJJASOND'.split('').forEach(function (c, i) {
      svg += '<text x="' + cx(i + 1).toFixed(1) + '" y="54" text-anchor="middle" font-size="10.5" font-weight="' + (i + 1 === m ? 700 : 600) + '" fill="' + (i + 1 === m ? 'var(--ink)' : 'var(--ink3)') + '">' + c + '</text>';
    });
    svg += '</svg>';
    return '<section class="card season"><div class="sh"><span class="eyebrow">Season</span><b' + (!inSeason && !fresh ? ' class="warn"' : '') + '>' + word + '</b></div>' + svg + '</section>';
  }

  /* Hours OR months, whichever comes first: each row shows the closer one, and both bars,
     the leading one solid. Never-logged items fold into one row with Catch up. */
  _hlead(i) {
    var hf = i.interval && i.remaining != null ? 1 - i.remaining / i.interval : null;
    var tf = i.months && i.days_left != null ? 1 - i.days_left / (i.months * 30.44) : null;
    var lead = hf == null ? 't' : tf == null ? 'h' : (tf >= hf ? 't' : 'h');
    var val, unit;
    if (lead === 'h') {
      if (i.remaining < 0) { val = du(-i.remaining); unit = 'h over'; } else { val = du(i.remaining); unit = 'hours'; }
    } else {
      var d = i.days_left;
      if (d < 0) { var od = -d; val = od >= 60 ? String(Math.round(od / 30.44)) : String(od); unit = (od >= 60 ? 'mo' : 'days') + ' over'; }
      else if (d >= 60) { val = String(Math.round(d / 30.44)); unit = 'months'; }
      else { val = String(d); unit = d === 1 ? 'day' : 'days'; }
    }
    return { lead: lead, hf: hf, tf: tf, val: val, unit: unit };
  }

  _hlist(v) {
    var items = this._items();
    var live = items.filter(function (i) { return i.status !== 'nolog'; });
    var never = items.filter(function (i) { return i.status === 'nolog'; });
    var self = this;
    live.sort(function (a, b) {
      var la = self._hlead(a), lb = self._hlead(b);
      var fa = Math.max(la.hf || 0, la.tf || 0), fb = Math.max(lb.hf || 0, lb.tf || 0);
      return RANK[a.status] - RANK[b.status] || fb - fa || a.n - b.n;
    });
    var pct = function (f) { return Math.max(3, Math.min(100, (f || 0) * 100)).toFixed(0); };
    var html = '<section class="card list hlist" aria-label="Service items"><div class="hd"><span class="ico">' + I.list + '</span><span class="t">Service</span></div><div style="margin-top:4px">';
    live.forEach(function (i) {
      var L = self._hlead(i), cls = i.status === 'ok' ? '' : ' ' + i.status;
      var bars = '';
      if (i.months) bars += '<span title="Time"><i class="' + (L.lead === 't' ? 'lead' + cls : '') + '" style="width:' + pct(L.tf) + '%"></i></span>';
      if (i.interval) bars += '<span title="Hours"><i class="' + (L.lead === 'h' ? 'lead' + cls : '') + '" style="width:' + pct(L.hf) + '%"></i></span>';
      html += '<button class="hrow" data-act="item" data-n="' + i.n + '"><span class="nb ' + i.status + '">' + i.n + '</span><span class="nm"><b>' + esc(i.short) + '</b>' +
        '<span class="hbars">' + bars + '</span></span><span class="hv' + cls + '">' + esc(L.val) + '<small>' + esc(L.unit) + '</small></span></button>';
    });
    if (never.length) {
      var names = never.map(function (i) { return i.short; }).join(' · ');
      html += '<div class="fold" style="margin-top:8px"><button class="goodrow" data-act="nolog" aria-expanded="' + !!this._showNolog + '"><span class="gt"><b>' + never.length + ' never logged</b><span>' + esc(names) +
        '</span></span>' + I.down + '</button><button class="cu" data-act="catchup">Catch up</button></div>';
      if (this._showNolog) never.forEach(function (i) {
        html += '<button class="hrow" data-act="item" data-n="' + i.n + '"><span class="nb nolog">' + i.n + '</span><span class="nm"><b>' + esc(i.short) + '</b></span><span class="hv"><small>no log</small></span></button>';
      });
    }
    return html + '</div></section>';
  }

  /* Labels go where they cover neither a dot nor another label: above, below, then beside. */
  _layoutPills() {
    var g = this.shadowRoot.querySelector('.garage');
    if (!g) return;
    var W = g.clientWidth, H = g.clientHeight;
    if (!W || !H) return;
    var taken = [];
    g.querySelectorAll('.hs').forEach(function (d) { taken.push([d.offsetLeft + d.offsetWidth / 2 - 13, d.offsetTop + d.offsetHeight / 2 - 13, 26, 26]); });
    g.querySelectorAll('.pill').forEach(function (p) {
      var w = p.offsetWidth, h = p.offsetHeight;
      var x = +p.dataset.x / 100 * W, y = +p.dataset.y / 100 * H;
      var cands = [[x - w / 2, y - h - 14], [x - w / 2, y + 14], [x + 16, y - h / 2], [x - w - 16, y - h / 2], [x - w / 2, y - 2 * h - 20], [x - w / 2, y + h + 20]];
      var pick = null, first = null;
      for (var i = 0; i < cands.length && !pick; i++) {
        var l = Math.max(6, Math.min(W - w - 6, cands[i][0])), t = Math.max(6, Math.min(H - h - 6, cands[i][1]));
        if (!first) first = [l, t];
        var hit = taken.some(function (b) { return l < b[0] + b[2] + 4 && l + w + 4 > b[0] && t < b[1] + b[3] + 4 && t + h + 4 > b[1]; });
        if (!hit) pick = [l, t];
      }
      pick = pick || first;
      taken.push([pick[0], pick[1], w, h]);
      p.style.left = pick[0].toFixed(0) + 'px';
      p.style.top = pick[1].toFixed(0) + 'px';
      p.style.visibility = 'visible';
    });
  }

  /* A vehicle with nothing logged at all: every "next" it could name is only the next one it can see. */
  _fresh0() {
    var s = this._data.vehicle.summary || {};
    return !s.over && !s.soon && s.nolog > 0 && !((this._data && this._data.log) || []).length;
  }

  _road(v) {
    var odo = v.odometer;
    var head = '<div class="hd"><span class="ico">' + I.map + '</span><span class="t">Map</span>' +
      '<button class="chip" style="margin-left:auto" data-act="poster">Full map</button></div>';
    if (odo == null) return '<section class="card roadcard">' + head + '<div class="hatchbox" style="margin-top:14px;height:80px"></div></section>';
    var blind = this._fresh0();
    var start = Math.floor((odo - 15000) / 10000) * 10000;
    if (start < 0) start = 0;
    var end = start + 55000;
    var pct = function (m) { return Math.max(0, Math.min(100, (m - start) / (end - start) * 100)); };
    var byRank = function (a, b) { return RANK[a.status] - RANK[b.status] || a.due_at - b.due_at || a.n - b.n; };
    var items = this._items().filter(function (i) { return i.status !== 'nolog' && i.due_at != null; })
      .sort(function (a, b) { return a.due_at - b.due_at || a.n - b.n; });
    /* A VISIT is what you would do on one trip: everything overdue is one visit, and the rest group
       while due within 1,000 mi AND 30 days of the visit's first item. Grouping by how close the
       stacks sit on screen (9% of the strip, ~5k mi) once sold ten months of driving as one stop. */
    var visits = [];
    var over = items.filter(function (i) { return i.status === 'over'; });
    if (over.length) visits.push({ over: true, at: over[0].due_at, items: over });
    items.forEach(function (i) {
      if (i.status === 'over') return;
      var last = visits[visits.length - 1];
      var days = last && i.eta && last.eta ? (pd(i.eta) - pd(last.eta)) / 86400000 : 0;
      if (last && !last.over && i.due_at - last.at <= 1000 && days <= 30) last.items.push(i);
      else visits.push({ at: i.due_at, eta: i.eta, items: [i] });
    });
    visits.forEach(function (x) { x.items.sort(byRank); });
    var upcoming = visits.findIndex(function (x) { return !x.over; });
    /* Drawing is separate from meaning: visits whose stacks would touch share one stack, with a rule
       between them, because two stacks 10px apart are two targets nobody can hit. */
    var buckets = [];
    visits.forEach(function (x, vi) {
      var p = x.at > end ? 100 : pct(x.at);
      var b = buckets.find(function (y) { return Math.abs(y.p0 - p) < 9; });
      if (b) b.visits.push(vi); else buckets.push({ p0: p, p: p, visits: [vi] });
    });
    var odoP = pct(odo);
    buckets.forEach(function (b) { if (Math.abs(b.p - odoP) < 4) b.p = Math.min(100, odoP + 6); });
    /* Nudging a stop clear of the truck can push it into its neighbour: merge again where they now meet. */
    buckets.sort(function (a, b) { return a.p - b.p; });
    for (var bi0 = 1; bi0 < buckets.length; bi0++) {
      if (buckets[bi0].p - buckets[bi0 - 1].p < 9) { buckets[bi0 - 1].visits = buckets[bi0 - 1].visits.concat(buckets[bi0].visits); buckets.splice(bi0, 1); bi0--; }
    }
    buckets.forEach(function (b) { b.visits.sort(function (a, c) { return a - c; }); });
    var upB = buckets.findIndex(function (b) { return b.visits.indexOf(upcoming) >= 0; });
    var selB = this._stop != null && this._stop < buckets.length ? this._stop : (upB >= 0 ? upB : 0);
    var tall = 1, seps = 0;
    var stacks = buckets.map(function (b, bi) {
      var flat = [];
      b.visits.forEach(function (vi, k) { if (k) flat.push(null); visits[vi].items.forEach(function (i) { flat.push(i); }); });
      var total = flat.filter(Boolean).length, cap = total > 5 ? 4 : total, shown = [], n = 0;
      flat.forEach(function (i) { if (n >= cap) return; if (i) n++; else if (!n || n >= cap) return; shown.push(i); });
      while (shown.length && !shown[shown.length - 1]) shown.pop();
      var sp = shown.filter(function (i) { return !i; }).length;
      if (cap + (total > cap ? 1 : 0) + sp * 0.4 > tall + seps * 0.4) { tall = cap + (total > cap ? 1 : 0); seps = sp; }
      return '<div class="stk' + (bi === selB ? ' on' : '') + '" style="left:' + b.p.toFixed(1) + '%">' + shown.map(function (i) {
        return i ? '<button data-act="stop" data-b="' + bi + '" aria-label="' + esc(i.name) + '"><span class="nb ' + i.status + '">' + i.n + '</span></button>' : '<span class="vsep" aria-hidden="true"></span>';
      }).join('') + (total > cap ? '<button data-act="stop" data-b="' + bi + '" class="plusn" aria-label="' + (total - cap) + ' more">+' + (total - cap) + '</button>' : '') + '</div>';
    }).join('');
    var ticks = '';
    for (var m = start; m <= end; m += 10000) ticks += '<span class="tick" style="left:' + pct(m).toFixed(1) + '%">' + (m / 1000) + 'k</span>';
    var kk = function (x) { return (x / 1000).toFixed(x % 1000 ? 1 : 0) + 'k'; };
    var chips = function (its) {
      return '<div class="schips">' + its.map(function (i) {
        return '<button class="ichip" data-act="item" data-n="' + i.n + '"><span class="nb ' + i.status + '">' + i.n + '</span>' + esc(i.short) + '</button>';
      }).join('') + '</div>';
    };
    var row = function (x) {
      var when = x.over ? '<b>Overdue</b><span>since ' + kk(x.at) + '</span>'
        : x.eta ? '<b>' + esc(dmonth(x.eta)) + '</b><span>' + kk(x.at) + '</span>' : '<b>' + kk(x.at) + '</b>';
      return '<div class="visit"><div class="when">' + when + '</div>' + chips(x.items) + '</div>';
    };
    var stop = '';
    if (blind) {
      /* Nothing logged: the first item with a known due point is not the next stop, it is only the
         next one we can see. Say so, and leave the road ahead hatched (unknown), not clean. */
      var nk = visits[upcoming];
      stop = '<div class="stop"><div class="sh"><b>Next known</b>' + (nk ? '<span>' + kk(nk.at) + '</span>' : '') + '</div>' +
        (nk ? chips(nk.items) : '') + '<p class="unk">Everything else is unknown until you catch up.</p></div>';
    } else if (buckets.length) {
      var picked = this._stop != null && this._stop < buckets.length;
      var vs = picked ? buckets[selB].visits : visits.map(function (x, i) { return i; }).filter(function (i) { return !visits[i].over; }).slice(0, 3);
      if (!vs.length) vs = buckets[selB].visits;
      var allOver = vs.every(function (i) { return visits[i].over; });
      var title = allOver ? 'Overdue' : (vs.indexOf(upcoming) >= 0 ? 'Next visits' : 'Later');
      stop = '<div class="stop"><div class="sh"><b>' + title + '</b></div>' + vs.map(function (i) { return row(visits[i]); }).join('') + '</div>';
    }
    return '<section class="card roadcard">' + head + '<div class="road" style="height:' + Math.round(62 + tall * 32 + seps * 9 + 8) + 'px">' + stacks +
      '<div class="lane' + (blind ? ' blind' : '') + '"><i style="width:' + odoP.toFixed(1) + '%"></i></div>' +
      '<span class="now" style="left:' + odoP.toFixed(1) + '%" role="img" aria-label="Now">' + this._glyph() + '</span>' + ticks + '</div>' + stop + '</section>';
  }

  _list(v) {
    var items = this._items();
    var self = this;
    var fresh0 = this._fresh0();
    /* What is overdue goes straight under the hero's "N overdue" it explains (2026-12-05). */
    var lead = items.some(function (i) { return i.status === 'over'; });
    var html = '<section class="card list' + (lead ? ' lead' : '') + '" style="padding-top:8px;padding-bottom:12px" aria-label="Service items">';
    GROUPS.forEach(function (g) {
      var its = items.filter(function (i) { return i.status === g[0]; });
      if (!its.length) return;
      its.sort(function (a, b) { return (a.remaining == null ? 0 : a.remaining) - (b.remaining == null ? 0 : b.remaining) || a.n - b.n; });
      /* The two groups nobody reads row by row fold into one line each, and the line is its own heading. */
      if (g[0] === 'over' || g[0] === 'soon') html += '<div class="grp">' + g[1] + '</div>';
      if (g[0] === 'nolog') {
        var names = its.slice(0, 3).map(function (i) { return i.short; }).join(', ') + (its.length > 3 ? ' +' + (its.length - 3) : '');
        /* Catch up lives here only when the hero isn't already offering it. */
        html += '<div class="fold"><button class="goodrow" data-act="nolog" aria-expanded="' + !!self._showNolog + '"><span class="gt"><b>Never logged</b><span>' + esc(names) +
          '</span></span>' + I.down + '</button>' +
          (fresh0 ? '' : '<button class="cu" data-act="catchup">Catch up</button>') + '</div>';
        if (!self._showNolog) return;
      }
      if (g[0] === 'ok') {
        /* On schedule is the one group nobody needs to read row by row: one line, open on request. */
        var min = its[0].remaining;
        var nx = its.filter(function (i) { return i.remaining === min; }).slice(0, 2).map(function (i) { return i.short; }).join(' & ');
        html += '<button class="goodrow" data-act="good" aria-expanded="' + !!self._showGood + '"><span class="gt"><b>' + its.length + ' on schedule</b><span>next ' + esc(nx) +
          (its[0].eta ? ' · ' + esc(dmonth(its[0].eta)) : min != null ? ' · ' + fmt(min) + ' mi' : '') + '</span></span><span class="stackn">' +
          its.slice(0, 3).map(function (i) { return '<span class="nb ok">' + i.n + '</span>'; }).join('') + (its.length > 3 ? '<span class="nb plus">+' + (its.length - 3) + '</span>' : '') +
          '</span>' + I.down + '</button>';
        if (!self._showGood) return;
      }
      its.forEach(function (i) {
        var w, val;
        if (i.status === 'nolog') { w = 100; val = '<span class="val nl">no log</span>'; }
        else {
          var used = i.interval ? (i.interval - (i.remaining || 0)) / i.interval : 0;
          w = Math.max(3, Math.min(100, used * 100));
          var unit;
          if (i.remaining < 0) { val = fmt(-i.remaining); unit = 'over'; }
          else { val = fmt(i.remaining); unit = i.eta ? '≈ ' + dmonth(i.eta) : 'mi'; }
          val = '<span class="val ' + i.status + '">' + val + '<small>' + esc(unit) + '</small></span>';
        }
        html += '<button class="row ' + i.status + '" data-act="item" data-n="' + i.n + '"><span class="nb ' + i.status + '">' + i.n + '</span><span class="nm">' + esc(i.short) + '</span>' +
          '<span class="bar"><i class="' + i.status + '" style="width:' + w.toFixed(0) + '%"></i></span>' + val + '</button>';
      });
    });
    return html + '</section>';
  }

  /* ------------------------------------------------------------------ tires
     The integration learns them (cold = the first reading after a 3 h rest, the number a
     placard is written for; warm = the end of a drive) and decides what is low or leaking,
     comparing each tire with the other three so a cold snap is never a leak. This only draws. */
  /* One tire seen side-on: a Wildpeak-style A/T (44 tight blocks, staggered sidewall blocks)
     on the TRD Off-Road six-spoke, or plain street tread for a car. The rubber sags with the
     pressure: round at the placard, pancaked at half of it, a flat contact patch growing where
     it meets the ground. The wheel never deforms. viewBox 76 x 68, ground at y 66. */
  _tireSvg(psi, placard, w, street) {
    var f = function (n) { return Math.round(n * 10) / 10; };
    var CX = 38, R = 29, G = 66, TAU = Math.PI * 2, on = psi != null && placard;
    var d = on ? Math.max(0, Math.min(1, (placard - psi) / (placard * 0.5))) : 0, cy = 37 + (street ? 5 : 10) * d;
    var pt = function (a, r) {
      var down = Math.max(0, -Math.cos(a));
      return f(CX + r * Math.sin(a) * (1 + 0.24 * d * down)) + ' ' + f(Math.min(cy - r * Math.cos(a), G));
    };
    var n = street ? 60 : 44, gr = street ? 0.6 : 1.3, s = TAU / n, out = [], i;
    for (i = 0; i < n; i++) { var a = i * s; out.push(pt(a, R - gr), pt(a + 0.14 * s, R), pt(a + 0.6 * s, R), pt(a + 0.74 * s, R - gr)); }
    var body = 'M' + out.join(' L') + ' Z', h = f(w * 68 / 76);
    var svg = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 76 68" aria-hidden="true">';
    if (!on) return svg + '<defs><pattern id="gth" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="var(--ink3)" stroke-width="1.4" opacity=".55"/></pattern></defs>' +
      '<path d="' + body + '" fill="url(#gth)" stroke="var(--ink3)" stroke-width="1.4" stroke-dasharray="3 3"/><circle cx="38" cy="37" r="15.5" fill="var(--card2)" stroke="var(--ink3)" stroke-width="1.5" stroke-dasharray="3 3"/></svg>';
    var sh = '', ring = [];
    if (!street) for (i = 0; i < n; i++) {
      var a0 = i * s + 0.1 * s, a1 = i * s + 0.62 * s, r0 = R - gr - 0.7, r1 = R - gr - (i % 2 ? 2.4 : 4.2);
      sh += 'M' + pt(a0, r0) + ' L' + pt(a1, r0) + ' L' + pt(a1, r1) + ' L' + pt(a0, r1) + ' Z ';
    }
    for (i = 0; i < 48; i++) ring.push(pt(i / 48 * TAU, R - gr - (street ? 2.4 : 5.6)));
    return svg + '<path d="' + body + '" fill="var(--tire)" stroke="var(--tire)" stroke-width=".8" stroke-linejoin="round"/>' +
      (sh ? '<path d="' + sh + '" fill="var(--tireline)"/>' : '') +
      '<path d="M' + ring.join(' L') + ' Z" fill="none" stroke="var(--tireline)" stroke-width="1"/>' +
      '<g transform="translate(38 ' + f(cy) + ')' + (street ? ' scale(1.3)' : '') + '">' + (street ? CAR_WHEEL : TRD_WHEEL) + '</g></svg>';
  }

  _tireState(t, p) {
    var r = t.now && t.now[p];
    if (!r) return 'miss';
    if ((t.flat || []).indexOf(p) >= 0) return 'flat';
    if ((t.low || []).indexOf(p) >= 0 || (t.leak && t.leak.pos === p)) return 'low';
    return 'ok';
  }

  _driveWhen(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return (day === today() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : dmonth(day)) + ' drive';
  }

  /* A tile per corner, laid out like the truck: the wheel bleeds off the outside edge and
     stands on the tile floor, sagging away from the dashed line where a tire at the placard
     tops out. The rubber stays rubber; the tile and the number carry the warning. */
  /* What to call it in a sentence: the Kona is a car, and the copy was written for the Tacoma. */
  _noun(cap) { var c = this._data && this._data.settings && this._data.settings.tires, n = c && c.body === 'car' ? 'car' : 'truck'; return cap ? n[0].toUpperCase() + n.slice(1) : n; }

  _glyph() { var c = this._data && this._data.settings && this._data.settings.tires; return c && c.body === 'car' ? I.car : I.truck; }

  _tiresCard(v) {
    var c = this._data.settings && this._data.settings.tires;
    var t = v.tires;
    if (!c || !t) return '';
    var self = this, on = t.configured, placard = t.placard || c.placard;
    var NM = { fl: 'Front L', fr: 'Front R', rl: 'Rear L', rr: 'Rear R' };
    var FULL = { fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' };
    var tile = function (p) {
      var r = on && t.now[p], s = on ? self._tireState(t, p) : 'miss', left = p === 'fl' || p === 'rl';
      var n = r ? '<span class="psi ' + (s === 'ok' ? '' : s) + '">' + Math.round(r.psi) + '<small>psi</small></span>' : '<span class="psi miss">—</span>';
      var lbl = FULL[p] + ', ' + (r ? Math.round(r.psi) + ' psi' + (r.cold ? ' cold' : '') : 'no reading');
      var inner = '<span class="pl" aria-hidden="true"></span><span class="fl" aria-hidden="true"></span>' +
        '<span class="tb">' + self._tireSvg(r ? r.psi : null, placard, 110, c.body === 'car') + '</span>' +
        '<span class="tx"><span class="pos">' + NM[p] + '</span>' + n + '</span>';
      var cls = 'tc ' + (left ? 'l ' : 'r ') + (s === 'ok' ? '' : s);
      return on ? '<button class="' + cls + '" data-act="tire" data-pos="' + p + '" aria-label="' + esc(lbl) + '">' + inner + '</button>'
        : '<div class="' + cls + '" aria-label="' + esc(lbl) + '">' + inner + '</div>';
    };
    var when = this._driveWhen(t.drive_at);
    var lk = t.leak, flat = (t.flat || []).length;
    var chip = flat ? '<span class="warnchip over">Flat</span>'
      : lk ? '<span class="warnchip">' + (lk.drop < 0 ? '−' : '') + Math.abs(Math.round(lk.drop)) + ' psi in ' + lk.days + ' day' + (lk.days === 1 ? '' : 's') + '</span>' : '';
    var right = !on ? '<span class="hdnote">' + (v.odometer_entity ? 'Not reporting' : 'No dongle yet') + '</span>' : chip || (when ? '<span class="hdnote">' + esc(when) + '</span>' : '');
    return '<section class="card tires" aria-label="Tires"><div class="hd"><span class="ico">' + I.tire + '</span><span class="t">Tires</span>' + right + '</div>' +
      '<div class="tcg">' + tile('fl') + tile('fr') + tile('rl') + tile('rr') + '</div></section>';
  }

  _tireSheet(s) {
    var v = this._data.vehicle, t = v.tires || {};
    var NM = { fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' };
    var P = ['fl', 'fr', 'rl', 'rr'];
    var p = P.indexOf(s.pos) >= 0 ? s.pos : 'fl';
    var self = this;
    var html = this._sheetHead(NM[p]);
    html += '<div class="mini" style="margin-top:2px">' + esc(v.name) + ' · Tires</div>';
    html += '<div class="ttabs" role="tablist" aria-label="Tire">' + P.map(function (q) {
      var r = t.now && t.now[q], st = self._tireState(t, q);
      return '<button role="tab" data-act="tpos" data-pos="' + q + '" class="' + (st === 'low' || st === 'flat' ? 'low' : '') + '" aria-selected="' + (q === p) + '">' + q.toUpperCase() + ' ' + (r ? Math.round(r.psi) : '—') + '</button>';
    }).join('') + '</div>';
    var r = t.now && t.now[p], st = this._tireState(t, p);
    var under = r && r.cold && t.placard ? Math.round(t.placard - r.psi) : 0;
    html += '<div class="tbig"><span class="n ' + (st === 'ok' || st === 'miss' ? '' : st) + '">' + (r ? Math.round(r.psi) : '—') + '</span><span class="u">' +
      (r ? (r.cold ? 'psi cold' : 'psi at the start of a drive') : 'no reading yet') + '</span>' +
      (under >= 1 ? '<span class="warnchip' + (st === 'flat' ? ' over' : '') + '">' + under + ' under placard</span>' : '') + '</div>';
    html += this._tireChart(t, p);
    var w = t.warm && t.warm[p], tp = t.temp && t.temp[p];
    html += '<div class="trows"><div><span>Warm, end of drive</span><span>' + (w == null ? '—' : Math.round(w) + ' psi') + '</span></div>' +
      '<div><span>Tire temperature</span><span>' + (tp == null ? '—' : Math.round(tp) + '°F') + '</span></div></div>';
    if (st === 'low' || st === 'flat') html += '<div class="btns" style="grid-template-columns:1fr;margin-top:16px"><button class="pri" data-act="tirefix" data-pos="' + p + '">' + I.check + 'Log tire repair</button></div>';
    return html;
  }

  /* 30 days of cold readings: this tire in colour, the other three as one grey line (their
     mean), the placard and the dash light as dashed rules. A day with no cold start is a gap,
     never a dip. */
  _tireChart(t, p) {
    var days = t.days || [];
    var pts = days.filter(function (d) { return d.cold && d.cold[p] != null; });
    if (!pts.length) return '<div class="tchart"><div class="hatchbox" style="height:120px"></div><div class="mini" style="margin-top:6px">No cold readings yet. The first one comes after the ' + this._noun() + ' has sat 3 hours.</div></div>';
    var W = 350, H = 196, top = 14, bot = 168, x0 = 16, x1 = 334;
    var end = pd(today()), start = new Date(end.getTime() - 29 * 86400000);
    var vals = [];
    days.forEach(function (d) { Object.keys(d.cold || {}).forEach(function (k) { vals.push(d.cold[k]); }); });
    var lo = Math.min.apply(null, vals.concat([t.light || Infinity])) - 2, hi = Math.max.apply(null, vals.concat([t.placard || -Infinity])) + 2;
    var X = function (ds) { return x0 + (pd(ds).getTime() - start.getTime()) / (29 * 86400000) * (x1 - x0); };
    var Y = function (v) { return bot - (v - lo) / (hi - lo) * (bot - top); };
    var line = function (series, attrs) {
      var segs = [], cur = [], prev = null;
      series.forEach(function (s) {
        var gap = prev && (pd(s[0]) - pd(prev)) > 1.5 * 86400000;
        if (gap && cur.length) { segs.push(cur); cur = []; }
        cur.push(X(s[0]).toFixed(1) + ',' + Y(s[1]).toFixed(1)); prev = s[0];
      });
      if (cur.length) segs.push(cur);
      return segs.map(function (sg) { return sg.length > 1 ? '<polyline fill="none" ' + attrs + ' points="' + sg.join(' ') + '"/>' : ''; }).join('');
    };
    var mine = pts.map(function (d) { return [d.d, d.cold[p]]; });
    var oth = days.map(function (d) {
      var o = ['fl', 'fr', 'rl', 'rr'].filter(function (q) { return q !== p && d.cold && d.cold[q] != null; }).map(function (q) { return d.cold[q]; });
      return o.length ? [d.d, o.reduce(function (a, b) { return a + b; }, 0) / o.length] : null;
    }).filter(Boolean);
    var st = this._tireState(t, p), col = st === 'flat' ? 'var(--over)' : st === 'low' ? 'var(--soon)' : 'var(--cav)';
    var last = mine[mine.length - 1];
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Cold pressure over 30 days">';
    if (t.placard) svg += '<line x1="' + x0 + '" y1="' + Y(t.placard).toFixed(1) + '" x2="' + x1 + '" y2="' + Y(t.placard).toFixed(1) + '" stroke="var(--cav)" stroke-width="1.2" stroke-dasharray="4 4"/>';
    if (t.light) svg += '<line x1="' + x0 + '" y1="' + Y(t.light).toFixed(1) + '" x2="' + x1 + '" y2="' + Y(t.light).toFixed(1) + '" stroke="var(--over)" stroke-width="1.2" stroke-dasharray="2 4"/>';
    svg += line(oth, 'stroke="color-mix(in srgb,var(--ink3) 55%,transparent)" stroke-width="1.6" stroke-linejoin="round"');
    svg += line(mine, 'stroke="' + col + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"');
    svg += '<circle cx="' + X(last[0]).toFixed(1) + '" cy="' + Y(last[1]).toFixed(1) + '" r="5" fill="' + col + '" stroke="var(--card)" stroke-width="2"/>';
    var labs = '';
    if (t.placard) labs += '<text x="' + x0 + '" y="' + (Y(t.placard) - 6).toFixed(1) + '" fill="var(--ink3)" font-size="11" stroke="var(--card)" stroke-width="4" paint-order="stroke" stroke-linejoin="round">Placard ' + fmt(t.placard) + '</text>';
    if (t.light) labs += '<text x="' + x0 + '" y="' + (Y(t.light) + 15).toFixed(1) + '" fill="var(--over)" font-size="11" stroke="var(--card)" stroke-width="4" paint-order="stroke" stroke-linejoin="round">Dash light ≈ ' + fmt(t.light) + '</text>';
    svg += labs;
    var mid = new Date(start.getTime() + 15 * 86400000);
    var md = mid.getFullYear() + '-' + String(mid.getMonth() + 1).padStart(2, '0') + '-' + String(mid.getDate()).padStart(2, '0');
    var sd = start.getFullYear() + '-' + String(start.getMonth() + 1).padStart(2, '0') + '-' + String(start.getDate()).padStart(2, '0');
    svg += '<text x="' + x0 + '" y="190" fill="var(--ink3)" font-size="11">' + esc(dmonth(sd)) + '</text><text x="175" y="190" fill="var(--ink3)" font-size="11" text-anchor="middle">' + esc(dmonth(md)) + '</text><text x="' + x1 + '" y="190" fill="var(--ink3)" font-size="11" text-anchor="end">Today</text></svg>';
    return '<figure class="tchart" style="margin:16px 0 0">' + svg + '<figcaption class="tleg"><span><i style="background:' + col + '"></i>' + ({ fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' })[p] + '</span><span><i style="background:color-mix(in srgb,var(--ink3) 55%,transparent)"></i>Other three</span></figcaption></figure>';
  }

  async _tireFix(pos) {
    try {
      var r = await this._hass.callWS({ type: 'garage/tire_repaired', entry_id: this._data.vehicle.entry_id, pos: pos });
      if (r && r.vehicle) this._data.vehicle = r.vehicle;
      this._toast(({ fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' })[pos] + ' marked repaired');
      this._render();
      this._renderSheet(true);
    } catch (e) { this._toast((e && e.message) || 'Could not save.'); }
  }

  _tiles() {
    var s = (this._data.settings && this._data.settings.tiles) || [];
    if (!s.length) return '';
    return '<div class="grid2" id="tiles">' + s.map(function (t, i) { return '<div class="card tile" data-tile="' + i + '"></div>'; }).join('') +
      '<div class="deadrow" id="deadtiles" hidden></div></div>';
  }

  _paintTiles() {
    if (!this._data || !this._data.vehicle) return;
    var s = (this._data.settings && this._data.settings.tiles) || [];
    var self = this, dead = [];
    s.forEach(function (t, i) {
      var el = self.shadowRoot.querySelector('[data-tile="' + i + '"]');
      if (!el) return;
      var html = self._tile(t);
      if (TT[t.kind]) html += '<button class="tilebtn" data-act="tile" data-i="' + i + '" aria-label="' + esc(TT[t.kind][0]) + ' details">' + I.chev + '</button>';
      /* A tile with no reading is a name, not a card (2026-12-05): six "—" cards
         become one row of hatched chips after the live ones. */
      var m = /data-miss="([^"]*)"/.exec(html);
      el.hidden = !!m;
      if (m) dead.push('<button class="dc"' + (TT[t.kind] ? ' data-act="tile" data-i="' + i + '"' : ' disabled') + '>' + m[1] + '</button>');
      if (el._sig !== html) { el._sig = html; el.innerHTML = html; }
    });
    var row = this.shadowRoot.getElementById('deadtiles');
    if (row) {
      var dh = dead.join('');
      row.hidden = !dead.length;
      if (row._sig !== dh) { row._sig = dh; row.innerHTML = dh; }
    }
  }

  /* How the drives were driven (garage/motion, read from the dongle's card). undefined: still
     asking; null: it could not be read. Kept per vehicle for two minutes. */
  _motion() {
    var v = this._data && this._data.vehicle, c = v && (this._mo || {})[v.entry_id];
    return c ? c.out : undefined;
  }

  async _loadMotion() {
    var v = this._data && this._data.vehicle;
    var tiles = (this._data && this._data.settings && this._data.settings.tiles) || [];
    if (!v || !tiles.some(function (t) { return t.kind === 'driving'; })) return;
    this._mo = this._mo || {};
    var c = this._mo[v.entry_id];
    if (c && Date.now() - c.at < 120000) return;
    c = this._mo[v.entry_id] = { at: Date.now(), out: c && c.out };
    try { c.out = await this._hass.callWS({ type: 'garage/motion', entry_id: v.entry_id, days: 60 }); }
    catch (e) { c.out = c.out || null; }          // keep the last good answer over a failed refresh
    this._paintTiles();
    var s = this._sheet;
    if (s && (s.kind === 'tile' || s.kind === 'day')) this._renderSheet(true);
  }

  /* The last n drives of the 30 days the score covers, oldest first, each with its local day. */
  _drives30(m, n) {
    var from = Date.now() / 1000 - 30 * 86400, out = [];
    ((m && m.days) || []).forEach(function (d) { (d.drives || []).forEach(function (x) { if (x.a >= from) out.push(Object.assign({ d: d.d }, x)); }); });
    return out.slice(-n);
  }

  _tl(icon, label, r) {
    return '<div class="tl">' + icon + esc(label) + (r && !r.live ? '<span class="age">' + esc(ago(r.at)) + '</span>' : '') + '</div>';
  }

  _tile(t) {
    var v = this._data.vehicle;
    var miss = function (icon, label, cap) { return '<div class="tl" data-miss="' + esc(label) + '">' + icon + esc(label) + '</div><div class="num">—</div><div class="gfx"><div class="hatchbox"></div>' +
      (cap ? '<div class="mini" style="margin-top:6px">' + esc(cap) + '</div>' : '') + '</div>'; };
    var hs = this._hass.states;
    if (t.kind === 'driving') {
      var mo = this._motion(), mr = mo && mo.records;
      if (mo === undefined) return this._tl(DRV_ICON, 'Driving') + '<div class="num">…</div><div class="gfx"></div>';
      if (!mr || !mr.drives || mr.smooth == null) return miss(DRV_ICON, 'Driving');
      return this._tl(DRV_ICON, 'Driving') + '<div class="num">' + mr.smooth + '</div><div class="gfx"><div class="dvmini" role="img" aria-label="Last drives">' +
        this._drives30(mo, 6).map(function (d) { return '<i style="height:' + dvh(d.smooth, 34) + 'px"></i>'; }).join('') + '</div>' +
        '<div class="mini" style="margin-top:6px">' + mr.drives + (mr.drives === 1 ? ' drive' : ' drives') + '</div></div>';
    }
    if (t.kind === 'fuel') {
      var e = v.economy || {};
      var r = v.fuel_entity ? this._reading(v.fuel_entity) : null;
      /* Live while the truck is awake; otherwise the integration's last real reading, with its age. */
      if (!r && e.litres != null) r = { v: e.litres, live: false, at: e.as_of };
      if (!r || !v.tank_l) return miss(I.fuel, 'Fuel');
      var pc = Math.max(0, Math.min(100, r.v / v.tank_l * 100));
      var gal = r.v / 3.78541;
      var mpg = e.mpg || (e.range_basis === 'assumed' ? (this._data.settings || {}).mpg : null);
      var rng = mpg ? Math.round(gal * mpg / 10) * 10 : null;
      return this._tl(I.fuel, 'Fuel', r) + '<div class="num">' + Math.round(pc) + '<small>%</small></div><div class="gfx"><div class="tank" role="img" aria-label="Tank ' + Math.round(pc) + ' percent"><i style="width:' + pc.toFixed(0) + '%"></i><b style="left:25%"></b><b style="left:50%"></b><b style="left:75%"></b></div>' +
        '<div class="mini" style="margin-top:6px">' + gal.toFixed(1) + ' gal' + (rng ? ' · ' + (e.mpg ? '' : '≈ ') + fmt(rng) + ' mi' : '') + '</div></div>';
    }
    if (t.kind === 'economy') {
      var ec = v.economy || {};
      var fills = (v.refuels || []).length;
      if (ec.mpg == null) {
        return '<div class="tl">' + I.gauge + 'Economy</div><div class="num">—</div><div class="gfx"><div class="hatchbox"></div>' +
          '<div class="mini" style="margin-top:6px">learning · ' + fills + ' fill-up' + (fills === 1 ? '' : 's') + '</div></div>';
      }
      var segs = Math.max(1, ec.segments || 1);
      var dots = ''; for (var di = 0; di < 3; di++) dots += '<i style="flex:1;height:8px;border-radius:4px;background:' + (di < segs ? 'var(--cav)' : 'var(--track)') + '"></i>';
      return '<div class="tl">' + I.gauge + 'Economy</div><div class="num">' + ec.mpg.toFixed(1) + '<small>mpg</small></div><div class="gfx"><div style="display:flex;gap:4px" role="img" aria-label="' + segs + ' tanks measured">' + dots + '</div>' +
        '<div class="mini" style="margin-top:6px">' + fills + ' fill-ups</div></div>';
    }
    if (t.kind === 'battery') {
      var rest = (v.rest || []).filter(function (x) { return x.v < 13.0; }).map(function (x) { return x.v; });   // over 13 V is charging, never rest
      if (rest.length) {
        var lastV = rest[rest.length - 1];
        var lo = 11.8, hi = 13.2, W = 146, H = 46;
        var y = function (x) { return (H - (Math.max(lo, Math.min(hi, x)) - lo) / (hi - lo) * H + 2).toFixed(1); };
        var step = rest.length > 1 ? W / (rest.length - 1) : 0;
        var pts = rest.map(function (x, i) { return (1 + i * step).toFixed(1) + ',' + y(x); }).join(' ');
        var bandTop = y(12.8), bandBot = y(12.4);
        return '<div class="tl">' + I.batt + 'Battery<span class="age">at rest</span></div><div class="num">' + lastV.toFixed(1) + '<small>V</small></div><div class="gfx"><svg viewBox="0 0 148 50" width="100%" height="50" role="img" aria-label="Battery at rest, last ' + rest.length + ' drives">' +
          '<rect x="0" y="' + bandTop + '" width="148" height="' + (bandBot - bandTop).toFixed(1) + '" rx="4" fill="color-mix(in srgb,var(--ok) 22%,transparent)"/>' +
          (rest.length > 1 ? '<polyline points="' + pts + '" fill="none" stroke="var(--cav)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' : '') +
          '<circle cx="' + (1 + (rest.length - 1) * step).toFixed(1) + '" cy="' + y(lastV) + '" r="3.5" fill="var(--cav)"/></svg></div>';
      }
      /* No resting history yet. Running, the voltage is the alternator's (charging, not battery
         health); parked, only the dongle's own reading is current, never the ECU's frozen one. */
      var running = this._running();
      var b = running ? (this._reading(t.entity) || this._reading(v.battery_entity)) : (v.battery_entity ? this._reading(v.battery_entity) : null);
      if (!b) return miss(I.batt, 'Battery', 'waiting for a rest reading');
      var p = Math.max(0, Math.min(100, (b.v - 11.5) / 3.5 * 100));
      var tag = running ? 'charging' : (b.live ? 'parked' : ago(b.at));
      var ok = running ? [54, 40] : [26, 11];
      return '<div class="tl">' + I.batt + 'Battery<span class="age">' + esc(tag) + '</span></div><div class="num">' + b.v.toFixed(1) + '<small>V</small></div><div class="gfx"><div class="meter" role="img" aria-label="' + b.v.toFixed(1) + ' volts, ' + esc(tag) + '">' +
        '<span class="band" style="left:0;width:20%;background:color-mix(in srgb,var(--over) 30%,transparent)"></span>' +
        '<span class="band" style="left:' + ok[0] + '%;width:' + ok[1] + '%;background:color-mix(in srgb,var(--ok) 30%,transparent)"></span>' +
        '<span class="mk" style="left:' + p.toFixed(1) + '%"></span></div></div>';
    }
    if (t.kind === 'codes') {
      var mil = this._reading(t.mil), cnt = this._reading(t.count), since = t.since ? this._reading(t.since) : null;
      if (!mil && !cnt) return miss(I.engine, 'Engine', !hs[t.mil] && !hs[t.count] ? 'not reporting' : 'no reading');
      var on = mil && mil.v >= 1, n = cnt ? Math.round(cnt.v) : null;
      var sinceMi = since ? (since.unit === 'km' ? since.v * 0.621371 : since.v) : null;
      var col = on ? 'var(--over)' : 'var(--ok)';
      return this._tl(I.engine, 'Engine', mil || cnt) + '<div class="num" style="color:' + col + '">' + (on ? 'On' : 'Clear') + '</div><div class="gfx">' +
        '<div style="display:flex;align-items:center;gap:8px"><span style="flex:none;width:14px;height:14px;border-radius:50%;background:' + col + ';box-shadow:0 0 0 4px color-mix(in srgb,' + col + ' 25%,transparent)"></span>' +
        '<span class="mini">' + (n == null ? '' : n + ' code' + (n === 1 ? '' : 's')) + (sinceMi != null ? (n == null ? '' : ' · ') + fmt(sinceMi) + ' mi since clear' : '') + '</span></div></div>';
    }
    if (t.kind === 'trim') {
      var rs = (t.entities || []).map(this._reading, this).filter(Boolean);
      if (!rs.length) return miss(I.trim, 'Trim');
      /* The bank furthest from zero is the one that matters; a mean can hide a lean bank. */
      var avg = rs.reduce(function (a, x) { return Math.abs(x.v) > Math.abs(a.v) ? x : a; }).v;
      var mk = rs.map(function (x, i) {
        var q = Math.max(0, Math.min(100, (x.v + 25) / 50 * 100));
        return '<span class="mk" style="left:' + q.toFixed(1) + '%' + (i ? ';border-color:var(--cav)' : '') + '"></span>';
      }).join('');
      return this._tl(I.trim, 'Trim', rs[0]) + '<div class="num">' + (avg < 0 ? '−' : '+') + Math.abs(Math.round(avg)) + '<small>%</small></div><div class="gfx"><div class="meter" role="img" aria-label="Fuel trims ' +
        rs.map(function (x) { return x.v.toFixed(1); }).join(' and ') + ' percent">' +
        '<span class="band" style="left:30%;width:40%;background:color-mix(in srgb,var(--ok) 28%,transparent)"></span>' +
        '<span style="position:absolute;left:50%;top:-3px;bottom:-3px;width:1.5px;background:var(--ink3)"></span>' + mk + '</div></div>';
    }
    if (t.kind === 'pace') {
      var pts = (v.points || []).slice();
      if (v.odometer != null) pts.push([today(), v.odometer]);
      if (!v.pace || pts.length < 2) return miss(I.odo, 'Pace');
      var t0 = pd(pts[0][0]).getTime(), t1 = pd(pts[pts.length - 1][0]).getTime() || t0 + 1;
      var o1 = pts[pts.length - 1][1] || 1;
      var poly = pts.map(function (p) { return ((pd(p[0]).getTime() - t0) / (t1 - t0 || 1) * 146 + 1).toFixed(1) + ',' + (50 - p[1] / o1 * 46).toFixed(1); }).join(' ');
      var last = poly.split(' ').pop().split(',');
      return '<div class="tl">' + I.odo + 'Pace</div><div class="num">' + fmt(v.pace) + '<small>mi/day</small></div><div class="gfx"><svg viewBox="0 0 148 52" width="100%" height="52" role="img" aria-label="Odometer over time">' +
        '<polyline points="' + poly + '" fill="none" stroke="var(--cav)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="' + last[0] + '" cy="' + last[1] + '" r="3.5" fill="var(--cav)"/></svg></div>';
    }
    if (t.kind === 'since_clear') {
      var c = this._reading(t.entity);
      if (!c) return miss(I.flag, 'Since clear');
      var mi = c.unit === 'km' ? c.v * 0.621371 : c.v;
      return this._tl(I.flag, 'Since clear', c) + '<div class="num">' + fmt(mi) + '<small>mi</small></div><div class="gfx"><svg viewBox="0 0 148 20" width="100%" height="20" aria-hidden="true">' +
        '<path d="M4 10H140" stroke="var(--track)" stroke-width="6" stroke-linecap="round"/><path d="M4 10H140" stroke="var(--ok)" stroke-width="6" stroke-linecap="round" stroke-dasharray="10 6" opacity=".7"/>' +
        '<circle cx="140" cy="10" r="6" fill="var(--card)" stroke="var(--ok)" stroke-width="3"/></svg></div>';
    }
    if (t.kind === 'coolant' || t.kind === 'trans') {
      var cl = t.kind === 'coolant';
      var w = this._reading(t.entity);
      var lbl = cl ? 'Coolant' : 'Trans', ic = cl ? I.temp : I.gear;
      if (!w) return miss(ic, lbl, hs[t.entity] ? 'no reading' : 'not reporting yet');
      var f = w.unit === '°F' ? w.v : w.v * 9 / 5 + 32;
      return this._tl(ic, lbl, w) + '<div class="num">' + Math.round(f) + '<small>°F</small></div><div class="gfx">' + this._arc(f, cl ? [180, 210] : [160, 200], 230, lbl) + '</div>';
    }
    if (t.kind === 'oil') {
      var osc = (v.schedule.items || []).find(function (x) { return x.id === 'oil'; });
      var ost = osc ? this._item(osc.n) : null;
      if (!ost || ost.status === 'nolog') return miss(I.drop, 'Oil', 'no oil change logged');
      var iv = ost.interval || 5000, since = iv - ost.remaining;
      var oc = t.entity ? this._reading(t.entity) : null;
      var truck = oc ? (oc.unit === 'km' ? oc.v * 0.621371 : oc.v) : null;
      var ob = function (mi, col) { return '<span style="display:block;position:relative;height:10px;border-radius:5px;background:var(--track);overflow:hidden">' + (mi == null ? '<i class="hatchbox" style="position:absolute;inset:0;height:auto;border-radius:5px"></i>' :
        '<i style="position:absolute;left:0;top:0;bottom:0;width:' + Math.max(2, Math.min(100, mi / iv * 100)).toFixed(0) + '%;border-radius:5px;background:' + col + '"></i>') + '</span>'; };
      var agree = truck == null ? this._noun() + ' not reporting' : Math.abs(truck - since) <= 150 ? 'log · ' + this._noun() + ' agree' : 'off by ' + fmt(Math.abs(truck - since)) + ' mi';
      return '<div class="tl">' + I.drop + 'Oil</div><div class="num"' + (ost.remaining < 0 ? ' style="color:var(--over)"' : '') + '>' + fmt(Math.abs(ost.remaining)) + '<small>' + (ost.remaining < 0 ? 'mi over' : 'mi left') + '</small></div><div class="gfx" style="display:flex;flex-direction:column;gap:6px">' +
        ob(since, 'var(--cav)') + ob(truck, 'color-mix(in srgb,var(--cav) 35%,var(--track))') + '<div class="mini">' + esc(agree) + '</div></div>';
    }
    if (t.kind === 'parked') {
      var pk = this._parkNow;
      if (this._running()) return '<div class="tl">' + I.pin + 'Parked</div><div class="num">Driving</div><div class="gfx"><div class="mini">engine on</div></div>';
      if (!pk) return miss(I.pin, 'Parked', !v.battery_entity ? 'needs the dongle' : !(t.phone && t.audio) ? 'needs the phone' : pk === false ? 'no stop this week' : 'reading the week');
      var hrs = (Date.now() - pk[1]) / 3600000;
      return '<div class="tl">' + I.pin + 'Parked</div><div class="num">' + esc(parkLabel(pk[0])) + '</div><div class="gfx">' +
        '<svg viewBox="0 0 148 20" width="100%" height="20" aria-hidden="true">' + parkHatch('pkh-t') + '<rect x="1" y="6" width="146" height="8" rx="4" fill="var(--track)"/><rect x="1" y="6" width="' + Math.max(8, Math.min(146, hrs / 24 * 146)).toFixed(0) + '" height="8" rx="4" fill="' + parkFill(pk[0], 'pkh-t') + '"/></svg>' +
        '<div class="mini" style="margin-top:2px">' + esc(ago(new Date(pk[1]).toISOString())) + '</div></div>';
    }
    return '';
  }

  /* A half-dial: 100–260 °F, the normal band green, the hot end red. */
  _arc(f, ok, hot, label) {
    var A = function (x) { var fr = Math.max(0, Math.min(1, (x - 100) / 160)), a = Math.PI * (1 - fr); return [40 + 34 * Math.cos(a), 40 - 34 * Math.sin(a)]; };
    var arc = function (a, b) { var p = A(a), q = A(b); return 'M' + p[0].toFixed(2) + ' ' + p[1].toFixed(2) + ' A34 34 0 0 1 ' + q[0].toFixed(2) + ' ' + q[1].toFixed(2); };
    var m = A(f);
    return '<svg viewBox="0 0 80 46" width="100%" height="52" role="img" aria-label="' + esc(label) + ' ' + Math.round(f) + ' degrees">' +
      '<path d="M6 40 A34 34 0 0 1 74 40" fill="none" stroke="var(--track)" stroke-width="7" stroke-linecap="round"/>' +
      '<path d="' + arc(ok[0], ok[1]) + '" fill="none" stroke="var(--ok)" stroke-width="7" stroke-linecap="round" opacity=".45"/>' +
      '<path d="' + arc(hot, 260) + '" fill="none" stroke="var(--over)" stroke-width="7" stroke-linecap="round" opacity=".45"/>' +
      '<circle cx="' + m[0].toFixed(1) + '" cy="' + m[1].toFixed(1) + '" r="5" fill="var(--card)" stroke="var(--ink)" stroke-width="2.6"/></svg>';
  }

  /* ------------------------------------------------------------------ tile sheets
     Every tile opens one: a big number, a chart you can scrub, a few rows, the schedule
     item it bears on, and the sensor's own history in HA. A reading that is missing is
     hatched, never drawn as a zero; a window still loading is a plain box, not a hatch. */

  /* fill: also draw what the dongle's SD card recorded where HA has nothing (garage/sdlog).
     Only the tile-sheet charts ask for it; the Parked tile reads HA alone. */
  async _hist(ids, days, fill) {
    ids = ids.filter(Boolean);
    if (!ids.length) return {};
    this._hc = this._hc || {};
    var key = ids.join(',') + '|' + days + (fill ? '|sd' : '');
    var c = this._hc[key];
    if (c && Date.now() - c.at < 120000) return c.p;
    var start = new Date(Date.now() - days * 86400000).toISOString();
    var end = new Date().toISOString();
    var p = this._hass.callApi('GET', 'history/period/' + start + '?filter_entity_id=' + ids.join(',') +
      '&end_time=' + encodeURIComponent(end) + '&minimal_response&no_attributes').then(function (res) {
      var out = {};
      (res || []).forEach(function (s) {
        if (!s || !s.length) return;
        out[s[0].entity_id] = s.map(function (r) {
          var v = parseFloat(r.state);
          return [new Date(r.last_changed || r.last_updated).getTime(), isFinite(v) ? v : null, r.state];
        });
      });
      return out;
    });
    if (fill) { var self = this, t0 = Date.parse(start); p = p.then(function (out) { return self._sdFill(out, t0, ids); }); }
    this._hc[key] = { at: Date.now(), p: p };
    p.catch(function () { /* the sheet says so */ });
    return p;
  }

  /* Spans where a series reads unavailable/unknown for over a minute: [[a, b], ...] in ms. */
  _gaps(s, now) {
    var out = [];
    for (var i = 0; i < (s || []).length; i++) {
      if (s[i][1] !== null) continue;
      var j = i + 1;
      while (j < s.length && s[j][1] === null) j++;
      var b = j < s.length ? s[j][0] : now;
      if (b - s[i][0] > 60000) out.push([s[i][0], b]);
      i = j - 1;
    }
    return out;
  }

  /* Put the card's readings inside HA's gaps. A card point is a row like any other plus 'sd'.
     HA's own "unavailable" row is dropped where the card filled the span, so the line runs on;
     where the card has nothing for 45 minutes either (parked), _runs still splits it there. */
  /* Before HA's recorder begins (it keeps ~10 days) the whole stretch is a gap too: past that,
     the card is the only history there is. */
  async _sdFill(out, t0, ids) {
    var v = this._data && this._data.vehicle;
    if (!v || !v.sdlog || !v.sdlog.length) return out;
    var now = Date.now(), spans = {}, any = false, self = this;
    (ids || Object.keys(out)).forEach(function (id) {
      if (v.sdlog.indexOf(id) < 0) return;
      var s = out[id] || (out[id] = []);
      var g = self._gaps(s, now);
      var first = s.length ? s[0][0] : now;
      if (t0 != null && first - t0 > 3600000) g.unshift([t0, first]);
      if (g.length) { spans[id] = g; any = true; }
    });
    var tidy = function () {   /* an entity HA had nothing for and the card neither stays absent */
      Object.keys(out).forEach(function (id) { if (!out[id].length) delete out[id]; });
      return out;
    };
    if (!any) return tidy();
    var r;
    try { r = await this._hass.callWS({ type: 'garage/sdlog', entry_id: v.entry_id, spans: spans }); }
    catch (e) { return tidy(); }
    var pts = (r && r.points) || {};
    Object.keys(pts).forEach(function (id) {
      var add = pts[id].map(function (q) { return [q[0], q[1], String(q[1]), 'sd']; });
      if (!add.length) return;
      var filled = (spans[id] || []).filter(function (g) {
        return add.some(function (q) { return q[0] > g[0] && q[0] < g[1]; });
      });
      var keep = out[id].filter(function (r) {
        return r[1] !== null || !filled.some(function (g) { return r[0] >= g[0] && r[0] < g[1]; });
      });
      out[id] = keep.concat(add).sort(function (a, b) { return a[0] - b[0]; });
    });
    return tidy();
  }

  /* History for the open sheet: null while it loads, then the map. */
  _need(s, ids, days, haOnly) {
    ids = ids.filter(Boolean);
    var key = ids.join(',') + '|' + days;
    if (s.hk === key) return s.h;
    if (s.loading === key) return null;
    s.loading = key;
    var self = this;
    this._hist(ids, days, !haOnly).then(function (h) {
      if (self._sheet !== s) return;
      s.h = h; s.hk = key; s.loading = null; self._renderSheet(true);
    }, function () {
      if (self._sheet !== s) return;
      s.h = {}; s.hk = key; s.loading = null; s.herr = true; self._renderSheet(true);
    });
    return null;
  }

  _range(s, opts, def) {
    if (s.range == null) s.range = def;
    var html = '<div class="seg" role="group" aria-label="Period">' + opts.map(function (o) {
      return '<button data-act="trange" data-r="' + o[1] + '" aria-pressed="' + (String(s.range) === String(o[1])) + '">' + esc(o[0]) + '</button>';
    }).join('') + '</div>';
    return html;
  }

  _big(n, u, cls) {
    return '<div class="tbig"><span class="n' + (cls ? ' ' + cls : '') + '">' + n + '</span><span class="u">' + esc(u || '') + '</span></div>';
  }

  _rows(rows) {
    rows = rows.filter(Boolean);
    if (!rows.length) return '';
    return '<div class="trows">' + rows.map(function (r) { return '<div><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>'; }).join('') + '</div>';
  }

  /* The schedule item a reading bears on, by its id. */
  _rel() {
    var v = this._data.vehicle, ids = [].slice.call(arguments);
    var sc = (v.schedule.items || []).find(function (x) { return ids.indexOf(x.id) >= 0; });
    if (!sc) return '';
    var st = this._item(sc.n);
    if (!st) return '';
    var sub = st.status === 'nolog' ? 'never logged' : st.remaining < 0 ? fmt(-st.remaining) + ' mi over' : 'in ' + fmt(st.remaining) + ' mi';
    return '<button class="rel" data-act="item" data-n="' + sc.n + '"><span class="nb ' + st.status + '">' + sc.n + '</span><span class="rt"><b>' + esc(sc.short || sc.name) +
      '</b><span>' + esc(sub) + '</span></span>' + I.chev + '</button>';
  }

  _hlink(id) {
    if (!id || !this._hass.states[id]) return '';
    return '<button class="hlink" data-act="moreinfo" data-e="' + esc(id) + '">Sensor history' + I.chev + '</button>';
  }

  _loading() { return '<div class="ploader" aria-label="Loading"></div>'; }
  _nodata(cap) { return '<div><div class="hatchbox" style="height:120px"></div><div class="mini" style="margin-top:6px">' + esc(cap) + '</div></div>'; }

  /* Split a history series into runs: a run ends at an unavailable state or a 45-minute gap.
     Each run is one drive (the dongle only talks while the truck is awake). */
  _runs(raw, conv) {
    var runs = [], cur = [];
    (raw || []).forEach(function (r) {
      if (r[1] === null) { if (cur.length) runs.push(cur); cur = []; return; }
      if (cur.length && r[0] - cur[cur.length - 1][0] > 45 * 60000) { runs.push(cur); cur = []; }
      cur.push([r[0], conv ? conv(r[1]) : r[1]]);
    });
    if (cur.length) runs.push(cur);
    return runs;
  }

  /* A month of drives is a month of slivers: one point per drive (its median) reads as a trend. */
  _perDrive(runs, pick) {
    return [runs.map(function (r) {
      var vs = r.map(function (p) { return p[1]; }).sort(function (a, b) { return a - b; });
      return [r[0][0], pick === 'max' ? vs[vs.length - 1] : vs[Math.floor(vs.length / 2)]];
    })];
  }

  _unit(id) { var st = this._hass.states[id]; return st && st.attributes ? st.attributes.unit_of_measurement : null; }

  /* A line chart in the tire chart's frame (350 x 196). Runs are drawn apart, never bridged.
     o: {t0, t1, lo, hi, runs, others:[runs], col, bands:[{a,b,fill,label,lc}], rules:[{v,col,label,dash}],
         marks:[{t,v,label}], ticks:[t], dots, xl:[a,b,c], fmt(t,v), aria} */
  _lchart(o) {
    var W = 350, H = 196, top = 14, bot = 168, x0 = 16, x1 = 334;
    var span = (o.t1 - o.t0) || 1, lo = o.lo, hi = o.hi;
    var X = function (t) { return x0 + (t - o.t0) / span * (x1 - x0); };
    var Y = function (v) { return bot - (Math.max(lo, Math.min(hi, v)) - lo) / ((hi - lo) || 1) * (bot - top); };
    var lab = 'fill="var(--ink3)" font-size="11" stroke="var(--card)" stroke-width="4" paint-order="stroke" stroke-linejoin="round"';
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria || '') + '">';
    (o.bands || []).forEach(function (b) {
      var ya = Y(b.b), yb = Y(b.a);
      svg += '<rect x="' + x0 + '" y="' + ya.toFixed(1) + '" width="' + (x1 - x0) + '" height="' + Math.max(0, yb - ya).toFixed(1) + '" fill="' + b.fill + '"/>';
      if (b.label) svg += '<text x="' + (x0 + 4) + '" y="' + (ya + 13).toFixed(1) + '" ' + lab.replace('var(--ink3)', b.lc || 'var(--ink3)') + '>' + esc(b.label) + '</text>';
    });
    (o.rules || []).forEach(function (r) {
      var y = Y(r.v);
      svg += '<line x1="' + x0 + '" y1="' + y.toFixed(1) + '" x2="' + x1 + '" y2="' + y.toFixed(1) + '" stroke="' + r.col + '" stroke-width="1.2" stroke-dasharray="' + (r.dash || '2 4') + '"/>';
      if (r.label) svg += '<text x="' + (r.right ? x1 : x0) + '" y="' + (y - 6).toFixed(1) + '" ' + (r.right ? 'text-anchor="end" ' : '') + lab.replace('var(--ink3)', r.col) + '>' + esc(r.label) + '</text>';
    });
    var path = function (runs, attrs) {
      return (runs || []).map(function (run) {
        var pts = run.filter(function (p) { return p[0] >= o.t0 && p[0] <= o.t1; });
        if (pts.length < 2) return '';
        return '<polyline fill="none" ' + attrs + ' points="' + pts.map(function (p) { return X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1); }).join(' ') + '"/>';
      }).join('');
    };
    (o.others || []).forEach(function (rs) { svg += path(rs, 'stroke="color-mix(in srgb,var(--ink3) 50%,transparent)" stroke-width="1.8" stroke-linejoin="round"'); });
    var col = o.col || 'var(--cav)';
    var all = [];
    (o.runs || []).forEach(function (run) { run.forEach(function (p) { if (p[0] >= o.t0 && p[0] <= o.t1) all.push(p); }); });
    if (o.dots) {
      if (all.length > 1) svg += '<polyline fill="none" stroke="color-mix(in srgb,' + col + ' 40%,transparent)" stroke-width="1.6" points="' + all.map(function (p) { return X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1); }).join(' ') + '"/>';
      all.forEach(function (p, i) { svg += '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="' + (i === all.length - 1 ? 6 : 4.5) + '" fill="' + col + '" stroke="var(--card)" stroke-width="2"/>'; });
    } else {
      svg += path(o.runs, 'stroke="' + col + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"');
      var last = all[all.length - 1];
      if (last) svg += '<circle cx="' + X(last[0]).toFixed(1) + '" cy="' + Y(last[1]).toFixed(1) + '" r="5" fill="' + col + '" stroke="var(--card)" stroke-width="2"/>';
    }
    (o.marks || []).forEach(function (m) {
      if (m.t < o.t0 || m.t > o.t1) return;
      svg += '<circle cx="' + X(m.t).toFixed(1) + '" cy="' + Y(m.v).toFixed(1) + '" r="5" fill="' + col + '" stroke="var(--card)" stroke-width="2"/>';
    });
    (o.ticks || []).forEach(function (t) {
      if (t < o.t0 || t > o.t1) return;
      svg += '<rect x="' + (X(t) - 1).toFixed(1) + '" y="172" width="2" height="7" rx="1" fill="var(--ink3)" opacity=".7"/>';
    });
    var xl = o.xl || [];
    svg += '<text x="' + x0 + '" y="192" fill="var(--ink3)" font-size="11">' + esc(xl[0] || '') + '</text><text x="175" y="192" fill="var(--ink3)" font-size="11" text-anchor="middle">' + esc(xl[1] || '') +
      '</text><text x="' + x1 + '" y="192" fill="var(--ink3)" font-size="11" text-anchor="end">' + esc(xl[2] || '') + '</text>';
    svg += this._scrubG();
    svg += '</svg>';
    /* What a scrub reads: every drawn point, plus each mark with its own words. */
    var pts = all.map(function (p) { return { x: X(p[0]), y: Y(p[1]), text: o.fmt(p[0], p[1]) }; });
    (o.marks || []).forEach(function (m) { if (m.t >= o.t0 && m.t <= o.t1) pts.push({ x: X(m.t), y: Y(m.v), text: m.label, mark: true }); });
    this._scrubPts = pts.sort(function (a, b) { return a.x - b.x; });
    return '<figure class="gchart">' + svg + (o.legend || '') + '</figure>';
  }

  /* Bars in the same frame. bars: [{v, x (label), est, cur, text}] */
  _bchart(bars, o) {
    var W = 350, H = 196, top = 22, bot = 168, x0 = 16, x1 = 334;
    var hi = o.hi || Math.max.apply(null, bars.map(function (b) { return b.v; }).concat([o.rule || 0])) * 1.15 || 1;
    var Y = function (v) { return bot - v / hi * (bot - top); };
    var n = bars.length, slot = (x1 - x0) / Math.max(1, n), bw = Math.min(40, slot * 0.72);
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria || '') + '">';
    svg += '<line x1="' + x0 + '" y1="' + bot + '" x2="' + x1 + '" y2="' + bot + '" stroke="var(--track)"/>';
    var pts = [];
    var every = Math.ceil(n / 7);
    bars.forEach(function (b, i) {
      var cx = x0 + slot * (i + 0.5), y = Y(b.v);
      var fill = b.cur ? 'var(--cav)' : 'color-mix(in srgb,var(--cav) 32%,var(--track))';
      if (b.est) svg += '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bot - y).toFixed(1) + '" rx="' + Math.min(8, bw / 3).toFixed(1) + '" fill="url(#gh)" stroke="' + (b.cur ? 'var(--cav)' : 'var(--ink3)') + '" stroke-width="1.2" stroke-dasharray="3 3"/>';
      else svg += '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bot - y).toFixed(1) + '" rx="' + Math.min(8, bw / 3).toFixed(1) + '" fill="' + fill + '"/>';
      if (o.values) svg += '<text x="' + cx.toFixed(1) + '" y="' + (y - 6).toFixed(1) + '" fill="' + (b.cur ? 'var(--ink)' : 'var(--ink2)') + '" font-size="11" font-weight="' + (b.cur ? 700 : 600) + '" text-anchor="middle">' + esc(b.vt) + '</text>';
      if (i % every === 0 || i === n - 1) svg += '<text x="' + cx.toFixed(1) + '" y="186" fill="var(--ink3)" font-size="11" text-anchor="middle">' + esc(b.x) + '</text>';
      /* A bar that is a day opens it: the whole slot, top to axis, is the target. */
      if (b.d) svg += '<rect data-act="day" data-d="' + b.d + '" x="' + (cx - slot / 2).toFixed(1) + '" y="' + top + '" width="' + slot.toFixed(1) + '" height="' + (bot - top + 22) + '" fill="transparent" style="cursor:pointer"/>';
      pts.push({ x: cx, y: y, text: b.text });
    });
    if (o.rule) {
      var ry = Y(o.rule);
      svg += '<line x1="' + x0 + '" y1="' + ry.toFixed(1) + '" x2="' + x1 + '" y2="' + ry.toFixed(1) + '" stroke="var(--cav)" stroke-width="1.2" stroke-dasharray="4 4"/>' +
        '<text x="' + x1 + '" y="' + (ry - 6).toFixed(1) + '" fill="var(--ink3)" font-size="11" text-anchor="end" stroke="var(--card)" stroke-width="4" paint-order="stroke">' + esc(o.ruleLabel || '') + '</text>';
    }
    svg += '<defs><pattern id="gh" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="none"/><rect width="2.5" height="7" fill="var(--hatch)"/></pattern></defs>';
    svg += this._scrubG() + '</svg>';
    this._scrubPts = pts;
    return '<figure class="gchart">' + svg + '</figure>';
  }

  _scrubG() {
    return '<g class="scrub" visibility="hidden" pointer-events="none"><line y1="14" y2="168" stroke="var(--ink)" stroke-width="1" stroke-dasharray="2 3"/>' +
      '<circle r="5" fill="var(--ink)" stroke="var(--card)" stroke-width="2"/><rect y="0" height="24" rx="12" fill="var(--ink)"/>' +
      '<text y="16" fill="var(--card)" font-size="12" font-weight="600" text-anchor="middle"></text></g>';
  }

  /* Hold and slide (or hover) to read a chart. A touch is a scroll until it moves sideways. */
  _bindScrub() {
    var self = this, root = this.shadowRoot, g = null;
    var svgOf = function (e) { var t = e.target; return t && t.closest ? t.closest('.gchart svg') : null; };
    var show = function (svg, clientX) {
      var pts = self._scrubPts;
      if (!pts || !pts.length) return;
      var r = svg.getBoundingClientRect();
      var x = (clientX - r.left) / r.width * 350;
      var best = pts[0];
      pts.forEach(function (p) { if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p; });
      var sg = svg.querySelector('.scrub');
      if (!sg) return;
      var line = sg.querySelector('line'), dot = sg.querySelector('circle'), pill = sg.querySelector('rect'), txt = sg.querySelector('text');
      line.setAttribute('x1', best.x); line.setAttribute('x2', best.x);
      dot.setAttribute('cx', best.x); dot.setAttribute('cy', best.y);
      txt.textContent = best.text;
      var w = Math.max(60, best.text.length * 6.6 + 22);
      var cx = Math.max(w / 2, Math.min(350 - w / 2, best.x));
      pill.setAttribute('x', (cx - w / 2).toFixed(1)); pill.setAttribute('width', w.toFixed(1));
      txt.setAttribute('x', cx.toFixed(1));
      sg.setAttribute('visibility', 'visible');
    };
    var hide = function (svg) { var sg = svg && svg.querySelector('.scrub'); if (sg) sg.setAttribute('visibility', 'hidden'); };
    root.addEventListener('pointerdown', function (e) {
      var svg = svgOf(e);
      if (!svg) return;
      g = { svg: svg, id: e.pointerId, x: e.clientX, y: e.clientY, on: e.pointerType === 'mouse' };
      if (g.on) show(svg, e.clientX);
    });
    root.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) {
        var hs = e.pointerType === 'mouse' ? svgOf(e) : null;
        if (hs) show(hs, e.clientX);
        return;
      }
      var dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y);
      if (!g.on) {
        if (dy > 10 && dy >= dx) { g = null; return; }       // a scroll: let it go
        if (dx > 10 && dx > dy) { g.on = true; try { g.svg.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } }
        else return;
      }
      show(g.svg, e.clientX);
    });
    var end = function (e) { if (g && e.pointerId === g.id) g = null; };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', function (e) { if (g && e.pointerId === g.id) { hide(g.svg); g = null; } });
    root.addEventListener('pointerout', function (e) { if (e.pointerType === 'mouse') { var s = svgOf(e); if (s && !s.contains(e.relatedTarget)) hide(s); } });
  }

  _tlabel(ms, days) {
    var d = new Date(ms);
    if (days <= 2) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  _xl(t0, t1, days) {
    var self = this;
    return [this._tlabel(t0, days), this._tlabel((t0 + t1) / 2, days), days > 2 && Date.now() - t1 < 3600000 ? 'Today' : self._tlabel(t1, days)];
  }

  _tileSheet(s) {
    var tiles = (this._data.settings && this._data.settings.tiles) || [];
    var t = tiles[s.i];
    if (!t) return this._sheetHead('Gone');
    var hd = TT[t.kind] || [t.kind, I.gauge];
    var fn = this['_ts_' + t.kind];
    this._scrubPts = null;
    return this._sheetHead(hd[0], '<span class="ico">' + hd[1] + '</span>') + (fn ? fn.call(this, t, s) : '');
  }

  /* Smoothness over 30 days, the last drives, the coffee test, and the cars side by side. */
  _ts_driving(t, s) {
    this._loadMotion();
    var v = this._data.vehicle, m = this._motion(), r = m && m.records;
    if (m === undefined) return this._big('…', '') + this._loading();
    if (m === null) return this._big('—', '') + this._nodata('The drives could not be read. Try again in a minute.');
    if (!r || !r.drives || r.smooth == null) return this._big('—', '') + this._nodata('No drives on the dongle’s card in 30 days.');
    var C = 2 * Math.PI * 48;
    var h = '<div class="dvtop"><svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label="Smoothness ' + r.smooth + ' of 100"><circle cx="56" cy="56" r="48" fill="none" stroke="var(--track)" stroke-width="10"/>' +
      (r.smooth > 0 ? '<circle cx="56" cy="56" r="48" fill="none" stroke="var(--cav)" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + (C * r.smooth / 100).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 56 56)"/>' : '') +
      '<text x="56" y="68" text-anchor="middle" font-size="36" font-weight="300" letter-spacing="-1.4" fill="var(--ink)">' + r.smooth + '</text></svg>' +
      '<div><div class="dvh">Smooth</div><div class="dvs">30 days · ' + (r.mi >= 100 ? fmt(r.mi) : r.mi.toFixed(1)) + ' mi</div></div></div>';
    /* The time tells drives of one day apart; across days the day does. */
    var last = this._drives30(m, 7), one = last.every(function (x) { return x.d === last[0].d; });
    h += '<div class="dvbars">' + last.map(function (x, i) {
      var day = pd(x.d).toLocaleDateString('en-US', { weekday: 'short' });
      var lab = one ? hm(x.a * 1000).replace(last.length > 5 ? / [AP]M$/ : /$^/, '') : (i && last[i - 1].d === x.d ? '' : day);
      return '<button data-act="day" data-d="' + esc(x.d) + '" aria-label="' + esc(day + ' ' + hm(x.a * 1000) + ', ' + x.smooth + ' of 100') + '"><b>' + x.smooth + '</b><i style="height:' + dvh(x.smooth, 64) + 'px"></i><span class="mini">' + (lab || '&nbsp;') + '</span></button>';
    }).join('') + '</div>';
    /* The number is the streak; the dots are the drives themselves, a spill drawn hollow. */
    h += '<div class="dvbox dvcof"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--cav)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/></svg>' +
      '<b>' + r.coffee.streak + '</b><div><div class="dvdots" role="img" aria-label="Coffee test, last drives">' + this._drives30(m, 10).map(function (x) { return '<i' + (x.coffee ? '' : ' class="spill"') + '></i>'; }).join('') + '</div><span>spill-free in a row</span></div></div>';
    if (m.board.length > 1) h += '<div class="dvbox"><div class="eyebrow">Board</div>' + m.board.map(function (c) {
      return '<div class="dvrow' + (c.entry_id === v.entry_id ? ' me' : '') + '"><span>' + esc(c.name) + '</span><span class="dvtrack"><i style="width:' + c.smooth + '%"></i></span><b>' + c.smooth + '</b></div>'; }).join('') + '</div>';
    return h;
  }

  _ts_fuel(t, s) {
    var v = this._data.vehicle, e = v.economy || {}, tank = v.tank_l;
    var days = +(s.range || 30);
    var html = this._range(s, [['Week', 7], ['Month', 30], ['3 mo', 90]], 30);
    days = +s.range;
    var r = v.fuel_entity ? this._reading(v.fuel_entity) : null;
    if (!r && e.litres != null) r = { v: e.litres };
    var mpg = e.mpg || (this._data.settings || {}).mpg;
    var toL = this._unit(v.fuel_entity) === 'gal' ? 3.785411784 : 1;
    if (r && tank) {
      var gal = r.v * toL / 3.785411784;
      html += this._big(String(Math.round(r.v * toL / tank * 100)), '%' + (mpg ? ' · ' + (e.mpg ? '' : '≈ ') + fmt(Math.round(gal * mpg / 10) * 10) + ' mi' : ''));
    } else html += this._big('—', 'no tank reading');
    var h = this._need(s, [v.fuel_entity], days);
    var used = null;
    if (h === null) html += this._loading();
    else {
      var t1 = Date.now(), t0 = t1 - days * 86400000;
      /* A wake-up reads exactly 0 before the gauge settles: not a level, and not a gap either. */
      var raw = (h[v.fuel_entity] || []).filter(function (r) { return r[1] !== 0; });
      var runs = this._runs(raw, function (x) { return tank ? x * toL / tank * 100 : x; });
      /* The tank holds its level while parked: one line through every reading, out to now. */
      var level = [].concat.apply([], runs);
      if (level.length) level.push([t1, level[level.length - 1][1]]);
      if (!runs.length || !tank) html += this._nodata(s.herr ? 'History did not load.' : 'No tank readings in this window.');
      else {
        var lowPct = mpg ? Math.min(60, 30 / mpg * 3.785411784 / tank * 100) : null;
        var marks = (v.refuels || []).filter(function (f) { return f.at; }).map(function (f) {
          return { t: new Date(f.at).getTime(), v: f.after * toL / tank * 100, label: dmonth(dlocal(f.at)) + ' · filled ' + ((f.after - f.before) * toL / 3.785411784).toFixed(1) + ' gal' };
        });
        var self = this;
        html += this._lchart({ t0: t0, t1: t1, lo: 0, hi: 100, runs: [level], marks: marks, ticks: runs.map(function (x) { return x[0][0]; }),
          bands: lowPct ? [{ a: 0, b: lowPct, fill: 'color-mix(in srgb,var(--soon) 16%,transparent)' }] : [],
          rules: lowPct ? [{ v: lowPct, col: 'var(--soonink)', label: 'under 30 mi', right: true, dash: '1 0' }] : [],
          xl: this._xl(t0, t1, days), aria: 'Tank level, last ' + days + ' days',
          fmt: function (tm, x) { return self._tlabel(tm, days) + ' · ' + Math.round(x) + '%'; } });
        /* Fuel burned, from the card's days (every drive, the tank's level at each end of it).
           Without them, each run's settled start less its settled end: summing every dip
           counts the tank sloshing as fuel, and once counted 174 gallons in a week. */
        var dd = this._days(s, 60);
        var inWin = (dd || []).filter(function (x) { return pd(x.d).getTime() >= t0 && dayGal(x) != null && dwhole(x) && x.d !== today(); });
        if (inWin.length >= 2) used = inWin.reduce(function (a, x) { return a + dayGal(x); }, 0) / inWin.length * 7;
        else if (dd === null) used = null;
        else {
          var drop = 0, first = null;
          var mid = function (xs) { var q = xs.map(function (p) { return p[1]; }).sort(function (a, b) { return a - b; }); return q[Math.floor(q.length / 2)]; };
          runs.forEach(function (run) { if (first === null) first = run[0][0]; if (run.length >= 6) drop += Math.max(0, mid(run.slice(0, 3)) - mid(run.slice(-3))); });
          var spanD = first ? (t1 - first) / 86400000 : 0;
          if (spanD >= 3) used = drop / 100 * tank / 3.785411784 / spanD * 7;
        }
      }
    }
    var lastF = (v.refuels || []).slice(-1)[0];
    html += this._rows([
      r && tank ? ['In the tank', (r.v * toL / 3.785411784).toFixed(1) + ' gal'] : null,
      ['Last fill-up', lastF ? dmonth(dlocal(lastF.at)) : 'none seen yet'],
      used != null ? ['Used per week', used.toFixed(1) + ' gal'] : null
    ]);
    return html + this._hlink(v.fuel_entity);
  }

  _ts_economy(t, s) {
    var v = this._data.vehicle, e = v.economy || {}, mpgSet = (this._data.settings || {}).mpg;
    var tanks = e.tanks || [];
    var html = this._big(e.mpg == null ? '—' : e.mpg.toFixed(1), e.mpg == null ? 'mpg · learning' : 'mpg');
    if (!tanks.length) {
      var fills = (v.refuels || []).length;
      html += this._nodata('Learning · ' + fills + ' fill-up' + (fills === 1 ? '' : 's') + '. A tank counts once a quarter of it is used between two fill-ups.');
    } else {
      var bars = tanks.slice(-8).map(function (x, i, a) {
        return { v: x.mpg, vt: x.mpg.toFixed(1), x: dmonth(x.at.slice(0, 10)), cur: i === a.length - 1, text: dmonth(x.at.slice(0, 10)) + ' · ' + x.mpg.toFixed(1) + ' mpg · ' + fmt(x.miles) + ' mi' };
      });
      html += this._bchart(bars, { values: true, rule: mpgSet, ruleLabel: mpgSet ? 'assumed ' + mpgSet : '', aria: 'Miles per gallon for each measured tank' });
      var best = tanks.reduce(function (a, x) { return x.mpg > a.mpg ? x : a; });
      html += this._rows([['Best tank', best.mpg.toFixed(1) + ' mpg'], ['Tanks measured', String(tanks.length)]]);
    }
    var ti = v.tires || {};
    if (ti.now && Object.keys(ti.now).length) {
      var lows = Object.keys(ti.now).map(function (p) { return ti.now[p] && ti.now[p].psi; }).filter(function (x) { return x != null; });
      html += '<button class="rel" data-act="tire" data-pos="fl"><span class="ico" style="width:26px;height:26px;border-radius:50%">' + I.tire + '</span><span class="rt"><b>Tires</b><span>' +
        (lows.length ? 'lowest ' + Math.round(Math.min.apply(null, lows)) + ' psi' : 'no reading') + '</span></span>' + I.chev + '</button>';
    }
    return html + this._hlink(v.fuel_entity);
  }

  _ts_battery(t, s) {
    var v = this._data.vehicle, be = v.battery_entity;
    var html = be ? this._range(s, [['At rest', 'rest'], ['Last drive', 'drive']], 'rest') : '';
    var rest = (v.rest || []).filter(function (x) { return x.v < 13.0; }).map(function (x) { return [new Date(x.at).getTime(), x.v]; });
    var last = rest[rest.length - 1];
    html += this._big(last ? last[1].toFixed(1) : '—', last ? 'V at rest' : 'no rest reading yet');
    var h = be ? this._need(s, [be], 3) : {};
    var runs = h ? this._runs(h[be]) : [];
    var drive = null;
    for (var i = runs.length - 1; i >= 0 && !drive; i--) if (runs[i].some(function (p) { return p[1] >= 13.0; })) drive = runs[i];
    var self = this;
    if (s.range === 'drive') {
      if (h === null) html += this._loading();
      else if (!drive) html += this._nodata('No drive in the last 3 days.');
      else {
        var d0 = drive[0][0], d1 = drive[drive.length - 1][0];
        html += this._lchart({ t0: d0, t1: d1, lo: 11.5, hi: 15, runs: [drive], xl: this._xl(d0, d1, 1),
          bands: [{ a: 13.5, b: 14.8, fill: 'color-mix(in srgb,var(--ok) 16%,transparent)', label: 'charging', lc: 'var(--ok)' }],
          aria: 'Voltage through the last drive', fmt: function (tm, x) { return self._tlabel(tm, 1) + ' · ' + x.toFixed(2) + ' V'; } });
      }
    } else if (!rest.length) html += this._nodata('The first reading comes when the ' + this._noun() + ' has been parked a while.');
    else {
      var t0 = Math.min(rest[0][0], Date.now() - 7 * 86400000), t1 = Date.now();
      var dd = (t1 - t0) / 86400000;
      html += this._lchart({ t0: t0, t1: t1, lo: 11.6, hi: 13.2, runs: [rest], dots: true, xl: this._xl(t0, t1, dd),
        bands: [{ a: 12.4, b: 12.8, fill: 'color-mix(in srgb,var(--ok) 16%,transparent)', label: 'healthy 12.4–12.8', lc: 'var(--ok)' }],
        rules: [{ v: 12.2, col: 'var(--over)', label: 'alert 12.2' }],
        aria: 'Resting voltage after each drive', fmt: function (tm, x) { return self._tlabel(tm, dd) + ' · ' + x.toFixed(2) + ' V'; } });
    }
    var month = rest.filter(function (p) { return p[0] > Date.now() - 30 * 86400000; });
    var chg = drive ? drive.filter(function (p) { return p[1] >= 13.0; }).map(function (p) { return p[1]; }).sort() : [];
    html += this._rows([
      month.length ? ['Lowest this month', Math.min.apply(null, month.map(function (p) { return p[1]; })).toFixed(1) + ' V'] : null,
      chg.length ? ['Charging', chg[Math.floor(chg.length / 2)].toFixed(1) + ' V'] : null
    ]);
    return html + this._rel('serpentine_belt', 'belt') + this._hlink(be);
  }

  _ts_codes(t, s) {
    var hs = this._hass.states;
    var mil = this._reading(t.mil), cnt = this._reading(t.count), since = t.since ? this._reading(t.since) : null, wu = t.warmups ? this._reading(t.warmups) : null;
    var on = mil && mil.v >= 1;
    var html = '<div class="tbig" style="align-items:center;gap:16px">' + (mil ? '<span class="lamp' + (on ? ' on' : '') + '"></span>' : '') +
      '<span class="n" style="color:' + (mil ? (on ? 'var(--over)' : 'var(--ok)') : 'var(--ink3)') + '">' + (mil ? (on ? 'On' : 'Clear') : '—') + '</span>' + (mil ? '' : '<span class="u">not reporting</span>') + '</div>';
    if (!hs[t.mil]) html += this._nodata('The check-engine reading has not reached Home Assistant yet.');
    else {
      var h = this._need(s, [t.mil], 90);
      if (h === null) html += this._loading();
      else {
        var t1 = Date.now(), t0 = t1 - 90 * 86400000, raw = h[t.mil] || [];
        var X = function (tm) { return 16 + (tm - t0) / (t1 - t0) * 318; };
        var svg = '<svg viewBox="0 0 350 64" role="img" aria-label="Check-engine light, last 90 days"><defs><pattern id="gh2" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.5" height="7" fill="var(--hatch)"/></pattern></defs>' +
          '<rect x="16" y="8" width="318" height="26" rx="8" fill="url(#gh2)"/>';
        raw.forEach(function (r, i) {
          if (r[1] === null) return;
          var a = Math.max(t0, r[0]), b = i + 1 < raw.length ? raw[i + 1][0] : t1;
          svg += '<rect x="' + X(a).toFixed(1) + '" y="8" width="' + Math.max(1, X(b) - X(a)).toFixed(1) + '" height="26" fill="' + (r[1] >= 1 ? 'var(--over)' : 'color-mix(in srgb,var(--ok) 35%,transparent)') + '"/>';
        });
        svg += '<text x="16" y="54" fill="var(--ink3)" font-size="11">' + esc(this._tlabel(t0, 90)) + '</text><text x="334" y="54" fill="var(--ink3)" font-size="11" text-anchor="end">Today</text></svg>';
        html += '<figure class="gchart"><figcaption class="eyebrow" style="margin-bottom:8px">Check-engine light · 90 days</figcaption>' + svg + '</figure>';
      }
    }
    var sinceMi = since ? (since.unit === 'km' ? since.v * 0.621371 : since.v) : null;
    html += this._rows([
      cnt ? ['Stored codes', Math.round(cnt.v) ? String(Math.round(cnt.v)) : 'None'] : null,
      sinceMi != null ? ['Since cleared', fmt(sinceMi) + ' mi'] : null,
      wu ? ['Warm-ups since cleared', fmt(wu.v)] : null
    ]);
    return html + this._rel('spark_plugs', 'plugs') + this._hlink(hs[t.mil] ? t.mil : t.since);
  }

  _ts_trim(t, s) {
    var ents = (t.entities || []).filter(Boolean);
    var html = this._range(s, [['Week', 7], ['Month', 30], ['3 mo', 90]], 30);
    var days = +s.range;
    var rs = ents.map(this._reading, this);
    var far = null;
    rs.forEach(function (x, i) { if (x && (!far || Math.abs(x.v) > Math.abs(far.v))) far = { v: x.v, i: i }; });
    html += this._big(far ? (far.v < 0 ? '−' : '+') + Math.abs(Math.round(far.v)) : '—', far ? '% · bank ' + (far.i + 1) : 'no reading');
    var h = this._need(s, ents, days);
    var worst = null;
    if (h === null) html += this._loading();
    else {
      var t1 = Date.now(), t0 = t1 - days * 86400000;
      var self = this;
      var all = ents.map(function (id) { return self._runs(h[id]); });
      if (!all.length || !all[0].length) html += this._nodata(s.herr ? 'History did not load.' : 'No trim readings in this window.');
      else {
        var vals = [];
        all.forEach(function (runs) { runs.forEach(function (r) { r.forEach(function (p) { if (p[0] >= t0) vals.push(p[1]); }); }); });
        worst = vals.reduce(function (a, x) { return a === null || Math.abs(x) > Math.abs(a) ? x : a; }, null);
        var lo = Math.min(-15, Math.min.apply(null, vals) - 2), hi = Math.max(15, Math.max.apply(null, vals) + 2);
        var drv = days > 2;
        html += this._lchart({ t0: t0, t1: t1, lo: lo, hi: hi, runs: drv ? this._perDrive(all[0]) : all[0], dots: drv,
          others: all.slice(1).map(function (r) { return drv ? self._perDrive(r) : r; }), ticks: all[0].map(function (x) { return x[0][0]; }),
          bands: [{ a: -10, b: 10, fill: 'color-mix(in srgb,var(--ok) 14%,transparent)' }],
          rules: [{ v: 0, col: 'var(--ink3)', dash: '1 0' }, { v: 12, col: 'var(--over)', label: '+12 alert' }, { v: -12, col: 'var(--over)', label: '−12 alert' }],
          xl: this._xl(t0, t1, days), aria: 'Long-term fuel trim, last ' + days + ' days',
          legend: all.length > 1 ? '<figcaption class="tleg"><span><i style="background:var(--cav)"></i>Bank 1</span><span><i style="background:color-mix(in srgb,var(--ink3) 50%,transparent)"></i>Bank 2</span></figcaption>' : '',
          fmt: function (tm, x) { return self._tlabel(tm, days) + (drv ? ' drive' : '') + ' · ' + (x < 0 ? '−' : '+') + Math.abs(x).toFixed(1) + '%'; } });
      }
    }
    var other = far && rs.length > 1 ? rs[far.i ? 0 : 1] : null;
    var sg = function (x) { return (x < 0 ? '−' : '+') + Math.abs(Math.round(x)) + '%'; };
    html += this._rows([
      other ? ['Bank ' + (far.i ? 1 : 2), sg(other.v)] : null,
      worst !== null ? ['Furthest in ' + (days === 7 ? 'a week' : days === 30 ? 'a month' : '3 months'), sg(worst)] : null
    ]);
    return html + this._rel('intake_filter', 'intake') + this._hlink(ents[0]);
  }

  /* Miles per month, from the odometer readings we have (log visits + the live odometer).
     Between two readings the miles are spread evenly, and a month that rests on that
     spreading is drawn dashed: an estimate is never drawn as a measurement. */
  _ts_pace(t, s) {
    var v = this._data.vehicle;
    var html = this._range(s, [['Day', 'd'], ['Week', 'w'], ['Year', 'y'], ['All', 'all']], 'd');
    html += this._big(v.pace ? fmt(v.pace) : '—', 'mi a day');
    var pts = (v.points || []).map(function (p) { return [pd(p[0]).getTime(), +p[1]]; }).filter(function (p) { return isFinite(p[0]) && p[1] > 0; });
    if (v.odometer != null) pts.push([Date.now(), v.odometer]);
    pts.sort(function (a, b) { return a[0] - b[0]; });
    pts = pts.filter(function (p, i) { return !i || p[1] >= pts[i - 1][1]; });
    var f = function (tm) {
      if (tm <= pts[0][0]) return pts[0][1];
      for (var i = 1; i < pts.length; i++) if (tm <= pts[i][0]) { var a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * (tm - a[0]) / ((b[0] - a[0]) || 1); }
      return pts[pts.length - 1][1];
    };
    var near = function (tm) { return pts.some(function (p) { return Math.abs(p[0] - tm) < 10 * 86400000; }); };
    var now = new Date(), bars = [];
    /* Days and weeks come from the dongle's card, which has every drive; a day it has no file
       for is spread from the odometer readings and drawn dashed, like any other estimate. */
    var dw = s.range === 'd' || s.range === 'w';
    var cd = dw ? this._days(s, 90) : [];
    /* Before the card, HA's own odometer history: the odometer only moves while it is read, so
       the last reading before a day's end less the last before its start is that day's miles. */
    var oh = dw && v.odometer_entity ? this._need(s, [v.odometer_entity], 30) : {};
    if (cd === null || oh === null) return html + this._loading();
    var byD = {};
    cd.forEach(function (x) { byD[x.d] = x; });
    var dayMi = this._dayMi(cd, (oh || {})[v.odometer_entity]);
    var d00 = new Date(); d00.setHours(0, 0, 0, 0);
    if (s.range === 'd') {
      for (var di = 13; di >= 0; di--) {
        var dt = new Date(d00); dt.setDate(dt.getDate() - di);
        var q = dayMi(dt.getTime());
        if (!q) continue;
        var dl = dt.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2);
        bars.push({ v: q.v, x: di === 0 ? 'Today' : dl, cur: di === 0, est: q.est, d: q.card ? dlocal(dt.toISOString()) : null,
          text: dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + (q.est ? '≈ ' : '') + fmt(q.v) + ' mi' });
      }
    } else if (s.range === 'w') {
      var w0 = new Date(d00); w0.setDate(w0.getDate() - ((w0.getDay() + 6) % 7));     // Monday
      for (var wi = 11; wi >= 0; wi--) {
        var ws = new Date(w0); ws.setDate(ws.getDate() - wi * 7);
        var sum = 0, est = false, any = false;
        for (var dj = 0; dj < 7; dj++) {
          var de = new Date(ws); de.setDate(de.getDate() + dj);
          if (de.getTime() > Date.now()) break;
          var q2 = dayMi(de.getTime());
          if (!q2) { est = true; continue; }      // a week missing a day is a floor, drawn dashed
          any = true; sum += q2.v; est = est || q2.est;
        }
        if (!any) continue;
        var wl = ws.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        bars.push({ v: sum, x: wi === 0 ? 'This wk' : wl, cur: wi === 0, est: est,
          text: 'Week of ' + wl + (wi === 0 ? ' so far' : '') + ' · ' + (est ? '≥ ' : '') + fmt(sum) + ' mi' });
      }
    } else if (pts.length >= 2) {
      var first = pts[0][0];
      if (s.range === 'all') {
        for (var y = new Date(first).getFullYear(); y <= now.getFullYear(); y++) {
          var a = Math.max(first, new Date(y, 0, 1).getTime()), b = Math.min(Date.now(), new Date(y + 1, 0, 1).getTime());
          var mi = f(b) - f(a);
          bars.push({ v: mi, x: '’' + String(y).slice(2), cur: y === now.getFullYear(), est: !(near(a) && near(b)), text: y + ' · ' + fmt(mi) + ' mi' + (a > new Date(y, 0, 1).getTime() ? ' (from first record)' : '') });
        }
      } else {
        for (var m = 11; m >= 0; m--) {
          var ms = new Date(now.getFullYear(), now.getMonth() - m, 1), me = new Date(now.getFullYear(), now.getMonth() - m + 1, 1);
          if (me.getTime() <= first) continue;
          var a2 = Math.max(first, ms.getTime()), b2 = Math.min(Date.now(), me.getTime());
          var mi2 = f(b2) - f(a2);
          var lab = ms.toLocaleDateString('en-US', { month: 'short' });
          bars.push({ v: mi2, x: lab, cur: m === 0, est: !(near(a2) && near(b2)), text: lab + (m === 0 ? ' so far' : '') + ' · ' + fmt(mi2) + ' mi' + (near(a2) && near(b2) ? '' : ' (est.)') });
        }
      }
    }
    if (bars.length) {
      var past = bars.filter(function (b) { return !b.cur && !(dw && b.est); });   // a partial week is no average
      var avg = past.length ? past.reduce(function (x, b) { return x + b.v; }, 0) / past.length : null;
      var per = { d: ' / day', w: ' / wk', y: ' / mo', all: ' / yr' }[s.range];
      html += this._bchart(bars, { rule: avg, ruleLabel: avg ? 'avg ' + fmt(avg) + per : '',
        aria: { d: 'Miles each day, last two weeks', w: 'Miles each week, last 12 weeks', y: 'Miles each month, last 12 months', all: 'Miles each year' }[s.range] });
    } else html += this._nodata(s.range === 'd' || s.range === 'w' ? 'The dongle’s card has no days yet.' : 'Pace needs two odometer readings.');
    var rows = [];
    if (pts.length >= 2) {
      var j1 = new Date(now.getFullYear(), 0, 1).getTime();
      if (pts[0][0] <= j1) rows.push(['This year', (near(j1) ? '' : '≈ ') + fmt(f(Date.now()) - f(j1)) + ' mi']);
      if (v.pace && v.odometer != null) {
        var goal = Math.ceil((v.odometer + 1) / 50000) * 50000;
        var when = new Date(Date.now() + (goal - v.odometer) / v.pace * 86400000);
        rows.push([fmt(goal) + ' mi', '≈ ' + when.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })]);
      }
    }
    html += this._rows(rows);
    /* The next stop: the soonest item not yet overdue, and whatever falls due with it. */
    var due = this._items().filter(function (i) { return i.status !== 'over' && i.status !== 'nolog' && i.remaining != null; }).sort(function (a, b) { return a.remaining - b.remaining; });
    if (due.length) {
      var with1 = due.filter(function (i) { return i.remaining - due[0].remaining <= 1000; }).slice(0, 3);
      var dd = v.pace ? Math.round(due[0].remaining / v.pace) : null;
      html += '<button class="rel" data-act="item" data-n="' + due[0].n + '"><span class="stackn" style="margin:0">' + with1.map(function (i) { return '<span class="nb ' + i.status + '">' + i.n + '</span>'; }).join('') +
        '</span><span class="rt"><b>Next stop</b><span>' + fmt(due[0].remaining) + ' mi' + (dd != null ? ' · about ' + dd + ' day' + (dd === 1 ? '' : 's') : '') + '</span></span>' + I.chev + '</button>';
    }
    return html + this._hlink(v.odometer_entity);
  }

  /* Coolant and transmission: a temperature through the last drive or across a month. */
  _tempSheet(t, s, c) {
    var id = t.entity, unit = this._unit(id);
    var toF = function (x) { return unit === '°F' ? x : x * 9 / 5 + 32; };
    var html = id && this._hass.states[id] ? this._range(s, [['Last drive', 'drive'], ['Month', 30]], 'drive') : '';
    var r = id ? this._reading(id) : null;
    html += this._big(r ? String(Math.round(toF(r.v))) : '—', r ? '°F' + (c.word ? ' ' + c.word : '') + (r.live ? '' : ' · ' + ago(r.at)) : 'not reporting yet');
    if (!id || !this._hass.states[id]) return html + this._nodata('This reading has not reached Home Assistant yet. It is on the dongle’s list and appears after a drive.') + this._rel(c.rel);
    var h = this._need(s, [id], 30);
    var runs = h ? this._runs(h[id], toF) : [];
    var lastRun = runs.filter(function (x) { return x.length > 1; }).slice(-1)[0];
    var self = this;
    var o = { lo: 40, hi: Math.max(c.hot + 15, 250), bands: [{ a: c.band[0], b: c.band[1], fill: 'color-mix(in srgb,var(--ok) 14%,transparent)', label: 'normal ' + c.band[0] + '–' + c.band[1], lc: 'var(--ok)' }],
      rules: [{ v: c.hot, col: 'var(--over)', label: 'hot ' + c.hot }] };
    if (h === null) html += this._loading();
    else if (s.range === 'drive') {
      if (!lastRun) html += this._nodata('No drive in the last month.');
      else {
        var d0 = lastRun[0][0], d1 = lastRun[lastRun.length - 1][0];
        o.t0 = d0; o.t1 = d1; o.runs = [lastRun]; o.xl = this._xl(d0, d1, 1); o.aria = c.name + ' through the last drive';
        o.fmt = function (tm, x) { return self._tlabel(tm, 1) + ' · ' + Math.round(x) + '°F'; };
        html += this._lchart(o);
      }
    } else if (!runs.length) html += this._nodata('No readings this month.');
    else {
      var t1 = Date.now(), t0 = t1 - 30 * 86400000;
      o.t0 = t0; o.t1 = t1; o.runs = this._perDrive(runs, 'max'); o.dots = true; o.ticks = runs.map(function (x) { return x[0][0]; }); o.xl = this._xl(t0, t1, 30); o.aria = c.name + ', last month';
      o.fmt = function (tm, x) { return self._tlabel(tm, 30) + ' drive · peak ' + Math.round(x) + '°F'; };
      html += this._lchart(o);
    }
    var mx = function (rs) { var m = null; rs.forEach(function (x) { x.forEach(function (p) { if (m === null || p[1] > m) m = p[1]; }); }); return m; };
    var rows = [];
    if (c.warm && lastRun && lastRun[0][1] < 140) {
      var hit = lastRun.find(function (p) { return p[1] >= c.warm; });
      if (hit) rows.push(['Warm-up', Math.max(1, Math.round((hit[0] - lastRun[0][0]) / 60000)) + ' min']);
    } else if (!c.warm && lastRun) rows.push(['Peak this drive', Math.round(mx([lastRun])) + '°F']);
    if (runs.length) rows.push(['Hottest this month', Math.round(mx(runs)) + '°F']);
    html += this._rows(rows);
    return html + this._rel(c.rel) + this._hlink(id);
  }
  _ts_coolant(t, s) { return this._tempSheet(t, s, { name: 'Coolant temperature', band: [180, 210], hot: 230, warm: 176, rel: 'coolant' }); }
  _ts_trans(t, s) { return this._tempSheet(t, s, { name: 'Transmission fluid temperature', band: [160, 200], hot: 230, word: 'fluid', rel: 'atf' }); }

  /* The Garage log and the truck's own oil reminder, side by side. They should agree; when
     they do not, one of them was not reset (or not logged) at the last change. */
  _ts_oil(t, s) {
    var v = this._data.vehicle;
    var sc = (v.schedule.items || []).find(function (x) { return x.id === 'oil'; });
    var st = sc ? this._item(sc.n) : null;
    var iv = st && st.interval;
    var since = st && st.status !== 'nolog' && iv ? iv - st.remaining : null;
    var c = t.entity ? this._reading(t.entity) : null;
    var truck = c ? (c.unit === 'km' ? c.v * 0.621371 : c.v) : null;
    var html = st && st.status !== 'nolog' ? this._big(fmt(Math.abs(st.remaining)), st.remaining < 0 ? 'mi over' : 'mi to change', st.remaining < 0 ? 'flat' : '') : this._big('—', 'no oil change logged');
    var bar = function (label, mi, col) {
      return '<div class="obar"><div class="ol"><span>' + esc(label) + '</span><span>' + (mi == null ? '—' : fmt(mi) + ' mi') + '</span></div><div class="tr">' +
        (mi == null ? '<i class="hatchbox" style="width:100%;height:100%;border-radius:8px"></i>' : '<i style="width:' + Math.max(2, Math.min(100, mi / (iv || 5000) * 100)).toFixed(1) + '%;background:' + col + '"></i>') + '</div></div>';
    };
    html += '<div class="obars">' + bar('Garage log', since, 'var(--cav)') + bar(this._noun(true) + '’s reminder', truck, 'color-mix(in srgb,var(--cav) 32%,var(--track))') +
      '<div class="ol mini" style="display:flex;justify-content:space-between"><span>' + esc(st && st.last_date ? dmonth(st.last_date) + ' · ' + fmt(st.last_odometer) : '') + '</span><span>' + (iv ? fmt(iv) : '') + '</span></div></div>';
    if (since != null && truck != null) {
      var diff = Math.round(Math.abs(since - truck));
      html += diff <= 150 ? '<div class="okchip">' + I.check + 'They agree</div>' : '<div class="okchip soon">Off by ' + fmt(diff) + ' mi</div>';
    } else if (truck == null) html += '<div class="mini">The ' + this._noun() + '’s reminder has not reached Home Assistant yet.</div>';
    /* Miles between changes, from the log. */
    var hist = ((st && st.history) || []).filter(function (e) { return e.odometer != null; });
    var bars = [];
    for (var i = 1; i < hist.length; i++) {
      var mi = hist[i].odometer - hist[i - 1].odometer;
      if (mi > 0) bars.push({ v: mi, x: '’' + String(hist[i].date || '').slice(2, 4), text: dmonth(hist[i].date) + ' · ' + fmt(mi) + ' mi' });
    }
    if (since != null) bars.push({ v: since, x: 'now', cur: true, text: 'Now · ' + fmt(since) + ' mi so far' });
    bars = bars.slice(-6);
    if (bars.length > 1) html += '<div class="eyebrow">Miles between changes</div>' + this._bchart(bars, { rule: iv, ruleLabel: iv ? 'every ' + k(iv) : '', aria: 'Miles between oil changes' });
    return html + (sc ? this._rel('oil') : '') + this._hlink(t.entity);
  }

  /* The card's day summaries (garage/days): null while they load, [] when there are none. */
  _days(s, n) {
    var self = this, v = this._data.vehicle;
    this._dc = this._dc || {};
    var key = v.entry_id + '|' + n, c = this._dc[key];
    if (c && c.out && Date.now() - c.at < 120000) return c.out;
    if (!c || (c.out && Date.now() - c.at >= 120000)) {
      c = this._dc[key] = { at: Date.now(), out: c && c.out };
      this._hass.callWS({ type: 'garage/days', entry_id: v.entry_id, days: n }).then(function (r) {
        c.out = (r && r.days) || []; c.at = Date.now();
        if (self._sheet === s) self._renderSheet(true);
      }, function () { c.out = []; c.at = Date.now(); if (self._sheet === s) self._renderSheet(true); });
    }
    return c.out || null;
  }

  /* Miles on the local day starting at t: the card's day where it saw the whole of it, else HA's
     odometer history (the odometer only moves while it is read, so the last reading before the
     day's end less the last before its start is the day), else null: not known, not zero. */
  _dayMi(cd, odo) {
    var v = this._data.vehicle;
    var od = (odo || []).filter(function (r) { return r[1] != null && r[1] > 0; });
    var oconv = this._unit(v.odometer_entity) === 'km' ? 0.621371 : 1;
    var lastBy = function (t) { var x = null; for (var i = 0; i < od.length && od[i][0] <= t; i++) x = od[i][1]; return x; };
    var byD = {};
    (cd || []).forEach(function (x) { byD[x.d] = x; });
    return function (t) {
      var x = byD[dlocal(new Date(t).toISOString())];
      if (x && dwhole(x)) return { v: x.mi, est: false, card: true };
      var a0 = lastBy(t), b0 = lastBy(Math.min(Date.now(), t + 86400000));
      if (a0 != null && b0 != null) return { v: Math.max(x ? x.mi : 0, (b0 - a0) * oconv), est: false, card: !!x };
      return null;
    };
  }

  /* One day's drives on a 24-hour track. ds: [[a_ms, b_ms], ...] */
  _dayStrip(ds, a, w, h) {
    var out = '';
    ds.forEach(function (x) {
      var xa = Math.max(0, (x[0] - a) / 86400000) * w, xb = Math.min(1, (x[1] - a) / 86400000) * w;
      out += '<rect x="' + xa.toFixed(1) + '" y="0" width="' + Math.max(2, xb - xa).toFixed(1) + '" height="' + h + '" rx="' + Math.min(3, h / 2) + '" fill="var(--cav)"/>';
    });
    return out;
  }

  /* A day: how far, how long, how many trips, the fuel, the tires, the hottest the engine ran. */
  _daySheet(s) {
    var v = this._data.vehicle, self = this;
    var dd = this._days(s, 60);
    var d0 = pd(s.d), a = d0.getTime();
    var title = d0.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    var html = this._sheetHead(title, '<span class="ico">' + I.odo + '</span>');
    if (dd === null) return html + this._big('…', '') + this._loading();
    var day = dd.find(function (x) { return x.d === s.d; });
    var prev = null, next = null;
    for (var k = 0; k < dd.length; k++) { if (dd[k].d < s.d) prev = dd[k].d; if (dd[k].d > s.d && !next) next = dd[k].d; }
    html += '<div class="seg dnav" role="group" aria-label="Day">' +
      '<button data-act="day" data-d="' + (prev || '') + '"' + (prev ? '' : ' disabled') + ' aria-label="Day before">‹ ' + (prev ? esc(pd(prev).toLocaleDateString('en-US', { weekday: 'short' })) : '') + '</button>' +
      '<button data-act="day" data-d="' + (next || '') + '"' + (next ? '' : ' disabled') + ' aria-label="Day after">' + (next ? esc(pd(next).toLocaleDateString('en-US', { weekday: 'short' })) : '') + ' ›</button></div>';
    if (!day) return html + this._big('—', 'mi') + this._nodata('The dongle’s card has nothing for this day.');
    var whole = dwhole(day);
    html += this._big((whole ? '' : '≥ ') + (day.mi >= 10 ? fmt(day.mi) : day.mi.toFixed(1)), 'mi');
    var ds = (day.drives || []).map(function (x) { return [x.a * 1000, x.b * 1000]; });
    var W = 318;
    var svg = '<svg viewBox="0 0 350 40" role="img" aria-label="Drives across the day"><g transform="translate(16,4)"><rect width="' + W + '" height="14" rx="4" fill="var(--track)"/>' + this._dayStrip(ds, a, W, 14) + '</g>';
    ['12a', '6a', '12p', '6p', '12a'].forEach(function (l, j) { svg += '<text x="' + (16 + j * W / 4) + '" y="36" fill="var(--ink3)" font-size="11" text-anchor="' + (j === 0 ? 'start' : j === 4 ? 'end' : 'middle') + '">' + l + '</text>'; });
    html += '<figure class="gchart">' + svg + '</svg></figure>';
    var fill = (v.refuels || []).filter(function (f) { return f.at && dlocal(f.at) === s.d; });
    var toG = (this._unit(v.fuel_entity) === 'gal' ? 3.785411784 : 1) / 3.785411784;
    var avg = function (o) { var ks = Object.keys(o || {}); return ks.length ? ks.reduce(function (x, k2) { return x + o[k2]; }, 0) / ks.length : null; };
    var tc = day.tires ? avg(day.tires.cold) : null, tw = day.tires ? avg(day.tires.warm) : null;
    var n = (day.drives || []).length;
    html += this._rows([
      whole ? null : ['Recorded from', hm(day.from * 1000)],
      n ? ['Driving', hdur(day.drive_s)] : null,
      n ? ['Trips', n + (day.starts > n ? ' · ' + day.starts + ' starts' : '')] : ['Trips', whole ? 'Parked all day' : 'None recorded'],
      dayGal(day) != null && n ? ['Fuel', dayGal(day).toFixed(1) + ' gal' + (dayMpg(day) ? ' · ' + dayMpg(day).toFixed(1) + ' mpg' : '')] : null,
      fill.length ? ['Filled up', fill.map(function (f) { return hm(new Date(f.at).getTime()) + ' · ' + ((f.after - f.before) * toG).toFixed(1) + ' gal'; }).join(', ')] : null,
      tc != null ? ['Tires', Math.round(tc) + (tw != null ? ' → ' + Math.round(tw) : '') + ' psi'] : null,
      day.cool_max_f != null && n ? ['Engine peak', day.cool_max_f + '°F'] : null,
      day.volt_min != null ? ['Battery', day.volt_min.toFixed(1) + (day.volt_max != null && day.volt_max - day.volt_min >= 0.1 ? '–' + day.volt_max.toFixed(1) : '') + ' V'] : null
    ]);
    this._loadMotion();
    var md = (((this._motion() || {}).days || []).find(function (z) { return z.d === s.d; }) || {}).drives || [];
    if (n) html += '<div class="eyebrow">Trips</div>' + this._rows((day.drives || []).map(function (x) {
      var q = md.find(function (z) { return z.a < x.b && z.b > x.a; });      // the same drive, by overlap
      return [hm(x.a * 1000) + ' – ' + hm(x.b * 1000), (x.mi >= 10 ? fmt(x.mi) : x.mi.toFixed(1)) + ' mi' + (q ? ' · ' + q.smooth : '')];
    }));
    return html;
  }

  /* Where the truck is. There is no GPS fix, so this reads the dongle itself: it only reaches
     Home Assistant over home Wi-Fi, so going quiet with the engine running means it drove
     away, and going quiet with the engine off means it fell asleep at home. */

  _ts_parked(t, s) {
    var v = this._data.vehicle, be = v.battery_entity;
    if (!be) return this._big('—', 'no dongle') + this._nodata('Needs the dongle’s voltage sensor.');
    if (!t.phone || !t.audio) return this._big('—', 'no phone') + this._nodata('Needs the phone’s location and audio-output sensors.');
    var h = this._need(s, [be, t.audio, t.phone, t.place, v.odometer_entity], 8, true);   // parked: HA alone, like the tile; the card's days come apart
    if (h === null) return this._big('…', '') + this._loading();
    var spans = parkSpans(h[be], h[t.audio], h[t.phone], t.place ? h[t.place] : [], Date.now());
    var stops = spans.filter(function (x) { return x[0] !== 'drive'; });
    var now = stops[stops.length - 1];
    var run = this._running();
    var html = this._big(run ? 'Driving' : now ? parkLabel(now[0]) : '—', run ? '' : now ? ago(new Date(now[1]).toISOString()) : 'no stop this week');
    var t1 = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
    var day0 = d0.getTime() - 6 * 86400000;
    var seen = {};
    /* HA says where it stood; the dongle's card says when it moved, and how far, even on a
       drive HA never heard. Each day is a row you can open. */
    var cd = this._days(s, 60) || [];
    var byD = {};
    cd.forEach(function (x) { byD[x.d] = x; });
    var dayMi = this._dayMi(cd, h[v.odometer_entity]);
    var rowsH = '';
    for (var di = 6; di >= 0; di--) {
      var a = day0 + di * 86400000, b = a + 86400000;
      var dk = dlocal(new Date(a).toISOString()), cday = byD[dk];
      var lab = di === 6 ? 'Today' : new Date(a).toLocaleDateString('en-US', { weekday: 'short' });
      var svg = '<svg viewBox="0 0 250 14" preserveAspectRatio="none" aria-hidden="true">' + parkHatch('pkh-' + di) + '<rect width="250" height="14" rx="3" fill="var(--track)"/>';
      spans.forEach(function (sp) {
        if (sp[0] === 'drive' && cday) return;     // the card's drives are the truer ones
        var sa = Math.max(a, sp[1]), sb = Math.min(b, sp[2], t1);
        if (sb <= sa) return;
        seen[sp[0]] = 1;
        var dr = sp[0] === 'drive';
        svg += '<rect x="' + ((sa - a) / 86400000 * 250).toFixed(1) + '" y="' + (dr ? 3 : 0) + '" width="' + Math.max(2, (sb - sa) / 86400000 * 250).toFixed(1) + '" height="' + (dr ? 8 : 14) + '" rx="' + (dr ? 2 : 3) + '" fill="' + (dr ? 'var(--ink)' : parkFill(sp[0], 'pkh-' + di)) + '"' + (dr ? ' stroke="var(--card)" stroke-width="1"' : '') + '/>';
      });
      if (cday) (cday.drives || []).forEach(function (x) {
        seen.drive = 1;
        var xa = (x.a * 1000 - a) / 86400000 * 250, xb = (x.b * 1000 - a) / 86400000 * 250;
        svg += '<rect x="' + xa.toFixed(1) + '" y="3" width="' + Math.max(2, xb - xa).toFixed(1) + '" height="8" rx="2" fill="var(--ink)" stroke="var(--card)" stroke-width="1"/>';
      });
      svg += '</svg>';
      var q = dayMi(a);
      var mi = !q ? '—' : q.v >= 10 ? fmt(q.v) : q.v >= 0.05 ? q.v.toFixed(1) : '0';
      rowsH += '<button class="pkday"' + (cday ? ' data-act="day" data-d="' + dk + '"' : ' aria-disabled="true"') + '><span class="l">' + esc(lab) + '</span>' + svg +
        '<span class="m">' + mi + '<small>' + (mi !== '—' ? ' mi' : '') + '</small></span></button>';
    }
    var keys = ['home'].concat(Object.keys(seen).filter(function (k) { return ['home', 'away', 'unknown', 'drive'].indexOf(k) < 0; }).sort(), ['away', 'unknown', 'drive'])
      .filter(function (k) { return seen[k]; });
    var sw = function (fill, thin) { return '<i style="background:' + fill + ';height:' + (thin ? 4 : 10) + 'px;width:10px;border-radius:' + (thin ? 2 : 3) + 'px"></i>'; };
    html += '<figure class="gchart"><div class="pkdays">' + rowsH + '</div><figcaption class="tleg">' + keys.map(function (k) {
      return '<span>' + (k === 'unknown' ? '<i class="hatchbox" style="height:10px;width:10px;border-radius:3px"></i>' : k === 'drive' ? sw('var(--ink)') : sw(parkFill(k))) + esc(parkLabel(k)) + '</span>';
    }).join('') + '<span>' + sw('var(--track)') + 'No reading</span></figcaption></figure>';
    var rest = (v.rest || []).filter(function (x) { return x.v < 13.0; }).slice(-1)[0];
    html += this._rows([
      now && !run ? ['Since', new Date(now[1]).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })] : null,
      now && !run && now[3] ? ['Where', now[3]] : null,
      now && !run && now[4] ? ['Not placed', now[4].charAt(0).toUpperCase() + now[4].slice(1)] : null,
      rest ? ['Battery while parked', rest.v.toFixed(1) + ' V'] : null
    ]);
    return html;
  }


  _ts_since_clear(t, s) { return this._ts_codes({ mil: t.mil, count: t.count, since: t.entity, warmups: t.warmups }, s); }

  _logCard(log) {
    var rows = log.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.odometer || 0) - (a.odometer || 0); });
    var shown = this._showAll ? rows : rows.slice(0, 6);
    var sched = this._data.vehicle.schedule.items;
    var short = function (n) { var it = sched.find(function (x) { return x.n === n; }); return it ? it.short : '#' + n; };
    var BY = { self: 'me', dealer: 'dealer', shop: 'shop' };
    var rcs = (this._data && this._data.receipts) || {};
    var html = '<section class="card logcard" style="padding-bottom:12px"><div class="hd"><span class="ico">' + I.log + '</span><span class="t">Log</span>' +
      (rows.length ? '<button class="hdbtn" data-act="export"' + (this._exporting ? ' disabled' : '') + ' title="A printable service record and a CSV, e.g. for a sale">Service record</button>' : '') +
      '</div><div style="margin-top:6px">';
    if (!rows.length) html += '<div class="emptylog"><b>Nothing logged yet</b><span>Services you log, or add with Catch up, appear here.</span></div>';
    shown.forEach(function (e) {
      var meta = [e.odometer == null ? '—' : du(e.odometer) + (UNIT === 'h' ? ' h' : ''), BY[e.by] || ''].filter(Boolean).join(' · ');
      var rc = (rcs[e.id] || []).length;
      html += '<button class="entry" data-act="edit" data-id="' + esc(e.id) + '"><span class="d"><b>' + esc(dyear(e.date)) + (e.edited ? '<span class="edited">edited</span>' : '') + '</b><span>' + esc(meta) + '</span></span><span class="its">' +
        (e.items || []).map(function (i) { return '<span class="tag">' + esc(short(i.n)) + '</span>'; }).join('') +
        (rc ? '<span class="rmark" title="' + rc + (rc === 1 ? ' receipt' : ' receipt pages') + '">' + I.receipt + '</span>' : '') + '</span></button>';
    });
    if (rows.length > 6) html += '<button class="more" data-act="all">' + (this._showAll ? 'Show fewer' : 'Show all ' + rows.length) + '</button>';
    return html + '</div></section>';
  }

  /* Catch up: one card per never-logged item, each answered on its own (Done at a mileage and
     date, or Not sure, which writes nothing and stays hatched). "Same visit as" fills a past
     visit in, and an answer that matches a logged visit joins that entry instead of making a
     second one at the same mileage. */
  _catchSheet(s) {
    var v = this._data.vehicle;
    var sched = v.schedule.items, items = this._items();
    var visits = (this._data.log || []).slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }).slice(0, 4);
    var KW = { change: 'change', inspect: 'inspect', rotate: 'rotate', grease: 'grease' };
    var html = '<div class="grab" aria-hidden="true"></div><div class="shd"><span class="t">Catch up</span><span class="chip" style="margin-left:0">' + s.items.length + ' never logged</span>' +
      '<button class="x" data-act="close" aria-label="Close">' + I.x + '</button></div>';
    if (visits.length) {
      html += '<div class="cuv"><span class="eyebrow">Same visit as</span><div class="visits">' + visits.map(function (e) {
        return '<button data-act="visit" data-id="' + esc(e.id) + '" aria-pressed="' + (s.visit === e.id) + '">' + esc(dyear(e.date)) + (e.odometer != null ? ' · ' + du(e.odometer) : '') + '</button>';
      }).join('') + '</div></div>';
    }
    html += '<div class="cus">' + s.items.map(function (n) {
      var it = sched.find(function (x) { return x.n === n; }) || {}, st = items.find(function (x) { return x.n === n; }) || {};
      var a = s.ans[n] || {};
      var done = a.mode === 'done';
      var h = '<div class="cu"><div class="cuh"><span class="nb ' + (done ? 'sel' : 'nolog') + '">' + n + '</span><span class="cut"><b>' + esc(it.name || it.short) + '</b><span>' +
        esc((KW[it.kind] || 'change') + (st.interval ? ' every ' + dk(st.interval) : '') + (st.months ? (st.interval ? ' or ' : ' every ') + st.months + ' mo' : '')) + '</span></span>' +
        '<div class="seg sm" role="group" aria-label="' + esc(it.short) + '"><button data-act="cu" data-n="' + n + '" data-m="done" aria-pressed="' + done + '">Done</button>' +
        '<button data-act="cu" data-n="' + n + '" data-m="unsure" aria-pressed="' + (a.mode === 'unsure') + '">Not sure</button></div></div>';
      if (done) {
        h += '<div class="fields"><div class="fld"><label for="g-cu-o' + n + '">' + (UNIT === 'h' ? 'Hours' : 'Odometer') + '</label><input id="g-cu-o' + n + '" data-cu-odo="' + n + '" inputmode="' + (UNIT === 'h' ? 'decimal' : 'numeric') + '" autocomplete="off" placeholder="' + (UNIT === 'h' ? 'hours' : 'miles') + '" value="' + esc(a.odo ? du(String(a.odo).replace(/[^0-9.]/g, '')) : '') + '"></div>' +
          '<div class="fld"><label for="g-cu-d' + n + '">Date</label><input id="g-cu-d' + n + '" data-cu-date="' + n + '" type="date" max="' + today() + '" value="' + esc(a.date || '') + '"></div></div>';
      }
      return h + '</div>';
    }).join('') + '</div>';
    html += '<div class="err" role="alert" hidden></div>';
    var cnt = s.items.filter(function (n) { return (s.ans[n] || {}).mode === 'done'; }).length;
    html += '<button class="pri" data-act="cusave"' + (cnt ? '' : ' disabled') + '>' + I.check + (cnt ? 'Log ' + cnt + (cnt === 1 ? ' item' : ' items') : 'Mark what you know') + '</button>';
    return html;
  }

  /* Typed text lives in the inputs; copy it into the sheet state before anything re-renders. */
  _cuSync() {
    var s = this._sheet;
    if (!s || s.kind !== 'catchup') return;
    this.shadowRoot.querySelectorAll('[data-cu-odo]').forEach(function (el) { (s.ans[el.dataset.cuOdo] = s.ans[el.dataset.cuOdo] || {}).odo = el.value; });
    this.shadowRoot.querySelectorAll('[data-cu-date]').forEach(function (el) { (s.ans[el.dataset.cuDate] = s.ans[el.dataset.cuDate] || {}).date = el.value; });
  }

  _cuFill(a, id) {
    var e = (this._data.log || []).find(function (x) { return x.id === id; });
    if (!e) return;
    a.odo = e.odometer == null ? '' : String(Math.round(e.odometer));
    a.date = e.date || '';
    a.from = id;
  }

  async _cuSave() {
    if (this._busy) return;
    this._cuSync();
    var s = this._sheet, v = this._data.vehicle, self = this;
    var sched = v.schedule.items;
    var KIND = { change: 'changed', inspect: 'inspected', rotate: 'rotated', grease: 'greased' };
    var done = s.items.filter(function (n) { return (s.ans[n] || {}).mode === 'done'; });
    var odoOf = function (n) { var o = String(s.ans[n].odo || '').replace(/[^0-9.]/g, ''); return o === '' ? null : Math.round(+o); };
    var missing = done.filter(function (n) { return odoOf(n) == null || !s.ans[n].date; });
    if (missing.length) {
      this._sheetError('Add the odometer and date for ' + missing.map(function (n) { return sched.find(function (x) { return x.n === n; }).short; }).join(', ') + '.');
      return;
    }
    var groups = {};
    done.forEach(function (n) { var key = odoOf(n) + '|' + s.ans[n].date; (groups[key] = groups[key] || []).push(n); });
    this._busy = true;
    var btn = this.shadowRoot.querySelector('[data-act="cusave"]');
    if (btn) btn.disabled = true;
    try {
      for (var key in groups) {
        var odo = +key.split('|')[0], date = key.split('|')[1];
        var rows = groups[key].map(function (n) { return { n: n, action: KIND[sched.find(function (x) { return x.n === n; }).kind] || 'changed' }; });
        var same = (self._data.log || []).find(function (e) { return e.date === date && e.odometer != null && Math.round(e.odometer) === odo; });
        if (same) {
          var have = (same.items || []).map(function (i) { return i.n; });
          await self._hass.callWS({ type: 'garage/update', entry_id: v.entry_id, log_id: same.id,
            entry: { items: (same.items || []).concat(rows.filter(function (r) { return have.indexOf(r.n) < 0; })) } });
        } else {
          await self._hass.callWS({ type: 'garage/add', entry_id: v.entry_id, entry: { odometer: odo, date: date, items: rows } });
        }
      }
      await this._load();
      this._close();
      this._toast(done.length === 1 ? 'Logged' : 'Logged ' + done.length + ' items');
    } catch (e) {
      this._sheetError((e && e.message) || 'Could not save.');
      await this._load();
    } finally {
      this._busy = false;
      if (btn) btn.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ sheets */
  _open(sheet) {
    this._sheet = sheet;
    this._armed = null;
    this._renderSheet(false);
  }

  _close() {
    var sw = this._sw;
    var sh = sw.querySelector('.sheet'), sc = sw.querySelector('.scrim');
    this._sheet = null;
    if (sh) { sh.classList.remove('on'); sc.classList.remove('on'); setTimeout(function () { if (!sw.querySelector('.sheet.on')) sw.innerHTML = ''; }, 300); }
  }

  _renderSheet(keep) {
    var s = this._sheet;
    if (!s || !this._data || !this._data.vehicle) return;
    var body = s.kind === 'item' ? this._itemSheet(s.n) : s.kind === 'poster' ? this._posterSheet() : s.kind === 'catchup' ? this._catchSheet(s) : s.kind === 'odo' ? this._odoSheet() : s.kind === 'tire' ? this._tireSheet(s) : s.kind === 'tile' ? this._tileSheet(s) : s.kind === 'day' ? this._daySheet(s) : s.kind === 'receipt' ? this._receiptSheet(s) : this._logSheet(s);
    var inner = this._sw.querySelector('.sheet .in');
    if (keep && inner) { var y = inner.scrollTop; inner.innerHTML = body; inner.scrollTop = y; return; }
    this._sw.innerHTML = '<div class="scrim" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true"><div class="in">' + body + '</div></div>';
    var sw = this._sw;
    requestAnimationFrame(function () {
      sw.querySelector('.scrim').classList.add('on');
      sw.querySelector('.sheet').classList.add('on');
      var here = sw.querySelector('.pc.here');
      if (here) here.scrollIntoView({ inline: 'center', block: 'nearest' });
    });
  }

  _sheetHead(title, nb) {
    return '<div class="grab" aria-hidden="true"></div><div class="shd">' + (nb || '') + '<span class="t">' + esc(title) + '</span><button class="x" data-act="close" aria-label="Close">' + I.x + '</button></div>';
  }

  _itemSheet(n) {
    var st = this._item(n), sc = this._sched(n);
    if (!st || !sc) return '';
    var v = this._data.vehicle;
    var big, unit, cls = 'c-' + st.status;
    if (st.status === 'nolog') { big = '—'; unit = 'no record yet'; }
    else if (st.remaining < 0) { big = fmt(-st.remaining); unit = 'mi over'; }
    else { big = fmt(st.remaining); unit = 'mi to go'; }
    var html = this._sheetHead(sc.name, '<span class="nb ' + st.status + '">' + n + '</span>');
    var VERB = { change: 'Change', inspect: 'Inspect', rotate: 'Rotate', grease: 'Grease' };
    if (UNIT === 'h') return html + this._hItemBody(st, sc, v, n);
    html += '<div class="bignum"><span class="n ' + cls + '">' + big + '</span><span class="l">' + unit + '</span></div>';
    var facts = ['<span class="spec">' + (VERB[sc.kind] || 'Every') + (VERB[sc.kind] ? ' every' : '') + ' <b>' + k(st.interval) + '</b>' + (st.months ? ' or <b>' + st.months + ' mo</b>' : '') + (sc.first ? ' · first at <b>' + k(sc.first) + '</b>' : '') + '</span>'];
    if (st.last_odometer != null) facts.push('<span class="spec">Last <b>' + fmt(st.last_odometer) + '</b> · ' + esc(dshort(st.last_date)) + '</span>');
    if (st.due_at != null) facts.push('<span class="spec">Due <b>' + fmt(st.due_at) + '</b>' + (st.eta ? ' · ≈ ' + esc(dmonth(st.eta)) : '') + '</span>');
    html += '<div class="facts">' + facts.join('') + '</div>';
    if (sc.severe) {
      html += '<div class="seg" role="group" aria-label="Interval"><button data-act="profile" data-n="' + n + '" data-p="normal" aria-pressed="' + (st.profile === 'normal') + '">Normal ' + k(sc.normal) + '</button>' +
        '<button data-act="profile" data-n="' + n + '" data-p="severe" aria-pressed="' + (st.profile === 'severe') + '">Severe ' + k(sc.severe) + '</button></div>';
    }
    html += this._intervalChart(st, v);
    var spec = (sc.spec || []).map(function (x) { return '<span class="spec">' + esc(x) + '</span>'; });
    (sc.parts || []).forEach(function (p) { spec.push('<span class="spec">' + esc(p.label) + ' <b>' + esc(p.pn) + '</b></span>'); });
    (sc.torque || []).forEach(function (t) { spec.push('<span class="spec">' + esc(t.label) + ' <b>' + esc(t.ftlb) + '</b> ft·lb</span>'); });
    if (spec.length) html += '<div class="facts">' + spec.join('') + '</div>';
    if ((sc.notes || []).length) html += '<ul class="notes">' + sc.notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    var done = this._sheet && this._sheet.doneId;
    html += '<div class="btns">' + (done
      ? '<button class="pri done" data-act="undo" data-id="' + esc(done) + '">' + I.check + 'Logged · Undo</button>'
      : '<button class="pri" data-act="done" data-n="' + n + '"' + (v.odometer == null ? ' disabled' : '') + '>' + I.check + (sc.kind === 'inspect' ? 'Inspected today' : 'Done today') + '</button>') +
      '<button class="sec" data-act="log" data-n="' + n + '">Log…</button></div>';
    return html;
  }

  /* An hours vehicle's item: the closer of hours and time as the number, both clocks as bars. */
  _hItemBody(st, sc, v, n) {
    var L = st.status === 'nolog' ? null : this._hlead(st);
    var cls = 'c-' + st.status;
    var html = '<div class="bignum"><span class="n ' + cls + '">' + (L ? esc(L.val) : '—') + '</span><span class="l">' + (L ? esc(L.unit) : 'no record yet') + '</span></div>';
    var bar = function (icon, label, right, f, lead) {
      var c = lead ? (st.status === 'over' ? 'var(--over)' : st.status === 'soon' ? 'var(--soon)' : 'var(--cav)') : 'var(--track)';
      return '<div class="obar"><div class="ol"><span style="display:flex;align-items:center;gap:6px">' + icon + esc(label) + '</span><span>' + esc(right) + '</span></div>' +
        '<div class="tr"><i style="width:' + Math.max(3, Math.min(100, (f || 0) * 100)).toFixed(0) + '%;background:' + c + (lead ? '' : ';filter:brightness(.85)') + '"></i></div></div>';
    };
    var every = [st.interval ? dk(st.interval) : null, st.months ? (st.months % 12 === 0 ? (st.months / 12) + ' yr' : st.months + ' mo') : null].filter(Boolean).join(' · ');
    if (L) {
      html += '<div class="hbig">';
      if (st.months) html += bar(I.cal, 'Time', st.due_date ? dmonth(st.due_date) : '—', L.tf, L.lead === 't');
      if (st.interval) html += bar(I.clock, 'Hours', st.due_at != null ? dk(st.due_at) : '—', L.hf, L.lead === 'h');
      html += '<div class="foot"><span>' + esc(dshort(st.last_date)) + (st.last_odometer != null ? ' · ' + esc(dk(st.last_odometer)) : '') + '</span><span>' + esc(every) + '</span></div></div>';
    } else {
      html += '<div class="facts"><span class="spec">Every <b>' + esc(every) + '</b>, whichever first</span></div>';
    }
    var spec = (sc.spec || []).map(function (x) { return '<span class="spec">' + esc(x) + '</span>'; });
    if (spec.length) html += '<div class="facts">' + spec.join('') + '</div>';
    if ((sc.notes || []).length) html += '<ul class="notes">' + sc.notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    var done = this._sheet && this._sheet.doneId;
    var verb = { change: 'Log ', inspect: 'Log ', rotate: 'Log ', grease: 'Log ' }[sc.kind] || 'Log ';
    html += '<div class="btns">' + (done
      ? '<button class="pri done" data-act="undo" data-id="' + esc(done) + '">' + I.check + 'Logged · Undo</button>'
      : '<button class="pri" data-act="done" data-n="' + n + '"' + (v.odometer == null && st.interval ? ' disabled title="Add the hours first"' : '') + '>' + I.check + 'Done today</button>') +
      '<button class="sec" data-act="log" data-n="' + n + '">' + verb.trim() + '…</button></div>';
    return html;
  }

  /* Miles between consecutive services, plus the run since the last one. A dashed line
     marks the interval. With no history there are no bars at all: a hatched box, not zero. */
  _intervalChart(st, v) {
    var hist = (st.history || []).filter(function (h) { return h.odometer != null; });
    if (!hist.length) return '<div class="hatchbox" style="height:90px" role="img" aria-label="No history yet"></div>';
    var gaps = [];
    for (var i = 1; i < hist.length; i++) gaps.push({ m: hist[i].odometer - hist[i - 1].odometer, d: hist[i].date });
    var cur = v.odometer != null ? v.odometer - hist[hist.length - 1].odometer : null;
    var max = Math.max(st.interval * 1.25, cur || 0, Math.max.apply(null, gaps.map(function (g) { return g.m; }).concat([0])));
    var H = 130;
    var bars = gaps.map(function (g) { return '<i style="height:' + Math.max(3, g.m / max * H).toFixed(0) + 'px" title="' + fmt(g.m) + ' mi"></i>'; });
    if (cur != null) bars.push('<i class="cur ' + st.status + '" style="height:' + Math.max(3, cur / max * H).toFixed(0) + 'px" title="' + fmt(cur) + ' mi since last"></i>');
    var first = (hist[1] || hist[0]).date || '', lastY = String(new Date().getFullYear());
    return '<div class="chart" role="img" aria-label="Miles between services"><div class="bars">' + bars.join('') + '</div>' +
      '<div class="line" style="bottom:' + (20 + st.interval / max * H).toFixed(0) + 'px"><b>' + k(st.interval) + '</b></div>' +
      '<div class="chartx"><span>' + esc(first.slice(0, 4)) + '</span><span>now</span></div></div>';
  }

  _odoSheet() {
    var v = this._data.vehicle;
    if (UNIT === 'h') {
      var hh = this._sheetHead('Hour meter');
      hh += '<label class="eyebrow" for="g-odonow">Reading on the gauge</label><div class="odoin"><input id="g-odonow" inputmode="decimal" autocomplete="off" placeholder="' +
        (v.odometer == null ? 'hours' : esc(du(v.odometer))) + '"><span>h</span></div>';
      hh += '<p class="odonote">Dated today; the schedule counts from it.' + (v.odometer != null ? ' Last: ' + esc(du(v.odometer)) + ' h' + (v.odometer_as_of ? ', ' + esc(dshort(String(v.odometer_as_of).slice(0, 10))) : '') + '.' : '') + '</p>';
      return hh + '<div class="err" role="alert" hidden></div><div class="btns"><button class="pri" data-act="odosave">' + I.check + 'Save hours</button></div>';
    }
    var html = this._sheetHead(v.name + ' mileage');
    html += '<label class="eyebrow" for="g-odonow">Odometer now</label><div class="odoin"><input id="g-odonow" inputmode="numeric" autocomplete="off" placeholder="' +
      (v.odometer == null ? 'miles' : fmt(v.odometer)) + '"><span>mi</span></div>';
    html += '<p class="odonote">Read it off the dash. It is dated today, and the schedule counts from it until an odometer sensor takes over.' +
      (v.odometer != null ? ' Last: ' + esc(fmt(v.odometer)) + ' mi' + (v.odometer_as_of ? ', ' + esc(dshort(String(v.odometer_as_of).slice(0, 10))) : '') + '.' : '') + '</p>';
    html += '<div class="err" role="alert" hidden></div><div class="btns"><button class="pri" data-act="odosave">' + I.check + 'Save mileage</button></div>';
    return html;
  }

  _logSheet(s) {
    var v = this._data.vehicle;
    var sel = s.sel || [];
    var e = s.id ? (this._data.log || []).find(function (x) { return x.id === s.id; }) : null;
    var odo = e ? (e.odometer == null ? '' : e.odometer) : (s.catchup ? '' : (v.odometer == null ? '' : Math.round(v.odometer)));
    var date = e ? e.date : (s.catchup ? '' : today());
    var html = this._sheetHead(e ? 'Edit entry' : (s.catchup ? 'Catch up' : 'Log service'));
    if (e) html += '<div class="rslot" id="g-rslot">' + this._rslot(e.id) + '</div>';
    var hrs = UNIT === 'h';
    html += '<div class="fields"><div class="fld"><label for="g-odo">' + (hrs ? 'Hours' : 'Odometer') + '</label><input id="g-odo" inputmode="' + (hrs ? 'decimal' : 'numeric') + '" autocomplete="off" value="' + esc(odo === '' ? '' : du(odo)) + '" placeholder="' + (hrs ? 'hours' : 'miles') + '"></div>' +
      '<div class="fld"><label for="g-date">Date</label><input id="g-date" type="date" max="' + today() + '" value="' + esc(date) + '"></div></div>';
    var items = this._items();
    html += '<div class="pick" role="group" aria-label="What was done">' + v.schedule.items.map(function (it) {
      var st = items.find(function (x) { return x.n === it.n; }) || {};
      var mark = st.status === 'over' || st.status === 'soon' || (s.catchup && st.status === 'nolog') ? ' ' + st.status : '';
      return '<button class="it' + mark + '" data-act="pick" data-n="' + it.n + '" aria-pressed="' + (sel.indexOf(it.n) >= 0) + '"><span class="nb">' + it.n + '</span>' + esc(it.short) + '</button>';
    }).join('') + '</div>';
    html += '<div class="acts" id="g-acts">' + this._actRows(s) + '</div>';
    var by = e ? (e.by || '') : (s.by || '');
    html += '<div class="seg" role="group" aria-label="Done by">' + [['self', 'Me'], ['dealer', 'Dealer'], ['shop', 'Shop']].map(function (b) {
      return '<button data-act="by" data-by="' + b[0] + '" aria-pressed="' + (by === b[0]) + '">' + b[1] + '</button>';
    }).join('') + '</div>';
    html += '<div class="fields"><div class="fld"><label for="g-cost">Cost</label><input id="g-cost" inputmode="decimal" placeholder="$" value="' + esc(e && e.cost != null ? e.cost : '') + '"></div>' +
      '<div class="fld"><label for="g-notes">Notes</label><input id="g-notes" value="' + esc(e ? e.notes || '' : '') + '"></div></div>';
    html += '<div class="err" role="alert" hidden></div>';
    var n = sel.length;
    var label = e ? 'Save' : (n ? (n === 1 ? 'Log 1 item' : 'Log ' + n + ' items') : 'Pick what was done');
    html += '<div class="btns" style="grid-template-columns:' + (e ? '1fr auto' : '1fr') + '"><button class="pri" data-act="save"' + (n ? '' : ' disabled') + '>' + I.check + label + '</button>' +
      (e ? '<button class="sec danger' + (this._armed === 'del' ? ' armed' : '') + '" data-act="del">' + (this._armed === 'del' ? 'Delete?' : 'Delete') + '</button>' : '') + '</div>';
    return html;
  }

  /* ------------------------------------------------------------------ receipts
     Files live on the share under receipts/<vehicle>/<date>-<entry id>.<ext>: saved from here,
     or dropped there by the receipt chat. Thumbnails load through fetchWithAuth (an <img> can't
     carry the token) and are kept as blob URLs for the session. */
  _rslot(id) {
    var names = ((this._data && this._data.receipts) || {})[id] || [];
    var self = this, html = '';
    names.forEach(function (nm, i) {
      var pdf = /\.pdf$/i.test(nm), src = self._rimg && self._rimg[nm];
      if (!pdf && !src) self._rthumb(nm);
      html += '<button class="rthumb" data-act="receipt" data-name="' + esc(nm) + '" aria-label="Receipt' + (names.length > 1 ? ' page ' + (i + 1) : '') + '">' +
        (pdf ? I.receipt + '<b>PDF</b>' : src ? '<img src="' + src + '" alt="">' : I.receipt) + '</button>';
    });
    var busy = this._rbusy === id;
    html += '<label class="radd' + (names.length ? ' sm' : '') + (busy ? ' busy' : '') + '" aria-label="' + (names.length ? 'Add another page' : 'Add receipt photo') + '">' +
      '<input type="file" accept="image/*,application/pdf" data-rfor="' + esc(id) + '"' + (busy ? ' disabled' : '') + '>' +
      (names.length ? I.plus : '<span class="ri">' + I.camera + '</span>' + (busy ? 'Saving…' : 'Add receipt photo')) + '</label>';
    return html;
  }

  async _rthumb(nm) {
    this._rimg = this._rimg || {};
    this._rload = this._rload || {};
    if (this._rimg[nm] || this._rload[nm]) return;
    this._rload[nm] = true;
    try {
      var r = await this._hass.fetchWithAuth('/api/garage/' + this._data.vehicle.entry_id + '/receipt/' + encodeURIComponent(nm));
      if (!r.ok) return;
      this._rimg[nm] = URL.createObjectURL(await r.blob());
      var slot = this.shadowRoot.getElementById('g-rslot');
      if (slot && this._sheet && this._sheet.id) slot.innerHTML = this._rslot(this._sheet.id);
      if (this._sheet && this._sheet.kind === 'receipt' && this._sheet.name === nm) this._renderSheet(true);
    } catch (e) { /* the thumbnail stays an icon */ } finally { this._rload[nm] = false; }
  }

  async _uploadReceipt(input) {
    var f = input.files && input.files[0], id = input.dataset.rfor;
    if (!f || !id || this._rbusy) return;
    var v = this._data.vehicle;
    this._rbusy = id;
    var slot = this.shadowRoot.getElementById('g-rslot');
    if (slot) slot.innerHTML = this._rslot(id);
    try {
      var fd = new FormData();
      fd.append('log_id', id);
      fd.append('file', f, f.name || 'receipt.jpg');
      var r = await this._hass.fetchWithAuth('/api/garage/' + v.entry_id + '/receipt', { method: 'POST', body: fd });
      var j = null;
      try { j = await r.json(); } catch (e2) { j = null; }
      if (!r.ok) throw new Error((j && j.message) || 'Could not save the receipt.');
      this._data.receipts = this._data.receipts || {};
      (this._data.receipts[id] = this._data.receipts[id] || []).push(j.name);
      this._toast('Receipt saved');
    } catch (e) {
      this._toast((e && e.message) || 'Could not save the receipt.');
    } finally {
      this._rbusy = null;
      slot = this.shadowRoot.getElementById('g-rslot');
      if (slot) slot.innerHTML = this._rslot(id);
      this._render();
    }
  }

  _receiptSheet(s) {
    var html = this._sheetHead('Receipt');
    if (/\.pdf$/i.test(s.name)) {
      return html + '<p class="odonote">' + esc(s.name) + '</p><div class="btns"><button class="pri" data-act="ropen" data-name="' + esc(s.name) + '">Open PDF</button></div>';
    }
    var src = this._rimg && this._rimg[s.name];
    if (!src) this._rthumb(s.name);
    html += '<div class="rview">' + (src ? '<img src="' + src + '" alt="Receipt">' : this._loading()) + '</div>';
    return html + '<div class="btns" style="margin-top:12px"><button class="sec" data-act="ropen" data-name="' + esc(s.name) + '">Open full size</button></div>';
  }

  /* Opened through a signed path, like the service record: a blob: link can't leave the app's web view. */
  async _ropen(nm) {
    var v = this._data.vehicle, w = null;
    try { w = window.open('', '_blank'); } catch (e) { w = null; }
    try {
      var signed = await this._hass.callWS({ type: 'auth/sign_path', path: '/api/garage/' + v.entry_id + '/receipt/' + encodeURIComponent(nm), expires: 120 });
      if (w) w.location.href = signed.path; else window.open(signed.path, '_blank');
    } catch (e) { if (w) w.close(); this._toast('Could not open it.'); }
  }

  /* An inspection item can be inspected OR replaced: both reset its clock, but a
     replacement is a different fact (new pads), so the form asks rather than assumes. */
  _actRows(s) {
    var sched = this._data.vehicle.schedule.items;
    s.acts = s.acts || {};
    return (s.sel || []).slice().sort(function (a, b) { return a - b; }).map(function (n) {
      var it = sched.find(function (x) { return x.n === n; });
      if (!it || it.kind !== 'inspect') return '';
      var a = s.acts[n] || 'inspected';
      return '<div class="act"><span>' + esc(it.short) + '</span><div class="seg" role="group" aria-label="' + esc(it.short) + '">' +
        '<button data-act="kind" data-n="' + n + '" data-k="inspected" aria-pressed="' + (a === 'inspected') + '">Inspected</button>' +
        '<button data-act="kind" data-n="' + n + '" data-k="changed" aria-pressed="' + (a === 'changed') + '">Replaced</button></div></div>';
    }).join('');
  }

  /* The printed map, rebuilt from the schedule: every 5k to 300k, normal items as circles
     (inspect-type in amber, as the poster draws them), severe-only items in red above.
     Milestones behind the vehicle fade; a circle fills green when the log shows it done near there. */
  _posterSheet() {
    var v = this._data.vehicle, sc = v.schedule.items, odo = v.odometer || 0;
    var log = this._data.log || [];
    var near = function (n, m) {
      return log.some(function (e) {
        return e.odometer != null && Math.abs(e.odometer - m) <= 3000 && (e.items || []).some(function (i) { return i.n === n; });
      });
    };
    var cols = '';
    for (var m = 5000; m <= 300000; m += 5000) {
      var normal = [], severe = [];
      sc.forEach(function (it) {
        var every = it.normal, first = it.first || every;
        if (m === first || (m > first && (m - first) % every === 0)) normal.push(it);
        else if (it.severe && m % it.severe === 0) severe.push(it.n);
      });
      var past = m < odo - 2500, here = Math.abs(m - odo) <= 2500;
      cols += '<div class="pc' + (past ? ' past' : '') + (here ? ' here' : '') + '"><div class="sev">' + severe.join('/') + '</div><div class="stack">' +
        normal.map(function (it) {
          return '<span class="pn' + (it.kind === 'inspect' ? ' insp' : '') + (past && near(it.n, m) ? ' done' : '') + '" title="' + esc(it.name) + '">' + it.n + '</span>';
        }).join('') + '</div><div class="mk">' + (m / 1000) + 'k</div></div>';
    }
    return this._sheetHead('Maintenance map') +
      '<div class="legend"><span><span class="pn">1</span>Change</span><span><span class="pn insp">4</span>Inspect</span><span><span class="pn done">2</span>Logged</span><span style="color:var(--over)">1/5 Severe</span></div>' +
      '<div class="poster">' + cols + '</div>' +
      '<ul class="notes">' + (v.schedule.notes || []).concat([v.schedule.severe_when]).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<div class="facts">' + sc.map(function (it) { return '<button class="spec" data-act="item" data-n="' + it.n + '"><b>' + it.n + '</b>' + esc(it.short) + '</button>'; }).join('') + '</div>';
  }

  /* ------------------------------------------------------------------ actions */
  _click(e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var a = el.dataset.act, n = el.dataset.n ? +el.dataset.n : null;
    if (a !== 'del') this._armed = null;
    if (a === 'odo') { this._open({ kind: 'odo' }); var self3 = this; requestAnimationFrame(function () { var i = self3.shadowRoot.getElementById('g-odonow'); if (i) i.focus(); }); return; }
    if (a === 'odosave') {
      var raw = (this.shadowRoot.getElementById('g-odonow') || {}).value || '';
      var miles = parseFloat(String(raw).replace(/,/g, ''));
      if (!(miles > 0)) { this._sheetError(UNIT === 'h' ? 'Type the hours on the gauge.' : 'Type the miles on the dash.'); return; }
      this._write({ type: 'garage/set_odometer', miles: miles }, UNIT === 'h' ? 'Hours saved' : 'Mileage saved');
      return;
    }
    if (a === 'zone') { this._zone = this._zone === el.dataset.z ? null : el.dataset.z; this._render(); return; }
    if (a === 'item') { this._open({ kind: 'item', n: n }); return; }
    if (a === 'poster') { this._open({ kind: 'poster' }); return; }
    if (a === 'close') {
      /* A receipt opened from an entry goes back to that entry, not all the way out. */
      if (this._sheet && (this._sheet.kind === 'receipt' || this._sheet.kind === 'day') && this._sheet.back) { this._open(this._sheet.back); return; }
      this._close(); return;
    }
    if (a === 'tire') { this._open({ kind: 'tire', pos: el.dataset.pos }); return; }
    if (a === 'tile') { this._open({ kind: 'tile', i: +el.dataset.i }); return; }
    if (a === 'day') {
      if (!el.dataset.d || el.disabled) return;
      var from = this._sheet && this._sheet.kind === 'day' ? this._sheet.back : this._sheet;
      this._open({ kind: 'day', d: el.dataset.d, back: from });
      return;
    }
    if (a === 'trange') { this._sheet.range = el.dataset.r; this._renderSheet(true); return; }
    if (a === 'moreinfo') { this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId: el.dataset.e } })); return; }
    if (a === 'tpos') { this._sheet.pos = el.dataset.pos; this._renderSheet(true); return; }
    if (a === 'tirefix') { this._tireFix(el.dataset.pos); return; }
    if (a === 'export') { this._export(); return; }
    if (a === 'receipt') { this._open({ kind: 'receipt', name: el.dataset.name, back: this._sheet }); return; }
    if (a === 'ropen') { this._ropen(el.dataset.name); return; }
    if (a === 'all') { this._showAll = !this._showAll; this._render(); return; }
    if (a === 'log') { this._open({ kind: 'log', sel: n ? [n] : [] }); return; }
    if (a === 'catchup') {
      var nl = this._items().filter(function (i) { return i.status === 'nolog'; }).map(function (i) { return i.n; });
      this._open({ kind: 'catchup', items: nl, ans: {}, visit: null });
      return;
    }
    if (a === 'stop') { this._stop = +el.dataset.b; this._render(); return; }
    if (a === 'good') { this._showGood = !this._showGood; this._render(); return; }
    if (a === 'nolog') { this._showNolog = !this._showNolog; this._render(); return; }
    if (a === 'cu') {
      this._cuSync();
      var cs = this._sheet, ca = cs.ans[n] = cs.ans[n] || {};
      ca.mode = ca.mode === el.dataset.m ? null : el.dataset.m;
      if (ca.mode === 'done' && !ca.odo && !ca.date && cs.visit) this._cuFill(ca, cs.visit);
      this._renderSheet(true);
      return;
    }
    if (a === 'visit') {
      this._cuSync();
      var vs = this._sheet, prev = vs.visit, self2 = this;
      vs.visit = prev === el.dataset.id ? null : el.dataset.id;
      vs.items.forEach(function (k2) {
        var x = vs.ans[k2];
        if (!x || x.mode !== 'done') return;
        var untouched = (!x.odo && !x.date) || (x.from && x.from === prev);
        if (!untouched) return;
        if (vs.visit) self2._cuFill(x, vs.visit); else { x.odo = ''; x.date = ''; x.from = null; }
      });
      this._renderSheet(true);
      return;
    }
    if (a === 'cusave') { this._cuSave(); return; }
    if (a === 'edit') {
      var en = (this._data.log || []).find(function (x) { return x.id === el.dataset.id; });
      var acts = {};
      if (en) (en.items || []).forEach(function (i) { acts[i.n] = i.action; });
      if (en) this._open({ kind: 'log', id: en.id, sel: (en.items || []).map(function (i) { return i.n; }), by: en.by || '', acts: acts });
      return;
    }
    if (a === 'pick') {
      var s = this._sheet, i = s.sel.indexOf(n);
      if (i >= 0) s.sel.splice(i, 1); else s.sel.push(n);
      el.setAttribute('aria-pressed', i < 0);
      var ar = this.shadowRoot.getElementById('g-acts');
      if (ar) ar.innerHTML = this._actRows(s);
      this._paintSave();
      return;
    }
    if (a === 'kind') {
      var sk = this._sheet;
      sk.acts = sk.acts || {};
      sk.acts[n] = el.dataset.k;
      el.parentNode.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b === el); });
      return;
    }
    if (a === 'by') {
      var sh = this._sheet;
      sh.by = sh.by === el.dataset.by ? '' : el.dataset.by;
      this.shadowRoot.querySelectorAll('[data-act="by"]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.by === sh.by); });
      return;
    }
    if (a === 'save') { this._save(); return; }
    if (a === 'del') {
      if (this._armed !== 'del') {
        this._armed = 'del';
        var self = this;
        clearTimeout(this._armT);
        this._armT = setTimeout(function () { if (self._armed === 'del') { self._armed = null; self._paintDel(); } }, 5000);
        this._paintDel();
        return;
      }
      this._armed = null;
      this._write({ type: 'garage/delete', log_id: this._sheet.id }, 'Entry deleted');
      return;
    }
    if (a === 'done') { this._doneToday(n); return; }
    if (a === 'undo') { this._undo(el.dataset.id); return; }
    if (a === 'profile') { this._write({ type: 'garage/set_profile', n: n, profile: el.dataset.p }, null, true); return; }
  }

  _paintSave() {
    var b = this.shadowRoot.querySelector('[data-act="save"]');
    if (!b || !this._sheet) return;
    var n = this._sheet.sel.length, edit = !!this._sheet.id;
    b.disabled = !n;
    b.innerHTML = I.check + (edit ? 'Save' : (n ? (n === 1 ? 'Log 1 item' : 'Log ' + n + ' items') : 'Pick what was done'));
  }

  _paintDel() {
    var b = this.shadowRoot.querySelector('[data-act="del"]');
    if (!b) return;
    b.classList.toggle('armed', this._armed === 'del');
    b.textContent = this._armed === 'del' ? 'Delete?' : 'Delete';
  }

  _formEntry() {
    var q = this.shadowRoot.querySelector.bind(this.shadowRoot);
    var s = this._sheet;
    var schedule = this._data.vehicle.schedule.items;
    var KIND = { change: 'changed', inspect: 'inspected', rotate: 'rotated', grease: 'greased' };
    return {
      odometer: (q('#g-odo').value || '').replace(/[^0-9.]/g, ''),
      date: q('#g-date').value,
      cost: (q('#g-cost').value || '').replace(/[^0-9.]/g, ''),
      notes: q('#g-notes').value,
      by: s.by || '',
      items: s.sel.slice().sort(function (a, b) { return a - b; }).map(function (n) {
        var it = schedule.find(function (x) { return x.n === n; });
        var act = it.kind === 'inspect' && s.acts && s.acts[n] ? s.acts[n] : (KIND[it.kind] || 'changed');
        return { n: n, action: act };
      })
    };
  }

  async _save() {
    var s = this._sheet;
    var entry = this._formEntry();
    if (!entry.date) { this._sheetError('Pick the date it was done.'); return; }
    if (s.id) await this._write({ type: 'garage/update', log_id: s.id, entry: entry }, 'Saved');
    else await this._write({ type: 'garage/add', entry: entry }, entry.items.length === 1 ? 'Logged' : 'Logged ' + entry.items.length + ' items');
  }

  async _doneToday(n) {
    if (this._busy) return;
    this._busy = true;
    var btn = this.shadowRoot.querySelector('[data-act="done"]');
    if (btn) btn.disabled = true;
    try { await this._doneTodayRun(n); } finally { this._busy = false; if (btn) btn.disabled = false; }
  }

  async _doneTodayRun(n) {
    var v = this._data.vehicle;
    var it = this._sched(n);
    var KIND = { change: 'changed', inspect: 'inspected', rotate: 'rotated', grease: 'greased' };
    try {
      var r = await this._hass.callWS({ type: 'garage/add', entry_id: v.entry_id,
        entry: { odometer: v.odometer == null ? null : UNIT === 'h' ? v.odometer : Math.round(v.odometer), date: today(), items: [{ n: n, action: KIND[it.kind] }] } });
      this._sheet.doneId = r.result.id;
      await this._load();
      this._renderSheet(true);
    } catch (e) { this._toast((e && e.message) || 'Could not log that.'); }
  }

  async _undo(id) {
    if (this._busy) return;
    this._busy = true;
    var btn = this.shadowRoot.querySelector('[data-act="undo"]');
    if (btn) btn.disabled = true;
    try { await this._undoRun(id); } finally { this._busy = false; if (btn) btn.disabled = false; }
  }

  async _undoRun(id) {
    try {
      await this._hass.callWS({ type: 'garage/delete', entry_id: this._data.vehicle.entry_id, log_id: id });
      this._sheet.doneId = null;
      await this._load();
      this._renderSheet(true);
    } catch (e) { this._toast((e && e.message) || 'Could not undo.'); }
  }

  /* The record is saved to the vehicle's exports/ folder, then opened through a signed URL:
     a blob: link can't leave the companion app's web view, a signed path can. The window is
     opened before the first await so the tap still counts as the gesture that opened it. */
  async _export() {
    if (this._exporting) return;
    var v = this._data.vehicle;
    var w = null;
    try { w = window.open('', '_blank'); } catch (e) { w = null; }
    this._exporting = true; this._render();
    try {
      var r = await this._hass.callWS({ type: 'garage/export', entry_id: v.entry_id });
      var signed = await this._hass.callWS({ type: 'auth/sign_path', path: '/api/garage/' + v.entry_id + '/record.html', expires: 120 });
      if (w) w.location.href = signed.path; else window.open(signed.path, '_blank');
      this._toast(r.saved ? 'Saved to the exports folder too' : 'Opened (not saved: ' + (r.save_error || 'no folder') + ')');
    } catch (e) {
      if (w) w.close();
      this._toast((e && e.message) || 'Could not make the record.');
    }
    this._exporting = false; this._render();
  }

  async _write(msg, toast, keepSheet) {
    msg.entry_id = this._data.vehicle.entry_id;
    try {
      await this._hass.callWS(msg);
      await this._load();
      if (keepSheet) this._renderSheet(true);
      else { this._close(); if (toast) this._toast(toast); }
    } catch (e) {
      if (this._sheet && (this._sheet.kind === 'log' || this._sheet.kind === 'odo')) this._sheetError((e && e.message) || 'Could not save.');
      else this._toast((e && e.message) || 'Could not save.');
    }
  }

  /* Shown in place: re-rendering the sheet would throw away what was typed. */
  _sheetError(text) {
    var el = this.shadowRoot.querySelector('.sheet .err');
    if (!el) { this._toast(text); return; }
    el.textContent = text;
    el.hidden = false;
  }

  _toast(text) {
    var tw = this._tw;
    tw.innerHTML = '<div class="toast" role="status">' + esc(text) + '</div>';
    clearTimeout(this._toastT);
    this._toastT = setTimeout(function () { tw.innerHTML = ''; }, 3500);
  }
}

customElements.define(TAG, GaragePanel);
})();

/* house-nav v3 BEGIN — canonical copy lives in purdy-cards/house/house-nav.js.
 * Every house app pastes this block verbatim; edit it there and re-sync
 * (node house/sync.mjs <app file>...). purdy-cards carries it in its bundle.
 *
 * One way around the house. Three pieces, drawn the same in every app and on
 * the dashboard, each in the app's own colours:
 *
 *   PurdyHouse.bar({ root, app, tabs, current, onTab, onHA, hass, ... })
 *       phone: a bar along the bottom, Home on the left (back to the page you
 *       left, at the spot you left it), the app's own tabs, Apps on the right.
 *       wide: a rail down the left, Home, the app's tabs, the other apps,
 *       Home Assistant. Returns { update(o), remove() }.
 *   PurdyHouse.tray({ hass, onHA })   the app drawer on its own.
 *   PurdyHouse.tile(app, fact)        one icon card, for the dashboard's tray.
 *
 * The bar publishes what it covers as --house-l and --house-b on :root, so an
 * app pads its page with them and never restates a size.
 *
 * The list of apps comes from the dashboard, which writes it to localStorage
 * ("purdy-house-nav"); every app is same-origin, so panels and ingress frames
 * both read it. Nothing published yet: Apps opens HA's own menu instead, so
 * the button can never strand anyone.
 */
(function () {
  "use strict";
  var W = typeof window !== "undefined" ? window : null;
  if (!W || (W.PurdyHouse && W.PurdyHouse.v >= 3)) return;
  var KEY = "purdy-house-nav";
  var FRESH_MS = 15 * 60 * 1000;
  var WIDE = 760, DESK = 1100;
  var ICONS = {"mdi:home-variant-outline":"M9,13H15V19H18V10L12,5.5L6,10V19H9V13M4,21V9L12,3L20,9V21H4Z","mdi:weather-night":"M17.75,4.09L15.22,6.03L16.13,9.09L13.5,7.28L10.87,9.09L11.78,6.03L9.25,4.09L12.44,4L13.5,1L14.56,4L17.75,4.09M21.25,11L19.61,12.25L20.2,14.23L18.5,13.06L16.8,14.23L17.39,12.25L15.75,11L17.81,10.95L18.5,9L19.19,10.95L21.25,11M18.97,15.95C19.8,15.87 20.69,17.05 20.16,17.8C19.84,18.25 19.5,18.67 19.08,19.07C15.17,23 8.84,23 4.94,19.07C1.03,15.17 1.03,8.83 4.94,4.93C5.34,4.53 5.76,4.17 6.21,3.85C6.96,3.32 8.14,4.21 8.06,5.04C7.79,7.9 8.75,10.87 10.95,13.06C13.14,15.26 16.1,16.22 18.97,15.95M17.33,17.97C14.5,17.81 11.7,16.64 9.53,14.5C7.36,12.31 6.2,9.5 6.04,6.68C3.23,9.82 3.34,14.64 6.35,17.66C9.37,20.67 14.19,20.78 17.33,17.97Z","mdi:thermostat":"M16.95,16.95L14.83,14.83C15.55,14.1 16,13.1 16,12C16,11.26 15.79,10.57 15.43,10L17.6,7.81C18.5,9 19,10.43 19,12C19,13.93 18.22,15.68 16.95,16.95M12,5C13.57,5 15,5.5 16.19,6.4L14,8.56C13.43,8.21 12.74,8 12,8A4,4 0 0,0 8,12C8,13.1 8.45,14.1 9.17,14.83L7.05,16.95C5.78,15.68 5,13.93 5,12A7,7 0 0,1 12,5M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12C22,6.47 17.5,2 12,2Z","mdi:play-box-outline":"M19,19H5V5H19M19,3H5A2,2 0 0,0 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V5C21,3.89 20.1,3 19,3M10,8V16L15,12L10,8Z","mdi:view-grid-outline":"M3 11H11V3H3M5 5H9V9H5M13 21H21V13H13M15 15H19V19H15M3 21H11V13H3M5 15H9V19H5M13 3V11H21V3M19 9H15V5H19Z","mdi:chef-hat":"M12.5,1.5C10.73,1.5 9.17,2.67 8.67,4.37C8.14,4.13 7.58,4 7,4A4,4 0 0,0 3,8C3,9.82 4.24,11.41 6,11.87V19H19V11.87C20.76,11.41 22,9.82 22,8A4,4 0 0,0 18,4C17.42,4 16.86,4.13 16.33,4.37C15.83,2.67 14.27,1.5 12.5,1.5M12,10.5H13V17.5H12V10.5M9,12.5H10V17.5H9V12.5M15,12.5H16V17.5H15V12.5M6,20V21A1,1 0 0,0 7,22H18A1,1 0 0,0 19,21V20H6Z","mdi:car-wrench":"M20.96 16.45C20.97 16.3 21 16.15 21 16V16.5L20.96 16.45M11 16C11 16.71 11.15 17.39 11.42 18H6V19C6 19.55 5.55 20 5 20H4C3.45 20 3 19.55 3 19V11L5.08 5C5.28 4.42 5.84 4 6.5 4H17.5C18.16 4 18.72 4.42 18.92 5L21 11V16C21 13.24 18.76 11 16 11S11 13.24 11 16M8 13.5C8 12.67 7.33 12 6.5 12S5 12.67 5 13.5 5.67 15 6.5 15 8 14.33 8 13.5M19 10L17.5 5.5H6.5L5 10H19M22.87 21.19L18.76 17.08C19.17 16.04 18.94 14.82 18.08 13.97C17.18 13.06 15.83 12.88 14.74 13.38L16.68 15.32L15.33 16.68L13.34 14.73C12.8 15.82 13.05 17.17 13.93 18.08C14.79 18.94 16 19.16 17.05 18.76L21.16 22.86C21.34 23.05 21.61 23.05 21.79 22.86L22.83 21.83C23.05 21.65 23.05 21.33 22.87 21.19Z","mdi:account-voice":"M9,5A4,4 0 0,1 13,9A4,4 0 0,1 9,13A4,4 0 0,1 5,9A4,4 0 0,1 9,5M9,15C11.67,15 17,16.34 17,19V21H1V19C1,16.34 6.33,15 9,15M16.76,5.36C18.78,7.56 18.78,10.61 16.76,12.63L15.08,10.94C15.92,9.76 15.92,8.23 15.08,7.05L16.76,5.36M20.07,2C24,6.05 23.97,12.11 20.07,16L18.44,14.37C21.21,11.19 21.21,6.65 18.44,3.63L20.07,2Z","mdi:bell-ring-outline":"M10,21H14A2,2 0 0,1 12,23A2,2 0 0,1 10,21M21,19V20H3V19L5,17V11C5,7.9 7.03,5.17 10,4.29C10,4.19 10,4.1 10,4A2,2 0 0,1 12,2A2,2 0 0,1 14,4C14,4.1 14,4.19 14,4.29C16.97,5.17 19,7.9 19,11V17L21,19M17,11A5,5 0 0,0 12,6A5,5 0 0,0 7,11V18H17V11M19.75,3.19L18.33,4.61C20.04,6.3 21,8.6 21,11H23C23,8.07 21.84,5.25 19.75,3.19M1,11H3C3,8.6 3.96,6.3 5.67,4.61L4.25,3.19C2.16,5.25 1,8.07 1,11Z","mdi:home-assistant":"M21.8,13H20V21H13V17.67L15.79,14.88L16.5,15C17.66,15 18.6,14.06 18.6,12.9C18.6,11.74 17.66,10.8 16.5,10.8A2.1,2.1 0 0,0 14.4,12.9L14.5,13.61L13,15.13V9.65C13.66,9.29 14.1,8.6 14.1,7.8A2.1,2.1 0 0,0 12,5.7A2.1,2.1 0 0,0 9.9,7.8C9.9,8.6 10.34,9.29 11,9.65V15.13L9.5,13.61L9.6,12.9A2.1,2.1 0 0,0 7.5,10.8A2.1,2.1 0 0,0 5.4,12.9A2.1,2.1 0 0,0 7.5,15L8.21,14.88L11,17.67V21H4V13H2.25C1.83,13 1.42,13 1.42,12.79C1.43,12.57 1.85,12.15 2.28,11.72L11,3C11.33,2.67 11.67,2.33 12,2.33C12.33,2.33 12.67,2.67 13,3L17,7V6H19V9L21.78,11.78C22.18,12.18 22.59,12.59 22.6,12.8C22.6,13 22.2,13 21.8,13M7.5,12A0.9,0.9 0 0,1 8.4,12.9A0.9,0.9 0 0,1 7.5,13.8A0.9,0.9 0 0,1 6.6,12.9A0.9,0.9 0 0,1 7.5,12M16.5,12C17,12 17.4,12.4 17.4,12.9C17.4,13.4 17,13.8 16.5,13.8A0.9,0.9 0 0,1 15.6,12.9A0.9,0.9 0 0,1 16.5,12M12,6.9C12.5,6.9 12.9,7.3 12.9,7.8C12.9,8.3 12.5,8.7 12,8.7C11.5,8.7 11.1,8.3 11.1,7.8C11.1,7.3 11.5,6.9 12,6.9Z","mdi:application-outline":"M21 2H3C1.9 2 1 2.9 1 4V20C1 21.1 1.9 22 3 22H21C22.1 22 23 21.1 23 20V4C23 2.9 22.1 2 21 2M21 20H3V6H21V20Z","mdi:close":"M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z","mdi:weather-partly-cloudy":"M12.74,5.47C15.1,6.5 16.35,9.03 15.92,11.46C17.19,12.56 18,14.19 18,16V16.17C18.31,16.06 18.65,16 19,16A3,3 0 0,1 22,19A3,3 0 0,1 19,22H6A4,4 0 0,1 2,18A4,4 0 0,1 6,14H6.27C5,12.45 4.6,10.24 5.5,8.26C6.72,5.5 9.97,4.24 12.74,5.47M11.93,7.3C10.16,6.5 8.09,7.31 7.31,9.07C6.85,10.09 6.93,11.22 7.41,12.13C8.5,10.83 10.16,10 12,10C12.7,10 13.38,10.12 14,10.34C13.94,9.06 13.18,7.86 11.93,7.3M13.55,3.64C13,3.4 12.45,3.23 11.88,3.12L14.37,1.82L15.27,4.71C14.76,4.29 14.19,3.93 13.55,3.64M6.09,4.44C5.6,4.79 5.17,5.19 4.8,5.63L4.91,2.82L7.87,3.5C7.25,3.71 6.65,4.03 6.09,4.44M18,9.71C17.91,9.12 17.78,8.55 17.59,8L19.97,9.5L17.92,11.73C18.03,11.08 18.05,10.4 18,9.71M3.04,11.3C3.11,11.9 3.24,12.47 3.43,13L1.06,11.5L3.1,9.28C3,9.93 2.97,10.61 3.04,11.3M19,18H16V16A4,4 0 0,0 12,12A4,4 0 0,0 8,16H6A2,2 0 0,0 4,18A2,2 0 0,0 6,20H19A1,1 0 0,0 20,19A1,1 0 0,0 19,18Z","mdi:calendar-month-outline":"M7 11H9V13H7V11M21 5V19C21 20.11 20.11 21 19 21H5C3.89 21 3 20.1 3 19V5C3 3.9 3.9 3 5 3H6V1H8V3H16V1H18V3H19C20.11 3 21 3.9 21 5M5 7H19V5H5V7M19 19V9H5V19H19M15 13V11H17V13H15M11 13V11H13V13H11M7 15H9V17H7V15M15 17V15H17V17H15M11 17V15H13V17H11Z","mdi:calendar-week":"M6 1H8V3H16V1H18V3H19C20.11 3 21 3.9 21 5V19C21 20.11 20.11 21 19 21H5C3.89 21 3 20.1 3 19V5C3 3.89 3.89 3 5 3H6V1M5 8V19H19V8H5M7 10H17V12H7V10Z","mdi:silverware-fork-knife":"M11,9H9V2H7V9H5V2H3V9C3,11.12 4.66,12.84 6.75,12.97V22H9.25V12.97C11.34,12.84 13,11.12 13,9V2H11V9M16,6V14H18.5V22H21V2C18.24,2 16,4.24 16,6Z","mdi:book-open-variant":"M12 21.5C10.65 20.65 8.2 20 6.5 20C4.85 20 3.15 20.3 1.75 21.05C1.65 21.1 1.6 21.1 1.5 21.1C1.25 21.1 1 20.85 1 20.6V6C1.6 5.55 2.25 5.25 3 5C4.11 4.65 5.33 4.5 6.5 4.5C8.45 4.5 10.55 4.9 12 6C13.45 4.9 15.55 4.5 17.5 4.5C18.67 4.5 19.89 4.65 21 5C21.75 5.25 22.4 5.55 23 6V20.6C23 20.85 22.75 21.1 22.5 21.1C22.4 21.1 22.35 21.1 22.25 21.05C20.85 20.3 19.15 20 17.5 20C15.8 20 13.35 20.65 12 21.5M12 8V19.5C13.35 18.65 15.8 18 17.5 18C18.7 18 19.9 18.15 21 18.5V7C19.9 6.65 18.7 6.5 17.5 6.5C15.8 6.5 13.35 7.15 12 8M13 11.5C14.11 10.82 15.6 10.5 17.5 10.5C18.41 10.5 19.26 10.59 20 10.78V9.23C19.13 9.08 18.29 9 17.5 9C15.73 9 14.23 9.28 13 9.84V11.5M17.5 11.67C15.79 11.67 14.29 11.93 13 12.46V14.15C14.11 13.5 15.6 13.16 17.5 13.16C18.54 13.16 19.38 13.24 20 13.4V11.9C19.13 11.74 18.29 11.67 17.5 11.67M20 14.57C19.13 14.41 18.29 14.33 17.5 14.33C15.67 14.33 14.17 14.6 13 15.13V16.82C14.11 16.16 15.6 15.83 17.5 15.83C18.54 15.83 19.38 15.91 20 16.07V14.57Z","mdi:cart-outline":"M17,18A2,2 0 0,1 19,20A2,2 0 0,1 17,22C15.89,22 15,21.1 15,20C15,18.89 15.89,18 17,18M1,2H4.27L5.21,4H20A1,1 0 0,1 21,5C21,5.17 20.95,5.34 20.88,5.5L17.3,11.97C16.96,12.58 16.3,13 15.55,13H8.1L7.2,14.63L7.17,14.75A0.25,0.25 0 0,0 7.42,15H19V17H7C5.89,17 5,16.1 5,15C5,14.65 5.09,14.32 5.24,14.04L6.6,11.59L3,4H1V2M7,18A2,2 0 0,1 9,20A2,2 0 0,1 7,22C5.89,22 5,21.1 5,20C5,18.89 5.89,18 7,18M16,11L18.78,6H6.14L8.5,11H16Z","mdi:calendar-blank-outline":"M19 3H18V1H16V3H8V1H6V3H5C3.89 3 3 3.9 3 5V19C3 20.11 3.9 21 5 21H19C20.11 21 21 20.11 21 19V5C21 3.9 20.11 3 19 3M19 19H5V9H19V19M19 7H5V5H19V7Z","mdi:history":"M13.5,8H12V13L16.28,15.54L17,14.33L13.5,12.25V8M13,3A9,9 0 0,0 4,12H1L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3","mdi:cog-outline":"M12,8A4,4 0 0,1 16,12A4,4 0 0,1 12,16A4,4 0 0,1 8,12A4,4 0 0,1 12,8M12,10A2,2 0 0,0 10,12A2,2 0 0,0 12,14A2,2 0 0,0 14,12A2,2 0 0,0 12,10M10,22C9.75,22 9.54,21.82 9.5,21.58L9.13,18.93C8.5,18.68 7.96,18.34 7.44,17.94L4.95,18.95C4.73,19.03 4.46,18.95 4.34,18.73L2.34,15.27C2.21,15.05 2.27,14.78 2.46,14.63L4.57,12.97L4.5,12L4.57,11L2.46,9.37C2.27,9.22 2.21,8.95 2.34,8.73L4.34,5.27C4.46,5.05 4.73,4.96 4.95,5.05L7.44,6.05C7.96,5.66 8.5,5.32 9.13,5.07L9.5,2.42C9.54,2.18 9.75,2 10,2H14C14.25,2 14.46,2.18 14.5,2.42L14.87,5.07C15.5,5.32 16.04,5.66 16.56,6.05L19.05,5.05C19.27,4.96 19.54,5.05 19.66,5.27L21.66,8.73C21.79,8.95 21.73,9.22 21.54,9.37L19.43,11L19.5,12L19.43,13L21.54,14.63C21.73,14.78 21.79,15.05 21.66,15.27L19.66,18.73C19.54,18.95 19.27,19.04 19.05,18.95L16.56,17.95C16.04,18.34 15.5,18.68 14.87,18.93L14.5,21.58C14.46,21.82 14.25,22 14,22H10M11.25,4L10.88,6.61C9.68,6.86 8.62,7.5 7.85,8.39L5.44,7.35L4.69,8.65L6.8,10.2C6.4,11.37 6.4,12.64 6.8,13.8L4.68,15.36L5.43,16.66L7.86,15.62C8.63,16.5 9.68,17.14 10.87,17.38L11.24,20H12.76L13.13,17.39C14.32,17.14 15.37,16.5 16.14,15.62L18.57,16.66L19.32,15.36L17.2,13.81C17.6,12.64 17.6,11.37 17.2,10.2L19.31,8.65L18.56,7.35L16.15,8.39C15.38,7.5 14.32,6.86 13.12,6.62L12.75,4H11.25Z","mdi:car-pickup":"M16,6H10.5V10H1V15H3A3,3 0 0,0 6,18A3,3 0 0,0 9,15H15A3,3 0 0,0 18,18A3,3 0 0,0 21,15H23V12C23,10.89 22.11,10 21,10H19L16,6M12,7.5H15.5L17.46,10H12V7.5M6,13.5A1.5,1.5 0 0,1 7.5,15A1.5,1.5 0 0,1 6,16.5A1.5,1.5 0 0,1 4.5,15A1.5,1.5 0 0,1 6,13.5M18,13.5A1.5,1.5 0 0,1 19.5,15A1.5,1.5 0 0,1 18,16.5A1.5,1.5 0 0,1 16.5,15A1.5,1.5 0 0,1 18,13.5Z","mdi:car-side":"M16,6L19,10H21C22.11,10 23,10.89 23,12V15H21A3,3 0 0,1 18,18A3,3 0 0,1 15,15H9A3,3 0 0,1 6,18A3,3 0 0,1 3,15H1V12C1,10.89 1.89,10 3,10L6,6H16M10.5,7.5H6.75L4.86,10H10.5V7.5M12,7.5V10H17.14L15.25,7.5H12M6,13.5A1.5,1.5 0 0,0 4.5,15A1.5,1.5 0 0,0 6,16.5A1.5,1.5 0 0,0 7.5,15A1.5,1.5 0 0,0 6,13.5M18,13.5A1.5,1.5 0 0,0 16.5,15A1.5,1.5 0 0,0 18,16.5A1.5,1.5 0 0,0 19.5,15A1.5,1.5 0 0,0 18,13.5Z","mdi:plus":"M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z","mdi:format-list-bulleted-square":"M3,4H7V8H3V4M9,5V7H21V5H9M3,10H7V14H3V10M9,11V13H21V11H9M3,16H7V20H3V16M9,17V19H21V17H9","mdi:clipboard-check-outline":"M19,3H14.82C14.4,1.84 13.3,1 12,1C10.7,1 9.6,1.84 9.18,3H5A2,2 0 0,0 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V5A2,2 0 0,0 19,3M12,3A1,1 0 0,1 13,4A1,1 0 0,1 12,5A1,1 0 0,1 11,4A1,1 0 0,1 12,3M7,7H17V5H19V19H5V5H7V7M7.5,13.5L9,12L11,14L15.5,9.5L17,11L11,17L7.5,13.5Z","mdi:account-group-outline":"M12,5A3.5,3.5 0 0,0 8.5,8.5A3.5,3.5 0 0,0 12,12A3.5,3.5 0 0,0 15.5,8.5A3.5,3.5 0 0,0 12,5M12,7A1.5,1.5 0 0,1 13.5,8.5A1.5,1.5 0 0,1 12,10A1.5,1.5 0 0,1 10.5,8.5A1.5,1.5 0 0,1 12,7M5.5,8A2.5,2.5 0 0,0 3,10.5C3,11.44 3.53,12.25 4.29,12.68C4.65,12.88 5.06,13 5.5,13C5.94,13 6.35,12.88 6.71,12.68C7.08,12.47 7.39,12.17 7.62,11.81C6.89,10.86 6.5,9.7 6.5,8.5C6.5,8.41 6.5,8.31 6.5,8.22C6.2,8.08 5.86,8 5.5,8M18.5,8C18.14,8 17.8,8.08 17.5,8.22C17.5,8.31 17.5,8.41 17.5,8.5C17.5,9.7 17.11,10.86 16.38,11.81C16.5,12 16.63,12.15 16.78,12.3C16.94,12.45 17.1,12.58 17.29,12.68C17.65,12.88 18.06,13 18.5,13C18.94,13 19.35,12.88 19.71,12.68C20.47,12.25 21,11.44 21,10.5A2.5,2.5 0 0,0 18.5,8M12,14C9.66,14 5,15.17 5,17.5V19H19V17.5C19,15.17 14.34,14 12,14M4.71,14.55C2.78,14.78 0,15.76 0,17.5V19H3V17.07C3,16.06 3.69,15.22 4.71,14.55M19.29,14.55C20.31,15.22 21,16.06 21,17.07V19H24V17.5C24,15.76 21.22,14.78 19.29,14.55M12,16C13.53,16 15.24,16.5 16.23,17H7.77C8.76,16.5 10.47,16 12,16Z","mdi:percent-outline":"M18.5 3.5L20.5 5.5L5.5 20.5L3.5 18.5L18.5 3.5M7 4C8.66 4 10 5.34 10 7C10 8.66 8.66 10 7 10C5.34 10 4 8.66 4 7C4 5.34 5.34 4 7 4M17 14C18.66 14 20 15.34 20 17C20 18.66 18.66 20 17 20C15.34 20 14 18.66 14 17C14 15.34 15.34 14 17 14M7 6C6.45 6 6 6.45 6 7C6 7.55 6.45 8 7 8C7.55 8 8 7.55 8 7C8 6.45 7.55 6 7 6M17 16C16.45 16 16 16.45 16 17C16 17.55 16.45 18 17 18C17.55 18 18 17.55 18 17C18 16.45 17.55 16 17 16Z","mdi:check-decagram-outline":"M23 12L20.6 9.2L20.9 5.5L17.3 4.7L15.4 1.5L12 3L8.6 1.5L6.7 4.7L3.1 5.5L3.4 9.2L1 12L3.4 14.8L3.1 18.5L6.7 19.3L8.6 22.5L12 21L15.4 22.5L17.3 19.3L20.9 18.5L20.6 14.8L23 12M18.7 16.9L16 17.5L14.6 19.9L12 18.8L9.4 19.9L8 17.5L5.3 16.9L5.5 14.1L3.7 12L5.5 9.9L5.3 7.1L8 6.5L9.4 4.1L12 5.2L14.6 4.1L16 6.5L18.7 7.1L18.5 9.9L20.3 12L18.5 14.1L18.7 16.9M16.6 7.6L18 9L10 17L6 13L7.4 11.6L10 14.2L16.6 7.6Z","mdi:magnify":"M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3M9.5,5C7,5 5,7 5,9.5C5,12 7,14 9.5,14C12,14 14,12 14,9.5C14,7 12,5 9.5,5Z","mdi:home-thermometer-outline":"M19 8C20.11 8 21 8.9 21 10V16.76C21.61 17.31 22 18.11 22 19C22 20.66 20.66 22 19 22C17.34 22 16 20.66 16 19C16 18.11 16.39 17.31 17 16.76V10C17 8.9 17.9 8 19 8M19 9C18.45 9 18 9.45 18 10V11H20V10C20 9.45 19.55 9 19 9M12 5.69L7 10.19V18H14.1L14 19L14.1 20H5V12H2L12 3L16.4 6.96C15.89 7.4 15.5 7.97 15.25 8.61L12 5.69Z","mdi:calendar-clock-outline":"M6 1V3H5C3.89 3 3 3.89 3 5V19C3 20.1 3.89 21 5 21H11.1C12.36 22.24 14.09 23 16 23C19.87 23 23 19.87 23 16C23 14.09 22.24 12.36 21 11.1V5C21 3.9 20.11 3 19 3H18V1H16V3H8V1M5 5H19V7H5M5 9H19V9.67C18.09 9.24 17.07 9 16 9C12.13 9 9 12.13 9 16C9 17.07 9.24 18.09 9.67 19H5M16 11.15C18.68 11.15 20.85 13.32 20.85 16C20.85 18.68 18.68 20.85 16 20.85C13.32 20.85 11.15 18.68 11.15 16C11.15 13.32 13.32 11.15 16 11.15M15 13V16.69L18.19 18.53L18.94 17.23L16.5 15.82V13Z","mdi:radar":"M19.07,4.93L17.66,6.34C19.1,7.79 20,9.79 20,12A8,8 0 0,1 12,20A8,8 0 0,1 4,12C4,7.92 7.05,4.56 11,4.07V6.09C8.16,6.57 6,9.03 6,12A6,6 0 0,0 12,18A6,6 0 0,0 18,12C18,10.34 17.33,8.84 16.24,7.76L14.83,9.17C15.55,9.9 16,10.9 16,12A4,4 0 0,1 12,16A4,4 0 0,1 8,12C8,10.14 9.28,8.59 11,8.14V10.28C10.4,10.63 10,11.26 10,12A2,2 0 0,0 12,14A2,2 0 0,0 14,12C14,11.26 13.6,10.62 13,10.28V2H12A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12C22,9.24 20.88,6.74 19.07,4.93Z","mdi:waves":"M20,12H22V14H20C18.62,14 17.26,13.65 16,13C13.5,14.3 10.5,14.3 8,13C6.74,13.65 5.37,14 4,14H2V12H4C5.39,12 6.78,11.53 8,10.67C10.44,12.38 13.56,12.38 16,10.67C17.22,11.53 18.61,12 20,12M20,6H22V8H20C18.62,8 17.26,7.65 16,7C13.5,8.3 10.5,8.3 8,7C6.74,7.65 5.37,8 4,8H2V6H4C5.39,6 6.78,5.53 8,4.67C10.44,6.38 13.56,6.38 16,4.67C17.22,5.53 18.61,6 20,6M20,18H22V20H20C18.62,20 17.26,19.65 16,19C13.5,20.3 10.5,20.3 8,19C6.74,19.65 5.37,20 4,20H2V18H4C5.39,18 6.78,17.53 8,16.67C10.44,18.38 13.56,18.38 16,16.67C17.22,17.53 18.61,18 20,18Z","mdi:clock-outline":"M12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22C6.47,22 2,17.5 2,12A10,10 0 0,1 12,2M12.5,7V12.25L17,14.92L16.25,16.15L11,13V7H12.5Z","mdi:gamepad-variant-outline":"M6,9H8V11H10V13H8V15H6V13H4V11H6V9M18.5,9A1.5,1.5 0 0,1 20,10.5A1.5,1.5 0 0,1 18.5,12A1.5,1.5 0 0,1 17,10.5A1.5,1.5 0 0,1 18.5,9M15.5,12A1.5,1.5 0 0,1 17,13.5A1.5,1.5 0 0,1 15.5,15A1.5,1.5 0 0,1 14,13.5A1.5,1.5 0 0,1 15.5,12M17,5A7,7 0 0,1 24,12A7,7 0 0,1 17,19C15.04,19 13.27,18.2 12,16.9C10.73,18.2 8.96,19 7,19A7,7 0 0,1 0,12A7,7 0 0,1 7,5H17M7,7A5,5 0 0,0 2,12A5,5 0 0,0 7,17C8.64,17 10.09,16.21 11,15H13C13.91,16.21 15.36,17 17,17A5,5 0 0,0 22,12A5,5 0 0,0 17,7H7Z","mdi:bell-outline":"M10 21H14C14 22.1 13.1 23 12 23S10 22.1 10 21M21 19V20H3V19L5 17V11C5 7.9 7 5.2 10 4.3V4C10 2.9 10.9 2 12 2S14 2.9 14 4V4.3C17 5.2 19 7.9 19 11V17L21 19M17 11C17 8.2 14.8 6 12 6S7 8.2 7 11V18H17V11Z","mdi:chart-line":"M16,11.78L20.24,4.45L21.97,5.45L16.74,14.5L10.23,10.75L5.46,19H22V21H2V3H4V17.54L9.5,8L16,11.78Z","mdi:play-circle-outline":"M12,20C7.59,20 4,16.41 4,12C4,7.59 7.59,4 12,4C16.41,4 20,7.59 20,12C20,16.41 16.41,20 12,20M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M10,16.5L16,12L10,7.5V16.5Z"};
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function read() {
    try { var j = JSON.parse(W.localStorage.getItem(KEY)); return j && j.v === 1 && Array.isArray(j.apps) ? j : null; } catch (e) { return null; }
  }
  /* Where Home goes: the dashboard last open in this browser, on the page it
     was left on. The page is dropped after two hours. */
  function homePath() {
    try {
      var j = JSON.parse(W.localStorage.getItem("purdy-house-home"));
      if (j && /^\/[\w-]+(\/[\w-]+)?(#[\w~-]+)?$/.test(j.path)) return Date.now() - j.at < 7200000 ? j.path : j.path.split("#")[0];
    } catch (e) {}
    return "/skylight-phone";
  }
  function topWin() { try { if (W.top && W.top.document) return W.top; } catch (e) {} return W; }
  /* In an ingress frame the parent is same-origin, so HA's live hass is one
     property away: the facts stay live there too. */
  function liveHass(h) {
    if (h && h.states) return h;
    try { var ha = topWin().document.querySelector("home-assistant"); return ha && ha.hass && ha.hass.states ? ha.hass : null; } catch (e) { return null; }
  }
  function live(H, ids) {
    return [].concat(ids || []).map(function (id) { return H && H.states ? H.states[id] : null; }).filter(function (s) { return s && !/^(unknown|unavailable)$/.test(s.state); });
  }
  /* One fact per app: a thermostat's goal, a positive count with its unit, an
     attribute, a temperature, else the state. A missing reading is "". */
  function hint(a, H) {
    if (!a.hint || !H) return null;
    var st = live(H, a.hint);
    if (!st.length) return "";
    if (a.hint_attr) {
      var at = st[0].attributes || {}, ks = [].concat(a.hint_attr);
      for (var i = 0; i < ks.length; i++) { var v = at[ks[i]]; if (v !== null && v !== undefined && String(v).trim() !== "") return String(v).trim(); }
      return "";
    }
    var cl = st.filter(function (s) { return /^(climate|weather)\./.test(s.entity_id); })[0];
    if (/^weather\.|temp/.test(String([].concat(a.hint)[0]))) {
      var t0 = Number(/^weather\./.test(st[0].entity_id) ? st[0].attributes.temperature : st[0].state);
      return isFinite(t0) ? Math.round(t0) + "\u00b0" : "";
    }
    if (cl) { var t = Number(cl.attributes.temperature); return isFinite(t) && cl.attributes.temperature !== null ? Math.round(t) + "\u00b0" + (a.hint_unit || "") : ""; }
    var nums = st.map(function (s) { return Number(s.state); });
    if (nums.every(function (x) { return isFinite(x); })) { var sum = nums.reduce(function (p, x) { return p + x; }, 0); return sum > 0 ? Math.round(sum) + (a.hint_unit || "") : ""; }
    var s = String(st[0].state).trim();
    return /^(none|nothing\b.*|)$/i.test(s) ? "" : s;
  }
  function icon(name, color) {
    if (name && name.charAt(0) === "<") return name;
    var p = ICONS[name] || (/^M[\d\s.,-]/.test(name || "") ? name : "");
    if (p) return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="' + esc(color || "currentColor") + '" d="' + p + '"></path></svg>';
    if (W.customElements && W.customElements.get("ha-icon")) return '<ha-icon icon="' + esc(name) + '"></ha-icon>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="' + esc(color || "currentColor") + '"></circle></svg>';
  }
  /* Panels move HA's router; an ingress frame moves its parent's. */
  function go(path) {
    var T = topWin();
    try {
      T.history.pushState(null, "", path);
      var ev = new T.Event("location-changed", { bubbles: true, composed: true });
      ev.detail = { replace: false };
      T.dispatchEvent(ev);
    } catch (e) { try { T.location.href = path; } catch (e2) { W.location.href = path; } }
  }
  function here() { try { return topWin().location.pathname; } catch (e) { return W.location.pathname; } }
  function isHere(p) { var h = here(); return h === p || h.indexOf(p + "/") === 0; }

  /* ---- the icon cards ----
     An app's icon IS its live card: the goal on a dial, tonight's dish, the
     sky outside, the newest word. The name sits under it, as on a phone. */
  var ART_OF = { "mdi:thermostat": "climate", "mdi:chef-hat": "kitchen", "mdi:car-wrench": "garage", "mdi:account-voice": "words", "mdi:bell-ring-outline": "bell", "mdi:gamepad-variant-outline": "games", "mdi:weather-partly-cloudy": "weather" };
  var GROUND = {
    climate: ["#FF9457", "#CF4318"], kitchen: ["#8290FF", "#3E49D6"], garage: ["#8C9BB2", "#46546A"], words: ["#FFC25C", "#E07F0C"],
    bell: ["#3FB9A8", "#176F64"], games: ["#B27BF4", "#6C2FC4"], notes: ["#5A677C", "#2A3343"], ha: ["#41C4FA", "#0B86C4"]
  };
  function svg(inner, cls) { return '<svg class="a ' + (cls || "") + '" viewBox="0 0 100 100" aria-hidden="true">' + inner + "</svg>"; }
  function arc(f) { /* a 270 degree dial, f 0..1 */
    var C = 2 * Math.PI * 34, L = C * 0.75;
    var d = function (v, o) { return '<circle cx="50" cy="51" r="34" fill="none" stroke="#fff" stroke-opacity="' + o + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (L * v).toFixed(1) + " " + C.toFixed(1) + '" transform="rotate(135 50 51)"/>'; };
    return d(1, ".3") + (f > 0 ? d(f, "1") : "");
  }
  function sky(cond, night) {
    var wet = /rain|pour|hail|lightning/.test(cond), snow = /snow/.test(cond), cloud = /cloud|fog|wind|exceptional/.test(cond) || wet || snow, part = /partly/.test(cond);
    var g = night ? ["#33508F", "#101B3A"] : wet ? ["#7D93AE", "#3F5672"] : cloud && !part ? ["#93AFCB", "#54708F"] : ["#58ACF2", "#1B6BC4"];
    var orb = night ? '<path d="M72 14a19 19 0 1 0 14 30 16 16 0 0 1-14-30z" fill="#F2F0DA"/><g fill="#fff"><circle cx="22" cy="20" r="1.5"/><circle cx="41" cy="13" r="1.1"/><circle cx="33" cy="34" r="1.1"/></g>'
      : '<circle cx="71" cy="29" r="22" fill="#FFE08A" opacity=".35"/><circle cx="71" cy="29" r="15" fill="#FFD04A"/>';
    var cl = cloud ? '<path d="M37 47a11 11 0 0 1 1-22 15 15 0 0 1 28-2 12.500 12.500 0 0 1 4 24z" fill="#fff" fill-opacity="' + (night ? ".62" : ".94") + '"/>' : "";
    var dr = wet ? '<g stroke="#DDF0FF" stroke-width="3" stroke-linecap="round"><path d="M41 53l-3 7M53 53l-3 7M65 53l-3 7"/></g>' : snow ? '<g fill="#fff"><circle cx="41" cy="56" r="2.300"/><circle cx="53" cy="60" r="2.300"/><circle cx="65" cy="56" r="2.300"/></g>' : "";
    return { g: g, art: svg((cloud && !part ? "" : orb) + cl + dr) };
  }
  var ART = {
    garage: '<path d="M10 62V49c0-3 2-5 5-5h24l9-14c1.500-2.400 3.500-3.500 6.500-3.500H70c3 0 5 1.300 6.300 4L82 45l6 2c2.700 1 4 2.600 4 5.500V62c0 2-1.300 3.300-3.300 3.300h-4.200a10.500 10.500 0 0 0-21 0H38a10.500 10.500 0 0 0-21 0h-3.700C11.300 65.300 10 64 10 62z" fill="#fff"/><path d="M50 44l7-10.500c.6-1 1.400-1.500 2.600-1.500H63v12zM67.500 32h3c1.400 0 2.300.6 2.900 1.900L78 44H67.500z" fill="#5b6a81"/><g><circle cx="27.500" cy="66" r="7.500" fill="#fff"/><circle cx="74" cy="66" r="7.500" fill="#fff"/><circle cx="27.500" cy="66" r="3" fill="#5b6a81"/><circle cx="74" cy="66" r="3" fill="#5b6a81"/></g>',
    games: '<path d="M31 33h38c12 0 18 9 20 22 1.500 10-1 17-8 17-8 0-9-10-17-10H36c-8 0-9 10-17 10-7 0-9.500-7-8-17 2-13 8-22 20-22z" fill="#fff"/><path d="M33 41v12M27 47h12" stroke="#7A3BD0" stroke-width="5" stroke-linecap="round"/><circle cx="64" cy="51" r="3.800" fill="#7A3BD0"/><circle cx="72" cy="43" r="3.800" fill="#7A3BD0"/>',
    bell: '<path d="M50 18a5 5 0 0 1 5 5v1.500C66 27 72 35.500 72 47v13l7 8.500V73H21v-4.500L28 60V47c0-11.500 6-20 17-22.500V23a5 5 0 0 1 5-5z" fill="#fff"/><path d="M42 77h16a8 8 0 0 1-16 0z" fill="#fff" opacity=".75"/>',
    kitchen: '<path d="M16 50h68c0 19-13 31-34 31S16 69 16 50z" fill="#fff"/><path d="M37 40c-5-6 5-9 0-16M50 40c-5-6 5-9 0-16M63 40c-5-6 5-9 0-16" stroke="#fff" stroke-opacity=".7" stroke-width="4" fill="none" stroke-linecap="round"/>',
    words: '<path d="M24 20h52c7 0 12 5 12 12v24c0 7-5 12-12 12H47L31 82V68h-7c-7 0-12-5-12-12V32c0-7 5-12 12-12z" fill="#fff"/>',
    notes: '<path d="M22 26h56c4 0 7 3 7 7v34c0 4-3 7-7 7H22c-4 0-7-3-7-7V33c0-4 3-7 7-7z" fill="#fff"/><path d="M28 40h30M28 50h44M28 60h22" stroke="#46546A" stroke-width="4.500" stroke-linecap="round"/>',
    ha: '<path d="M50 17l34 33v29c0 2.500-1.500 4-4 4H20c-2.500 0-4-1.500-4-4V50z" fill="#fff"/><path d="M50 82V46M50 68L35 55M50 62l14-12" stroke="#1698D6" stroke-width="5" stroke-linecap="round" fill="none"/><g fill="#fff" stroke="#1698D6" stroke-width="4.500"><circle cx="50" cy="42" r="5.500"/><circle cx="33" cy="53" r="5"/><circle cx="66" cy="48" r="5"/></g>'
  };
  function tile(a, H, fresh) {
    var art = a.art || ART_OF[a.icon] || "", f = hint(a, H);
    if (f === null) f = fresh ? a.cached || "" : "";
    var g = GROUND[art] || [a.color || "#6B7A8F", a.color || "#46546A"], inner = "", say = f;
    if (art === "climate") {
      var n = parseFloat(f), cl = live(H, a.hint).filter(function (s) { return /^climate\./.test(s.entity_id); })[0];
      if (cl && cl.state === "cool") g = ["#6AB4FF", "#1D5FD1"];
      inner = svg(arc(isFinite(n) ? Math.max(0.04, Math.min(1, (n - 58) / 24)) : 0)) + '<b class="mid">' + (isFinite(n) ? Math.round(n) + "\u00b0" : "") + "</b>";
    } else if (art === "weather") {
      var we = live(H, a.hint).filter(function (s) { return /^weather\./.test(s.entity_id); })[0], sun = live(H, "sun.sun")[0], hr = new Date().getHours();
      var k = sky(we ? we.state : "", sun ? sun.state === "below_horizon" : hr < 7 || hr > 19);
      g = k.g; inner = k.art + '<b class="low">' + esc(f) + "</b>";
    } else if (art === "kitchen") {
      var ks = live(H, a.hint)[0], dish = ks && ks.attributes && f ? String(ks.attributes.svg || "") : "";
      /* The dish is drawn by the Kitchen app in this same origin; anything
         that is not a plain drawing is refused. */
      if (!/^<svg[\s>]/.test(dish) || /<script|\son\w+\s*=|javascript:|<foreignObject/i.test(dish)) dish = "";
      inner = (dish ? '<span class="dish">' + dish + "</span>" : svg(ART.kitchen, f ? "up" : "")) + (f ? '<span class="say">' + esc(f) + "</span>" : "");
    } else if (art === "words") {
      inner = svg(ART.words) + (f ? '<b class="word" style="font-size:' + (f.length > 9 ? 13 : f.length > 6 ? 16 : 20) + 'px">' + esc(f) + "</b>" : "");
    } else if (ART[art]) {
      inner = svg(ART[art], f && art === "bell" ? "up" : "") + (f && art === "bell" ? '<span class="say one">' + esc(f) + "</span>" : "");
    } else {
      inner = '<span class="gl">' + icon(a.icon || "mdi:application-outline", "#fff") + "</span>";
    }
    var n2 = a.badge ? live(H, a.badge).map(function (s) { return Number(s.state); }).filter(isFinite).reduce(function (p, x) { return p + x; }, 0) : Number(a.count) || 0;
    /* No badge of its own: a count of things due IS the badge. */
    if (!a.badge && art === "garage" && parseInt(f, 10) > 0) n2 = parseInt(f, 10);
    return { say: String(say || "") + (n2 > 0 ? " " + n2 : ""), html: '<span class="hn-t" style="--a:' + esc(g[0]) + ";--b:" + esc(g[1]) + '">' + inner + (n2 > 0 ? '<i class="hn-n">' + (n2 > 99 ? "99+" : n2) + "</i>" : "") + '</span><span class="hn-nm">' + esc(a.name) + "</span>" };
  }
  var TILES = ".hn-g{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 12px}"
    + ".hn-c{all:unset;box-sizing:border-box;display:block;min-width:0;cursor:pointer;text-align:center;-webkit-tap-highlight-color:transparent}"
    + ".hn-c:focus-visible .hn-t{outline:3px solid #fff;outline-offset:2px}.hn-c:active .hn-t{transform:scale(.95)}"
    + ".hn-t{position:relative;display:block;aspect-ratio:1;border-radius:26px;background:linear-gradient(165deg,var(--a),var(--b));color:#fff;overflow:visible;transition:transform .16s;box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 8px 18px -10px rgba(0,0,0,.55)}"
    + ".hn-t .a{position:absolute;inset:0;width:100%;height:100%;display:block}.hn-t .a.up{inset:-2% 13% 28%;width:74%;height:74%}"
    + ".hn-t b{position:absolute;font-weight:700;letter-spacing:-.03em;font-variant-numeric:tabular-nums;line-height:1}"
    + ".hn-t .mid{inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;padding:2px 0 0 6px}.hn-t .low{left:12px;bottom:11px;font-size:34px;text-shadow:0 1px 6px rgba(0,20,60,.35)}"
    + ".hn-t .word{left:12%;right:12%;top:20%;height:48%;display:flex;align-items:center;justify-content:center;color:#8A4A00;letter-spacing:-.02em}"
    + ".hn-t .say{position:absolute;left:8px;right:8px;bottom:9px;font-size:12px;line-height:1.15;font-weight:650;text-wrap:balance;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.hn-t .say.one{-webkit-line-clamp:1}"
    + ".hn-t .dish{position:absolute;left:0;right:0;top:-6%;height:80%;display:flex;align-items:center;justify-content:center}.hn-t .dish svg{width:100%;height:100%;display:block}"
    + ".hn-t .gl{position:absolute;inset:26%;display:block;--mdc-icon-size:100%}.hn-t .gl svg,.hn-t .gl ha-icon{width:100%;height:100%;display:block}"
    + ".hn-n{position:absolute;right:-5px;top:-6px;min-width:24px;height:24px;box-sizing:border-box;padding:0 6px;border-radius:12px;background:#FFB547;color:#2a1a00;font-style:normal;font-size:13px;font-weight:750;line-height:24px;text-align:center;box-shadow:0 0 0 3px var(--hn-ground,#161c28)}"
    + ".hn-nm{display:block;margin-top:7px;font-size:13px;font-weight:600;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"
    + ".hn-c[aria-current] .hn-t{outline:3px solid var(--ink,#fff);outline-offset:3px}";

  /* Every icon card: the apps, the notification log, Home Assistant. */
  function cards(nav, H, tab) {
    var fresh = Date.now() - (Number(nav.at) || 0) < FRESH_MS, ti = tab === undefined ? "" : ' tabindex="' + tab + '"';
    var out = nav.apps.map(function (a) {
      var t = tile(a, H, fresh);
      return '<a class="hn-c" href="' + esc(a.path) + '"' + ti + (isHere(a.path) ? ' aria-current="page"' : "") + ' aria-label="' + esc(a.name + (t.say ? ", " + t.say : "")) + '">' + t.html + "</a>";
    });
    if (nav.notes) {
      var n = tile({ name: "Notifications", art: "notes", badge: nav.notes.entity || null, count: nav.notes.count }, H, fresh);
      out.push('<a class="hn-c" href="' + esc(nav.home + "#notifications") + '"' + ti + ' aria-label="Notifications' + esc(n.say) + '">' + n.html + "</a>");
    }
    out.push('<button class="hn-c" type="button" data-ha' + ti + ">" + tile({ name: "Home Assistant", art: "ha" }, H, fresh).html + "</button>");
    return out.join("");
  }

  /* ---- bar and rail ---- */
  var CSS = ":host{all:initial;font-family:Inter,-apple-system,'SF Pro Text',system-ui,sans-serif;-webkit-font-smoothing:antialiased;position:fixed;z-index:60;box-sizing:border-box;color:var(--ink)}"
    + "*{box-sizing:border-box}button,a{-webkit-tap-highlight-color:transparent}"
    + ".b{all:unset;box-sizing:border-box;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:0;height:56px;border-radius:22px;font-size:11px;font-weight:600;color:var(--dim);cursor:pointer;text-align:center;line-height:1.15}"
    + ".b svg,.b ha-icon{width:24px;height:24px;--mdc-icon-size:24px;flex:none;display:block}.b span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"
    + ".b:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}"
    + "svg.ln{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}"
    + ".b[aria-current]{color:var(--acc);background:var(--cur)}"
    + ".b.go{color:var(--gon,var(--on));background:var(--go,var(--acc))}"
    /* An app with one page and one thing to do: the action takes the middle of the bar. */
    + ":host(.phone) .big{grid-auto-columns:auto;grid-template-columns:68px minmax(0,1fr) 68px;gap:4px}:host(.phone) .big .go{flex-direction:row;gap:10px;font-size:15.5px;font-weight:700;border-radius:24px}.b em{font-style:normal}:host(.phone) .big .go b,.b em{display:none}.b b{font-weight:inherit}:host(.phone) .big .go em{display:inline}"
    + ".b i{position:absolute;top:3px;left:calc(50% + 6px);min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#FFB547;color:#2a1a00;font-style:normal;font-size:11px;font-weight:750;line-height:18px}"
    + ".bar{position:relative;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);height:64px;padding:4px 6px;border-radius:28px;background:var(--bg);box-shadow:0 14px 34px -12px rgba(0,0,0,.45),0 0 0 1px var(--line)}"
    + ":host(.phone){left:12px;right:12px;bottom:calc(10px + var(--sa-bottom,env(safe-area-inset-bottom,0px)))}"
    + ":host(.wide){top:0;bottom:0;width:88px;padding:12px}:host(.desk){width:120px;padding:16px}"
    + ".rail{display:flex;flex-direction:column;justify-content:safe center;height:100%;padding:10px 6px;border-radius:28px;background:var(--bg);box-shadow:0 0 0 1px var(--line);overflow:hidden auto;scrollbar-width:none}.rail::-webkit-scrollbar{display:none}"
    + ".rail .b{flex:0 1 66px;min-height:40px;height:auto}.rail hr{all:unset;display:block;height:1px;flex:none;margin:8px 14px;background:var(--line)}"
    + ":host(.wide) .b{font-size:10.5px;border-radius:18px}.rail .b span{white-space:normal;text-wrap:balance}:host(.desk) .b{font-size:12px;border-radius:20px}"
    + ".scrim{position:fixed;inset:0;background:rgba(8,12,20,.55);opacity:0;pointer-events:none;transition:opacity .18s}"
    + ".tray{position:absolute;left:0;right:0;bottom:76px;padding:20px 18px 18px;border-radius:32px;background:var(--bg);--hn-ground:var(--bg);box-shadow:0 24px 60px rgba(0,0,0,.45);transform:translateY(14px) scale(.98);transform-origin:90% 100%;opacity:0;visibility:hidden;transition:transform .2s cubic-bezier(.2,.8,.3,1),opacity .16s,visibility 0s .2s;max-height:calc(100dvh - 120px);overflow:hidden auto}"
    + ":host(.open) .scrim{opacity:1;pointer-events:auto}:host(.open) .tray{transform:none;opacity:1;visibility:visible;transition-delay:0s}"
    + ":host(.wide) .tray{left:100%;right:auto;bottom:auto;top:50%;width:420px;transform:translate(-14px,-50%);margin-left:4px}:host(.wide.open) .tray{transform:translate(0,-50%)}"
    + ":host(.solo) .bar{display:none}:host(.solo) .tray{bottom:0}"
    + "@media (prefers-reduced-motion:reduce){.tray,.scrim,.hn-t{transition:none}}@media print{:host{display:none!important}}"
    + TILES;
  var HOMEI = ICONS["mdi:home-variant-outline"];
  var APPSI = "M4 4h4v4H4V4zm6 0h4v4h-4V4zm6 0h4v4h-4V4zM4 10h4v4H4v-4zm6 0h4v4h-4v-4zm6 0h4v4h-4v-4zM4 16h4v4H4v-4zm6 0h4v4h-4v-4zm6 0h4v4h-4v-4z";
  var XI = "M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z";
  function pal(o) {
    var acc = o.accent || "#6b4fe0", dark = !!o.dark;
    /* goInk: the action button keeps the app's own colour, with this on top of it. */
    var go = o.goInk ? ";--go:" + acc + ";--gon:" + o.goInk : "";
    return dark
      ? "--bg:" + (o.surface || "#161c28") + ";--ink:#edf1f7;--dim:#a3aec0;--line:rgba(255,255,255,.07);--cur:color-mix(in srgb," + acc + " 24%,transparent);--acc:color-mix(in srgb," + acc + " 62%,#fff);--on:#10131a" + go
      : "--bg:" + (o.surface || "#fff") + ";--ink:#1d2430;--dim:#5b6577;--line:rgba(20,30,50,.08);--cur:color-mix(in srgb," + acc + " 13%,transparent);--acc:color-mix(in srgb," + acc + " 72%,#000);--on:#fff" + go;
  }
  function bar(o) {
    o = o || {};
    var doc = W.document, host = doc.createElement("purdy-house-bar"), root = host.attachShadow({ mode: "open" });
    var opened = false, sig = "", mode = "", hadFocus = null;
    if (o.solo) host.classList.add("solo");
    if (o.z) host.style.zIndex = o.z;
    (o.root || doc.body).appendChild(host);
    function isDark() { var H = liveHass(o.hass); return o.dark != null ? !!o.dark : !!(H && H.themes && H.themes.darkMode); }
    function btn(k, label, ic, cls, badge, cur, long) {
      return '<button class="b ' + (cls || "") + '" type="button" data-k="' + esc(k) + '"' + (cur ? ' aria-current="page"' : "") + ">" + icon(ic) + "<span>" + (long ? "<b>" + esc(label) + "</b><em>" + esc(long) + "</em>" : esc(label)) + "</span>" + (badge ? "<i>" + esc(badge) + "</i>" : "") + "</button>";
    }
    function draw() {
      var nav = read(), tabs = (o.tabs || []).filter(Boolean), w = mode !== "phone";
      var own = tabs.map(function (t) { return btn("t:" + t.key, t.label, t.icon, t.go ? "go" : "", t.badge, t.key === o.current && !t.go, t.long); }).join("");
      var html = "<style>" + CSS + ":host{" + pal({ accent: o.accent, dark: isDark(), surface: o.surface, goInk: o.goInk }) + "}</style>";
      if (w) {
        html += '<nav class="rail" aria-label="House">' + btn("home", "Home", HOMEI) + (own ? "<hr>" + own : "") + (nav ? "<hr>" + nav.apps.filter(function (a) { return !isHere(a.path); }).map(function (a) { return btn("a:" + a.path, a.name, a.icon || "mdi:application-outline"); }).join("") : "") + "<hr>" + btn("ha", "HA", "mdi:home-assistant") + "</nav>";
      } else {
        html += '<div class="scrim"></div>' + (nav ? '<div class="tray" role="dialog" aria-label="Apps"' + (opened ? "" : " inert") + '><div class="hn-g">' + (opened ? cards(nav, liveHass(o.hass)) : "") + "</div></div>" : "")
          + '<nav class="bar' + (tabs.length === 1 && tabs[0].go ? " big" : "") + '" aria-label="House">' + btn("home", "Home", HOMEI) + own + '<button class="b" type="button" data-k="apps" aria-haspopup="dialog" aria-expanded="' + opened + '">' + icon(opened ? XI : APPSI) + "<span>Apps</span></button></nav>";
      }
      if (html === sig) return;
      sig = html;
      root.innerHTML = html;
    }
    function measure() {
      var ww = W.innerWidth, m = o.solo || (ww < WIDE && !o.wide) ? "phone" : ww < DESK ? "wide" : "wide desk";
      if (m !== mode) { if (mode) host.classList.remove.apply(host.classList, mode.split(" ")); host.classList.add.apply(host.classList, m.split(" ")); mode = m; if (m !== "phone") opened = false; host.classList.toggle("open", opened); draw(); }
      /* HA's own sidebar, when it is docked, pushes a panel right; the rail
         starts where the panel does. */
      var off = 0;
      if (m !== "phone") { var p = (o.root && o.root.host) || (o.root && o.root.parentElement) || host.parentElement; off = p && p.getBoundingClientRect ? Math.max(0, Math.round(p.getBoundingClientRect().left)) : 0; if (off > 400) off = 0; }
      host.style.left = m === "phone" ? "" : off + "px";
      if (o.solo) return;
      var st = doc.documentElement.style;
      st.setProperty("--house-l", m === "phone" ? "0px" : m === "wide" ? "88px" : "120px");
      st.setProperty("--house-b", m === "phone" ? "calc(84px + var(--sa-bottom,env(safe-area-inset-bottom,0px)))" : "0px");
    }
    function setOpen(v) {
      if (v === opened) return;
      opened = v; host.style.zIndex = v ? 90 : o.z || ""; draw(); host.getBoundingClientRect(); host.classList.toggle("open", v);
      if (v) { hadFocus = doc.activeElement; W.addEventListener("keydown", onKey, true); }
      else { W.removeEventListener("keydown", onKey, true); if (o.solo) setTimeout(remove, 220); else { var b = root.querySelector('[data-k="apps"]'); if (b && hadFocus) b.focus({ preventScroll: true }); } }
    }
    function onKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); } }
    function ha() { setOpen(false); if (o.onHA) o.onHA(); }
    root.addEventListener("click", function (e) {
      var el = e.target.closest ? e.target.closest("[data-k],a,[data-ha],.scrim") : null;
      if (!el) return;
      if (el.classList.contains("scrim")) return setOpen(false);
      if (el.hasAttribute("data-ha")) return ha();
      if (el.tagName === "A") {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
        e.preventDefault(); setOpen(false);
        if (!el.hasAttribute("aria-current")) go(el.getAttribute("href"));
        return;
      }
      var k = el.getAttribute("data-k");
      if (k === "home") return go(homePath());
      if (k === "ha") return ha();
      if (k === "apps") { if (!read()) return ha(); return setOpen(!opened); }
      setOpen(false);
      if (k.slice(0, 2) === "a:") return go(k.slice(2));
      if (o.onTab) o.onTab(k.slice(2));
    });
    W.addEventListener("resize", measure);
    var ro = W.ResizeObserver && host.parentElement ? new W.ResizeObserver(measure) : null;
    if (ro) ro.observe(host.parentElement);
    measure();
    function remove() {
      W.removeEventListener("resize", measure); W.removeEventListener("keydown", onKey, true); if (ro) ro.disconnect();
      if (host.parentNode) host.parentNode.removeChild(host);
    }
    return {
      el: host,
      update: function (n) { for (var k in n) o[k] = n[k]; draw(); measure(); if (!host.isConnected && o.root) o.root.appendChild(host); },
      open: function () { setOpen(true); }, close: function () { setOpen(false); }, remove: remove
    };
  }
  /* The app drawer with no bar under it. */
  function tray(o) {
    if (!read()) return false;
    var b = bar(Object.assign({}, o || {}, { solo: true, root: null }));
    b.open();
    return true;
  }
  W.PurdyHouse = { v: 3, bar: bar, tray: tray, tile: tile, cards: cards, css: TILES, home: homePath, go: go, available: function () { return !!read(); } };
  /* The name the apps knew before v3. */
  W.PurdyHouseDrawer = { v: 3, home: homePath, open: tray, close: function () {}, available: W.PurdyHouse.available };
})();
/* house-nav v3 END */
