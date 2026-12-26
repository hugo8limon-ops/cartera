// Anillo 3D de la cartera: cada tramo es una inversión, con su color y su peso real.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const TAU = Math.PI * 2, OUT = 1.5, IN = 1.16, GAP = 0.09;

function arc(from, to, full) {
  const s = new THREE.Shape();
  if (full) {
    s.absarc(0, 0, OUT, 0, TAU);
    s.holes.push(new THREE.Path().absarc(0, 0, IN, 0, TAU, true));
  } else {
    s.absarc(0, 0, OUT, from, to);
    s.absarc(0, 0, IN, to, from, true);
    s.closePath();
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.24, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 6, curveSegments: 72 });
  g.translate(0, 0, -0.12);
  return g;
}

export function createRing(canvas, onPick) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.5;
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(-3, 4, 5);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
  camera.position.z = 7.1;
  const tilt = new THREE.Group(), spin = new THREE.Group();
  tilt.add(spin); scene.add(tilt);

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let sig = '', active = false, seen = true, raf = 0, last = 0, t = 0, intro = 0, vel = 0, drag = null, tx = 0;

  function set(items) {
    const next = items.map((i) => `${i.id}:${Math.round(i.share * 200)}`).join('|');
    if (next === sig) return;
    sig = next;
    for (const m of spin.children) { m.geometry.dispose(); m.material.dispose(); }
    spin.clear();
    const min = 0.03, total = items.reduce((a, i) => a + Math.max(i.share, min), 0);
    let at = Math.PI * 0.62;
    for (const i of items) {
      const size = (Math.max(i.share, min) / total) * TAU, one = items.length === 1;
      const mesh = new THREE.Mesh(arc(at + GAP / 2, at + size - GAP / 2, one),
        new THREE.MeshPhysicalMaterial({ color: i.color, roughness: 0.32, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12 }));
      mesh.userData.id = i.id;
      spin.add(mesh);
      at += size;
    }
    draw(0);
  }
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    draw(0);
  }
  function draw(dt) {
    t += dt;
    intro = calm.matches ? 1 : Math.min(1, intro + dt / 1.1);
    const e = 1 - Math.pow(1 - intro, 4);
    if (!drag) {
      vel *= Math.exp(-dt * 2.2);
      spin.rotation.z += (vel + (calm.matches ? 0 : 0.1)) * dt;
      tx *= Math.exp(-dt * 1.5);
    }
    const sway = calm.matches ? 0 : 1;
    tilt.rotation.x = -0.52 - (1 - e) * 1.1 + Math.sin(t * 0.6) * 0.05 * sway;
    tilt.rotation.y = 0.2 + tx + Math.sin(t * 0.45) * 0.1 * sway + (1 - e) * 1.4;
    tilt.scale.setScalar(0.7 + 0.3 * e);
    renderer.render(scene, camera);
  }
  function loop(now) {
    raf = 0;
    if (!active || !seen || document.hidden) return;
    draw(Math.min(0.05, (now - last) / 1000));
    last = now;
    raf = requestAnimationFrame(loop);
  }
  const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };

  const ray = new THREE.Raycaster();
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, moved: 0, at: e.timeStamp }; vel = 0; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dt = Math.max(1, e.timeStamp - drag.at) / 1000;
    drag.x = e.clientX; drag.at = e.timeStamp; drag.moved += Math.abs(dx);
    spin.rotation.z += dx * 0.009;
    tx = Math.max(-0.35, Math.min(0.35, tx + dx * 0.002));
    vel = Math.max(-9, Math.min(9, (dx * 0.009) / dt));
  });
  canvas.addEventListener('pointerup', (e) => {
    const tap = drag && drag.moved < 6; drag = null;
    if (!tap) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const hit = ray.intersectObjects(spin.children)[0];
    if (hit) onPick(hit.object.userData.id);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  new ResizeObserver(size).observe(canvas);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) start(); }).observe(canvas);
  document.addEventListener('visibilitychange', start);
  size();
  return { set, active(on) { if (on === active) return; active = on; if (on) { intro = 0; start(); } } };
}
