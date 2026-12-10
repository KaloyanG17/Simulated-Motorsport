// Race page: renders the simulation in 3D and wires up the broadcast HUD.
import * as THREE from 'three';
import * as YUKA from 'yuka';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader';
import { createRace, TRACKS, PITSTOP } from './sim.js';
import network from './trained_network.json';
import { createTiming } from './timing.js';
import { createHud, fmtClock } from './hud.js';
import { trackGeometry } from '../trackMap.js';
import { team, TRACK_NAMES } from '../teams.js';

const $ = (id) => document.getElementById(id);

// ---------- Race setup ----------
const params = new URLSearchParams(window.location.search);
const trackKey = TRACKS[params.get('track')] ? params.get('track') : 'path1';
const REMOVE = TRACKS[trackKey].remove;

let hud = null;
const race = createRace(trackKey, network, {
  strategy: (v, d) => hud && hud.events.strategy(v, d),
  pitEntry: (v) => hud && hud.events.pitEntry(v),
  pitExit: (v) => {
    v.stints.push({ tyre: v.tyre.name });
    if (hud) hud.events.pitExit(v);
  },
  lap: (v, t) => hud && hud.events.lap(v, t),
  finish: (v) => onFinish(v),
});
race.vehicles.forEach((v) => { v.stints = [{ tyre: v.tyre.name }]; });

const geo = trackGeometry(race.trackPath);
const timing = createTiming(geo, race.vehicles);
timing.update(0);
timing.classify();

// Selection: by default the camera follows whoever leads
let selected = race.vehicles[0];
let followLeader = true;
function select(v, manual = false) {
  if (!v) return;
  selected = v;
  if (manual) setFollowLeader(false);
  if (hud) {
    hud.update();
    const row = hud.rowFor(v);
    if (row && manual) {
      const box = row.parentElement;
      const top = parseFloat(row.style.transform.replace(/[^\d.]/g, '')) || 0;
      if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - row.offsetHeight) box.scrollTo({ top: top - box.clientHeight / 2, behavior: 'smooth' });
    }
  }
  tagDirty = true;
}
function setFollowLeader(on) {
  followLeader = on;
  $('follow-leader').classList.toggle('on', on);
  if (on) selected = timing.order[0];
}

hud = createHud({ race, timing, geo, pit: PITSTOP, select, getSelected: () => selected });

$('track-name').textContent = TRACK_NAMES[trackKey];
$('intro-track').textContent = TRACK_NAMES[trackKey];
$('intro-length').textContent = `${Math.round(geo.length)} m`;
$('lap-total').textContent = race.laps;
document.title = `${TRACK_NAMES[trackKey]} · Race | Simulated Motorsport`;

// ---------- Three.js scene ----------
const container = $('scene');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const SKY = new THREE.Color('#0d1a2b');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 260, 900);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 3000);
camera.position.set(100, 330, 120);
camera.lookAt(scene.position);

scene.add(new THREE.AmbientLight(0xffffff, 1));
scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x24402c, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(80, 200, 60);
scene.add(sun);

// Grass under the whole circuit so the horizon never shows the void
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1600, 48),
  new THREE.MeshLambertMaterial({ color: '#1d3b24' }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.6;
scene.add(ground);

// Loading: track and one car model (cloned for all 20 cars)
const progress = { track: 0, car: 0 };
const loadbar = $('loadbar');
const showProgress = () => { loadbar.style.width = `${Math.round((progress.track * 0.85 + progress.car * 0.15) * 100)}%`; };
const pct = (e) => (e.total ? e.loaded / e.total : 0);

const draco = new DRACOLoader();
draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader();
loader.setDRACOLoader(draco);

const trackLoaded = new Promise((resolve, reject) => {
  loader.load('../assets/track2.glb', (gltf) => {
    const model = gltf.scene;
    const childRemove = [];
    model.traverse((child) => {
      if (child.name == '1CONCRETE_red_road_0') child.material = new THREE.MeshStandardMaterial({ color: 'black' });
      if (child.name == '1TARMAC_oval_road_0') child.material = new THREE.MeshStandardMaterial({ color: 0x56575A });
      if (REMOVE.includes(child.name)) childRemove.push(child);
    });
    childRemove.forEach((child) => child.removeFromParent());
    scene.add(model);
    progress.track = 1;
    showProgress();
    resolve();
  }, (e) => { progress.track = pct(e); showProgress(); }, reject);
});

const TYRE_MESHES = ['imagetostl_mesh17', 'imagetostl_mesh80', 'imagetostl_mesh79', 'imagetostl_mesh81'];
const carMeshes = new Map();
const carsLoaded = new Promise((resolve, reject) => {
  loader.load('../assets/car.glb', (glb) => {
    const black = new THREE.MeshStandardMaterial({ color: 'black' });
    const mats = {};
    for (const v of race.vehicles) {
      mats[v.team] = mats[v.team] || new THREE.MeshStandardMaterial({ color: v.team });
      const model = glb.scene.clone(true);
      model.traverse((child) => {
        if (child.isMesh) child.material = TYRE_MESHES.includes(child.name) ? black : mats[v.team];
      });
      model.matrixAutoUpdate = false;
      scene.add(model);
      v.setRenderComponent(model, (entity, rc) => rc.matrix.copy(entity.worldMatrix));
      carMeshes.set(v, model);
    }
    progress.car = 1;
    showProgress();
    resolve();
  }, (e) => { progress.car = pct(e); showProgress(); }, reject);
});

const startBtn = $('start-btn');
Promise.all([trackLoaded, carsLoaded]).then(() => {
  startBtn.disabled = false;
  startBtn.textContent = 'Lights out';
  loadbar.parentElement.classList.add('done');
}).catch(() => {
  startBtn.textContent = 'Could not load the circuit — refresh to retry';
});

// ---------- Cameras ----------
let camMode = 'tv';
const camPos = new THREE.Vector3(100, 330, 120);
const camLook = new THREE.Vector3();
const tmpDir = new YUKA.Vector3();
const want = new THREE.Vector3();
const wantLook = new THREE.Vector3();

// Whole-circuit view: straight down, framed to fit the screen
function circuitView() {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of geo.pts.concat(PITSTOP)) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const span = Math.max((maxZ - minZ) * 1.25, ((maxX - minX) * 1.15) / camera.aspect);
  const h = span / 2 / Math.tan(vFov / 2);
  return { pos: new THREE.Vector3(cx, h, cz + h * 0.02), look: new THREE.Vector3(cx, 0, cz) };
}

