import { groupedErrors, compareWalk } from './compare.js';
import { floorsOf } from '../../src/heatmap.js';
import sample from '../walk.json' with {type:'json'};
import { MIN_BAND, calibrationFingerprint } from '../../src/calibration.js';
import { MAX_BYTES, parseWalk, previewWalk, floorScope, fitWalk } from './walk.js';

// Called by Explorer's syncCalibration hook after design and RF edits.
let checkSurvey;
export function refreshSurvey() { checkSurvey?.(); }

// Keep this panel outside #calview. Explorer redraws the CSV and fit verdict there on every tab change.
export function mountSurvey({ root, getModel, getRF, onFit }) {
  const panel = document.createElement('section');
  panel.id = 'walk';
  panel.innerHTML = `
    <style>
      #walk{border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:14px}
      #walk .act{width:auto;min-height:44px;margin:0}
      #walk label{display:block;font-size:12px;margin-top:6px;color:var(--ink)}
      #walk select,#walk input[type=number]{display:block;box-sizing:border-box;width:100%;min-height:44px;min-width:0;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:5px;background:var(--sub);color:var(--ink);padding:8px 5px}
      #walk .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 8px}
      #walk canvas{width:100%;display:block;cursor:crosshair;border-radius:6px;margin-top:8px;touch-action:manipulation}
      #walk .results{max-height:168px;overflow:auto}
      #walk [hidden]{display:none}
    </style>
    <h3>Site survey</h3>
    <div class="dl">
      <button class="act primary" type="button" data-open>Import field walk</button>
      <button class="act" type="button" data-sample>Try sample walk</button>
      <input type="file" accept="application/json,.json" aria-label="Field walk JSON" hidden>
      <button class="act" type="button" data-clear hidden>Clear walk</button>
    </div>
    <p class="note" data-summary>Open a survey JSON from the field app. Match two landmarks and the radios to your design. Readings stay in this session. Use the 20 × 12 m Clinic sample to try the simulated walk.</p>
    <div data-fields hidden>
      <label>Survey floor<select data-floor></select></label>
      <p class="note" data-refs></p>
      <canvas aria-label="Floor map with survey landmarks and accepted readings. You can enter coordinates below." width="720" height="380"></canvas>
      <div class="grid">${['A x','A y','B x','B y'].map(name => '<label>' + name + ' (m)<input aria-label="' + name + ' (m)" type="number" step="any" inputmode="decimal"></label>').join('')}</div>
      <div data-radios></div>
      <div class="dl"><button type="button" class="act primary" data-preview>Preview readings</button></div>
      <div data-results aria-live="polite"></div>
    </div>
    <p class="bw" data-error role="alert" hidden></p>`;
  root.before(panel);
  const $ = selector => panel.querySelector(selector);
  const summary = $('[data-summary]'), initial = summary.textContent, fields = $('[data-fields]');
  const file = $('input[type=file]'), floorSelect = $('[data-floor]'), radios = $('[data-radios]');
  const nums = [...panel.querySelectorAll('input[type=number]')], error = $('[data-error]');
  const canvas = $('canvas'), results = $('[data-results]'), clear = $('[data-clear]');
  let walk, floors, scope, toMeters, sourceFingerprint, next = 0, pending = false, serial = 0;
  const marks = () => [0,2].map(i => ({ x: nums[i].valueAsNumber, y: nums[i+1].valueAsNumber }));
  const fail = e => { error.hidden = false; error.textContent = e.message; };
  let activeChart;
  function invalidate() {
    activeChart?.close(); activeChart=null;
    results.replaceChildren();
    error.hidden = true;
    if (pending) { pending = false; onFit({}); }
  }
  function reset() {
    ++serial;
    invalidate();
    walk = floors = scope = toMeters = sourceFingerprint = null;
    file.value = '';
    fields.hidden = clear.hidden = true;
    summary.textContent = initial;
    floorSelect.replaceChildren();
    radios.replaceChildren();
    $('[data-refs]').textContent = '';
    nums.forEach(n => n.value = '');
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
  }
  // A CSV upload supersedes a pending JSON fit, and vice versa.
  root.addEventListener('change', e => { if (e.target.matches('[data-cal-file]') && e.target.files.length) reset(); }, true);
  clear.onclick = reset;
  $('[data-open]').onclick = () => file.click();
  checkSurvey = () => {
    if (!sourceFingerprint || sourceFingerprint === calibrationFingerprint(getModel(), getRF())) return;
    // A change can invalidate even the selected floor or available AP list.
    reset();
    fail(Error('The design or RF settings changed. Load the walk again and check your landmarks.'));
  };

  function load(text, sampleMode = false) {
    walk = parseWalk(text);
    floors = floorsOf(getModel());
    if (!floors.length) throw Error('Add a building and rooms to this design first.');
    sourceFingerprint = calibrationFingerprint(getModel(), getRF());
    onFit({});
    summary.textContent = (walk.simulated ? 'Simulation · preview only · ' : 'Field walk · ') +
      walk.readings.length + ' readings · ' + walk.radios.length + (walk.radios.length === 1 ? ' tagged radio' : ' tagged radios');
    floors.forEach((f, i) => floorSelect.add(new Option(f.label, i)));
    fields.hidden = clear.hidden = false;
    chooseFloor();
    if (sampleMode) {
      summary.textContent += '. Clinic sample · 20 × 12 m. Choose the first indoor AP, then preview.';
      [2,2,18,2].forEach((value,i) => nums[i].value = value);
      draw();
    }
  }
  $('[data-sample]').onclick = () => {
    reset();
    try { load(JSON.stringify({...sample,simulated:true}), true); }
    catch (e) { reset(); fail(e); }
  };
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    reset();
    onFit({});
    const id = serial;
    try {
      if (f.size > MAX_BYTES) throw Error('Choose a field JSON file up to 8 MB.');
      const text = await f.text();
      if (id === serial) load(text);
    } catch (e) { if (id === serial) { reset(); fail(e); } }
  };

  function chooseFloor() {
    invalidate();
    nums.forEach(n => n.value = '');
    next = 0;
    radios.replaceChildren();
    scope = floorScope(getModel(), floors[floorSelect.value]);
    for (const tag of walk.radios) {
      const label = document.createElement('label'), select = document.createElement('select');
      const bands = new Set(walk.readings.filter(r => r.radio === tag).map(r => r.band));
      label.textContent = 'Radio ' + tag + ' · ' + [...bands].join(' / ') + ' GHz';
      select.dataset.radio = tag;
      select.add(new Option('Skip this radio', ''));
      for (const ap of scope.aps) select.add(new Option(ap.id + ' · floor ' + ap.floor, ap.id));
      select.onchange = changed;
      label.append(select);
      radios.append(label);
    }
    if (!scope.aps.length) radios.textContent = 'Place an indoor access point in this building before matching radios.';
    else if (!walk.radios.length) radios.textContent = 'No radio tags. Gather tagged readings to match an access point.';
    draw();
  }
  floorSelect.onchange = () => { try { chooseFloor(); } catch (e) { reset(); fail(e); } };
  function changed() { invalidate(); draw(); }
  nums.forEach(n => n.oninput = changed);
  canvas.onclick = e => {
    const rect = canvas.getBoundingClientRect();
    const p = toMeters((e.clientX - rect.left) * canvas.width / rect.width, (e.clientY - rect.top) * canvas.height / rect.height);
    if (p.x < scope.x0 || p.x > scope.x1 || p.y < scope.y0 || p.y > scope.y1) return;
    nums[next].value = p.x.toFixed(3);
    nums[next+1].value = p.y.toFixed(3);
    next = next ? 0 : 2;
    changed();
  };

  function draw(points = []) {
    const { x0, y0, x1, y1, rooms, aps } = scope;
    const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    const s = Math.min((w-52)/(x1-x0), (h-52)/(y1-y0));
    const X = x => w/2 + (x-(x0+x1)/2)*s, Y = y => h/2 + (y-(y0+y1)/2)*s;
    toMeters = (x,y) => ({ x: (x-X(0))/s, y: (y-Y(0))/s });
    ctx.fillStyle = '#e6eceb';
    ctx.fillRect(0,0,w,h);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#617381'; ctx.lineWidth = 2;
    for (const room of rooms) {
      const [x,,y,a,,b] = room.box;
      ctx.beginPath();
      if (room.polygon) room.polygon.forEach(([u,v]) => ctx.lineTo(X(u),Y(v)));
      else ctx.rect(X(x),Y(y),s*a,s*b);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#124756';
    for (const ap of aps) if (ap.floor === floors[floorSelect.value].floor) ctx.fillRect(X(ap.pos[0])-8,Y(ap.pos[2])-8,16,16);
    for (const p of points) {
      ctx.fillStyle = Math.abs(p.error) > 5 ? '#b14b1c' : '#10756d';
      ctx.beginPath();
      if (Math.abs(p.error) > 5) ctx.rect(X(p.x)-6,Y(p.y)-6,12,12);
      else ctx.arc(X(p.x),Y(p.y),7,0,2*Math.PI);
      ctx.fill();
    }
    marks().forEach(({x,y}, i) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      ctx.fillStyle = '#17334d'; ctx.beginPath(); ctx.arc(X(x),Y(y),20,0,2*Math.PI); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 25px sans-serif';
      ctx.fillText(i ? 'B' : 'A',X(x),Y(y)+9);
    });
    $('[data-refs]').textContent = 'Tap ' + (next ? 'B' : 'A') + ' on the plan or enter metres below. Source pixels ' +
      walk.refs.map(({x,y},i) => (i ? 'B' : 'A') + ' (' + Math.round(x) + ', ' + Math.round(y) + ')').join(' · ') + '.';
  }

  $('[data-preview]').onclick = () => {
    invalidate();
    try {
      const mapping = new Map([...radios.querySelectorAll('select')].map(el => [el.dataset.radio, el.value]));
      const floor = floors[floorSelect.value];
      const data = previewWalk(walk, { model:getModel(), rf:getRF(), floor, marks:marks(), mapping });
      // When several radios share a survey position, the last one should not hide larger errors.
      const worst = groupedErrors(data.points);
      draw(worst);
      const note = (text, cls = 'note') => {
        const p = document.createElement('p');
        p.className = cls; p.textContent = text; results.append(p);
      };
      const {stats, rejected, points} = data;
      note(stats.n + ' matched · ' + rejected.length + ' excluded', 'bsum');
      const reasons = new Map();
      for (const {why} of rejected) reasons.set(why,(reasons.get(why) || 0) + 1);
      for (const [why,n] of reasons) note(n + ' × ' + why, 'bw');
      if (!stats.n) return;
      note('Baseline RMSE ' + stats.rmse.toFixed(1) + ' dB · bias ' + stats.bias.toFixed(1) + ' dB', 'bsum');
      note('Map shows the largest absolute error at each of '+worst.length+' locations. The table includes all matched readings.');
      note('Uncalibrated model. Error = baseline prediction − reading. Dots are within 5 dB. Rust squares are outside. Dark squares mark APs.');
      const box = document.createElement('div');
      box.className = 'results'; box.tabIndex = 0;
      box.innerHTML = '<table class="bomt"><thead><tr><th>Tap</th><th>AP</th><th>GHz</th><th>Read dBm</th><th>Model dBm</th><th>Δ dB</th></tr></thead><tbody></tbody></table>';
      const rows = box.querySelector('tbody');
      for (const p of points) {
        const tr = rows.insertRow();
        tr.title = p.ap + ' · ' + p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ' m';
        for (const value of [p.row,p.ap,p.band,p.rssi,p.predicted.toFixed(1),p.error.toFixed(1)]) tr.insertCell().textContent = value;
      }
      results.append(box);
      const compare = document.createElement('button');
      compare.type='button'; compare.className='act'; compare.textContent='Explore signal errors';
      compare.dataset.compare='';
      compare.onclick=()=>{activeChart=compareWalk(data,scope,floor);};
      results.append(compare);
      if (data.simulated) return note('Simulation only. A field walk is required to fit the model.');
      if (!data.enough) return note('A fit requires at least ' + MIN_BAND + ' matched readings on one band.');
      const fit = document.createElement('button');
      fit.dataset.fit=''; fit.type = 'button'; fit.className = 'act primary'; fit.textContent = 'Review fit';
      fit.onclick = () => {
        try {
          onFit(fitWalk(data, getModel(), getRF()));
          pending = true;
          (root.querySelector('h3') || root).scrollIntoView({ block:'start' });
        } catch (e) { invalidate(); fail(e); }
      };
      results.append(fit);
      note('Review the held-out error below before applying. This step leaves the design unchanged.');
    } catch (e) { fail(e); }
  };
}
