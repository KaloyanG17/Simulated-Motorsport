// Race simulation: YUKA driving and the Brain.js pit-stop strategy.
// Pure simulation (no rendering), so the race page and Node scripts can both run it.
// The driving and strategy logic is the original dissertation logic, moved here from
// race/main.js so the UI can drive it at different speeds and listen to its events.
import * as YUKA from 'yuka';
import * as brain from 'brain.js';
import * as track from '../trackPaths.js';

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

function createYukaCar({ maxSpeed, pitSpeed, team, startPos, track, tyre }) {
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

  vehicle.steering.add(new YUKA.FollowPathBehavior(vehicle.path, 4));
  vehicle.steering.add(new YUKA.OnPathBehavior(vehicle.path));
  vehicle.rotateTo(vehicle.path.current(), true);
  return vehicle;
}

// Creates a race on one of the tracks. `on` takes event callbacks:
// The trained network JSON is passed in so this module also runs under Node.
// lap(vehicle, lapTime), strategy(vehicle, decision), pitEntry(vehicle), pitExit(vehicle), finish(winner)
export function createRace(trackKey, networkJSON, on = {}) {
  // The trained network is loaded once per race and reused for every decision
  const net = new brain.NeuralNetwork();
  net.fromJSON(networkJSON);
  const TRACK = (TRACKS[trackKey] || TRACKS.path1).path;
  const emit = (name, ...args) => on[name] && on[name](...args);

  const entityManager = new YUKA.EntityManager();
  const vehicles = GRID.map(([team, compound], i) => {
    const v = createYukaCar({ maxSpeed: 30, pitSpeed: 10, team, startPos: i + 1, track: TRACK, tyre: tyre(compound) });
    v.pitStops = 0;
    v.tyreLaps = 0;
    v.startTyre = v.tyre.name;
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

  const race = { vehicles, entityManager, clock: 0, started: false, finished: false, winner: null, trackPath: TRACK, laps: RACE_LAPS };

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
        for (let point of PITSTOP) {
          vehicle.path.add(new YUKA.Vector3(point.x, point.y, point.z));
        }
        vehicle.pitstop = true;
        vehicle.pitstopTyre = nextTyre;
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

    for (const vehicle of vehicles) {
      tyreWear(vehicle, delta);

      const threshold = 5;
      // Entering the pit lane
      if (vehicle.position.distanceTo(startPosition) < threshold && !vehicle.inPit) {
        vehicle.maxSpeed = vehicle.pitSpeed;
        vehicle.inPit = true;
        vehicle.outPit = false;
        emit('pitEntry', vehicle);
      }

      // Leaving the pit lane: fit the new tyres and rejoin the racing line
      if (vehicle.position.distanceTo(endPosition) < threshold && !vehicle.outPit) {
        vehicle.maxSpeed = vehicle.speedForPit;
        vehicle.path.clear();
        for (const point of vehicle.originalPath._waypoints) {
          vehicle.path.add(new YUKA.Vector3(point.x, point.y, point.z));
        }
        vehicle.pitstop = false;
        vehicle.tyre = vehicle.pitstopTyre;
        vehicle.pitstopTyre = 0;
        vehicle.path.advance();
        vehicle.inPit = false;
        vehicle.outPit = true;
        vehicle.pitStops++;
        vehicle.tyreLaps = 0;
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