function cameraTarget(v) {
  const p = v.position;
  if (camMode === 'map') {
    const c = circuitView();
    want.copy(c.pos);
    wantLook.copy(c.look);
    return;
  }
  if (camMode === 'chase') {
    tmpDir.set(0, 0, 1).applyRotation(v.rotation);
    want.set(p.x - tmpDir.x * 12, p.y + 4.5, p.z - tmpDir.z * 12);
    wantLook.set(p.x + tmpDir.x * 10, p.y + 1, p.z + tmpDir.z * 10);
    return;
  }
  const off = camMode === 'tv' ? [8, 24, 16] : [75, 100, 50];
  want.set(p.x + off[0], p.y + off[1], p.z + off[2]);
  wantLook.set(p.x, p.y, p.z);
}

function updateCamera(dt, snap = false) {
  cameraTarget(selected);
  const k = snap ? 1 : 1 - Math.exp(-dt * (camMode === 'chase' ? 5 : 3.2));
  camPos.lerp(want, k);
  camLook.lerp(wantLook, Math.min(1, k * 1.6));
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

function setCam(mode) {
  camMode = mode;
  document.querySelectorAll('#cam-seg button').forEach((b) => b.classList.toggle('on', b.dataset.cam === mode));
}
document.querySelectorAll('#cam-seg button').forEach((b) => b.addEventListener('click', () => setCam(b.dataset.cam)));

// ---------- Speed, pause, follow ----------
let speed = 1;
function setSpeed(s) {
  speed = s;
  document.querySelectorAll('#speed-seg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === s));
  updateFlag();
}
let lastSpeed = 1;
document.querySelectorAll('#speed-seg button').forEach((b) => b.addEventListener('click', () => {
  const s = Number(b.dataset.speed);
  if (s) lastSpeed = s;
  setSpeed(s === 0 && speed === 0 ? lastSpeed : s);
}));
$('follow-leader').addEventListener('click', () => setFollowLeader(!followLeader));

// Mobile panel tabs
document.querySelectorAll('.mtabs button').forEach((b) => b.addEventListener('click', () => {
  document.body.dataset.mtab = b.dataset.tab;
  document.querySelectorAll('.mtabs button').forEach((x) => x.classList.toggle('on', x === b));
}));

// Interval / gap toggle on narrower screens
$('gap-mode').addEventListener('click', () => {
  const int = document.body.classList.toggle('gapmode-int');
  $('gap-mode').textContent = int ? 'Int ⇄' : 'Leader ⇄';
});
document.body.classList.add('gapmode-int');
$('gap-mode').textContent = 'Int ⇄';

// Keyboard
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  const cams = { 1: 'chase', 2: 'tv', 3: 'heli', 4: 'map' };
  if (cams[e.key]) setCam(cams[e.key]);
  else if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
    const order = timing.order;
    const i = order.indexOf(selected);
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    select(order[(i + step + order.length) % order.length], true);
    e.preventDefault();
  } else if (e.key === 'l' || e.key === 'L') setFollowLeader(true);
  else if (e.key === ' ') {
    if (!race.started) return;
    if (speed) { lastSpeed = speed; setSpeed(0); } else setSpeed(lastSpeed);
    e.preventDefault();
  } else if (e.key === '+' || e.key === '=') setSpeed(Math.min(8, Math.max(1, speed * 2)));
  else if (e.key === '-') setSpeed(Math.max(1, speed / 2));
});

