// Two seamless, deterministic swatches for all carriages, including scenery trains.
import * as THREE from 'three';

const swatches = new Map();
export function finish(kind) {
  if (!swatches.has(kind)) {
    const n = 128, pixels = new Uint8Array(n*n*4);
    const tau = 2*Math.PI;
    for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
      const u=x/n*tau, v=y/n*tau;
      let shade;
      if (kind === 'ash') {
        const grain = 12*v + 1.4*Math.sin(u) + .52*Math.sin(3*u+v);
        shade = 222 + 14*Math.sin(grain) + 7*Math.sin(3*grain + u) + 8*Math.sin(2*v);
      } else {
        const diamond = Math.abs(Math.sin(2*(u+v))*Math.sin(2*(u-v)));
        shade = 207 + 35*diamond + (diamond < .09 ? 26 : 0) + (x%2 === y%2 ? 7 : 0);
      }
      pixels.set([shade,shade,shade,255],(y*n+x)*4);
    }
    const map = new THREE.DataTexture(pixels,n,n);
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.needsUpdate = true;
    map.userData.sharedSwatch = true;
    swatches.set(kind,map);
  }
  return swatches.get(kind);
}
