// viewer.js: the public page (kollektive-kugel.de), no login.
// The sphere in the filling view, everyone's designs, and the "Abwicklung":
// the sphere unfolds along the hinges of the net in net.js (drawn after
// Buckminster Fuller's Dymaxion map) until it lies flat.
// The editable version with login and upload is edit/ (edit/main.js).

import * as THREE from 'three';
import { buildTiles } from './geodesic.js';
import { NET } from './net.js';
import { SUPABASE_URL, SUPABASE_KEY, PAGE_TITLE, VIEW_SUBTITLE, PAGE_FOOTER } from './config.js';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const COLORS = {
  small: 0xbab3e3,       // light violet: Typ 2
  large: 0xe4e1f3,       // pale lavender: Typ 1
  core: 0xffffff,        // white between the fillings
  frameLine: 0x8f86c8,   // panel edges on the sphere
  ink: 0x1f1b3a,
};
const SPHERE_RADIUS_MM = 600;    // built sphere: Ø 1200 mm
const FILLING_INSET_MM = 15;     // the filling sits this far inside every panel edge
const TILT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.32);

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const IDLE_SPEED = reduceMotion ? 0 : 0.22;            // rad/s around the sphere's axis
const FOLD_SECONDS = reduceMotion ? 0.001 : 3.6;       // sphere ⇄ net, turn included
const FOLD_TURN = 0.26;                                // first part: turn the north pole to the front
const ZOOM = { min: 1, maxSphere: 4, maxNet: 10, step: 1.6 };
const NET_MARGIN = 1.06;

const demoMode = !SUPABASE_URL || !SUPABASE_KEY;

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const toastEl = $('toast');
const labelsToggle = $('toggle-labels');
const edgesToggle = $('toggle-edges');
const panelsToggle = $('toggle-panels');
const sphereButton = $('show-sphere');
const netButton = $('show-net');

$('title').textContent = PAGE_TITLE;
$('subtitle').textContent = VIEW_SUBTITLE;
$('footer').textContent = PAGE_FOOTER;
document.title = PAGE_TITLE;

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.domElement.setAttribute('aria-hidden', 'true');
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

scene.add(new THREE.HemisphereLight(0xffffff, 0x8f86c8, 1.5));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.7);
keyLight.position.set(-2.5, 3, 4);
scene.add(keyLight);

// The sphere: turned by `orient` while it is a sphere; while it unfolds, moved
// and turned so that the net ends up flat in the picture plane.
const sphere = new THREE.Group();
scene.add(sphere);

const tiles = buildTiles();
const tileByCode = new Map(tiles.map((t, i) => [t.code, i]));
const tileIndex = (icoFace, subFace) => tiles.findIndex((t) => t.icoFace === icoFace && t.subFace === subFace);

// Incircle of a triangle: where a label has the most room.
function incircle([A, B, C]) {
  const a = B.distanceTo(C), b = C.distanceTo(A), c = A.distanceTo(B);
  const center = new THREE.Vector3()
    .addScaledVector(A, a).addScaledVector(B, b).addScaledVector(C, c)
    .divideScalar(a + b + c);
  const s = (a + b + c) / 2;
  const area = Math.sqrt(s * (s - a) * (s - b) * (s - c));
  return { center, radius: area / s };
}

// The panel with every edge moved inwards by `d`: scaled about its incentre.
function insetTriangle(verts, d) {
  const { center, radius } = incircle(verts);
  const s = (radius - d) / radius;
  return verts.map((v) => v.clone().sub(center).multiplyScalar(s).add(center));
}

const fillings = tiles.map((t) => insetTriangle(t.vertices, FILLING_INSET_MM / SPHERE_RADIUS_MM));

// One node per panel, so each can swing about its hinge. Everything that
// belongs to a panel (filling, design) hangs on its node, in sphere coordinates.
const fillingMaterials = {
  1: new THREE.MeshStandardMaterial({ color: COLORS.large, roughness: 0.78, metalness: 0, side: THREE.DoubleSide }),
  2: new THREE.MeshStandardMaterial({ color: COLORS.small, roughness: 0.78, metalness: 0, side: THREE.DoubleSide }),
};
// The frame: a white band between the panel edge and the filling, so the
// sphere reads closed (also at its outline). Fades out as the sphere unfolds:
// the net shows the fillings only, like the drawing.
const frameMaterial = new THREE.MeshStandardMaterial({
  color: COLORS.core, roughness: 1, metalness: 0, side: THREE.DoubleSide, transparent: true,
});

