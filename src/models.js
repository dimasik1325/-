import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

// These are local, vendored CC BY 4.0 models. No requests to Sketchfab at runtime.
// Original authors, upstream modifications and pinned mirror: public/models/ATTRIBUTION.md.
const files = ['ak47.glb', 'm4a1.glb', 'makarov.glb', 'swat.glb'];
let resources, pending;
export function loadModels() {
  if (!pending) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    pending = Promise.all(files.map(file => loader.loadAsync(`${import.meta.env.BASE_URL}models/${file}`)))
      .then(result => {
        resources = result;
        if (!result[0].scene.getObjectByName('AK47_static')) throw new Error('AK47_static missing');
        return result;
      }).catch(error => { pending = null; throw error; });
  }
  return pending;
}
export function modelsReady() { return !!resources; }
function material(color) { return new THREE.MeshStandardMaterial({ color, roughness: .8 }); }
function cube(parent, size, position, mat) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
  mesh.position.set(...position); parent.add(mesh); return mesh;
}
function gunModel(index, length) {
  if (!resources) throw new Error('Model assets not loaded');
  const object = index === 0 ? resources[0].scene.getObjectByName('AK47_static').clone(true) : resources[index].scene.clone(true);
  // All three mirror exports use +Z as barrel direction. Our camera looks down -Z.
  const orient = new THREE.Group(); orient.add(object); orient.rotation.y = Math.PI;
  orient.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(orient, true);
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  const scale = length / size.z;
  const wrapper = new THREE.Group(); wrapper.add(orient); wrapper.scale.setScalar(scale);
  // Receiver near the right hand; stock behind it, muzzle forward.
  orient.position.set(-center.x, -bounds.max.y + size.y * .22, -center.z - length * .12 / scale);
  object.traverse(mesh => { if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
  wrapper.userData.imported = true;
  wrapper.updateMatrixWorld(true);
  return wrapper;
}
function rifleArms() {
  const scene = cloneSkeleton(resources[0].scene);
  const mixer = new THREE.AnimationMixer(scene);
  const idle = resources[0].animations.find(c => c.name === 'idle');
  if (idle) { mixer.clipAction(idle).play(); mixer.update(.01); }
  const reference = resources[0].scene.getObjectByName('AK47_static').clone(true);
  const refOrient = new THREE.Group(); refOrient.add(reference); refOrient.rotation.y = Math.PI;
  refOrient.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(refOrient, true);
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  const remove = []; scene.traverse(o => {
    if (o.isMesh && !['Object_25', 'Object_26'].includes(o.name)) remove.push(o);
  }); remove.forEach(o => o.removeFromParent());
  const orient = new THREE.Group(); orient.add(scene); orient.rotation.y = Math.PI;
  const scale = 1.25 / size.z;
  orient.position.set(-center.x, -bounds.max.y + size.y * .22, -center.z - 1.25 * .12 / scale);
  const root = new THREE.Group(); root.add(orient); root.scale.setScalar(scale);
  // Frozen authored idle pose, with motion/recoil supplied by the game viewmodel.
  mixer.stopAllAction(); mixer.uncacheRoot(scene);
  return root;
}
export function makeWeapon(index = 0) {
  const root = new THREE.Group();
  const model = gunModel(index, index < 2 ? 1.25 : .46); root.add(model);
  const glove = material(0x35433d), sleeve = material(0x68715c);
  if (index < 2) root.add(rifleArms());
  else {
    cube(root, [.10, .10, .13], [.015, -.12, .06], glove).rotation.x = -.2;
    const right = cube(root, [.10, .12, .40], [.08, -.20, .29], sleeve); right.rotation.z = .18;
  }
  const muzzleBounds = new THREE.Box3().setFromObject(model, true);
  const flash = new THREE.Mesh(new THREE.ConeGeometry(.075, .27, 6), new THREE.MeshBasicMaterial({ color: 0xffd388, transparent: true, opacity: .9 }));
  flash.rotation.x = -Math.PI / 2; flash.position.set(0, -.035, muzzleBounds.min.z - .12); flash.visible = false;
  root.add(flash); root.scale.setScalar(.85);
  return { root, flash, imported: true };
}
export function makeBot() {
  if (!resources) throw new Error('Model assets not loaded');
  const root = new THREE.Group(), body = cloneSkeleton(resources[3].scene);
  const pivot = new THREE.Group(); pivot.add(body); pivot.rotation.y = Math.PI; root.add(pivot);
  body.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(body, true), height = bounds.max.y - bounds.min.y;
  const scale = 1.84 / height;
  body.scale.multiplyScalar(scale); body.position.y -= bounds.min.y * scale;
  body.traverse(mesh => { if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(body), clips = resources[3].animations;
  const carry = clips.find(c => c.name === 'Carry') || clips.find(c => c.name === 'Idle');
  const base = carry && mixer.clipAction(carry).play(); mixer.update(.001);
  // Keep the ready-to-fire upper body, while the original Walk clip drives the legs.
  const lower = /^(Hips|thigh_|calf_|foot_|ball_|toe_)/;
  const poses = [];
  body.traverse(bone => { if (bone.isBone && !lower.test(bone.name)) poses.push({ bone, q: bone.quaternion.clone(), p: bone.position.clone() }); });
  const walkClip = clips.find(c => c.name === 'Walk');
  const walk = walkClip && mixer.clipAction(walkClip); if (walk) { walk.play(); walk.setEffectiveWeight(0); }
  const rifle = gunModel(0, .9); rifle.position.set(.10, 1.22, -.31); root.add(rifle);
  // Dedicated hitboxes avoid full skinned-mesh raycasts and preserve headshots after replacement.
  const invisible = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const torso = cube(root, [.64, 1.35, .42], [0, .77, 0], invisible);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.225, 10, 8), invisible); head.position.set(0, 1.65, 0); root.add(head);
  const hitboxes = [torso, head];
  hitboxes.forEach(mesh => { mesh.userData.botRoot = root; }); head.userData.head = true;
  return {
    root, body, head, hitboxes, legs: [], imported: true,
    animate(dt, moving) {
      if (base) base.setEffectiveWeight(moving ? 0 : 1);
      if (walk) walk.setEffectiveWeight(moving ? 1 : 0);
      mixer.update(dt); poses.forEach(({ bone, q, p }) => { bone.quaternion.copy(q); bone.position.copy(p); });
      root.updateMatrixWorld(true);
    },
    dispose() {
      mixer.stopAllAction(); mixer.uncacheRoot(body);
      // Geometry / textures of GLB clones are shared and must survive round resets.
      torso.geometry.dispose(); head.geometry.dispose(); invisible.dispose();
    }
  };
}