// Click a car in 3D to select it
const ndc = new THREE.Vector3();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  let best = null;
  let bestD = 44;
  for (const v of race.vehicles) {
    ndc.set(v.position.x, v.position.y + 0.5, v.position.z).project(camera);
    if (ndc.z > 1) continue;
    const x = (ndc.x + 1) / 2 * window.innerWidth;
    const y = (1 - ndc.y) / 2 * window.innerHeight;
    const d = Math.hypot(x - e.clientX, y - e.clientY);
    if (d < bestD) { bestD = d; best = v; }
  }
  if (best) select(best, true);
});

// ---------- Floating tag over the selected car ----------
const tag = $('car-tag');
let tagDirty = true;
function updateTag() {
  if (!race.started && !$('intro').hidden && !$('intro').classList.contains('fade')) { tag.hidden = true; return; }
  const v = selected;
  ndc.set(v.position.x, v.position.y + 2.2, v.position.z).project(camera);
  const visible = ndc.z < 1 && Math.abs(ndc.x) < 1.05 && Math.abs(ndc.y) < 1.05;
  tag.hidden = !visible;
  if (!visible) return;
  tag.style.transform = `translate(${(ndc.x + 1) / 2 * window.innerWidth}px, ${(1 - ndc.y) / 2 * window.innerHeight - 6}px) translate(-50%, -100%)`;
  if (tagDirty) {
    const t = team(v.team);
    tag.innerHTML = `<span class="p">P${timing.state.get(v).pos}</span><span style="color:${t.hex}">#${v.startPos} ${t.code}</span><span class="sp">${Math.round(v.getSpeed() * 3.6)} km/h</span>`;
    tagDirty = false;
  }
}

// ---------- Race status ----------
const flagEl = $('flag');
const lapEl = $('lap');
const clockEl = $('clock');
function updateFlag() {
  let cls = 'pre';
  let text = 'Pre-race';
  if (race.finished) { cls = 'chequered'; text = 'Chequered'; }
  else if (race.started && speed === 0) { cls = 'paused'; text = 'Paused'; }
  else if (race.started && leaderLap() >= race.laps) { cls = 'final'; text = 'Final lap'; }
  else if (race.started) { cls = 'green'; text = 'Green flag'; }
  flagEl.className = `flag ${cls}`;
  flagEl.textContent = text;
}
const leaderLap = () => Math.max(...race.vehicles.map((v) => v.lapNumber));

// ---------- Start sequence ----------
startBtn.addEventListener('click', () => {
  startBtn.disabled = true;
  const lights = $('lights');
  const bulbs = lights.querySelectorAll('i');
  lights.classList.add('on');
  let n = 0;
  const tick = setInterval(() => {
    bulbs[n].classList.add('lit');
    n++;
    if (n === bulbs.length) {
      clearInterval(tick);
      setTimeout(() => {
        lights.classList.add('go');
        race.started = true;
        updateFlag();
        hud.events.start();
        const intro = $('intro');
        intro.classList.add('fade');
        setTimeout(() => { intro.hidden = true; }, 500);
      }, 600 + Math.random() * 700);
    }
  }, 650);
});

$('close-results').addEventListener('click', () => {
  $('results').hidden = true;
  setCam('map');
});

function onFinish(winner) {
  updateFlag();
  hud.events.finish(winner);
  setTimeout(() => hud.showResults(winner), 1200);
}

// ---------- Main loop ----------
const time = new YUKA.Time();
let hudTimer = 0;
let leader = timing.order[0];
let leaderSince = 0;
let lastLeaderLap = 0;
let first = true;

renderer.setAnimationLoop(() => {
  const dt = Math.min(time.update().getDelta(), 0.1);

  if (!race.started) {
    race.step(0);
  } else if (!race.finished && speed > 0) {
    const sub = Math.min(dt, 0.05);
    for (let i = 0; i < speed && !race.finished; i++) {
      race.step(sub);
      timing.update(race.clock);
    }
  }

  hudTimer -= dt;
  if (hudTimer <= 0 || first) {
    hudTimer = 0.15;
    timing.classify();
    const now = timing.order[0];
    if (race.started && !race.finished) {
      // Lead changes must hold for a moment so side-by-side moments don't spam the feed
      if (now !== leader) {
        if (!leaderSince) leaderSince = race.clock;
        else if (race.clock - leaderSince > 1.5) {
          leader = now;
          leaderSince = 0;
          if (race.clock > 8) hud.events.leader(now);
        }
      } else leaderSince = 0;
      const lap = leaderLap();
      if (lap !== lastLeaderLap) {
        lastLeaderLap = lap;
        if (lap === race.laps) hud.events.finalLap(timing.order[0]);
        updateFlag();
      }
    }
    if (followLeader) selected = timing.order[0];
    hud.update();
    lapEl.textContent = race.started ? Math.min(Math.max(leaderLap(), 1), race.laps) : 0;
    tagDirty = true;
  }
  clockEl.textContent = fmtClock(race.clock);

  updateCamera(dt, first);
  first = false;
  hud.drawMap();
  updateTag();
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  hud.resetMap();
});

// Exposed for debugging in the console
window.__race = { race, timing, setSpeed };
