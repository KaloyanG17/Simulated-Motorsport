// Track geometry (lap distance along the racing line) and 2D map drawing,
// shared by the race HUD and the track picker.

// Builds a closed polyline from the waypoints with cumulative distances.
export function trackGeometry(path) {
  const pts = path.map((p) => ({ x: p.x, z: p.z }));
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return { pts, cum, length: cum[pts.length] };
}

// Projects (x, z) onto segment i of the loop. Returns squared distance and lap distance s.
function projectSeg(geo, i, x, z) {
  const n = geo.pts.length;
  const a = geo.pts[i];
  const b = geo.pts[(i + 1) % n];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((x - a.x) * dx + (z - a.z) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + dx * t;
  const pz = a.z + dz * t;
  return { d2: (x - px) ** 2 + (z - pz) ** 2, s: geo.cum[i] + Math.sqrt(len2) * t };
}

// Lap distance of a point. With `hint` (last segment) it searches nearby segments only,
// so parallel parts of the circuit are never confused.
export function locate(geo, x, z, hint = -1) {
  const n = geo.pts.length;
  let best = null;
  let bestSeg = 0;
  const check = (i) => {
    const r = projectSeg(geo, i, x, z);
    if (!best || r.d2 < best.d2) { best = r; bestSeg = i; }
  };
  if (hint < 0) for (let i = 0; i < n; i++) check(i);
  else for (let k = -2; k <= 4; k++) check((hint + k + n) % n);
  return { s: best.s, seg: bestSeg, off: Math.sqrt(best.d2) };
}

// Maps world (x, z) into a box of w × h CSS pixels with padding, keeping the aspect ratio.
export function fitter(points, w, h, pad = 14) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const sx = (w - pad * 2) / (maxX - minX || 1);
  const sz = (h - pad * 2) / (maxZ - minZ || 1);
  const s = Math.min(sx, sz);
  const ox = (w - (maxX - minX) * s) / 2;
  const oz = (h - (maxZ - minZ) * s) / 2;
  // Same orientation as the overhead camera: +x to the right, +z down
  return (x, z) => [ox + (x - minX) * s, oz + (z - minZ) * s];
}

// Sizes a canvas for the device pixel ratio and returns its 2D context in CSS pixels.
export function prepCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// Draws the circuit outline: a dark base, then the green → pink gradient line, plus the start line.
export function drawTrack(ctx, geo, map, { width = 9, pit = null } = {}) {
  const path = new Path2D();
  geo.pts.forEach((p, i) => {
    const [x, y] = map(p.x, p.z);
    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
  });
  path.closePath();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (pit) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(170,166,195,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pit.forEach((p, i) => {
      const [x, y] = map(p.x, p.z);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = '#231c4d';
  ctx.lineWidth = width;
  ctx.stroke(path);

  const xs = geo.pts.map((p) => map(p.x, p.z)[0]);
  const g = ctx.createLinearGradient(Math.min(...xs), 0, Math.max(...xs), 0);
  g.addColorStop(0, '#00cea8');
  g.addColorStop(1, '#bf61ff');
  ctx.strokeStyle = g;
  ctx.lineWidth = Math.max(1.5, width * 0.28);
  ctx.stroke(path);

  // Start / finish line across the first waypoint
  const a = geo.pts[0];
  const b = geo.pts[1];
  const [ax, ay] = map(a.x, a.z);
  const [bx, by] = map(b.x, b.z);
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(ax - nx * width, ay - ny * width);
  ctx.lineTo(ax + nx * width, ay + ny * width);
  ctx.stroke();
  ctx.lineCap = 'round';
}
