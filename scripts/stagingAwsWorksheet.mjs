// Render a single offline HTML file. No third-party scripts, saved inputs or provider clients.
import {createHash} from 'node:crypto';
import {reviewAws} from './stagingAwsReview.mjs';

function showReview(review) {
  const byId = id => document.getElementById(id);
  const money = paise => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 2
  }).format(paise / 100);
  const model = review();
  const values = new Map();
  const marks = new Map();
  const drafts = new Map();
  let region = model.region;
  const add = (parent, tag, text, css) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (css) node.className = css;
    parent.append(node);
    return node;
  };
  for (const [key, name, detail] of model.lines) {
    const label = add(byId('amounts'), 'label', '', 'field');
    const words = add(label, 'span', name);
    add(words, 'small', detail);
    const field = add(label, 'input');
    field.type = 'text';
    field.inputMode = 'decimal';
    field.autocomplete = 'off';
    field.placeholder = 'Unknown';
    field.spellcheck = false;
    field.id = key;
    field.setAttribute('aria-describedby', 'format');
    field.addEventListener('input', refresh);
    values.set(key, field);
  }
  for (const [id, name, detail] of model.questions) {
    const label = add(byId('checks'), 'label', '', 'check');
    const mark = add(label, 'input');
    mark.type = 'checkbox';
    mark.id = id;
    mark.autocomplete = 'off';
    mark.addEventListener('change', refresh);
    const words = add(label, 'span', id + '  ' + name);
    add(words, 'small', detail);
    marks.set(id, mark);
  }
  function refresh() {
    const amounts = Object.fromEntries([...values].map(([key, field]) => [key, field.value]));
    const notes = [...marks].filter(([, mark]) => mark.checked).map(([id]) => id);
    drafts.set(region, {amounts, notes});
    const result = review({region, amounts, notes});
    byId('advice').textContent = result.regionAdvice;
    byId('next').textContent = result.next;
    byId('progress').textContent = notes.length + ' of 6 notes drafted';
    byId('quote').textContent = (region === 'ap-south-1' ? 'Mumbai' : 'Sydney') + ' estimate';
    for (const [key, field] of values) field.setAttribute('aria-invalid', String(result.invalid.includes(key)));
    byId('count').textContent = result.invalid.length ? 'Check ' + result.invalid.length + ' amount(s)' :
      result.missing.length ? result.missing.length + ' missing' : 'All amounts filled';
    for (const row of result.scenarios) {
      const card = byId('cost' + row.hours);
      card.querySelector('strong').textContent = row.total === null ?
        (row.known ? '≥ ' + money(row.known) : 'Unknown') : money(row.total);
      const detail = card.querySelector('small');
      detail.textContent = row.difference === null ?
        (row.status === 'OVER' ? 'Already above ceiling' : row.status === 'INVALID' ? 'Invalid entry' : 'Incomplete quote') :
        row.difference === 0 ? 'At the ceiling' : money(Math.abs(row.difference)) + (row.difference < 0 ? ' over' : ' left');
      card.classList.toggle('over', row.status === 'OVER');
    }
    byId('warning').hidden = result.scenarios[2].status !== 'OVER';
  }
  function selectRegion(code) {
    region = code;
    const saved = drafts.get(region);
    for (const [key, field] of values) field.value = saved?.amounts[key] ?? '';
    for (const [key, mark] of marks) mark.checked = saved?.notes.includes(key) ?? false;
    for (const button of document.querySelectorAll('[data-region]')) {
      button.setAttribute('aria-pressed', String(button.dataset.region === region));
    }
    refresh();
  }
  for (const button of document.querySelectorAll('[data-region]')) {
    button.addEventListener('click', () => selectRegion(button.dataset.region));
  }
  byId('clear').addEventListener('click', () => {
    drafts.clear();
    selectRegion(model.region);
  });
  // Exercise the actual page controls once with disposable values. Clear both drafts before use.
  const ensure = ok => { if (!ok) throw new Error('Worksheet self-check failed'); };
  try {
    selectRegion(model.region);
    ensure(byId('cost24').querySelector('strong').textContent === 'Unknown');
    for (const field of values.values()) field.value = '0';
    values.get('hourly').value = '3.50';
    values.get('disk').value = '320';
    values.get('disk').dispatchEvent(new Event('input'));
    ensure(byId('cost24').querySelector('strong').textContent === money(40400) && !byId('warning').hidden);
    marks.get('A1').click();
    document.querySelector('[data-region="ap-southeast-2"]').click();
    ensure(region === 'ap-southeast-2' && !marks.get('A1').checked && !values.get('hourly').value);
    document.querySelector('[data-region="ap-south-1"]').click();
    ensure(marks.get('A1').checked && values.get('disk').value === '320');
    byId('clear').click();
    ensure(drafts.size === 1 && !marks.get('A1').checked && byId('warning').hidden);
    ensure([...values.values()].every(field => !field.value));
    byId('selfcheck').textContent = 'Local controls checked';
  } catch {
    drafts.clear();
    byId('selfcheck').textContent = 'Controls unavailable. Keep release on hold.';
    byId('work').hidden = true;
  }
}

