// Broadcast HUD: timing tower, track map, selected-car panel, event feed, banners and results.
import { team } from '../teams.js';
import { fitter, prepCanvas, drawTrack } from '../trackMap.js';

const $ = (id) => document.getElementById(id);
const short = (name) => (name ? name[0] : '?');

export const fmtClock = (t) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};
export const fmtLap = (t) => {
  if (!t) return '—';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
};
const fmtGap = (g) => (g === null || g === undefined ? '—' : `+${g.toFixed(g < 10 ? 3 : 1)}`);
const lifeColour = (life) => (life > 60 ? '#00cea8' : life > 35 ? '#ffd23f' : '#ff5d73');
const pct = (x) => `${Math.round(x * 100)}%`;

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
function setClass(el, cls) {
  if (el.className !== cls) el.className = cls;
}

export function createHud({ race, timing, geo, pit, select, getSelected }) {
  const vehicles = race.vehicles;
  const rowsEl = $('tower-rows');
  const rows = new Map();
  const spacer = document.createElement('div');
  spacer.className = 'spacer';
  rowsEl.appendChild(spacer);

  // ---------- Timing tower ----------
  for (const v of vehicles) {
    const t = team(v.team);
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `
      <span class="pos num"></span><span class="chg"></span>
      <span class="car"><i class="bar" style="background:${t.hex}"></i><span class="no num">${v.startPos}</span><span class="code">${t.code}</span><span class="st"></span><span class="tname">${t.name}</span></span>
      <span class="gap num"></span><span class="int num"></span>
      <span class="tyrec"><span class="tyre"></span><span class="age"></span></span>
      <span class="wear"><i></i></span><span class="pit num"></span>`;
    row.addEventListener('click', () => select(v, true));
    rowsEl.appendChild(row);
    rows.set(v, {
      row,
      pos: row.querySelector('.pos'),
      chg: row.querySelector('.chg'),
      gap: row.querySelector('.gap'),
      int: row.querySelector('.int'),
      tyre: row.querySelector('.tyre'),
      age: row.querySelector('.age'),
      wear: row.querySelector('.wear i'),
      pit: row.querySelector('.pit'),
      st: row.querySelector('.st'),
      lastPos: v.startPos,
      flashUntil: 0,
    });
  }

  let fastest = { time: 0, car: null };
  let lastOvertakeToast = 0;

  function updateTower() {
    const order = timing.order;
    const sel = getSelected();
    const rowH = rows.get(vehicles[0]).row.offsetHeight || 28;
    spacer.style.height = `${rowH * order.length}px`;
    order.forEach((v, i) => {
      const r = rows.get(v);
      const st = timing.state.get(v);
      r.row.style.transform = `translateY(${i * rowH}px)`;
      setClass(r.row, `row${i === 0 ? ' p1' : ''}${v === sel ? ' sel' : ''}${fastest.car === v ? ' fl' : ''}`);
      setText(r.pos, String(i + 1));
      const change = race.started ? v.startPos - (i + 1) : 0;
      setText(r.chg, change > 0 ? `▲${change}` : change < 0 ? `▼${-change}` : '–');
      setClass(r.chg, `chg${change > 0 ? ' up' : change < 0 ? ' dn' : ''}`);

      if (i === 0) {
        setText(r.gap, race.started ? 'Leader' : 'Pole');
        setText(r.int, '—');
      } else if (!race.started) {
        setText(r.gap, '—');
        setText(r.int, '—');
      } else {
        setText(r.gap, st.lapsDown > 0 ? `+${st.lapsDown} Lap${st.lapsDown > 1 ? 's' : ''}` : fmtGap(st.gap));
        setText(r.int, st.lapsDownAhead > 0 ? `+${st.lapsDownAhead}L` : fmtGap(st.interval));
      }
      if (v.inPit || v.pitstop) {
        const tag = v.pitPhase === 'stopped' ? (v.stopLeft === null ? 'QUEUE' : `${Math.max(0, v.stopTotal - v.stopLeft).toFixed(1)}s`) : v.inPit ? 'PIT' : 'BOX';
        if (!r.int.firstElementChild || r.int.firstElementChild.textContent !== tag) r.int.innerHTML = `<span class="tag-pit">${tag}</span>`;
        if (v.inPit && !r.gap.firstElementChild) r.gap.innerHTML = '<span class="tag-out">IN LANE</span>';
      }
      setClass(r.int, `int num${i > 0 && st.interval !== null && st.interval < 1 && st.lapsDownAhead === 0 ? ' close' : ''}`);

      setClass(r.tyre, `tyre ${v.tyre.name}`);
      setText(r.tyre, short(v.tyre.name));
      setText(r.age, String(v.tyreLaps));
      r.wear.style.width = `${v.tyre.life}%`;
      r.wear.style.background = lifeColour(v.tyre.life);
      setText(r.pit, String(v.pitStops));

      // Live racecraft status next to the car code
      let badge = '';
      let stc = 'st';
      if (v.pitPhase === 'stopped') { badge = v.stopLeft === null ? 'WAIT' : 'STOP'; stc = 'st stop'; }
      else if (v.attack) { badge = 'ATK'; stc = 'st atk'; }
      else if (v.slip > 0.3) { badge = 'TOW'; stc = 'st tow'; }
      setText(r.st, badge);
      setClass(r.st, stc);

      // Flash the row green when a car gains a place on track
      const now = performance.now();
      if (race.started && i + 1 < r.lastPos && !v.inPit && !v.pitstop) r.flashUntil = now + 1400;
      r.lastPos = i + 1;
      if (r.flashUntil > now) r.row.classList.add('gain');
    });
  }

  // ---------- Track map ----------
  const mapCanvas = $('map');
  const mapPoints = geo.pts.concat(pit.map((p) => ({ x: p.x, z: p.z })));
  let mapCache = null;
  function buildMapCache() {
    const { w, h } = prepCanvas(mapCanvas);
    if (!w || !h) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const off = document.createElement('canvas');
    off.width = Math.round(w * dpr);
    off.height = Math.round(h * dpr);
    const octx = off.getContext('2d');
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const map = fitter(mapPoints, w, h, w < 200 ? 10 : 18);
    drawTrack(octx, geo, map, { width: w < 200 ? 6 : 9, pit });
    return { off, map, w, h };
  }
  function drawMap() {
    if (!mapCache || mapCache.w !== mapCanvas.clientWidth || mapCache.h !== mapCanvas.clientHeight) mapCache = buildMapCache();
    if (!mapCache) return;
    const { ctx, w, h } = prepCanvas(mapCanvas);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(mapCache.off, 0, 0, w, h);
    const small = w < 200;
    const sel = getSelected();
    const order = timing.order;
    for (let i = order.length - 1; i >= 0; i--) {
      const v = order[i];
      if (v === sel) continue;
      const [x, y] = mapCache.map(v.position.x, v.position.z);
      ctx.beginPath();
      ctx.arc(x, y, small ? 3.2 : 4.4, 0, Math.PI * 2);
      ctx.fillStyle = team(v.team).hex;
      ctx.fill();
      ctx.lineWidth = v.inPit ? 2 : 1.2;
      ctx.strokeStyle = v.inPit ? '#ffd23f' : '#050816';
      ctx.stroke();
    }
    if (sel) {
      const [x, y] = mapCache.map(sel.position.x, sel.position.z);
      ctx.beginPath();
      ctx.arc(x, y, small ? 8 : 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(191,97,255,0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, small ? 4.5 : 6, 0, Math.PI * 2);
      ctx.fillStyle = team(sel.team).hex;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      if (!small) {
        const label = `P${timing.state.get(sel).pos} #${sel.startPos}`;
        ctx.font = '700 11px Poppins, sans-serif';
        const tw = ctx.measureText(label).width + 10;
        const lx = Math.min(Math.max(x - tw / 2, 2), w - tw - 2);
        const ly = y - 28 < 2 ? y + 12 : y - 28;
        ctx.fillStyle = 'rgba(16,13,37,0.92)';
        ctx.beginPath();
        ctx.roundRect(lx, ly, tw, 17, 5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(191,97,255,0.7)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.fillText(label, lx + 5, ly + 12.5);
      }
    }
  }
  mapCanvas.addEventListener('click', (e) => {
    if (!mapCache) return;
    const rect = mapCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = null;
    let bestD = 18;
    for (const v of vehicles) {
      const [x, y] = mapCache.map(v.position.x, v.position.z);
      const d = Math.hypot(x - mx, y - my);
      if (d < bestD) { bestD = d; best = v; }
    }
    if (best) select(best, true);
  });

  // ---------- Selected car ----------
  const panel = $('car-panel');
  let panelCar = null;
  const f = {};
  function buildPanel(v) {
    const t = team(v.team);
    panel.innerHTML = `
      <div class="cp-head">
        <div class="cp-pos num"><small>P</small><span data-f="pos"></span></div>
        <div class="cp-name"><b>${t.name}</b><span>Car #${v.startPos} · Grid P${v.startPos}</span></div>
        <div class="cp-num num" style="background:${t.hex}">${v.startPos}</div>
      </div>
      <div class="cp-stats">
        <div><span class="lab">Speed</span><b data-f="speed"></b></div>
        <div><span class="lab">Ahead</span><b data-f="ahead"></b></div>
        <div><span class="lab">Behind</span><b data-f="behind"></b></div>
        <div><span class="lab">Lap</span><b data-f="lap"></b></div>
        <div><span class="lab">Last lap</span><b data-f="last"></b></div>
        <div><span class="lab">Best lap</span><b data-f="best"></b></div>
      </div>
      <div class="cp-tyre">
        <span class="tyre" data-f="tyre"></span>
        <div class="cp-tyre-info">
          <div class="top"><b data-f="tyrename"></b><span data-f="tyreage"></span></div>
          <div class="lifebar"><i data-f="life"></i></div>
        </div>
      </div>
      <div class="stints" data-f="stints"></div>
      <div class="race-status"><i data-f="rsdot"></i><span data-f="rs">Clean air</span><b data-f="stops"></b></div>
      <div class="ai-box">
        <div class="ai-top"><span class="lab" data-f="ailab">Strategy network</span><span class="verdict wait" data-f="verdict">Waiting</span></div>
        <div class="prob"><span>Pit call</span><span class="track"><i data-f="pbar"></i><span class="thr" title="Boxes above 50%"></span></span><b data-f="pval">–</b></div>
        <div class="ai-tyres">
          <div data-f="ts"><span class="tyre Soft">S</span><b data-f="tsv">–</b></div>
          <div data-f="tm"><span class="tyre Medium">M</span><b data-f="tmv">–</b></div>
          <div data-f="th"><span class="tyre Hard">H</span><b data-f="thv">–</b></div>
        </div>
        <p class="ai-note" data-f="note"></p>
      </div>`;
    panel.querySelectorAll('[data-f]').forEach((el) => { f[el.dataset.f] = el; });
    panelCar = v;
  }

  function updatePanel() {
    const v = getSelected();
    if (!v) return;
    if (v !== panelCar) buildPanel(v);
    const st = timing.state.get(v);
    const i = st.pos - 1;
    setText(f.pos, String(st.pos));
    setText(f.speed, `${Math.round(v.getSpeed() * 3.6)} km/h`);
    if (!race.started) {
      setText(f.ahead, '—');
      setText(f.behind, '—');
    } else {
      setText(f.ahead, i === 0 ? 'Leader' : st.lapsDownAhead > 0 ? `+${st.lapsDownAhead} lap` : fmtGap(st.interval));
      const behind = timing.order[i + 1];
      if (!behind) setText(f.behind, '—');
      else {
        const bs = timing.state.get(behind);
        setText(f.behind, bs.lapsDownAhead > 0 ? `+${bs.lapsDownAhead} lap` : bs.interval === null ? '—' : `-${bs.interval.toFixed(3)}`);
      }
    }
    setText(f.lap, `${Math.min(Math.max(v.lapNumber, 1), race.laps)}/${race.laps}`);
    setText(f.last, fmtLap(v.lastLapTime));
    setText(f.best, fmtLap(v.bestLapTime));
    setClass(f.best, fastest.car === v ? 'fl-best' : '');
    f.best.style.color = fastest.car === v ? 'var(--pink)' : '';
    setClass(f.tyre, `tyre ${v.tyre.name}`);
    setText(f.tyre, short(v.tyre.name));
    setText(f.tyrename, `${v.tyre.name} tyre`);
    setText(f.tyreage, `${v.tyreLaps} lap${v.tyreLaps === 1 ? '' : 's'} · ${Math.round(v.tyre.life)}% life`);
    f.life.style.width = `${v.tyre.life}%`;
    f.life.style.background = lifeColour(v.tyre.life);

    const stintsKey = v.stints.map((s) => s.tyre).join(',') + (v.pitstopTyre ? `>${v.pitstopTyre.name}` : '');
    if (f.stints.dataset.key !== stintsKey) {
      f.stints.dataset.key = stintsKey;
      f.stints.innerHTML = '<span class="lab" style="margin-right:4px">Stints</span>' + v.stints
        .map((s, k) => `${k ? '<span class="arrow">›</span>' : ''}<span class="tyre ${s.tyre}" title="${s.tyre}">${short(s.tyre)}</span>`).join('') +
        (v.pitstopTyre ? `<span class="arrow">›</span><span class="tyre ${v.pitstopTyre.name}" style="opacity:.5" title="Next: ${v.pitstopTyre.name}">${short(v.pitstopTyre.name)}</span>` : '');
    }

    // What the car is doing on track right now
    let rs = 'Clean air';
    let rc = 'clean';
    if (v.pitPhase === 'stopped') {
      rs = v.stopLeft === null ? 'Queueing behind its teammate' : `Stationary · tyre change ${Math.max(0, v.stopTotal - v.stopLeft).toFixed(1)}s`;
      rc = 'stop';
    } else if (v.inPit) { rs = 'Pit lane · speed limiter on'; rc = 'stop'; }
    else if (v.attack) {
      rs = `Attacking #${v.attack.startPos} on the ${v.attackSide > 0 ? 'left' : 'right'}`;
      rc = 'atk';
    } else if (v.slip > 0.25) { rs = `In the slipstream · +${Math.round(v.slip * 1.9 * 3.6)} km/h tow`; rc = 'tow'; }
    else if (v.dirtyAir > 0.25) { rs = 'Dirty air · losing grip in the corners'; rc = 'dirty'; }
    else if (v.defendUntil > race.clock) { rs = 'Defending position'; rc = 'atk'; }
    setText(f.rs, rs);
    setClass(f.rsdot, `dot ${rc}`);
    setText(f.stops, v.stopTimes && v.stopTimes.length ? `Stops ${v.stopTimes.map((t) => t.toFixed(1) + 's').join(' · ')}` : '');

    const d = v.lastDecision;
    if (v.inPit) {
      setText(f.verdict, 'In pit lane');
      setClass(f.verdict, 'verdict box');
    } else if (v.pitstop) {
      setText(f.verdict, `Box → ${v.pitstopTyre ? v.pitstopTyre.name : ''}`);
      setClass(f.verdict, 'verdict box');
    } else if (d) {
      setText(f.verdict, 'Stay out');
      setClass(f.verdict, 'verdict stay');
    } else {
      setText(f.verdict, 'Waiting');
      setClass(f.verdict, 'verdict wait');
    }
    if (d) {
      setText(f.ailab, `Strategy network · lap ${d.lap}`);
      f.pbar.style.width = pct(Math.min(1, d.pit));
      setText(f.pval, pct(d.pit));
      setText(f.tsv, pct(d.soft));
      setText(f.tmv, pct(d.medium));
      setText(f.thv, pct(d.hard));
      const pick = d.soft > d.medium && d.soft > d.hard ? 'ts' : d.medium > d.hard ? 'tm' : 'th';
      ['ts', 'tm', 'th'].forEach((k) => f[k].classList.toggle('pick', k === pick));
      setText(f.note, `Inputs: ${Math.max(0, race.laps - d.lap)} laps left · ${d.tyre} · ${Math.round(d.life)}% tyre life. Boxes when the pit call is above 50%.`);
    } else {
      setText(f.note, 'The network makes its first call as the car starts lap 1.');
    }
  }

  // ---------- Event feed and banners ----------
  const feedEl = $('feed');
  feedEl.innerHTML = '<li class="empty">Race events and every pit call the neural network makes will appear here.</li>';
  function feed(kind, label, html, car) {
    const empty = feedEl.querySelector('.empty');
    if (empty) empty.remove();
    const li = document.createElement('li');
    li.className = kind;
    const lap = race.started ? `L${Math.min(Math.max(leaderLap(), 1), race.laps)}` : '';
    li.innerHTML = `<span class="t">${lap}</span><span><span class="k">${label}</span>${html}</span>`;
    if (car) li.addEventListener('click', () => select(car, true));
    feedEl.prepend(li);
    while (feedEl.children.length > 80) feedEl.lastElementChild.remove();
  }

  const toastEl = $('toast');
  const queue = [];
  let showing = false;
  function toast(kind, label, html, sub = '') {
    queue.push({ kind, label, html, sub });
    if (queue.length > 4) queue.splice(0, queue.length - 4);
    if (!showing) nextToast();
  }
  function nextToast() {
    const t = queue.shift();
    if (!t) { showing = false; return; }
    showing = true;
    toastEl.innerHTML = `<div class="toast-inner"><div class="toast-k ${t.kind}">${t.label}</div><div class="toast-body">${t.html}${t.sub ? `<small>${t.sub}</small>` : ''}</div></div>`;
    toastEl.classList.add('show');
    setTimeout(() => {
      toastEl.classList.remove('show');
      setTimeout(nextToast, 350);
    }, 3400);
  }

  const carLabel = (v) => {
    const t = team(v.team);
    return `<span class="cn" style="color:${t.hex}">#${v.startPos} ${t.code}</span>`;
  };
  const leaderLap = () => Math.max(...vehicles.map((v) => v.lapNumber));

  // Pit calls arrive in clusters (cars on the same strategy), so banners are grouped
  let boxBatch = [];
  let boxTimer = null;
  function flushBoxBatch() {
    const batch = boxBatch;
    boxBatch = [];
    boxTimer = null;
    if (!batch.length) return;
    const sel = getSelected();
    if (batch.length === 1) {
      const [v, d] = batch[0];
      toast('', 'AI call', `${carLabel(v)} — box this lap for <b>${d.next}</b>`, `Pit call ${pct(d.pit)} · ${d.tyre} at ${Math.round(d.life)}% life`);
    } else {
      const byTyre = {};
      batch.forEach(([, d]) => { byTyre[d.next] = (byTyre[d.next] || 0) + 1; });
      const mine = batch.find(([v]) => v === sel);
      toast('', 'AI calls', `<b>${batch.length} cars</b> told to box — ${Object.entries(byTyre).map(([k, n]) => `${n}× ${k}`).join(', ')}`,
        mine ? `Including your car ${'#' + mine[0].startPos}` : batch.slice(0, 6).map(([v]) => `#${v.startPos}`).join(' · '));
    }
  }

  const events = {
    start() {
      feed('start', 'Race control', 'Lights out — the race is on!');
      toast('', 'Green flag', '<b>Lights out!</b> 20 cars, 20 laps.', 'The strategy network makes a call for every car each lap.');
    },
    strategy(v, d) {
      if (!d.box) return;
      feed('strategy', 'AI strategy', `${carLabel(v)} box for <b>${d.next}</b> · pit call ${pct(d.pit)} on ${d.tyre} at ${Math.round(d.life)}%`, v);
      boxBatch.push([v, d]);
      if (!boxTimer) boxTimer = setTimeout(flushBoxBatch, 900);
    },
    pitEntry(v) {
      v._pitIn = race.clock;
      feed('pit', 'Pit lane', `${carLabel(v)} into the pits`, v);
    },
    pitExit(v) {
      const lane = v._pitIn ? race.clock - v._pitIn : 0;
      const pos = timing.classify().indexOf(v) + 1;
      feed('pit', 'Pit exit', `${carLabel(v)} rejoins in <b>P${pos}</b>${lane ? ` · ${lane.toFixed(1)}s in the pit lane` : ''}`, v);
      if (v === getSelected()) toast('pit', 'Rejoins', `${carLabel(v)} back out in <b>P${pos}</b> on ${v.tyre.name}s`, lane ? `${lane.toFixed(1)}s in the pit lane` : '');
    },
    boxIn(v) {
      if (v === getSelected()) toast('pit', 'Pit stop', `${carLabel(v)} in the box — fitting <b>${v.pitstopTyre ? v.pitstopTyre.name : 'new'}</b> tyres`);
    },
    pitStop(v, stationary, slow, wait) {
      const extra = wait > 0.5 ? ` · waited ${wait.toFixed(1)}s for a teammate` : '';
      feed('pit', slow ? 'Slow stop' : 'Pit stop', `${carLabel(v)} <b>${stationary.toFixed(1)}s</b> stationary — ${v.tyre.name} tyres on${extra}`, v);
      const top = timing.state.get(v).pos <= 5;
      if (slow) toast('pit', 'Slow stop', `${carLabel(v)} stationary for <b>${stationary.toFixed(1)}s</b>`, 'Problem with a wheel nut');
      else if (wait > 0.5) toast('pit', 'Double stack', `${carLabel(v)} had to queue behind its teammate`, `${stationary.toFixed(1)}s stationary in total`);
      else if (v === getSelected() || top) toast('pit', 'Pit stop', `${carLabel(v)} <b>${stationary.toFixed(1)}s</b> — ${v.tyre.name}s on`);
    },
    overtake(v, passed) {
      if (passed.inPit || passed.pitstop) return;
      const order = timing.classify();
      const pos = order.indexOf(v) + 1;
      const lapping = timing.state.get(v).prog - timing.state.get(passed).prog > timing.length / 2;
      const sel = getSelected();
      if (lapping) {
        feed('battle', 'Lapped', `${carLabel(v)} laps ${carLabel(passed)}`, v);
        return;
      }
      feed('battle', 'Overtake', `${carLabel(v)} passes ${carLabel(passed)} for <b>P${pos}</b>`, v);
      if (pos <= 3 || v === sel || passed === sel) {
        const now = performance.now();
        if (now - lastOvertakeToast > 4000) {
          lastOvertakeToast = now;
          toast('battle', 'Overtake', `${carLabel(v)} gets past ${carLabel(passed)}`, `Up to P${pos}`);
        }
      }
    },
    lap(v, lapTime) {
      if (lapTime > 0 && (fastest.time === 0 || lapTime < fastest.time)) {
        const first = fastest.time === 0;
        fastest = { time: lapTime, car: v };
        feed('fl', 'Fastest lap', `${carLabel(v)} ${fmtLap(lapTime)}`, v);
        if (!first && v.lapNumber > 4) toast('', 'Fastest lap', `${carLabel(v)} <b>${fmtLap(lapTime)}</b>`);
      }
    },
    leader(v) {
      feed('lead', 'Lead change', `${carLabel(v)} takes the lead`, v);
      toast('', 'New leader', `${carLabel(v)} <b>leads the race</b>`, team(v.team).name);
    },
    finalLap(v) {
      feed('lead', 'Race control', 'Final lap!');
      toast('', 'Final lap', `${carLabel(v)} starts the <b>final lap</b>`);
    },
    finish(v) {
      feed('lead', 'Chequered flag', `${carLabel(v)} wins!`, v);
    },
  };

  // ---------- Results ----------
  function showResults(winner) {
    const order = timing.classify().slice();
    if (order[0] !== winner) { order.splice(order.indexOf(winner), 1); order.unshift(winner); }
    const t = team(winner.team);
    $('winner-line').innerHTML = `<span style="color:${t.hex}">#${winner.startPos}</span> ${t.name} wins`;
    $('results-body').innerHTML = order.map((v, i) => {
      const st = timing.state.get(v);
      const tt = team(v.team);
      const gap = i === 0 ? fmtClock(race.clock) : st.lapsDown > 0 ? `+${st.lapsDown} lap${st.lapsDown > 1 ? 's' : ''}` : fmtGap(st.gap);
      const stints = v.stints.map((s) => `<span class="tyre ${s.tyre}">${short(s.tyre)}</span>`).join('');
      return `<tr><td><b>${i + 1}</b></td><td><i class="bar" style="background:${tt.hex}"></i>#${v.startPos}</td><td>${tt.name}</td><td>${gap}</td>
        <td class="${fastest.car === v ? 'fl' : ''}">${fmtLap(v.bestLapTime)}</td><td>${v.pitStops}</td><td>${stints}</td></tr>`;
    }).join('');
    $('results').hidden = false;
  }

  return {
    events,
    feed,
    toast,
    drawMap,
    showResults,
    update() {
      updateTower();
      updatePanel();
    },
    rowFor: (v) => rows.get(v) && rows.get(v).row,
    resetMap() { mapCache = null; },
  };
}
