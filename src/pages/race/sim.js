// Race simulation: YUKA driving and the Brain.js pit-stop strategy.
// Pure simulation (no rendering), so the race page and Node scripts can both run it.
// The driving and strategy logic is the original dissertation logic, moved here from
// race/main.js so the UI can drive it at different speeds and listen to its events.
import * as YUKA from 'yuka';
import * as brain from 'brain.js';
import * as track from '../trackPaths.js';
import { trackGeometry, locate } from '../trackMap.js';

export const TRACKS = {
  path1: { path: track.path1, remove: track.toRemove1 },
  path2: { path: track.path2, remove: track.toRemove2 },
  path3: { path: track.path3, remove: track.toRemove3 },
  path4: { path: track.path4, remove: track.toRemove4 },
};
export const PITSTOP = track.pit;

// Laps raced. The race ends when the leader's lap counter reaches TOTAL_LAPS + 1
// (the counter shows the lap a car is on, and starts at 1 when the lights go out).
export const RACE_LAPS = 20;
const TOTAL_LAPS = RACE_LAPS + 1;

// Grid: team colour and starting tyre for each car, as in the original race
const GRID = [
  ['red', 0], ['blue', 0], ['red', 0], ['yellow', 0], ['blue', 0],
  ['lightblue', 0], ['lightblue', 0], ['yellow', 0], ['green', 0], ['green', 0],
  ['purple', 1], ['purple', 1], ['cyan', 1], ['orange', 1], ['pink', 1],
  ['cyan', 1], ['orange', 2], ['pink', 2], ['brown', 2], ['brown', 2],
];


// Tyre object with properties for tyre life, wear, grip, and name (0 Soft, 1 Medium, 2 Hard)
export function tyre(num) {
  const tyre = new Object();
  tyre.life = 100;
  if (num === 0) {
    tyre.name = "Soft";
    tyre.wear = 0.0010;
    tyre.grip = 80;
  }
  if (num === 1) {
    tyre.name = "Medium";
    tyre.wear = 0.0007;
    tyre.grip = 65;
  }
  if (num === 2) {
    tyre.name = "Hard";
    tyre.wear = 0.0005;
    tyre.grip = 50;
  }
  return tyre;
}

// Tyre wear function to simulate tyre wear
function tyreWear(vehicle, deltaTime) {
  if (deltaTime > 0.1) deltaTime = 0.1; // Cap the maximum deltaTime to avoid large spikes in wear
  const wearRate = vehicle.tyre.wear + Math.random() * 0.00002; // Randomize the wear rate slightly
  const maxLife = 100;
  const minLife = 0;
  const wearAmount = wearRate * deltaTime * 200;
  vehicle.tyre.life -= wearAmount;
  tyreDegradation(vehicle);
  vehicle.tyre.life = Math.max(minLife, vehicle.tyre.life);
  vehicle.tyre.life = Math.min(maxLife, vehicle.tyre.life);
}