function flatGeometry(points, normal) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(
    points.flatMap(() => normal.toArray()), 3));
  return geometry;
}

// Outline of every filling, like the frame lines; just above the designs,
// below the labels. Stays in the net.
const fillingLineMaterial = new THREE.LineBasicMaterial({ color: COLORS.frameLine });

const frameBands = [];
const nodes = tiles.map((t, i) => {
  const node = new THREE.Group();
  node.matrixAutoUpdate = false;
  node.add(new THREE.Mesh(flatGeometry(fillings[i], t.normal), fillingMaterials[t.type]));
  const lift = t.normal.clone().multiplyScalar(0.003);
  const outline = fillings[i].map((v) => v.clone().add(lift));
  node.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline), fillingLineMaterial));
  const F = t.vertices, f = fillings[i];
  const band = new THREE.Mesh(flatGeometry([0, 1, 2].flatMap((k) => {
    const n = (k + 1) % 3;
    return [F[k], F[n], f[n], F[k], f[n], f[k]];
  }), t.normal), frameMaterial);
  frameBands.push(band);
  node.add(band);
  sphere.add(node);
  return node;
});

const coreMaterial = new THREE.MeshStandardMaterial({ color: COLORS.core, roughness: 1, transparent: true });
const core = new THREE.Mesh(new THREE.SphereGeometry(0.94, 48, 32), coreMaterial);
sphere.add(core);

// Thin lines along the panel edges, so the frames still read on the sphere.
const frameLines = (() => {
  const seen = new Set();
  const key = (v) => v.toArray().map((x) => x.toFixed(4)).join(',');
  const points = [];
  for (const t of tiles) {
    for (let k = 0; k < 3; k++) {
      const a = t.vertices[k], b = t.vertices[(k + 1) % 3];
      const id = [key(a), key(b)].sort().join('|');
      if (seen.has(id)) continue;
      seen.add(id);
      points.push(a.clone().multiplyScalar(1.0015), b.clone().multiplyScalar(1.0015));
    }
  }
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: COLORS.frameLine, transparent: true }),
  );
})();
sphere.add(frameLines);

// ---------------------------------------------------------------------------
// Unfolding
// Every panel hangs on its parent panel in the net (net.js) by their shared
// edge. Unfolded by u (0 = sphere, 1 = flat), each panel turns about that
// edge by u times the angle between the two panels, on top of its parent.
// ---------------------------------------------------------------------------

const unfolding = (() => {
  const children = tiles.map(() => []);
  NET.parent.forEach((p, i) => { if (p >= 0) children[p].push(i); });
  const order = [NET.root];
  for (let k = 0; k < order.length; k++) order.push(...children[order[k]]);
  if (order.length !== tiles.length) console.warn('net.js does not reach every panel');

  const hinges = tiles.map((t, i) => {
    const p = NET.parent[i];
    if (p < 0) return null;
    const shared = t.vertices.filter((v) => tiles[p].vertices.some((w) => w.distanceTo(v) < 1e-6));
    const axis = new THREE.Vector3().subVectors(shared[1], shared[0]).normalize();
    const n = t.normal, np = tiles[p].normal;
    const angle = Math.atan2(new THREE.Vector3().crossVectors(n, np).dot(axis), n.dot(np));
    return { point: shared[0], axis, angle };
  });
  return { order, hinges };
})();

const hingeMatrix = new THREE.Matrix4();
const hingeShift = new THREE.Vector3();

function setUnfold(u) {
  for (const i of unfolding.order) {
    const node = nodes[i], hinge = unfolding.hinges[i];
    if (!hinge) { node.matrix.identity(); continue; }
    // Turn about the line through hinge.point: R · (x − p) + p
    hingeMatrix.makeRotationAxis(hinge.axis, hinge.angle * u);
    hingeShift.copy(hinge.point).applyMatrix4(hingeMatrix);
    hingeMatrix.setPosition(hinge.point.x - hingeShift.x, hinge.point.y - hingeShift.y, hinge.point.z - hingeShift.z);
    node.matrix.multiplyMatrices(nodes[NET.parent[i]].matrix, hingeMatrix);
  }
  sphere.updateMatrixWorld(true);
}

