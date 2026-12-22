// Centralized Distance LOD for NPCs across Moorstead (Main 1900, Viking 900 AD, Free Play).
// Tier 0 (<= 24m): full villager/animal rig + facial expressions + nameplate.
// Tier 1 (24..40m): hides fine facial/accessory details & distant nameplates, 2x step stride.
// Tier 2 (> 40m): collapses 14+ sub-meshes into 1 single lightweight silhouette mesh, 4x step stride.
import * as THREE from 'three';

export const LOD_NEAR_SQ = 18 * 18;
export const LOD_MID_SQ = 30 * 30;
export const LOD_TAG_SQ = 26 * 26;

let _proxyGeo = null;
function proxyGeometry() {
  if (!_proxyGeo) {
    // Lightweight single-draw-call villager silhouette (coat + head merged into 1 BufferGeometry)
    const body = new THREE.BoxGeometry(0.46, 1.12, 0.28);
    body.translate(0, 0.62, 0);
    const head = new THREE.BoxGeometry(0.32, 0.34, 0.30);
    head.translate(0, 1.38, 0);
    const posA = body.attributes.position.array, posB = head.attributes.position.array;
    const normA = body.attributes.normal.array, normB = head.attributes.normal.array;
    const idxA = body.index.array, idxB = head.index.array;
    const vOff = posA.length / 3;
    const pos = new Float32Array(posA.length + posB.length);
    pos.set(posA, 0); pos.set(posB, posA.length);
    const norm = new Float32Array(normA.length + normB.length);
    norm.set(normA, 0); norm.set(normB, normA.length);
    const idx = new Uint16Array(idxA.length + idxB.length);
    idx.set(idxA, 0);
    for (let i = 0; i < idxB.length; i++) idx[idxA.length + i] = idxB[i] + vOff;
    _proxyGeo = new THREE.BufferGeometry();
    _proxyGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    _proxyGeo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    _proxyGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    _proxyGeo.computeBoundingSphere();
    body.dispose(); head.dispose();
  }
  return _proxyGeo;
}

export function prepareNpcLod(rig, coatHex = 0x5d6e7a, scale = 1) {
  if (!rig?.group || rig._lodReady) return rig;
  const details = [];
  if (rig.head) {
    rig.head.traverse(node => {
      if (node.isMesh && node.name?.startsWith('face:')) details.push(node);
    });
  }
  rig._lodDetails = details;
  rig._lodTier = 0;

  if (rig.inner && !rig.mounted && !rig.badge) {
    const mat = new THREE.MeshLambertMaterial({ color: coatHex });
    const proxy = new THREE.Mesh(proxyGeometry(), mat);
    proxy.name = 'npc-lod-proxy';
    proxy.scale.setScalar(scale);
    proxy.visible = false;
    rig.group.add(proxy);
    rig._lodProxy = proxy;
  }
  rig._lodReady = true;
  return rig;
}

export function applyNpcLod(rig, distSq) {
  if (!rig) return 0;
  if (rig.tag?.spr) {
    const showTag = distSq <= LOD_TAG_SQ;
    if (rig.tag.spr.visible !== showTag) rig.tag.spr.visible = showTag;
  }
  const tier = distSq <= LOD_NEAR_SQ ? 0 : distSq <= LOD_MID_SQ ? 1 : 2;
  if (rig._lodTier === tier) return tier;
  rig._lodTier = tier;

  const useProxy = tier === 2 && !!rig._lodProxy && !!rig.inner;
  if (rig._lodProxy) rig._lodProxy.visible = useProxy;
  if (rig.inner && rig._lodProxy) rig.inner.visible = !useProxy;

  if (rig._lodDetails?.length) {
    const showDetails = tier === 0;
    for (let i = 0; i < rig._lodDetails.length; i++) {
      rig._lodDetails[i].visible = showDetails;
    }
  }
  return tier;
}

export function lodStepStride(distSq) {
  return distSq <= LOD_NEAR_SQ ? 1 : distSq <= LOD_MID_SQ ? 2 : 4;
}

export function consumeLodDt(m, dt, distSq) {
  const stride = lodStepStride(distSq);
  if (stride <= 1 || m.launch || m.talking || m.spawner || m.profile?.ageGroup === 'baby') {
    m._lodSkip = 0; m._lodDt = 0;
    return dt;
  }
  m._lodSkip = (m._lodSkip || 0) + 1;
  m._lodDt = (m._lodDt || 0) + dt;
  if (m._lodSkip < stride) return 0;
  const acc = m._lodDt;
  m._lodSkip = 0; m._lodDt = 0;
  return acc;
}

export function disposeNpcLod(rig) {
  if (!rig?._lodProxy) return;
  rig._lodProxy.removeFromParent();
  rig._lodProxy.material?.dispose?.();
  rig._lodProxy = null;
  rig._lodReady = false;
}
