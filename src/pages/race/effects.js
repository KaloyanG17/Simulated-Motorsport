// 3D race effects: slipstream streaks around towed cars, and pit boxes with crews that
// run out and change the tyres while a car is stopped.
import * as THREE from 'three';
import { team } from '../teams.js';

const STREAKS = 12;

// Air streaks that rush past a car while it is in another car's slipstream
export function createSlipstream(model, size) {
  const positions = new Float32Array(STREAKS * 6);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xbff3ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const lines = new THREE.LineSegments(geom, mat);
  lines.frustumCulled = false;
  lines.visible = false;
  model.add(lines);

  // Each streak runs along one side of the car or over the top, at its own height and phase
  const seeds = Array.from({ length: STREAKS }, (_, i) => {
    const side = i % 3 === 2 ? 0 : (i % 3 === 0 ? -1 : 1);
    return {
      x: side === 0 ? (Math.random() - 0.5) * size.w * 0.5 : side * size.w * (0.6 + Math.random() * 0.35),
      y: side === 0 ? size.h * (1.1 + Math.random() * 0.4) : size.h * (0.2 + Math.random() * 0.7),
      phase: Math.random(),
      len: size.l * (0.25 + Math.random() * 0.3),
      rate: 1.6 + Math.random() * 1.2,
    };
  });

  let t = 0;
  return {
    update(dt, strength, speedFactor) {
      const target = Math.min(1, strength * 1.4);
      mat.opacity += (target * 0.75 - mat.opacity) * Math.min(1, dt * 6);
      lines.visible = mat.opacity > 0.02;
      if (!lines.visible) return;
      t += dt * speedFactor;
      const front = size.l * 0.9;
      const span = size.l * 2.4;
      seeds.forEach((s, i) => {
        const p = (s.phase + t * s.rate) % 1;
        const z0 = front - p * span; // streak head moves from the nose towards the tail
        positions.set([s.x, s.y, z0, s.x, s.y, z0 - s.len], i * 6);
      });
      geom.attributes.position.needsUpdate = true;
    },
  };
}

// Pit boxes: a painted box and a four-person crew per team
export function createPitBoxes(scene, race, size) {
  const crewH = size.l * 0.2;
  const bodyGeo = new THREE.CapsuleGeometry(crewH * 0.2, crewH * 0.5, 4, 8);
  const headGeo = new THREE.SphereGeometry(crewH * 0.17, 10, 8);
  const helmet = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe28a });
  const sparkGeo = new THREE.SphereGeometry(crewH * 0.12, 8, 6);
  const boxes = [];

  for (const key of race.teams) {
    const box = race.boxes[key];
    const colour = new THREE.Color(team(key).hex);
    const group = new THREE.Group();
    group.position.set(box.x, 0.05, box.z);
    scene.add(group);

    // Painted box on the pit-lane floor
    const w = size.l * 1.6;
    const d = size.w * 2.2;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.16, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    group.add(floor);
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d)),
      new THREE.LineBasicMaterial({ color: colour }),
    );
    edge.rotation.x = -Math.PI / 2;
    edge.position.y = 0.02;
    group.add(edge);

    const bodyMat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6 });
    const crew = [];
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = crewH * 0.45;
      const head = new THREE.Mesh(headGeo, helmet);
      head.position.y = crewH * 0.95;
      const spark = new THREE.Mesh(sparkGeo, sparkMat);
      spark.position.set(0, crewH * 0.25, 0);
      spark.visible = false;
      m.add(body, head, spark);
      // Idle spot: lined up in front of the garage
      const home = new THREE.Vector3(box.x + (k - 1.5) * crewH * 0.9, 0, box.z + d * 0.5 + crewH * 0.3);
      m.position.copy(home);
      scene.add(m);
      crew.push({ m, spark, home, target: new THREE.Vector3() });
    }
    boxes.push({ key, box, crew });
  }

  // Wheel positions in car space: front/rear, left/right
  const wheels = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
  const local = new THREE.Vector3();
  let t = 0;

  return {
    update(dt, carModels) {
      t += dt;
      const k = 1 - Math.exp(-dt * 9);
      for (const { box, crew } of boxes) {
        const car = box.busy;
        const working = car && car.pitPhase === 'stopped' && car.stopLeft !== null;
        const model = working ? carModels.get(car) : null;
        crew.forEach((c, i) => {
          if (model) {
            const [sx, sz] = wheels[i];
            local.set(sx * size.w * 0.95, 0, sz * size.l * 0.32);
            c.target.copy(local).applyMatrix4(model.matrix);
            c.target.y = 0;
            // Wheel guns spark through the first part of the stop
            const busyPart = car.stopLeft > car.stopTotal * 0.3;
            c.spark.visible = busyPart && Math.sin(t * 40 + i * 1.7) > 0.2;
          } else {
            c.target.copy(c.home);
            c.spark.visible = false;
          }
          c.m.position.lerp(c.target, k);
          // Face the car while working, the pit lane while waiting
          if (model) c.m.lookAt(model.matrix.elements[12], 0, model.matrix.elements[14]);
          else c.m.lookAt(c.m.position.x, 0, c.m.position.z - 1);
        });
      }
    },
  };
}