// Where the flat net goes: the root panel laid onto its place in the drawing,
// the drawing centred on the origin, seen from the front (+z), 1 unit = 600 mm.
const flat = (() => {
  const xs = NET.corners.flat().map((p) => p[0]), ys = NET.corners.flat().map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const toWorld = ([x, y]) => new THREE.Vector3((x - cx) / SPHERE_RADIUS_MM, (y - cy) / SPHERE_RADIUS_MM, 0);

  const t = tiles[NET.root];
  const n = NET.corners[NET.root].map(toWorld);
  const e1 = new THREE.Vector3().subVectors(t.vertices[1], t.vertices[0]).normalize();
  const f1 = new THREE.Vector3().subVectors(n[1], n[0]).normalize();
  const Z = new THREE.Vector3(0, 0, 1);
  const from = new THREE.Matrix4().makeBasis(e1, new THREE.Vector3().crossVectors(t.normal, e1), t.normal);
  const to = new THREE.Matrix4().makeBasis(f1, new THREE.Vector3().crossVectors(Z, f1), Z);
  const rotation = new THREE.Quaternion().setFromRotationMatrix(to.multiply(from.transpose()));
  const position = n[0].clone().sub(t.vertices[0].clone().applyQuaternion(rotation));

  return {
    rotation,
    position,
    width: (Math.max(...xs) - Math.min(...xs)) / SPHERE_RADIUS_MM,
    height: (Math.max(...ys) - Math.min(...ys)) / SPHERE_RADIUS_MM,
    toWorld,
  };
})();

// Each panel's place in the flat net (world space), for the net's labels.
// Also checks that the unfolding lands on the drawing.
const flatMatrices = (() => {
  const place = new THREE.Matrix4().compose(flat.position, flat.rotation, new THREE.Vector3(1, 1, 1));
  setUnfold(1);
  const matrices = nodes.map((node) => place.clone().multiply(node.matrix));
  let worst = 0;
  tiles.forEach((t, i) => t.vertices.forEach((v, k) => {
    worst = Math.max(worst, v.clone().applyMatrix4(matrices[i]).distanceTo(flat.toWorld(NET.corners[i][k])));
  }));
  if (worst * SPHERE_RADIUS_MM > 1) console.warn(`Net off the drawing by ${(worst * SPHERE_RADIUS_MM).toFixed(1)} mm`);
  setUnfold(0);
  return matrices;
})();
const flatFillings = fillings.map((verts, i) => verts.map((v) => v.clone().applyMatrix4(flatMatrices[i])));

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

const view = { sphereDistance: 5, netDistance: 12, pan: new THREE.Vector2() };

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  view.sphereDistance = 1.2 / (tan * Math.min(1, camera.aspect));
  view.netDistance = NET_MARGIN * Math.max(flat.height / 2 / tan, flat.width / 2 / (tan * camera.aspect));
  camera.updateProjectionMatrix();
  applyFold();
}

new ResizeObserver(resize).observe(stage);

// ---------------------------------------------------------------------------
// Sphere ⇄ net
// fold.p runs from 0 (sphere) to 1 (net): first the sphere turns its north
// pole to the front, then it unfolds while the camera backs off.
// ---------------------------------------------------------------------------

const orient = TILT.clone();                   // the sphere's orientation while it is a sphere
const fold = { p: 0, target: 0, from: new THREE.Quaternion() };
const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);

