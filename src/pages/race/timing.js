// Live timing: continuous race distance for every car, running order, and time gaps.
// Gaps are measured like real timing loops: the track is split into checkpoints, and a car's
// gap is how much later than the first car it reached the last checkpoint it passed.
import { locate } from '../trackMap.js';

export function createTiming(geo, vehicles) {
  const L = geo.length;
  const SPACING = L / 160;
  const firstAt = []; // race clock when the first car reached each checkpoint
  const state = new Map();
  for (const v of vehicles) {
    state.set(v, { prog: 0, s: 0, seg: -1, init: false, k: -1, kTime: 0, gap: null, interval: null, lapsDown: 0, lapsDownAhead: 0, pos: v.startPos });
  }
  const timing = { order: vehicles.slice(), state, length: L };

  timing.update = function (clock) {
    for (const v of vehicles) {
      const st = state.get(v);
      const r = locate(geo, v.position.x, v.position.z, st.seg);
      if (!st.init) {
        // Cars on the grid sit just behind the line, at the end of the lap
        st.prog = r.s > L / 2 ? r.s - L : r.s;
        st.init = true;
      } else {
        let ds = r.s - st.s;
        if (ds < -L / 2) ds += L;
        if (ds > L / 2) ds -= L;
        st.prog += ds;
      }
      st.s = r.s;
      st.seg = r.seg;
      const k = Math.floor(st.prog / SPACING);
      if (k > st.k) {
        for (let j = Math.max(st.k + 1, 0); j <= k; j++) {
          if (firstAt[j] === undefined) firstAt[j] = clock;
        }
        st.k = k;
        st.kTime = clock;
      }
    }
  };

  // Recomputes the order and gaps (cheap; called a few times a second and on demand)
  timing.classify = function () {
    const order = vehicles.slice().sort((a, b) => state.get(b).prog - state.get(a).prog);
    const lead = state.get(order[0]);
    order.forEach((v, i) => {
      const st = state.get(v);
      st.pos = i + 1;
      st.gap = i === 0 ? 0 : (st.k >= 0 && firstAt[st.k] !== undefined ? Math.max(0, st.kTime - firstAt[st.k]) : null);
      st.lapsDown = Math.floor((lead.prog - st.prog) / L);
      if (i === 0) {
        st.interval = null;
        st.lapsDownAhead = 0;
      } else {
        const ahead = state.get(order[i - 1]);
        st.lapsDownAhead = Math.floor((ahead.prog - st.prog) / L);
        st.interval = st.gap !== null && ahead.gap !== null ? Math.max(0, st.gap - ahead.gap) : null;
      }
    });
    timing.order = order;
    return order;
  };

  return timing;
}
