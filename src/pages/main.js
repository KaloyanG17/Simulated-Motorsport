// Home page background: two of the race cars on the circuit, with a slow camera drift.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader';

const canvas = document.querySelector('#bg');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050816');
scene.fog = new THREE.Fog('#050816', 30, 140);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 2000);

scene.add(new THREE.AmbientLight(0xffffff, 0.9));
scene.add(new THREE.HemisphereLight(0xb9a6ff, 0x0b2a22, 0.9));
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(6, 10, 8);
scene.add(key);
const rim = new THREE.DirectionalLight(0x915eff, 2.5);
rim.position.set(-8, 4, -10);
scene.add(rim);

const draco = new DRACOLoader();
draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader();
loader.setDRACOLoader(draco);

// The same generic car the race uses, painted in the portfolio colours
const TYRES = ['imagetostl_mesh17', 'imagetostl_mesh80', 'imagetostl_mesh79', 'imagetostl_mesh81'];
const cars = new THREE.Group();
scene.add(cars);
loader.load('./assets/car.glb', (gltf) => {
  const base = gltf.scene;
  const box = new THREE.Box3().setFromObject(base);
  const size = box.getSize(new THREE.Vector3());
  const scale = 5 / Math.max(size.x, size.z);
  const black = new THREE.MeshStandardMaterial({ color: '#0b0b12', roughness: 0.6 });
  [
    { color: '#915eff', pos: [1.2, 0, 0], rot: -0.55 },
    { color: '#00cea8', pos: [5.2, 0, -4.2], rot: -0.5 },
  ].forEach(({ color, pos, rot }) => {
    const car = base.clone(true);
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 });
    car.traverse((c) => { if (c.isMesh) c.material = TYRES.includes(c.name) ? black : paint; });
    car.scale.setScalar(scale);
    car.position.set(pos[0], -box.min.y * scale, pos[2]);
    car.rotation.y = rot;
    cars.add(car);
  });
});

loader.load('./assets/track2.glb', (gltf) => {
  const model = gltf.scene;
  model.position.set(0, -4, 202);
  scene.add(model);
});

function frame() {
  const narrow = window.innerWidth < 640;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.position.set(narrow ? 3 : -1.5, narrow ? 4.5 : 3.2, narrow ? 15 : 11);
  camera.updateProjectionMatrix();
}
frame();

const look = new THREE.Vector3();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  const narrow = window.innerWidth < 640;
  const baseX = narrow ? 3 : -1.5;
  camera.position.x = baseX + Math.sin(t * 0.15) * 1.2;
  camera.position.y = (narrow ? 4.5 : 3.2) + Math.sin(t * 0.21) * 0.25;
  look.set(narrow ? 3 : 1, 0.6, -1.8);
  camera.lookAt(look);
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  frame();
});