function applyFold() {
  const turn = smooth(clamp01(fold.p / FOLD_TURN));
  const u = smooth(clamp01((fold.p - FOLD_TURN) / (1 - FOLD_TURN)));
  if (fold.p === 0) {
    sphere.quaternion.copy(orient);
  } else {
    sphere.quaternion.slerpQuaternions(fold.from, flat.rotation, turn);
  }
  sphere.position.copy(flat.position).multiplyScalar(u);
  setUnfold(u);

  const coreOpacity = 1 - clamp01(u / 0.2);
  coreMaterial.opacity = coreOpacity;
  core.visible = coreOpacity > 0;
  frameLines.material.opacity = 1 - clamp01(u / 0.12);
  frameLines.visible = frameLines.material.opacity > 0;
  frameMaterial.opacity = 1 - clamp01(u / 0.2);
  for (const band of frameBands) band.visible = frameMaterial.opacity > 0;

  camera.position.set(
    view.pan.x * u,
    view.pan.y * u,
    view.sphereDistance + (view.netDistance - view.sphereDistance) * u,
  );
  showOverlays();
}

function showView(net) {
  fold.target = net ? 1 : 0;
  if (net && fold.p === 0) {
    fold.from.copy(orient);
    view.pan.set(0, 0);
  }
  zoomTo(ZOOM.min);
  zoomAnchor = null;
  sphereButton.setAttribute('aria-pressed', String(!net));
  netButton.setAttribute('aria-pressed', String(net));
}

sphereButton.addEventListener('click', () => showView(false));
netButton.addEventListener('click', () => showView(true));

// ---------------------------------------------------------------------------
// Overlays: panel labels and edge lengths. Two sets: on the sphere (turning
// with it) and in the flat net (upright). Each shows only when the sphere or
// the net is at rest.
// ---------------------------------------------------------------------------

const FONT = "'Titillium Web', 'Segoe UI', system-ui, sans-serif";
const overlayOn = { labels: false, edges: false };
const overlays = new Map();              // 'labels:sphere' → THREE.Group, built on first use

function placeFlat(mesh, position, normal, up) {
  const right = new THREE.Vector3().crossVectors(up, normal).normalize();
  const top = new THREE.Vector3().crossVectors(normal, right);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, top, normal));
  mesh.position.copy(position);
}

function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// On the sphere: T / G / F on each filling, its top towards the group's tip.
// In the net: the same, upright.
function buildPanelLabels(where) {
  const group = new THREE.Group();
  const plane = new THREE.PlaneGeometry(1, 1);
  tiles.forEach((t, i) => {
    const map = canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#1f1b3a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 38px ${FONT}`;
      [`T${t.type}`, `G${t.icoFace}`, `F${t.subFace}`]
        .forEach((line, k) => ctx.fillText(line, w / 2, h / 2 + (k - 1) * 38));
    });
    const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    const net = where === 'net';
    const { center, radius } = incircle(net ? flatFillings[i] : fillings[i]);
    mesh.scale.set(radius * 1.5, radius * 1.5, 1);
    const normal = net ? Z_AXIS : t.normal;
    placeFlat(mesh, center.addScaledVector(normal, 0.004), normal, net ? Y_AXIS : t.up);
    group.add(mesh);
  });
  return group;
}

const edgeMaterials = new Map();          // mm → material

