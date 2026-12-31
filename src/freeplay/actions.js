import * as THREE from 'three';
import { B, isSolid, isCutout } from '../defs.js';
import { raycast } from '../physics.js';
import { planWaterFillAfterEdits } from '../waterFlow.js';
import { collectFelledLogs, collectUnsupportedLeaves } from '../treePhysics.js';
import { canPlaceBlockAt, appendUnsupportedCutouts } from '../blockRules.js';
import { resolveInteraction } from '../interactions.js';
import { DOOR_CLOSED_ID } from './sandbox-blocks.js';
import { isDoorBlock, placeDoorEdits, breakDoorEdits } from './doors.js';
import { LIFT_ID, countConnectedLift } from './lift-block.js';
import { FUSE_ID } from './fuse-block.js';
import { VEHICLE_CORE } from './vehicle-data.js';
import { bombById, DEFAULT_BLOCK } from './catalogue.js';
import { BuildPreview } from './build-preview.js';
import { WeaponController } from './weapon-effects.js';
import { weaponById } from './weapons.js';
import { TABLE_ID, foodById } from './table-blocks.js';

export class FreeplayActions {
  constructor(game) {
    this.game = game; this.selected = { type: 'block', id: DEFAULT_BLOCK }; this.fuse = null;
    this.direction = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.builder=new BuildPreview(game);this.weapons=new WeaponController(game);
    const outline = new THREE.BoxGeometry(1.015,1.015,1.015);
    this.box = new THREE.LineSegments(new THREE.EdgesGeometry(outline),
      new THREE.LineBasicMaterial({color:0xffe6a0,depthTest:false,transparent:true,opacity:.8}));
    outline.dispose();
    this.box.renderOrder=8;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(.98,1,80),new THREE.MeshBasicMaterial({color:0xffbd54,side:THREE.DoubleSide,transparent:true,opacity:.65,depthWrite:false}));
    this.ring.rotation.x=-Math.PI/2;
    this.projectile = new THREE.Mesh(new THREE.SphereGeometry(.2,10,8),new THREE.MeshStandardMaterial({color:0xeac36c,emissive:0x543900,roughness:.7}));
    this.projectile.visible=false; game.scene.add(this.box,this.ring,this.projectile);
  }
  target() {
    const g=this.game,p=g.player;g.camera.getWorldDirection(this.direction);
    const hit=raycast(g.world,p.pos.x,p.pos.y+p.eye,p.pos.z,this.direction.x,this.direction.y,this.direction.z,
      g.vehicles?.selection?.kit?35:this.selected.type==='bomb'?80:this.selected.type==='weapon'?weaponById(this.selected.id)?.range||50:this.selected.type==='highlighter'?24:this.selected.type==='build'||this.selected.type==='npc'?35:10,id=>!!(isSolid(id)||(!g.vehicles?.selection?.kit&&isCutout(id))));
    if(hit&&g.world.isLoaded(hit.x,hit.z))return hit;
    if(this.selected.type==='weapon'&&this.selected.id==='sheep'){
      const end=g.camera.position.clone().addScaledVector(this.direction,36);
      if(g.world.isLoaded(end.x,end.z))return{x:Math.floor(end.x),y:Math.max(1,Math.min(63,Math.floor(end.y))),z:Math.floor(end.z),face:[0,1,0]};
    }
    return null;
  }
  choose(value){this.selected=value;this.game.highlighter?.setActive(value?.type==='highlighter');}
  update(dt) {
    const g=this.game,hit=this.target(),bomb=bombById(this.selected.id);
    this.builder.update(this.selected,hit);this.weapons.update(dt,this.selected);
    if(!g.paused&&!g.vehicles?.driving&&g.input?.firing&&weaponById(this.selected.id)?.automatic)this.use();
    this.hit=hit;this.box.visible=!!hit&&!g.paused&&!g.signs?.words.has(`${hit.x},${hit.y},${hit.z}`);this.ring.visible=!!hit&&!!bomb&&this.selected.type==='bomb'&&!g.paused;
    if(hit){this.box.position.set(hit.x+.5,hit.y+.5,hit.z+.5);this.ring.position.set(hit.x+.5,hit.y+1.04,hit.z+.5);if(bomb)this.ring.scale.setScalar(bomb.radius);}
    if(!this.fuse)return;
    if(g.battle&&!g.battle.bombAllowed(this.fuse.bomb.id)){
      this.cancel();g.ui.message('Mega and atom bombs are unavailable in war mode.');return;
    }
    if(!g.connection.connected||g.connection.epoch!==this.fuse.epoch||g.connection.socket!==this.fuse.socket){
      this.cancel();g.ui.message('Throw cancelled while the shared world changed or reconnected.');return;
    }
    const f=this.fuse;f.elapsed+=dt;
    const t=f.bomb.delivery==='place'?1:Math.min(1,f.elapsed/Math.min(1.1,f.bomb.fuse*.65));
    this.projectile.position.lerpVectors(f.origin,f.target,t);this.projectile.position.y+=Math.sin(t*Math.PI)*4;
    g.ui.message(f.bomb.name+' · '+Math.max(0,Math.ceil(f.bomb.fuse-f.elapsed))+'…');
    if(f.elapsed>=f.bomb.fuse){
      if(g.send('blast',{bomb:f.bomb.id,center:[f.target.x,f.target.y,f.target.z]}))this.cancel();
      else g.ui.message(f.bomb.name+' queued · waiting for the shared world…');
    }
  }
  aimedNpc(maxDist = 18) {
    const g = this.game;
    if (!g.population?.pickNpc || g.vehicles?.driving) return null;
    g.camera.getWorldDirection(this.direction);
    return g.population.pickNpc(g.camera.position, this.direction, maxDist);
  }
  talkAtScreen(clientX, clientY) {
    const g = this.game;
    if (g.paused || g.vehicles?.driving || this.selected.type !== 'block' || !g.population?.pickNpc) return false;
    const rect = g.ui.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x, y }, g.camera);
    const npc = g.population.pickNpc(this.raycaster.ray.origin, this.raycaster.ray.direction, 22);
    if (!npc) return false;
    g.openNpcChat(npc);
    return true;
  }
  interact() {
    const g=this.game,hit=this.target();
    if(!g.canEdit()||!hit||g.vehicles?.driving)return false;
    if(g.world.getBlock(hit.x,hit.y,hit.z)===FUSE_ID)return !!g.activeBlocks?.triggerFuse(hit.x,hit.y,hit.z);
    return false;
  }
  // A weapon goes for the monster under the crosshair, unless a wall is in the way.
  weaponTarget(hit){
    const g=this.game,eye=g.camera.position,range=weaponById(this.selected.id)?.range||50;
    g.camera.getWorldDirection(this.direction);
    const monster=g.monsters?.aim(eye,this.direction,range);
    return monster&&(!hit||monster.distance<Math.hypot(hit.x+.5-eye.x,hit.y+.5-eye.y,hit.z+.5-eye.z)+1)?monster:hit;
  }
  use() {
    const g=this.game,hit=this.selected.type==='weapon'?this.weaponTarget(this.target()):this.target();
    if(this.selected.type==='bomb'&&g.battle&&!g.battle.bombAllowed(this.selected.id))return g.ui.message('Mega and atom bombs are unavailable in war mode.');
    if(['weapon','bomb'].includes(this.selected.type)&&g.battle&&!g.battle.combatReady())return;
    if(this.selected.type==='weapon'&&g.battle?.fire(weaponById(this.selected.id)))return;
    const handled=resolveInteraction({
      tryVehicle:()=>((g.vehicles?.driving||g.vehicles?.selection||this.selected.type==='block')&&g.vehicles?.interact(hit)),
      tryNpc:()=>{
        if(g.vehicles?.driving||this.selected.type!=='block')return false;
        if(hit&&isDoorBlock(g.world.getBlock(hit.x,hit.y,hit.z))){return g.doors?.toggleByPlayer(hit.x,hit.y,hit.z)||false;}
        const npc=this.aimedNpc(18);if(!npc)return false;g.openNpcChat(npc);return true;
      },
    });
    if(handled)return;
    if(this.selected.type==='highlighter'){
      if(hit)g.highlighter?.toggleBlock(hit.x,hit.y,hit.z,false);
      return;
    }
    if(!g.canEdit()||!hit)return;
    if(this.selected.type==='build'){this.builder.use(this.selected,hit);return;}
    if(this.selected.type==='npc'){
      const [dx,dy,dz]=hit.face,x=hit.x+dx,y=hit.y+dy,z=hit.z+dz;
      if(y<1||y>63)return g.ui.message('Place town folk on solid ground between bedrock and sky.');
      if(!g.world.isLoaded(x,z))return g.ui.message('Wait for that part of the moor to load.');
      g.spawnCustomNpc(this.selected.role,this.selected.name||'',[x,y,z],this.selected.profile||null);
      return;
    }
    if(this.selected.type==='weapon'){this.weapons.fire(weaponById(this.selected.id),hit);return;}
    if(this.selected.type==='bomb'){
      const bomb=bombById(this.selected.id);if(!bomb||this.fuse)return;
      this.fuse={bomb,elapsed:0,epoch:g.connection.epoch,socket:g.connection.socket,origin:g.camera.position.clone(),target:new THREE.Vector3(hit.x,Math.min(63,hit.y+1),hit.z)};
      this.projectile.visible=true;g.unlockAudio();return;
    }
    // Food aimed at any part of a table goes on top of it.
    const food=foodById(this.selected.id),on=food&&(g.world.getBlock(hit.x,hit.y,hit.z)===TABLE_ID?1:foodById(g.world.getBlock(hit.x,hit.y,hit.z))?0:null);
    const [dx,dy,dz]=on==null||on===false?hit.face:[0,on,0],x=hit.x+dx,y=hit.y+dy,z=hit.z+dz,p=g.player;
    const check=canPlaceBlockAt(g.world,x,y,z,this.selected.id,p.pos,{hw:p.hw,h:p.h});
    if(!check.ok){
      const msgs={bounds:'Build between the bedrock and the sky.',unloaded:'Wait for that part of the moor to load.',overlap:'Take a step back to place that block.',support:food?'Put food on a table.':'Plants need solid ground underneath.',occupied:food?'Something is already on that table.':null};
      if(msgs[check.reason])g.ui.message(msgs[check.reason]);
      return;
    }
    if(g.activeBlocks?.tryLaunchBlock?.(x,y,z,this.selected.id,{x:this.direction.x,z:this.direction.z})){
      g.audio?.place?.();
      return;
    }
    if(this.selected.id===DOOR_CLOSED_ID){
      const edits=placeDoorEdits(g.world,x,y,z);
      if(g.send('edit',{edits}))g.audio?.place?.();
      return;
    }
    if(this.selected.id===LIFT_ID){
      const check=countConnectedLift(g.world,x,y,z,[x,y,z]);
      if(!check.ok){g.ui.message('Keep each lift platform to 6 blocks (2×3) or smaller.');return;}
    }
    if(g.send('edit',{edits:[[x,y,z,this.selected.id]]})){
      g.audio?.place?.();
      if(this.selected.id===B.HOME_FLAG)g.homeBase?.set(x,y,z,true);
    }
  }
  break(){
    if(this.game.vehicles?.driving)return;
    const g=this.game,hit=this.target();
    if(this.selected.type==='highlighter'){
      if(hit)g.highlighter?.toggleBlock(hit.x,hit.y,hit.z,true);
      return;
    }
    if(!g.canEdit()||!hit||hit.y<1)return;
    const id=g.world.getBlock(hit.x,hit.y,hit.z);
    if(id===213&&g.activeBlocks?.triggerTNT(hit.x,hit.y,hit.z))return;
    if(id===217)for(let i=0;i<3;i++)g.activeBlocks?.launchFirework(hit.x,hit.y,hit.z);
    if(isDoorBlock(id)){
      if(g.send('edit',{edits:breakDoorEdits(g.world,hit.x,hit.y,hit.z)}))g.audio?.breakBlock?.();
      return;
    }
    let edits;
    if(id===B.LOG){
      // Centralized tree felling + unsupported canopy drop (src/treePhysics.js)
      const {logs,stump,maxY}=collectFelledLogs(g.world,hit.x,hit.y,hit.z,48);
      const logKeys=new Set(logs.map(([lx,ly,lz])=>`${lx},${ly},${lz}`));
      const leaves=collectUnsupportedLeaves(g.world,stump.x,stump.y,stump.z,{topPad:maxY-stump.y+6,removedKeys:logKeys});
      const all=[...logs.map(([lx,ly,lz])=>[lx,ly,lz,B.AIR]),...leaves.map(l=>[l.x,l.y,l.z,B.AIR])];
      edits=planWaterFillAfterEdits(g.world,all.slice(0,64),{maxEdits:64});
      if(all.length>64)g.waterSync?.queueEdits?.(all.slice(64));
    }else{
      edits=appendUnsupportedCutouts(g.world,planWaterFillAfterEdits(g.world,[[hit.x,hit.y,hit.z,B.AIR]],{maxEdits:64}),64);
    }
    const woken=id===B.LOG?[]:(g.activeBlocks?.collectWokenBlocks?.(hit.x,hit.y,hit.z)||[]);
    const launched=[];
    for(const item of woken){
      if(edits.length>=64||edits.some(c=>c[0]===item.x&&c[1]===item.y&&c[2]===item.z))continue;
      edits.push([item.x,item.y,item.z,B.AIR]); launched.push(item);
    }
    if(g.send('edit',{edits})){
      g.audio?.breakBlock?.();
      for(const item of launched)g.activeBlocks?.spawnBlockRider?.(item.x,item.y,item.z,item.id,item.dir);
      if(edits.some(c=>c[3]===B.WATER))g.audio?.splash?.();
      if(id!==B.LOG&&edits.length>=64)g.waterSync?.queue(edits.map(([x,y,z])=>[x,y,z]),12);
      if(id===B.HOME_FLAG){
        const hb=g.homeBase?.pos;
        if(hb&&hb.x===hit.x&&hb.y===hit.y&&hb.z===hit.z)g.homeBase.clear(true);
      }
      if(id===VEHICLE_CORE){
        g.vehicles?.cancelSelectionFor?.(hit.x,hit.y,hit.z);
        g.ui.message('Vehicle control block removed — no longer a vehicle.');
      }
    }
  }
  primary(){
    if(this.selected.type==='highlighter'){this.use();return;}
    const hit=this.target();
    const sel=this.game.vehicles?.selection;
    if(sel?.kit||sel?.manual){this.use();return;}
    if(hit&&this.game.world.getBlock(hit.x,hit.y,hit.z)===VEHICLE_CORE){this.break();return;}
    const vHit=!this.game.vehicles?.driving&&this.game.vehicles?.aimedHit?.();
    if(vHit&&this.game.vehicles.aimedAtCore?.(vHit)){
      this.game.vehicles.edit(vHit.id);
      return;
    }
    if(this.selected.type!=='block')this.use();
    else if(!this.game.vehicles?.interact(hit))this.break();
  }
  cancel(){this.fuse=null;this.projectile.visible=false;this.weapons.cancel();}
  dispose(){this.builder.dispose();this.weapons.dispose();for(const object of [this.box,this.ring,this.projectile]){object.removeFromParent();object.geometry.dispose();object.material.dispose();}}
}
