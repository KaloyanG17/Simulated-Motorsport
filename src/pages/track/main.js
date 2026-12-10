// Circuit picker: a card with a map preview for each track layout
import * as track from '../trackPaths.js';
import { trackGeometry, fitter, prepCanvas, drawTrack } from '../trackMap.js';
import { TRACK_NAMES } from '../teams.js';

const layouts = [
  ['path1', track.path1],
  ['path2', track.path2],
  ['path3', track.path3],
  ['path4', track.path4],
];

const list = document.getElementById('tracks');
const cards = layouts.map(([key, path]) => {
  const geo = trackGeometry(path);
  const a = document.createElement('a');
  a.className = 'track-card';
  a.href = `/race/index.html?track=${key}`;
  a.innerHTML = `
    <div class="track-inner">
      <canvas aria-hidden="true"></canvas>
      <div class="track-meta">
        <div>
          <h2>${TRACK_NAMES[key]}</h2>
          <p>${Math.round(geo.length)} m lap · ${path.length} racing-line waypoints</p>
        </div>
        <span class="go"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
      </div>
    </div>`;
  list.appendChild(a);
  return { canvas: a.querySelector('canvas'), geo, path };
});

function draw() {
  for (const { canvas, geo, path } of cards) {
    const { ctx, w, h } = prepCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    drawTrack(ctx, geo, fitter(path.concat(track.pit), w, h, 22), { width: 11, pit: track.pit });
  }
}

draw();
window.addEventListener('resize', draw);