function edgeMaterial(mm) {
  if (!edgeMaterials.has(mm)) {
    const map = canvasTexture(160, 70, (ctx, w, h) => {
      ctx.fillStyle = '#f9f8fd';
      ctx.strokeStyle = '#6132d2';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(3, 3, w - 6, h - 6, (h - 6) / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1f1b3a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 44px ${FONT}`;
      ctx.fillText(String(mm), w / 2, h / 2 + 2);
    });
    edgeMaterials.set(mm, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  }
  return edgeMaterials.get(mm);
}

// One label per edge of every filling, as it gets cut, readable from below.
function buildEdgeLabels(where) {
  const group = new THREE.Group();
  const plane = new THREE.PlaneGeometry(0.105, 0.045);
  const net = where === 'net';
  tiles.forEach((t, i) => {
    const verts = net ? flatFillings[i] : fillings[i];
    const normal = net ? Z_AXIS : t.normal;
    for (let k = 0; k < 3; k++) {
      const a = verts[k], b = verts[(k + 1) % 3];
      const mm = Math.round(a.distanceTo(b) * SPHERE_RADIUS_MM);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const along = b.clone().sub(a).normalize();
      const up = new THREE.Vector3().crossVectors(normal, along);
      if (up.y < 0 || (Math.abs(up.y) < 1e-6 && up.x > 0)) up.negate();   // keep the text upright
      const mesh = new THREE.Mesh(plane, edgeMaterial(mm));
      placeFlat(mesh, mid.addScaledVector(normal, 0.006), normal, up);
      group.add(mesh);
    }
  });
  return group;
}

let fontReady = false;

// 'sphere' or 'net' while at rest, null while folding.
const restingAt = () => (atRest(0) ? 'sphere' : atRest(1) ? 'net' : null);

// Builds the overlays switched on for where we are (once the font is there).
async function refreshOverlays() {
  const where = restingAt();
  const missing = where ? Object.keys(overlayOn).filter((name) => overlayOn[name] && !overlays.has(`${name}:${where}`)) : [];
  if (missing.length && !fontReady) {
    await document.fonts.load(`700 40px ${FONT}`).catch(() => {});
    fontReady = true;
  }
  for (const name of missing) {
    const id = `${name}:${where}`;
    if (overlays.has(id)) continue;
    const group = name === 'labels' ? buildPanelLabels(where) : buildEdgeLabels(where);
    overlays.set(id, group);
    (where === 'sphere' ? sphere : scene).add(group);
  }
  showOverlays();
}

function showOverlays() {
  const at = restingAt();
  for (const [id, group] of overlays) {
    const [name, where] = id.split(':');
    group.visible = overlayOn[name] && where === at;
  }
}

function toggleOverlay(name, button) {
  overlayOn[name] = !overlayOn[name];
  button.setAttribute('aria-pressed', String(overlayOn[name]));
  refreshOverlays();
}

labelsToggle.addEventListener('click', () => toggleOverlay('labels', labelsToggle));
edgesToggle.addEventListener('click', () => toggleOverlay('edges', edgesToggle));

// ---------------------------------------------------------------------------
// Designs: the students' images on the fillings ("Panels laden")
// ---------------------------------------------------------------------------

const designs = {
  on: false,
  loading: false,
  committed: new Map(),      // tile index → { texture, updatedAt }
  meshes: new Map(),         // tile index → mesh, built on first use
};

// A filling as the design image sees it: the base (the edge whose length
// differs from the other two) along the bottom edge of the image, the apex at
// the middle of the top edge, left and right as seen from outside the sphere.
// Same as designCorners() in edit/main.js.
function designCorners(i) {
  const verts = fillings[i];
  const side = (k) => verts[(k + 1) % 3].distanceTo(verts[(k + 2) % 3]);
  const odd = (k) => Math.abs(side(k) - (side((k + 1) % 3) + side((k + 2) % 3)) / 2);
  const a = [0, 1, 2].reduce((best, k) => (odd(k) > odd(best) ? k : best), 0);
  const apex = verts[a];
  let left = verts[(a + 1) % 3], right = verts[(a + 2) % 3];
  const mid = left.clone().add(right).multiplyScalar(0.5);
  const up = apex.clone().sub(mid);
  if (left.clone().sub(mid).dot(new THREE.Vector3().crossVectors(up, tiles[i].normal)) > 0) {
    [left, right] = [right, left];
  }
  return { apex, left, right };
}

// Textures are uploaded with flipY off, so v = 0 is the top row of the image.
function designMesh(i) {
  if (!designs.meshes.has(i)) {
    const t = tiles[i];
    const { apex, left, right } = designCorners(i);
    const lift = t.normal.clone().multiplyScalar(0.002);  // just above the filling, below the labels
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(
      [left, right, apex].flatMap((v) => v.clone().add(lift).toArray()), 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(
      [t.normal, t.normal, t.normal].flatMap((n) => n.toArray()), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0], 2));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0 }));
    designs.meshes.set(i, mesh);
    nodes[i].add(mesh);
  }
  return designs.meshes.get(i);
}

function refreshDesigns() {
  for (const [i, mesh] of designs.meshes) mesh.visible = designs.on && designs.committed.has(i);
  if (!designs.on) return;
  for (const [i, { texture }] of designs.committed) {
    const material = designMesh(i).material;
    if (material.map !== texture) {
      material.map = texture;
      material.needsUpdate = true;
    }
  }
}

async function textureFromJpeg(bytes) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.needsUpdate = true;
  texture.onUpdate = () => bitmap.close();             // on the GPU now, free the copy
  return texture;
}

function base64ToBytes(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let k = 0; k < s.length; k++) bytes[k] = s.charCodeAt(k);
  return bytes;
}

async function rpc(fn, args = {}) {
  const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${SUPABASE_KEY}`; // legacy anon key
  const res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers, body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

const TEXTURE_BATCH = 20;
const tileIndexOf = (d) => (d.ico_face != null ? tileIndex(d.ico_face, d.sub_face) : tileByCode.get(d.code) ?? -1);

// Fetches designs that are new or changed since the last load, in batches.
async function loadDesigns(onProgress) {
  const { designs: list } = await rpc('public_designs');
  const wanted = list.map((d) => ({ ...d, index: tileIndexOf(d) })).filter((d) => d.index >= 0);
  const listed = new Set(wanted.map((d) => d.index));
  for (const [i, d] of designs.committed) {             // gone, e.g. because a panel was freed
    if (!listed.has(i)) { d.texture.dispose(); designs.committed.delete(i); }
  }
  const stale = wanted.filter((d) => designs.committed.get(d.index)?.updatedAt !== d.updated_at);
  let done = wanted.length - stale.length;
  onProgress(done, wanted.length);
  for (let k = 0; k < stale.length; k += TEXTURE_BATCH) {
    const batch = stale.slice(k, k + TEXTURE_BATCH).map((d) => d.code);
    const { textures } = await rpc('public_design_textures', { p_codes: batch });
    for (const t of textures) {
      const i = tileIndexOf(t);
      if (i < 0) continue;
      try {
        const texture = await textureFromJpeg(base64ToBytes(t.texture));
        designs.committed.get(i)?.texture.dispose();
        designs.committed.set(i, { texture, updatedAt: t.updated_at });
      } catch (err) {
        console.warn('Design skipped:', t.code, err);
      }
    }
    done += batch.length;
    refreshDesigns();
    onProgress(done, wanted.length);
  }
  refreshDesigns();
  return wanted.length;
}

panelsToggle.addEventListener('click', async () => {
  designs.on = !designs.on;
  panelsToggle.setAttribute('aria-pressed', String(designs.on));
  refreshDesigns();
  if (!designs.on || designs.loading) return;
  if (demoMode) {
    showToast('Demo-Modus: keine Datenbank verbunden.');
    return;
  }
  designs.loading = true;
  showToast('Paneele werden geladen …', '', 0);
  try {
    const n = await loadDesigns((done, total) => showToast(`Paneele werden geladen … ${done} von ${total}`, '', 0));
    showToast(n ? `${n} ${n === 1 ? 'Design' : 'Designs'} geladen.` : 'Noch hat niemand ein Design hochgeladen.');
  } catch (err) {
    console.error(err);
    showToast('Keine Verbindung zur Datenbank. Bitte versuche es später erneut.', 'error', 5000);
  } finally {
    designs.loading = false;
  }
});

// Short notice over the sphere; takes no layout space. ms = 0 keeps it up.
let toastTimer = 0;

function showToast(text, tone = '', ms = 2000) {
  clearTimeout(toastTimer);
  toastEl.textContent = text;
  toastEl.dataset.tone = tone;
  toastEl.classList.add('show');
  if (ms) toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// ---------------------------------------------------------------------------
// Interaction
// Sphere: drag turns it. Net: drag moves it, the wheel zooms at the pointer.
// Both: pinch zooms, double-click zooms in step by step, then back out.
// ---------------------------------------------------------------------------

const userZoom = { value: 1, target: 1 };
let zoomAnchor = null;                    // net: { world point, ndc } that stays under the pointer

const atRest = (p) => fold.p === p && fold.target === p;
const maxZoom = () => (fold.target === 1 ? ZOOM.maxNet : ZOOM.maxSphere);

function visibleHalfHeight() {
  return (camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / camera.zoom;
}

function clampPan() {
  view.pan.x = THREE.MathUtils.clamp(view.pan.x, -flat.width / 2, flat.width / 2);
  view.pan.y = THREE.MathUtils.clamp(view.pan.y, -flat.height / 2, flat.height / 2);
}

function applyZoom(z) {
  userZoom.value = z;
  camera.zoom = z;
  camera.updateProjectionMatrix();
  if (zoomAnchor && atRest(1)) {
    const h = visibleHalfHeight();
    view.pan.set(
      zoomAnchor.x - zoomAnchor.nx * h * camera.aspect,
      zoomAnchor.y - zoomAnchor.ny * h,
    );
    clampPan();
    applyFold();
  }
}

function ndcOf(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  return {
    nx: ((clientX - rect.left) / rect.width) * 2 - 1,
    ny: 1 - ((clientY - rect.top) / rect.height) * 2,
  };
}

// Zoom keeping the point under (clientX, clientY) in place (net only).
function zoomTo(z, { immediate = false, at = null } = {}) {
  userZoom.target = THREE.MathUtils.clamp(z, ZOOM.min, maxZoom());
  if (at && atRest(1)) {
    const { nx, ny } = ndcOf(at.x, at.y);
    const h = visibleHalfHeight();
    zoomAnchor = { nx, ny, x: view.pan.x + nx * h * camera.aspect, y: view.pan.y + ny * h };
  } else if (!at) {
    zoomAnchor = null;
  }
  if (immediate) applyZoom(userZoom.target);
}

const canvas = renderer.domElement;

canvas.addEventListener('dblclick', (e) => {
  e.preventDefault();
  if (userZoom.target < maxZoom() - 0.01) {
    zoomTo(userZoom.target * ZOOM.step, { at: { x: e.clientX, y: e.clientY } });
    return;
  }
  zoomTo(ZOOM.min);                       // all the way out, the whole net back in view
  view.pan.set(0, 0);
  applyFold();
});

canvas.addEventListener('wheel', (e) => {
  if (!atRest(1) && !e.ctrlKey) return;    // on the sphere, plain scrolling scrolls the page
  e.preventDefault();
  const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
  zoomTo(userZoom.target * factor, { immediate: true, at: { x: e.clientX, y: e.clientY } });
}, { passive: false });

const pointers = new Map();               // pointerId → last { x, y }
let pinch = null;                         // finger distance at the last move
const fingers = () => [...pointers.values()];

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 2) {
    const [a, b] = fingers();
    pinch = Math.hypot(a.x - b.x, a.y - b.y);
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;

  if (pointers.size >= 2) {
    const [a, b] = fingers();
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) zoomTo(userZoom.target * (d / pinch), { immediate: true, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } });
    pinch = d;
    return;
  }
  if (atRest(0)) {
    const s = 0.008 / userZoom.value;     // slower when zoomed in
    orient.premultiply(new THREE.Quaternion()
      .setFromAxisAngle(Y_AXIS, dx * s)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * s)));
  } else if (atRest(1)) {
    const perPixel = (2 * visibleHalfHeight()) / canvas.clientHeight;
    view.pan.x -= dx * perPixel;
    view.pan.y += dy * perPixel;
    clampPan();
    zoomAnchor = null;
    applyFold();
  }
});

const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------

const idleAxis = Y_AXIS.clone().applyQuaternion(TILT);
const idleStep = new THREE.Quaternion();

function update(dt) {
  if (fold.p !== fold.target) {
    const step = dt / FOLD_SECONDS;
    fold.p = fold.target > fold.p ? Math.min(fold.p + step, 1) : Math.max(fold.p - step, 0);
    if (fold.p === 0) {
      orient.copy(fold.from);             // back on the sphere where it left off
      view.pan.set(0, 0);
    }
    applyFold();
    if (fold.p === fold.target) refreshOverlays();
  } else if (atRest(0)) {
    orient.premultiply(idleStep.setFromAxisAngle(idleAxis, IDLE_SPEED * dt));
    sphere.quaternion.copy(orient);
  }

  if (userZoom.value !== userZoom.target) {
    const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 10);
    let z = userZoom.value + (userZoom.target - userZoom.value) * k;
    if (Math.abs(userZoom.target - z) < 0.001) z = userZoom.target;
    applyZoom(z);
  }
}

resize();
applyFold();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  update(Math.min(clock.getDelta(), 0.05));
  renderer.render(scene, camera);
});
