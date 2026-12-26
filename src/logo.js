// Dibuja el icono de la app en 3D: un anillo que se abre y sale hacia arriba como una flecha.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
window.renderLogo = (v = 0, scale = 1) => {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(1024, 1024, false); r.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const bg = document.createElement('canvas'); bg.width = bg.height = 512;
  const x = bg.getContext('2d'), g = x.createRadialGradient(170, 110, 20, 256, 256, 420);
  const [c1, c2] = [['#5f8bff', '#1b3fd6'], ['#1d2740', '#070a12']][v];
  g.addColorStop(0, c1); g.addColorStop(1, c2); x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  scene.background = new THREE.CanvasTexture(bg); scene.background.colorSpace = THREE.SRGBColorSpace;
  scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.55;
  const l = new THREE.DirectionalLight(0xffffff, 1.7); l.position.set(-3, 5, 5); scene.add(l);
  const mat = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.25, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.1 });
  const ext = { depth: 0.42, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.08, bevelSegments: 10, curveSegments: 96 };
  const group = new THREE.Group();
  const R = 1.42, W = 0.27, A = 0.42 * Math.PI, B = 2.02 * Math.PI;
  const ring = new THREE.Shape();
  ring.absarc(0, 0, R + W, A, B); ring.absarc(0, 0, R - W, B, A, true); ring.closePath();
  group.add(new THREE.Mesh(new THREE.ExtrudeGeometry(ring, ext), mat(v ? '#4d7dff' : '#ffffff')));
  const p = new THREE.Shape(), w = 0.25; // flecha en su propio eje, luego se gira 45°
  [[-w, -1.05], [w, -1.05], [w, 0.75], [0.72, 0.75], [0, 1.6], [-0.72, 0.75], [-w, 0.75]].forEach(([a, b], i) => (i ? p.lineTo(a, b) : p.moveTo(a, b)));
  p.closePath();
  const arrow = new THREE.Mesh(new THREE.ExtrudeGeometry(p, ext), mat('#ffb02e'));
  arrow.rotation.z = -Math.PI / 4; arrow.position.set(0.52, 0.52, 0.3);
  group.add(arrow);
  group.position.set(-0.12, -0.12, 0); group.rotation.set(-0.3, 0.34, 0);
  group.scale.setScalar(scale);
  scene.add(group);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50); cam.position.z = 9.9;
  r.render(scene, cam);
  return r.domElement;
};