export function worksheet() {
  const script = ("'use strict';\n(" + showReview.toString() + ')(' + reviewAws.toString() + ');').replaceAll('\r\n', '\n');
  const digest = createHash('sha256').update(script).digest('base64');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'">
<title>WattHood · Private HTTPS planning</title>
<style>
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 "Segoe UI",Arial,sans-serif;background:#f2f5f3;color:#112f30}
header{background:#102f30;color:#f7fffb}
.wrap{max-width:1120px;margin:auto;padding:0 28px}
.bar,.row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.bar{padding-block:16px;font-size:13px;color:#cee6e0}
.brand{font-size:20px;letter-spacing:-.8px;color:white}
.brand i{display:inline-block;background:#b6f584;color:#13312d;line-height:28px;width:28px;text-align:center;border-radius:9px;margin-right:8px}
.hold{color:#ffe8b7;background:#473f2e;padding:5px 11px;border:1px solid #736141;border-radius:8px;font-weight:600}
.hero{padding-block:24px 30px}
h1,h2,p{margin:0}h1{font-size:clamp(28px,4vw,40px);letter-spacing:-1.35px;line-height:1.2}
.hero p{max-width:700px;margin-top:9px;color:#cae0da}
h2{font-size:20px;letter-spacing:-.6px}small{display:block;font-size:13px;font-weight:400;color:#4e6664}
section{background:white;border:1px solid #d7e2dd;border-radius:16px;padding:22px;min-width:0}
main.wrap{padding-block:20px}
.compare{display:grid;grid-template-columns:1fr auto;gap:10px 20px;align-items:center}
.switch{background:#eef3f0;padding:4px;border-radius:10px;display:flex;gap:4px}
button,input{font:inherit;color:inherit}
button{cursor:pointer;padding:8px 14px;background:transparent;border-radius:7px;border:0;font-size:14px;font-weight:600}
button[aria-pressed=true]{color:white;background:#13594d}
button[aria-pressed=false]:hover,#clear:hover{background:#dcebe5}
:focus-visible{outline:3px solid #2479df;outline-offset:2px}
#advice{grid-column:1/-1;color:#405956}
.grid{display:grid;grid-template-columns:1.2fr 1fr;gap:18px;margin-top:18px}
.eyebrow{color:#226454;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px}
#format{margin:8px 0 12px}
.field,.check{display:flex;gap:12px;align-items:center;padding:11px 0;border-top:1px solid #e6edeb;font-size:14px;font-weight:600}
.field{justify-content:space-between}
input[type=text]{width:123px;min-width:0;flex:none;text-align:right;border:1px solid #b7c9c4;border-radius:8px;padding:9px;background:#fcfefd;font-variant-numeric:tabular-nums}
input[aria-invalid=true]{outline:2px solid #b34520;background:#fff4eb}
input::placeholder{color:#687c77;font-weight:400}
#count,#progress{color:#345953;font-size:13px;background:#edf4ef;padding:4px 9px;border-radius:8px}
aside{min-width:0}
.totals{background:#123938;color:#fff;border:none}
.totals small{color:#c9e1dc}.totals h2{margin-bottom:3px}
.cost{display:grid;grid-template-columns:1fr auto;align-items:center;gap:1px 8px;margin-top:13px;padding-top:12px;border-top:1px solid #41615e;font-size:14px}
.cost strong{font-size:20px;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.cost small{text-align:right;grid-column:1/-1}
#cost24 strong{color:#bbf899}.over strong,.over small,#cost24.over strong,#warning{color:#ffcb94}
#warning{font-size:13px;margin-top:14px}
.totals>p{font-size:13px;color:#c9e1dc;margin-top:16px}
.action{margin-top:16px;background:#e0f3e6;border-color:#c7e2d0}
#next{font-size:16px;line-height:1.45;font-weight:600;margin:8px 0}
.notes{margin-top:18px}
.notes>.row+small{margin:6px 0 16px}
#checks{display:grid;grid-template-columns:1fr 1fr;column-gap:25px}
.check{align-items:flex-start;cursor:pointer;gap:10px}
.check input{flex:none;width:18px;height:18px;accent-color:#136451;margin:2px 0}
footer{padding:18px 0}.notice{margin-bottom:16px}
@media(max-width:800px){
.wrap{padding-inline:16px}.grid,.compare,#checks{grid-template-columns:1fr}
.switch button{flex:1}.field{font-size:14px}input[type=text]{width:106px;font-size:16px}
section{padding:16px}.hero{padding:12px 0 22px}.bar{gap:8px}.cost{grid-template-columns:auto auto;overflow-wrap:anywhere}
.cost strong{font-size:17px;text-align:right}.bar .tag{display:none}.hold{font-size:12px}
}
@media(max-width:390px){.field{gap:6px}.cost{display:block}.cost strong{display:block;text-align:left}.cost small{text-align:left}}
</style>
</head>
<body>
<header><div class="wrap">
<div class="bar"><b class="brand"><i>W</i>WattHood</b><span class="tag">Stage 20 &nbsp; / &nbsp; Step 337 &nbsp; / &nbsp; Offline review</span><span class="hold">Release on hold · ₹0 authorized</span></div>
<div class="hero"><h1>Private HTTPS planning</h1><p>Owner only · Customer and admin sites · Backend off · Atlas disconnected<br>Static health should return HTTP 502. No cloud access or deployment.</p></div>
</div></header>
<main class="wrap">
<div class="row notice"><small id="selfcheck" role="status">Waiting for local checks. Use the worksheet only after they pass.</small><small>Stage 20 · Step 337</small></div>
<div id="work">
<noscript>Enable local JavaScript to calculate estimates. Release remains on hold.</noscript>
<section class="compare">
<div><div class="eyebrow">Planning region</div><h2>Mumbai preferred · AWS change on hold</h2></div>
<div class="switch" role="group" aria-label="Compare regions"><button data-region="ap-south-1">Mumbai</button><button data-region="ap-southeast-2">Sydney</button></div>
<p id="advice"></p>
</section>
<div class="grid">
<section>
<div class="row"><h2 id="quote">Monthly estimate</h2><span id="count"></span></div>
<small id="format">Use gross INR before credits. All rows except the first are monthly, with up to 2 decimal places. Blank means unknown. Enter 0 only when confirmed. Each region has its own figures.</small>
<div id="amounts"></div>
</section>
<aside>
<section class="totals" aria-live="polite">
<h2>₹2,500 monthly ceiling</h2>
<small>Combined AWS and Atlas costs</small>
<div class="cost" id="cost4"><span>4 h · First test only</span><strong></strong><small></small></div>
<div class="cost" id="cost24"><span>24 h · Planned month</span><strong></strong><small></small></div>
<div class="cost" id="cost744"><span>744 h · Left on for 31 days</span><strong></strong><small></small></div>
<p id="warning" hidden>Continuous use exceeds the ceiling. Review shutdown and residual charges before any decision.</p>
<p>Each row includes the same monthly charges. The 4 hours are part of the 24. Compare the rows separately. Variable costs use a flat hourly estimate.</p>
</section>
<section class="action">
<div class="eyebrow">Next review</div>
<p id="next" aria-live="polite"></p>
<small>Domain acquisition, private DNS and certificate trust are pending. Keep the current plan unchanged.</small>
</section>
</aside>
</div>
<section class="notes">
<div class="row"><h2>Private preview checklist</h2><span id="progress"></span></div>
<small>Tick a box when your private notes cover that topic. These marks never verify evidence, grant access or authorize spending.</small>
<div id="checks"></div>
</section>
<footer class="row"><small>Use estimates only. No identifiers or secrets. Closing or reloading clears the worksheet.</small><button id="clear">Clear both regions</button></footer>
</div></main>
<script>${script}</script>
</body></html>
`.replaceAll('\r\n', '\n');
}
