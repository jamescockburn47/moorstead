// Procedural 3D Base Flag Beacon — tall timber flagpole, animated fluttering pennant,
// warm lantern & distance-scaled sky beam so a player's base is unmistakable from afar.
// Used identically across Victorian 1900, Viking 900 AD, and Free Play worlds.
import { softContext } from './softCanvas.js';
import * as THREE from 'three';

function makePennantTexture(era) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const ctx = softContext(c);
  if (!ctx) return null;
  const viking = era === 'viking';
  const freeplay = era === 'freeplay';

  // Swallowtail pennant clip
  ctx.clearRect(0, 0, 128, 64);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(126, 8);
  ctx.lineTo(104, 32);
  ctx.lineTo(126, 56);
  ctx.lineTo(0, 62);
  ctx.closePath();
  ctx.clip();

  // Rich woven fabric gradient
  const g = ctx.createLinearGradient(0, 0, 128, 64);
  if (viking) {
    g.addColorStop(0, '#9e2318'); g.addColorStop(0.55, '#bd341d'); g.addColorStop(1, '#7a1912');
  } else if (freeplay) {
    g.addColorStop(0, '#cc2c2c'); g.addColorStop(0.5, '#e8492e'); g.addColorStop(1, '#a11b20');
  } else {
    g.addColorStop(0, '#b52626'); g.addColorStop(0.6, '#d43a2c'); g.addColorStop(1, '#8c1a1c');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);

  // Gold horizontal trim borders
  ctx.fillStyle = viking ? '#e6a83c' : '#f2ca5c';
  ctx.fillRect(0, 4, 128, 5);
  ctx.fillRect(0, 55, 128, 5);

  // Subtle vertical cloth weave stripes
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let x = 0; x < 128; x += 8) ctx.fillRect(x, 0, 3, 64);

  // Central heraldic emblem (Norse diamond knot / Yorkshire white rose star)
  ctx.translate(46, 32);
  if (viking) {
    ctx.strokeStyle = '#ffd978'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(16, 0); ctx.lineTo(0, 16); ctx.lineTo(-16, 0); ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#ffe59c';
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = '#fff9e6';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 8, Math.sin(a) * 8, 6.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#e8b636';
    ctx.beginPath(); ctx.arc(0, 0, 5.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class BaseFlagBeacon {
  constructor(scene, era = '1900') {
    this.scene = scene;
    this.era = era;
    this.home = null;
    this.time = 0;
    this.disposed = false;

    this.root = new THREE.Group();
    this.root.name = 'player-base-flag-beacon';
    this.root.visible = false;
    scene.add(this.root);

    const viking = era === 'viking';

    // Stone base plinth
    this.plinthGeo = new THREE.BoxGeometry(0.62, 0.28, 0.62);
    this.plinthMat = new THREE.MeshLambertMaterial({ color: viking ? 0x626569 : 0x7c7b72 });
    const plinth = new THREE.Mesh(this.plinthGeo, this.plinthMat);
    plinth.position.y = 0.14;
    this.root.add(plinth);

    // Tall timber mast (5.4 blocks tall so it clears cottages, walls & heather)
    this.poleGeo = new THREE.CylinderGeometry(0.065, 0.095, 5.4, 8);
    this.poleMat = new THREE.MeshLambertMaterial({ color: viking ? 0x452b18 : 0x5c4228 });
    const pole = new THREE.Mesh(this.poleGeo, this.poleMat);
    pole.position.y = 2.75;
    this.root.add(pole);

    // Gilded finial orb / Viking spear tip
    this.finialGeo = viking ? new THREE.ConeGeometry(0.14, 0.42, 6) : new THREE.SphereGeometry(0.16, 10, 8);
    this.finialMat = new THREE.MeshLambertMaterial({ color: 0xe8bd4c, emissive: 0x4a3208 });
    const finial = new THREE.Mesh(this.finialGeo, this.finialMat);
    finial.position.y = 5.56;
    this.root.add(finial);

    // Warm hanging camp lantern at y=2.6
    this.lampGeo = new THREE.BoxGeometry(0.24, 0.30, 0.24);
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffdf80 });
    const lamp = new THREE.Mesh(this.lampGeo, this.lampMat);
    lamp.position.set(0.24, 2.65, 0);
    this.root.add(lamp);

    // Animated fluttering pennant cloth
    this.flagGeo = new THREE.PlaneGeometry(1.9, 0.96, 10, 2);
    this.flagGeo.translate(0.95, 0, 0); // attach left edge cleanly to the mast
    this.flagBaseZ = new Float32Array(this.flagGeo.attributes.position.count);
    this.flagTex = makePennantTexture(era);
    this.flagMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      ...(this.flagTex ? { map: this.flagTex } : { color: 0xd43628 }),
      transparent: true,
      alphaTest: 0.2,
      side: THREE.DoubleSide,
      emissive: viking ? 0x3b1208 : 0x38100a,
      emissiveIntensity: 0.45,
    });
    this.flagMesh = new THREE.Mesh(this.flagGeo, this.flagMat);
    this.flagMesh.position.set(0.06, 4.72, 0);
    this.root.add(this.flagMesh);

    // Translucent warm sky-light beacon shaft (subtle up close, unmistakable from across the valley)
    this.beamGeo = new THREE.CylinderGeometry(0.14, 0.48, 36, 10, 1, true);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: viking ? 0xffa64d : 0xffdc78,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(this.beamGeo, this.beamMat);
    this.beamMesh.position.y = 22.5;
    this.beamMesh.frustumCulled = false;
    this.root.add(this.beamMesh);
  }

  setHome(home) {
    if (this.disposed) return;
    if (!home || !Number.isFinite(home.x) || !Number.isFinite(home.y) || !Number.isFinite(home.z)) {
      this.home = null;
      this.root.visible = false;
      return;
    }
    this.home = { x: Math.floor(home.x), y: Math.floor(home.y), z: Math.floor(home.z) };
    this.root.position.set(this.home.x + 0.5, this.home.y, this.home.z + 0.5);
    this.root.visible = true;
  }

  update(dt, playerPos) {
    if (this.disposed || !this.home || !this.root.visible) return;
    this.time += Math.min(0.05, Math.max(0, dt || 0));

    // Gentle wind ripple along the pennant
    const pos = this.flagGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const u = Math.max(0, x / 1.9);
      const wave = Math.sin(this.time * 5.2 - x * 3.1 + y * 0.8) * 0.16 * u
        + Math.sin(this.time * 8.4 - x * 5.5) * 0.045 * u * u;
      pos.setZ(i, wave);
    }
    pos.needsUpdate = true;

    // Scale sky-beam opacity gently by distance so it guides from afar without obstructing close up
    let dist = 40;
    if (playerPos) dist = Math.hypot(playerPos.x - (this.home.x + 0.5), playerPos.z - (this.home.z + 0.5));
    const distFactor = Math.max(0.03, Math.min(1, (dist - 6) / 30));
    const pulse = 0.88 + Math.sin(this.time * 2.4) * 0.12;
    this.beamMat.opacity = 0.22 * distFactor * pulse;
    this.beamMesh.visible = dist > 5;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    for (const g of [this.plinthGeo, this.poleGeo, this.finialGeo, this.lampGeo, this.flagGeo, this.beamGeo]) g.dispose();
    for (const m of [this.plinthMat, this.poleMat, this.finialMat, this.lampMat, this.flagMat, this.beamMat]) m.dispose();
    if (this.flagTex) this.flagTex.dispose();
  }
}
