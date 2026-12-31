import { softContext } from '../softCanvas.js';
import * as THREE from 'three';
import { buildPlayerLookMesh } from '../entities.js';
import { seatAt, isSeated } from './dining.js';
import { SEAT } from './table-blocks.js';

const HIPS = .55; // height of the player model's hips
// Sit the model on a chair, or stand it up again. The first two parts of the body are its legs, then its arms.
function pose(record, seat) {
  if (!!seat === record.seated) return;
  record.seated = !!seat;
  record.limbs.forEach(({ limb, position }, i) => {
    limb.position.copy(position); limb.rotation.x = 0;
    if (!seat) return;
    if (i < 2) { limb.rotation.x = -1.45; limb.position.y = .6; limb.position.z = .22; }
    else { limb.rotation.x = -.8; limb.position.z = .16; }
  });
}

export function peerVisibleFrom(peerPosition, viewerPosition) {
  if (!viewerPosition) return true;
  // Players can share a spawn or fly through one another. Do not render a
  // neighbour's torso and hat around the first-person camera when they overlap.
  return Math.hypot(peerPosition.x - viewerPosition.x, peerPosition.z - viewerPosition.z) >= .85
    || Math.abs(peerPosition.y - viewerPosition.y) >= 2.2;
}

export class FreeplayPeers {
  constructor(scene, ownId, world = null){this.world=world;this.scene=scene;this.ownId=ownId;this.players=new Map();this.sitting=new THREE.Vector3();}
  put(value){
    if(value.pid===this.ownId)return;
    let record=this.players.get(value.pid);
    if(!record){
      if(this.players.size>=16)return;
      const mesh=buildPlayerLookMesh({outfit:0,jacket:2,hat:1,skin:2,hair:1});
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;const context=softContext(canvas);
      context.fillStyle='rgba(10,30,30,.8)';context.fillRect(0,0,256,64);context.fillStyle='#fff4d4';context.font='bold 26px sans-serif';context.textAlign='center';context.fillText(value.name,128,41,240);
      const texture=new THREE.CanvasTexture(canvas),label=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false}));label.position.y=2.5;label.scale.set(3,.75,1);mesh.add(label);
      const parts=mesh.children[0].children,limbs=[0,1,3,4].map(i=>({limb:parts[i],position:parts[i].position.clone()}));
      record={mesh,label,texture,limbs,seated:false,yaw:value.yaw,name:value.name,target:new THREE.Vector3(value.x,value.y,value.z)};this.players.set(value.pid,record);this.scene.add(mesh);mesh.position.copy(record.target);
    }
    record.name=value.name;record.target.set(value.x,value.y,value.z);record.yaw=value.yaw;
  }
  locations(){return [...this.players].map(([pid,p])=>({pid,name:p.name,x:p.target.x,y:p.target.y,z:p.target.z}));}
  remove(id){const p=this.players.get(id);if(!p)return;p.mesh.removeFromParent();p.label.material.dispose();p.texture.dispose();this.players.delete(id);}
  replace(values){for(const id of this.players.keys())this.remove(id);for(const value of values)this.put(value);}
  update(dt,viewerPosition=null){for(const p of this.players.values()){
    const at=this.world&&seatAt(this.world,Math.floor(p.target.x),Math.floor(p.target.y+.05),Math.floor(p.target.z)),seat=isSeated(at,p.target)?at:null;
    pose(p,seat);
    p.mesh.position.lerp(seat?this.sitting.set(p.target.x,p.target.y+SEAT-HIPS*p.mesh.children[0].scale.y,p.target.z):p.target,Math.min(1,dt*12));
    p.mesh.rotation.y=seat?Math.atan2(seat.face.x,seat.face.z):p.yaw+Math.PI; // the model is built facing the other way
    p.mesh.visible=peerVisibleFrom(p.mesh.position,viewerPosition);
  }}
  dispose(){for(const id of this.players.keys())this.remove(id);}
}
