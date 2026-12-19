import * as THREE from 'three';
import { B, isSolid } from '../defs.js';
import { VEHICLE_CORE, LIFT_CORE, isVehicleCore, selectVehicleCells, parkedCells } from './vehicle-data.js';
import { createVehicleBody, stepVehicle, vehiclePoint } from './vehicle-motion.js';
import { VehicleRenderer } from './vehicle-renderer.js';
import { vehiclePanel } from './vehicle-ui.js';
import { connectedVehicleCells } from './vehicle-selection.js';
import { VehicleKitPlacement } from './vehicle-kit-placement.js';
import { vehicleKit } from './vehicle-kits.js';
import { VehicleEffects } from './vehicle-fx.js';
import { sampleVehicleBelt } from './conveyor.js';
import { carryPlayerOnVehicle, resolvePlayerVehicleCollisions, worldToVehicleLocal } from './vehicle-collision.js';

export class FreeplayVehicles{
  constructor(game){
    this.game=game;this.vehicles=new Map();this.bodies=new Map();this.events=new Map();this.prevPoses=new Map();
    this.renderer=new VehicleRenderer(game.scene,game.atlas);this.fx=new VehicleEffects(game.scene);this.ray=new THREE.Ray();
    this.driving=null;this.selection=null;this.seq=0;this.clock=0;this.sent=0;this.chase=true;this.boosting=false;
    this.pid='a'+game.connection.auth.acct;
    this.kits=new VehicleKitPlacement(this);
  }
  panel(parent){vehiclePanel(this,parent);}
  apply(transfer){
    if(transfer.snapshot||transfer.replace){this.afterPark=null;this.awaitConversion=null;this.justCreated=null;this.stop();this.cancelSelection();this.vehicles.clear();this.bodies.clear();this.prevPoses.clear();this.renderer.clear();}
    for(const [id,vehicle] of transfer.vehicles||[]){
      if(this.driving===id)this.stop();
      if(vehicle){this.vehicles.set(id,{...vehicle,pose:{...vehicle.pose}});this.bodies.set(id,createVehicleBody(vehicle.cells,vehicle.core));this.renderer.upsert(vehicle);}
      else{this.vehicles.delete(id);this.bodies.delete(id);this.renderer.remove(id);}
    }
    if(!this.game.transactions.length){const events=[...this.events.values()];this.events.clear();for(const m of events)if(m.epoch===transfer.epoch)this.event(m);}
    this.kits?.committed(transfer);
    if(this.awaitConversion&&this.awaitConversion===transfer.requestId){this.awaitConversion=null;this.cancelSelection();this.justCreated=[...transfer.vehicles.keys()][0];this.game.ui.open('vehicles');}
  }
  event(m){
    if(m.type==='vehicle-error'){
      if(m.vehicleId===this.driving&&(m.command==='vehicle-drive'||m.command==='vehicle-release')){
        const v=this.vehicles.get(this.driving);if(v?.savedPose)v.pose={...v.savedPose};
        if(m.command==='vehicle-drive'&&m.code==='vehicle-speed'){
          this.sent=this.clock;return; // gently resync to savedPose after a lag spike without ejecting the driver
        }
        if(m.command==='vehicle-drive'&&!['vehicle-lease','stale','session'].includes(m.code)){
          this.parking=true;this.releaseSent=this.game.connection.vehicle('vehicle-release',{vehicleId:v.id,lease:this.lease});
        }else{this.disconnected();this.game.connection.reconnect();}
      }
      return;
    }
    const v=this.vehicles.get(m.vehicleId);
    if(!v||this.game.transactions.length||this.game.applying){
      if(this.events.size<32)this.events.set(m.type+':'+m.vehicleId,m);return;
    }
    if(m.type==='vehicle-lease'){
      v.pilot=m.pilot;
      if(m.pose){v.pose={...m.pose};v.savedPose={...m.pose};delete v.target;}
      if(m.pilot===this.pid&&m.lease){
        this.driveLabel=this.game.ui.selection?.textContent;
        this.justCreated=null;this.driving=v.id;this.lease=m.lease;this.seq=0;this.sent=-1;this.parking=false;this.fx?.resetCamera();this.game.actions.cancel();
        this.game.player.yaw=-v.pose.yaw;this.game.player.pitch=-.12;this.game.ui.panel.close();
        this.game.ui.message('Driving '+v.mode+' · Hold Z for TURBO · V view · E or Park to exit');
      }else if(this.driving===v.id){this.stop();const after=this.afterPark;this.afterPark=null;after?.();}
    }else if(m.type==='vehicle-pos'){
      v.savedPose={...m.pose};
      if(this.driving!==v.id)v.target={...m.pose};
    }
  }
  disconnected(){this.afterPark=null;this.awaitConversion=null;this.stop();this.events.clear();this.cancelSelection();}
  interact(hit){
    if(this.driving){this.park();return true;}
    if(this.selection){if(this.selection.kit)return this.kits.place(hit);if(this.selection.manual)this.mark(hit);else this.game.ui.open('vehicles');return true;}
    if(hit&&isVehicleCore(this.game.world.getBlock(hit.x,hit.y,hit.z))){
      this.selectCore([hit.x,hit.y,hit.z]);return true;
    }
    const id=this.aimed();if(id){this.enter(id);return true;}return false;
  }
  aimedHit(){const g=this.game;g.camera.getWorldDirection(this.ray.direction);this.ray.origin.copy(g.camera.position);return this.renderer.pickHit?.(this.ray,14)||null;}
  aimed(){const g=this.game;g.camera.getWorldDirection(this.ray.direction);this.ray.origin.copy(g.camera.position);return this.renderer.pick(this.ray,14);}
  aimedAtCore(vHit){
    if(!vHit?.id||!vHit?.point)return false;
    const v=this.vehicles.get(vHit.id);if(!v?.core||!v.pose)return false;
    const lp=worldToVehicleLocal(v.pose,vHit.point.x,vHit.point.y,vHit.point.z);
    const [cx,cy,cz]=v.core,pad=0.05;
    return Math.abs(lp.x-cx)<=0.5+pad&&lp.y>=cy-pad&&lp.y<=cy+1+pad&&Math.abs(lp.z-cz)<=0.5+pad;
  }
  selectCore(core,mode='car'){
    if(!this.selection)this.idleLabel=this.game.ui.selection?.textContent;
    const coreId=this.game.world.overrides?.getCell?.(core[0],core[1],core[2])??this.game.world.getBlock(core[0],core[1],core[2]);
    const isLift=coreId===LIFT_CORE;
    this.selection={core,first:null,mode:isLift?'lift':mode,automatic:true,liftOnly:isLift};
    try{Object.assign(this.selection,connectedVehicleCells(this.game.world,core));this.renderer.setSelection(this.selection.cells);}
    catch(error){this.selection.error=error.message;this.renderer.setSelection([[...core,isLift?LIFT_CORE:VEHICLE_CORE]]);}
    this.game.ui.open('vehicles');
  }
  manualSelection(){
    const s=this.selection;s.manual=true;s.automatic=false;s.first=null;delete s.cells;delete s.error;this.renderer.setSelection(null);
    this.game.ui.message('Step 1 of 2: aim at the first corner and press Mark first corner.');this.game.ui.panel.close();
  }
  mark(hit){
    if(!hit)return this.game.ui.message('Aim at a block on the corner of your build.');
    const point=[hit.x,hit.y,hit.z],s=this.selection;
    if(!s.first){s.first=point;this.renderer.setSelection([[...point,VEHICLE_CORE]]);this.game.ui.message('Step 2 of 2: aim at the opposite corner and press Mark opposite corner.');return;}
    try{Object.assign(s,selectVehicleCells(this.game.world,s.first,point,s.core));s.manual=false;this.renderer.setSelection(s.cells);this.game.ui.open('vehicles');}
    catch(error){this.game.ui.message(error.message);}
  }
  cancelSelection(){
    this.kits?.cancel();this.selection=null;this.renderer.setSelection(null);
    if(this.idleLabel&&this.game.ui.selection)this.game.ui.selection.textContent=this.idleLabel;this.idleLabel=null;
  }
  cancelSelectionFor(x,y,z){
    const s=this.selection;if(!s)return false;
    const match=(p)=>Array.isArray(p)&&p[0]===x&&p[1]===y&&p[2]===z;
    if(match(s.core)||match(s.first)||s.cells?.some(c=>c[0]===x&&c[1]===y&&c[2]===z)){this.cancelSelection();return true;}
    return false;
  }
  convert(mode){
    const s=this.selection;if(!s?.cells||this.awaitConversion)return;
    try{
      const fresh=s.automatic?connectedVehicleCells(this.game.world,s.core):selectVehicleCells(this.game.world,s.from,s.to,s.core);
      if(JSON.stringify(fresh.cells)!==JSON.stringify(s.cells)){
        Object.assign(s,fresh);this.renderer.setSelection(s.cells);this.game.ui.open('vehicles');this.game.ui.message('The build changed. Review the new preview, then Convert.');return;
      }
    }catch(error){s.error=error.message;delete s.cells;this.game.ui.open('vehicles');return;}
    if(this.game.send('vehicle-convert',{core:s.core,from:s.from,to:s.to,mode})){this.awaitConversion=this.game.connection.pending;this.game.ui.panel.close();}
  }
  enter(id){
    const g=this.game,v=this.vehicles.get(id);if(!v||!g.canEdit())return;
    if(g.battle?.me)return g.ui.message('Leave the battlefield before driving a vehicle.');
    if(v.pilot)return g.ui.message('That vehicle already has a driver.');
    if(this.driving)return g.ui.message('Park your current vehicle first.');
    g.connection.vehicle('vehicle-claim',{vehicleId:id});
  }
  park(){
    const v=this.vehicles.get(this.driving);if(!v)return;
    this.parking=true;this.releaseSent=this.game.connection.vehicle('vehicle-release',{vehicleId:v.id,lease:this.lease,seq:++this.seq,pose:v.pose});
    this.game.ui.panel.close();
  }
  stop(){
    if(this.driving){
      const v=this.vehicles.get(this.driving),g=this.game;
      if(v){const p=vehiclePoint(v.pose,v.core);g.player.pos={x:p.x,y:Math.min(179,p.y+2),z:p.z};}
      g.player.flying=true;g.player.vel={x:0,y:0,z:0};
    }
    this.driving=null;this.lease=null;this.parking=false;this.releaseSent=false;
    if(this.driveLabel&&this.game.ui.selection)this.game.ui.selection.textContent=this.driveLabel;this.driveLabel=null;
  }
  edit(id){
    const g=this.game,v=this.vehicles.get(id);if(!v||v.pilot||!g.canEdit())return;
    const rows=parkedCells(v);
    for(const [x,y,z] of rows){
      if(y<1||y>63)return g.ui.message('Bring it below the building ceiling before editing.');
      if(!g.world.isLoaded(x,z))return g.ui.message('Go near the vehicle so its surroundings can load.');
      const block=g.world.getBlock(x,y,z);
      if(block!==B.AIR&&block!==B.WATER)return g.ui.message('Move to a clear space before turning this vehicle back into blocks.');
    }
    if(g.send('vehicle-edit',{vehicleId:id})){this.justCreated=null;g.ui.panel.close();g.ui.message('Turned back into normal blocks — no longer a vehicle.');}
  }
  toggleView(){this.chase=!this.chase;}
  carryPlayer(){if(!this.driving)carryPlayerOnVehicle(this.game.player,this.vehicles,this.prevPoses);}
  collidePlayer(prevPos){if(!this.driving)return resolvePlayerVehicleCollisions(this.game.player,this.vehicles,this.bodies,prevPos);return{hit:false,standingOn:null};}
  update(dt){
    this.clock+=dt;const g=this.game;
    if(this.selection?.core&&!this.selection.kit&&!g.applying&&!g.transactions.length){
      const [cx,cy,cz]=this.selection.core;
      if(g.world.isLoaded(cx,cz)&&!isVehicleCore(g.world.getBlock(cx,cy,cz)))this.cancelSelection();
    }
    if(this.kits.pending&&g.connection.connected&&!g.connection.pending&&!g.applying&&!g.transactions.length)this.kits.pending=null;
    if(this.selection?.kit)this.kits.update(g.actions.hit);
    if(this.awaitConversion&&g.connection.connected&&!g.connection.pending&&!g.applying&&!g.transactions.length){this.awaitConversion=null;g.ui.open('vehicles');}
    for(const v of this.vehicles.values()){
      if(v.id===this.driving){
        const oldYaw=v.pose.yaw,keys=g.input.keys,body=this.bodies.get(v.id);
        const isLift=v.mode==='lift';
        const forward=isLift?0:(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
        const turn=isLift?0:(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
        const lift=isLift
          ?((keys.Space||keys.KeyW||keys.ArrowUp?1:0)-(keys.ShiftLeft||keys.ShiftRight||keys.KeyS||keys.ArrowDown?1:0))
          :((keys.Space?1:0)-(keys.ShiftLeft||keys.ShiftRight?1:0));
        const boost=!isLift&&!!keys.KeyZ&&forward>0;
        this.boosting=boost;
        if(g.connection.connected&&!g.connection.stage&&!g.paused&&!this.parking&&!g.applying&&!g.transactions.length){
          const probe=(x,y,z)=>({loaded:g.world.isLoaded(x,z),solid:!!isSolid(g.world.getBlock(x,y,z)),water:g.world.getBlock(x,y,z)===B.WATER});
          const belt=!isLift&&v.mode!=='plane'?sampleVehicleBelt(g.world,body,v.pose,vehiclePoint,v._beltDir):null;
          v._beltDir=belt?belt.dir:null;
          const carry=belt?{x:belt.vx,z:belt.vz}:null;
          let result=stepVehicle(body,v.pose,{forward,turn,lift},dt,{mode:v.mode,probe,carry});
          v.pose=result.pose;
          // Turbo boost: smooth extra half-step (validated by updated server speed budget)
          if(boost&&!result.blocked){
            const extra=stepVehicle(body,v.pose,{forward,turn:0,lift},dt*.5,{mode:v.mode,probe});
            if(!extra.blocked)v.pose=extra.pose;
          }
          // Gentle steering slide when bumping an angled wall on land
          if(result.blocked&&result.reason==='solid'&&v.mode==='car'&&forward!==0&&turn===0){
            const nudge=stepVehicle(body,v.pose,{forward:0,turn:0.45,lift:0},dt,{mode:v.mode,probe});
            if(!nudge.blocked)v.pose=nudge.pose;
          }
          if(result.blocked&&this.clock-(this.blockedAt||-5)>2){g.ui.message(result.reason==='unloaded'?'Waiting for the moor ahead to load…':'Vehicle bumped into '+result.reason+'. Steer around!');this.blockedAt=this.clock;}
        }
        const yawDelta=Math.atan2(Math.sin(v.pose.yaw-oldYaw),Math.cos(v.pose.yaw-oldYaw));
        g.player.yaw=Math.atan2(Math.sin(g.player.yaw-yawDelta),Math.cos(g.player.yaw-yawDelta));
        const point=vehiclePoint(v.pose,v.core);Object.assign(g.player.pos,{x:point.x,y:Math.min(180,Math.max(1,point.y+.55)),z:point.z});
        const tilt=this.fx?.stepTilt(v.id,turn,lift,forward!==0||lift!==0,boost,dt)||null;
        this.fx?.emit(point,v.pose.yaw,v.mode,boost,forward!==0);
        this.renderer.setPose(v.id,v.pose,tilt);
        if(this.parking){if(!this.releaseSent)this.park();}
        else if(this.clock-this.sent>=.26&&g.connection.vehicle('vehicle-drive',{vehicleId:v.id,lease:this.lease,seq:++this.seq,pose:v.pose}))this.sent=this.clock;
        continue;
      }else if(v.target){
        const t=Math.min(1,dt*12);for(const key of ['x','y','z'])v.pose[key]+=(v.target[key]-v.pose[key])*t;
        v.pose.yaw+=Math.atan2(Math.sin(v.target.yaw-v.pose.yaw),Math.cos(v.target.yaw-v.pose.yaw))*t;
      }
      this.renderer.setPose(v.id,v.pose);
    }
    if(this.prevPoses){this.prevPoses.clear();for(const [id,v] of this.vehicles)if(v?.pose)this.prevPoses.set(id,{...v.pose});}
    this.fx?.update(dt);
    const ui=g.ui;
    ui.vehicleDrive.hidden=!this.driving;
    ui.tools.hidden=!!this.driving;
    if(this.driving){
      const drv=this.vehicles.get(this.driving);
      ui.place.textContent='Park';
      ui.selection.textContent=drv.mode==='lift'
        ?'Riding lift · Space / W / ↑ UP · Shift / S / ↓ DOWN · E or Park to exit'
        :'Driving '+drv.mode+(this.boosting?' · TURBO!':'')+' · WASD move · Z turbo · V view'+(drv.mode==='car'?'':' · Space/Shift rise or dive');
    }
    else if(this.selection)ui.place.textContent=this.selection.kit?'Place '+vehicleKit(this.selection.kit).name.toLowerCase():this.selection.manual?(this.selection.first?'Mark opposite corner':'Mark first corner'):'Review vehicle';
    else if(g.actions.selected.type==='block'){
      const hit=g.actions.hit;ui.place.textContent=hit&&isVehicleCore(g.world.getBlock(hit.x,hit.y,hit.z))?'Use core':this.aimed()?'Enter':'Place';
    }else ui.place.textContent=g.actions.selected.type==='weapon'?'Fire':g.actions.selected.type==='bomb'?'Throw / place':'Place';
  }
  camera(dt = 0.016){
    const v=this.vehicles.get(this.driving);if(!v||!this.chase)return;
    const body=this.bodies.get(v.id),p=vehiclePoint(v.pose,body.control);
    if(this.fx)this.fx.chaseCamera(this.game.camera,p,v.pose.yaw,body.radius,this.boosting,dt);
    else{const d=Math.min(22,7+body.radius*.5);this.game.camera.position.set(p.x-Math.sin(v.pose.yaw)*d,p.y+d*.5,p.z+Math.cos(v.pose.yaw)*d);this.game.camera.lookAt(p.x,p.y+1,p.z);}
  }
  dispose(){this.fx?.dispose();this.renderer.dispose();this.vehicles.clear();this.bodies.clear();this.prevPoses.clear();this.events.clear();}
}