// Degradation of tyre grip based on tyre wear: adjusts the car's maximum speed
function tyreDegradation(vehicle) {
  const tyreWear = vehicle.tyre.life;
  const tyreGrip = vehicle.tyre.grip;
  if (vehicle.inPit) {
    vehicle.maxSpeed = 10;
  } else if (tyreWear >= 80) {
    vehicle.maxSpeed = 30 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 75) {
    vehicle.maxSpeed = 29.75 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 70) {
    vehicle.maxSpeed = 29.5 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 65) {
    vehicle.maxSpeed = 29.25 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 60) {
    vehicle.maxSpeed = 29 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 55) {
    vehicle.maxSpeed = 28.75 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 50) {
    vehicle.maxSpeed = 28.5 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 45) {
    vehicle.maxSpeed = 28.25 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 40) {
    vehicle.maxSpeed = 28 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else if (tyreWear >= 35) {
    vehicle.maxSpeed = 27 - ((100 - tyreGrip * 3) / 100) + Math.random() * 0.5;
  } else {
    const reductionFactor = (35 - tyreWear) / 100;
    vehicle.maxSpeed = 27 - 8 - ((100 - tyreGrip) / 100) * reductionFactor;
  }
}

// ---------------------------------- Racing lines ----------------------------------

const _t = new YUKA.Vector3();
const _a = new YUKA.Vector3();
const _d = new YUKA.Vector3();
const _q = new YUKA.Vector3();
const _p = new YUKA.Vector3();

// Follows the racing line like YUKA's FollowPath + OnPath pair, but every car drives its own
// lateral offset from the centre line (vehicle.lineOffset), so cars can run side by side,
// pull out of the slipstream to pass, and defend. Pit-lane waypoints have no offset.
class RacingLineBehavior extends YUKA.SteeringBehavior {
  constructor(normals) {
    super();
    this.normals = normals;
    this.n = normals.length;
  }

  point(vehicle, i, out) {
    out.copy(vehicle.path._waypoints[i]);
    if (i < this.n) {
      const nn = this.normals[i];
      out.x += nn.x * vehicle.lineOffset;
      out.z += nn.z * vehicle.lineOffset;
    }
    return out;
  }

  calculate(vehicle, force) {
    if (vehicle.pitPhase === 'stopped') return force;
    const path = vehicle.path;
    const len = path._waypoints.length;
    const atBox = vehicle.boxIndex !== undefined && path._index === vehicle.boxIndex;

    this.point(vehicle, path._index, _t);
    // Move on to the next waypoint when close enough (the pit box is left by the sim instead)
    if (!atBox && _t.squaredDistanceTo(vehicle.position) < 16) {
      path.advance();
      this.point(vehicle, path._index, _t);
    }

    // Seek the waypoint; brake smoothly into the pit box
    let speed = vehicle.maxSpeed;
    if (atBox) speed = Math.min(speed, 0.6 + _t.distanceTo(vehicle.position) * 0.9);
    _d.subVectors(_t, vehicle.position).normalize().multiplyScalar(speed).sub(vehicle.velocity);
    force.add(_d);

    // Stay on the car's own line: pull the predicted position back onto the offset segment
    _q.copy(vehicle.velocity).multiplyScalar(0.6).add(vehicle.position);
    this.point(vehicle, (path._index - 1 + len) % len, _a);
    const sx = _t.x - _a.x;
    const sz = _t.z - _a.z;
    const l2 = sx * sx + sz * sz || 1;
    const k = Math.max(0, Math.min(1, ((_q.x - _a.x) * sx + (_q.z - _a.z) * sz) / l2));
    _p.set(_a.x + sx * k, _t.y, _a.z + sz * k);
    if (_p.squaredDistanceTo(_q) > 0.25) {
      _d.subVectors(_p, vehicle.position).normalize().multiplyScalar(vehicle.maxSpeed).sub(vehicle.velocity);
      force.add(_d);
    }
    return force;
  }
}

// Unit normals (pointing to the left of travel) and how sharply the track turns at each waypoint
function trackShape(track) {
  const n = track.length;
  const normals = [];
  const turn = [];
  for (let i = 0; i < n; i++) {
    const a = track[(i - 1 + n) % n];
    const b = track[i];
    const c = track[(i + 1) % n];
    const ix = b.x - a.x, iz = b.z - a.z, ox = c.x - b.x, oz = c.z - b.z;
    const il = Math.hypot(ix, iz) || 1;
    const ol = Math.hypot(ox, oz) || 1;
    const tx = ix / il + ox / ol;
    const tz = iz / il + oz / ol;
    const tl = Math.hypot(tx, tz) || 1;
    normals.push({ x: -tz / tl, z: tx / tl });
    let ang = Math.abs(Math.atan2(oz, ox) - Math.atan2(iz, ix));
    if (ang > Math.PI) ang = 2 * Math.PI - ang;
    turn.push(ang);
  }
  return { normals, turn };
}

function createYukaCar({ maxSpeed, pitSpeed, team, startPos, track, tyre, normals }) {
  const path = new YUKA.Path();
  for (let point of track) {
    path.add(new YUKA.Vector3(point.x, point.y, point.z));
  }
  path.loop = true;

  const vehicle = new YUKA.Vehicle();
  vehicle.position.copy(path.current());
  vehicle.maxSpeed = maxSpeed;
  vehicle.speedForPit = maxSpeed;
  vehicle.pitSpeed = pitSpeed;
  vehicle.tyre = tyre;
  vehicle.tyreTemp = Math.random();
  vehicle.boundingRadius = 0.8;
  vehicle.team = team;
  vehicle.pitstop = false;
  vehicle.inPit = false;
  vehicle.outPit = true;
  vehicle.pitstopTyre = 0;
  vehicle.crossPitLine = false;
  vehicle.startPos = startPos;
  vehicle.smoother = new YUKA.Smoother(1);
  vehicle.path = path;
  vehicle.currentLapStartTime = 0;
  vehicle.lapNumber = 0;
  vehicle.bestLapTime = 0;
  vehicle.lastLapTime = 0;

  // Grid slots alternate between the left and right side of the track
  if (startPos % 2 === 0) {
    vehicle.position.add(new YUKA.Vector3(-startPos * 4 - 4, 0, 3));
  } else {
    vehicle.position.add(new YUKA.Vector3(-startPos * 4 - 4, 0, -3));
  }

  // Racing line: start on the grid side, then settle on the car's preferred line
  vehicle.lineOffset = startPos % 2 === 0 ? 3 : -3;
  vehicle.prefOffset = (Math.random() * 2 - 1) * 1.2;
  vehicle.targetOffset = vehicle.prefOffset;
  vehicle.steering.add(new RacingLineBehavior(normals));
  vehicle.rotateTo(vehicle.path.current(), true);
  return vehicle;
}

// Creates a race on one of the tracks. The trained network JSON is passed in so this module
// also runs under Node. `on` takes event callbacks:
// lap(v, lapTime), strategy(v, decision), pitEntry(v), boxIn(v), pitStop(v, stationary, slow), pitExit(v),
// attack(v, target, side), overtake(v, passed), finish(winner)
export function createRace(trackKey, networkJSON, on = {}) {
  // The trained network is loaded once per race and reused for every decision
  const net = new brain.NeuralNetwork();
  net.fromJSON(networkJSON);
  const TRACK = (TRACKS[trackKey] || TRACKS.path1).path;
  const emit = (name, ...args) => on[name] && on[name](...args);
  const geo = trackGeometry(TRACK);
  const L = geo.length;
  const { normals, turn } = trackShape(TRACK);

  // Team pace: each team has a car a little faster or slower, each driver a touch of their own
  const teamPace = {};
  const teams = [...new Set(GRID.map(([t]) => t))];
  teams.forEach((t) => { teamPace[t] = 0.985 + Math.random() * 0.03; });

  // One pit box per team along the pit lane, on the garage side
  const boxes = {};
  teams.forEach((t, i) => {
    boxes[t] = { x: -54 + i * 12, y: 0, z: -8.5, busy: null };
  });

  const entityManager = new YUKA.EntityManager();
  const vehicles = GRID.map(([team, compound], i) => {
    const v = createYukaCar({ maxSpeed: 30, pitSpeed: 10, team, startPos: i + 1, track: TRACK, tyre: tyre(compound), normals });
    v.pitStops = 0;
    v.tyreLaps = 0;
    v.startTyre = v.tyre.name;
    v.skill = teamPace[team] * (0.996 + Math.random() * 0.008);
    v.slip = 0;
    v.dirtyAir = 0;
    v.attack = null;
    v.attackSide = 0;
    v.cooldown = 0;
    v.defendUntil = 0;
    v.pitPhase = null;
    v.stopTimes = [];
    v.s = 0;
    v.seg = -1;
    entityManager.add(v);
    return v;
  });
  for (const vehicle of vehicles) {
    vehicle.originalPath = structuredClone(vehicle.path);
    // Every other car is an obstacle to avoid. One behaviour per car, added once:
    // the original added a new copy every frame, which grew without bound and slowed the race down.
    const avoid = new YUKA.ObstacleAvoidanceBehavior(entityManager.entities);
    avoid.dBoxMinLength = 2.5;
    avoid.brakingWeight = 0.2;
    vehicle.steering.add(avoid);
  }

  const startPosition = new YUKA.Vector3(PITSTOP[0].x, PITSTOP[0].y, PITSTOP[0].z);
  const endPosition = new YUKA.Vector3(PITSTOP[PITSTOP.length - 1].x, PITSTOP[PITSTOP.length - 1].y, PITSTOP[PITSTOP.length - 1].z);

  const race = { vehicles, entityManager, clock: 0, started: false, finished: false, winner: null, trackPath: TRACK, laps: RACE_LAPS, boxes, teams, length: L };

  // Pit-stop decision using the trained neural network, run as a car starts a lap
  function pitStopDecision(vehicle) {
    const newData = {
      lapsLeft: (20 - vehicle.lapNumber) / 20,
      tyreUsed: vehicle.tyre.name === 'Soft' ? 0.1 : (vehicle.tyre.name === 'Medium' ? 0.2 : 0.3),
      tyreLifeLeft: vehicle.tyre.life / 100,
    };
    const prediction = net.run(newData);
    const decision = {
      lap: vehicle.lapNumber,
      tyre: vehicle.tyre.name,
      life: vehicle.tyre.life,
      pit: prediction.pitstop,
      soft: prediction.nextTyreSoft,
      medium: prediction.nextTyreMedium,
      hard: prediction.nextTyreHard,
      box: false,
      next: null,
    };
    if (prediction.pitstop > 0.5) {
      var nextTyre;
      if (prediction.nextTyreSoft > prediction.nextTyreMedium && prediction.nextTyreSoft > prediction.nextTyreHard) {
        nextTyre = tyre(0);
      } else if (prediction.nextTyreMedium > prediction.nextTyreSoft && prediction.nextTyreMedium > prediction.nextTyreHard) {
        nextTyre = tyre(1);
      } else if (prediction.nextTyreHard > prediction.nextTyreSoft && prediction.nextTyreHard > prediction.nextTyreMedium) {
        nextTyre = tyre(2);
      }
      if (!vehicle.pitstop) {
        // Pit lane: entry, along the fast lane, turn into the team's box, back out to the lane and the exit
        const box = boxes[vehicle.team];
        const lane = PITSTOP[1].z;
        const route = [PITSTOP[0], PITSTOP[1], { x: box.x - 8, y: 0, z: lane }, box, { x: box.x + 7, y: 0, z: lane }, ...PITSTOP.slice(2)];
        vehicle.boxIndex = vehicle.path._waypoints.length + 3;
        for (let point of route) {
          vehicle.path.add(new YUKA.Vector3(point.x, point.y, point.z));
        }
        vehicle.pitstop = true;
        vehicle.pitstopTyre = nextTyre;
        vehicle.targetOffset = 0;
        vehicle.attack = null;
        decision.box = true;
        decision.next = nextTyre && nextTyre.name;
      }
    }
    vehicle.lastDecision = decision;
    emit('strategy', vehicle, decision);
  }

  // Lap completed: the original counted laps when a car's path wrapped back to waypoint 0
  function completeLap(vehicle) {
    const lapTime = race.clock - vehicle.currentLapStartTime;
    if (vehicle.lapNumber > 0) {
      vehicle.lastLapTime = lapTime;
      if (lapTime < vehicle.bestLapTime || vehicle.bestLapTime === 0) {
        vehicle.bestLapTime = lapTime;
      }
      vehicle.tyreLaps++;
    }
    vehicle.lapNumber++;
    vehicle.currentLapStartTime = race.clock;
    emit('lap', vehicle, vehicle.lapNumber > 1 ? lapTime : 0);
  }

  // The pit box: stop, change all four tyres, go. A teammate already in the box means a wait.
  function pitBox(v, delta) {
    const box = boxes[v.team];
    if (v.pitPhase === null && v.boxIndex !== undefined && v.path._index === v.boxIndex) {
      const d = Math.hypot(v.position.x - box.x, v.position.z - box.z);
      if (d < 1.4 || (d < 4 && v.getSpeed() < 0.6)) {
        v.pitPhase = 'stopped';
        v.stopWait = 0;
        v.stopLeft = null;
      }
    }
    if (v.pitPhase !== 'stopped') return;
    v.velocity.set(0, 0, 0);
    v.maxSpeed = 0;
    if (v.stopLeft === null) {
      if (box.busy && box.busy !== v && v.stopWait < 20) { v.stopWait += delta; return; } // double stack: queue
      box.busy = v;
      const slow = Math.random() < 0.08;
      v.stopSlow = slow;
      v.stopTotal = 2.0 + Math.random() * 1.1 + (slow ? 2 + Math.random() * 2.5 : 0);
      v.stopLeft = v.stopTotal;
      v.stopStart = race.clock;
      emit('boxIn', v);
    }
    v.stopLeft -= delta;
    if (v.stopLeft <= 0) {
      v.tyre = v.pitstopTyre;
      v.pitstopTyre = 0;
      v.tyreLaps = 0;
      v.pitStops++;
      const stationary = v.stopTotal + v.stopWait;
      v.stopTimes.push(stationary);
      v.pitPhase = 'exit';
      box.busy = null;
      v.path.advance();
      v.maxSpeed = v.pitSpeed;
      emit('pitStop', v, stationary, v.stopSlow, v.stopWait);
    }
  }

  // Racecraft: slipstream, dirty air, attacking and defending
  function racecraft(delta) {
    for (const v of vehicles) {
      const r = locate(geo, v.position.x, v.position.z, v.seg);
      v.s = r.s;
      v.seg = r.seg;
    }
    const running = vehicles.filter((v) => !v.inPit && !v.pitstop);
    running.sort((a, b) => a.s - b.s);
    const gapAhead = (a, b) => ((b.s - a.s) % L + L) % L; // metres from a forward to b

    for (let i = 0; i < running.length; i++) {
      const v = running[i];
      const ahead = running.length > 1 ? running[(i + 1) % running.length] : null;
      const gap = ahead ? gapAhead(v, ahead) : Infinity;
      const lat = ahead ? Math.abs(ahead.lineOffset - v.lineOffset) : 9;

      // How straight the road is right now: slipstream works on straights, dirty air hurts in corners
      const wi = v.path._index % TRACK.length;
      const toWp = Math.hypot(TRACK[wi].x - v.position.x, TRACK[wi].z - v.position.z);
      const straight = turn[wi] < 0.3 ? 1 : Math.max(0, Math.min(1, (toWp - 12) / 30));

      const tow = gap < 18 && lat < 2.4 ? (1 - gap / 18) * (1 - lat / 2.4 * 0.5) : 0;
      v.slip = tow * straight;
      v.dirtyAir = gap < 8 && lat < 2 ? (1 - gap / 8) * (1 - straight) : 0;

      // Attack: close behind and at least as quick (or towed along) -> pull out and go for it
      if (v.attack) {
        const g = gapAhead(v, v.attack);
        const passed = g > L / 2 && L - g > 3;
        if (passed || race.clock > v.attackUntil || v.attack.inPit || v.attack.pitstop) {
          if (passed) emit('overtake', v, v.attack);
          v.attack = null;
          v.targetOffset = v.prefOffset;
          v.cooldown = race.clock + (passed ? 2 : 9);
        }
      } else if (ahead && race.clock > 6 && gap < 5 && lat < 1.8 && race.clock > v.cooldown &&
        (v.pace > ahead.pace + 0.05 || v.slip > 0.55)) {
        // Only commit to a move when stuck right behind and genuinely quicker or towed up to it
        const side = ahead.lineOffset > 0.4 ? -1 : ahead.lineOffset < -0.4 ? 1 : (Math.random() < 0.5 ? -1 : 1);
        v.attack = ahead;
        v.attackSide = side;
        v.attackUntil = race.clock + 5;
        v.targetOffset = side * 2.8;
        emit('attack', v, ahead, side);
        // The car ahead covers the move once in a while
        if (!ahead.attack && race.clock > ahead.defendUntil && Math.random() < 0.45) {
          ahead.targetOffset = Math.max(-2.6, Math.min(2.6, ahead.lineOffset + side * 1.3));
          ahead.defendUntil = race.clock + 3;
        }
      }
      if (!v.attack && race.clock > v.defendUntil && race.clock > 4) v.targetOffset = v.prefOffset;
    }

    for (const v of vehicles) {
      if (v.inPit || v.pitstop) { v.slip = 0; v.dirtyAir = 0; }
      const step = 1.6 * delta;
      v.lineOffset += Math.max(-step, Math.min(step, v.targetOffset - v.lineOffset));
    }
  }

  // One simulation step of `delta` seconds
  race.step = function (delta) {
    if (race.finished) return;
    if (!race.started) {
      entityManager.update(0);
      vehicles.forEach(vehicle => { vehicle.maxSpeed = 0; });
      return;
    }
    race.clock += delta;
    entityManager.update(delta);
    racecraft(delta);

    for (const vehicle of vehicles) {
      tyreWear(vehicle, delta);

      // Pace on track: tyre-limited speed, then the car and driver, the tow and the turbulence
      vehicle.pace = vehicle.maxSpeed * vehicle.skill;
      if (!vehicle.inPit) {
        vehicle.maxSpeed = vehicle.pace + vehicle.slip * 1.9 - vehicle.dirtyAir * 0.7;
      }

      const threshold = 5;
      // Entering the pit lane
      if (vehicle.position.distanceTo(startPosition) < threshold && !vehicle.inPit) {
        vehicle.maxSpeed = vehicle.pitSpeed;
        vehicle.inPit = true;
        vehicle.outPit = false;
        emit('pitEntry', vehicle);
      }

      if (vehicle.inPit) pitBox(vehicle, delta);

      // Leaving the pit lane: rejoin the racing line
      if (vehicle.position.distanceTo(endPosition) < threshold && !vehicle.outPit && vehicle.pitPhase !== 'stopped') {
        vehicle.maxSpeed = vehicle.speedForPit;
        vehicle.path.clear();
        for (const point of vehicle.originalPath._waypoints) {
          vehicle.path.add(new YUKA.Vector3(point.x, point.y, point.z));
        }
        vehicle.pitstop = false;
        if (vehicle.pitstopTyre) {
          // Safety net: if the box was somehow missed, the tyres are still changed
          vehicle.tyre = vehicle.pitstopTyre;
          vehicle.pitstopTyre = 0;
          vehicle.tyreLaps = 0;
          vehicle.pitStops++;
        }
        vehicle.boxIndex = undefined;
        vehicle.pitPhase = null;
        vehicle.path.advance();
        vehicle.inPit = false;
        vehicle.outPit = true;
        vehicle.lineOffset = 0;
        vehicle.targetOffset = vehicle.prefOffset;
        // The pit lane rejoins past the start/finish line, so the lap that passed through it counts here
        completeLap(vehicle);
        emit('pitExit', vehicle);
      }

      // Crossing the start/finish line
      if (vehicle.path._index === 0 && !vehicle.crossedFinishLine) {
        completeLap(vehicle);
        vehicle.crossedFinishLine = true;
        if (vehicle.inPit === false) { pitStopDecision(vehicle); }
      }
      if (vehicle.path._index !== 0) {
        vehicle.crossedFinishLine = false;
      }
    }

    const leader = vehicles.reduce((a, b) => (b.lapNumber > a.lapNumber ? b : a));
    if (leader.lapNumber >= TOTAL_LAPS) {
      race.finished = true;
      race.winner = leader;
      emit('finish', leader);
    }
  };

  return race;
}
