import * as THREE from 'three';
import { B } from '../defs.js';
import { Player } from '../player.js';
import { Sky } from '../sky.js';
import { AudioEngine } from '../audio.js';
import { initMaterials, getMaterials } from '../mesher.js';
import { retintAtlasForSeason } from '../textures.js';
import { UnderwaterLayer } from '../underwater.js';
import { HorizonSkirt } from '../horizon.js';
import { updateSharedEnvironment } from '../environmentFrame.js';
import { AdaptiveViewDistance } from '../viewDistance.js';
import { seasonStateAtPhase } from '../season.js';
import { FreeplayWorld } from './world.js';
import { FreeplayScenery } from './scenery.js';
import { ExplosionEffects } from './effects.js';
import { FreeplayPopulation } from './population.js';
import { FreeplayInput } from './input.js';
import { FreeplayActions } from './actions.js';
import { FreeplayPeers } from './peers.js';
import { FREEPLAY } from './config.js';
import { bombById } from './catalogue.js';
import { FreeplayMap } from './map.js';
import { FreeplaySleep } from './sleep.js';
import { sunSeason } from './day-clock.js';
import { FreeplayMonsters } from './monsters.js';
import { paintFutureAtlas } from './future-blocks.js';
import { paintSandboxAtlas, registerSandboxBlocks } from './sandbox-blocks.js';
import { ActiveBlocksController } from './active-blocks.js';
import { FreeplayWaterSync } from './water-sync.js';
import { FreeplayHomeBase } from './home-base.js';
import { FreeplaySigns } from './signs.js';
import { FreeplayDining } from './dining.js';
import { FreeplayTableFolk } from './table-folk.js';
import { FreeplayBedtime } from './bedtime.js';
import { FreeplayVehicles } from './vehicles.js';
import { FreeplayBattle } from './battle.js';
import { FreeplayNpcChat } from './npc-chat.js';
import { FreeplayNpcAiMind } from './npc-ai-mind.js';
import { FreeplayHighlighter } from './highlighter.js';
import { NpcDoorController, isDoorBlock, isClosedDoor, isDoubleDoorAt } from './doors.js';
import { villageClock } from './npc-brain.js';
import { renderPeoplePanel, renderTalkPanel } from './npc-ui.js';
import { FreeplayLook } from './look.js';
import { rememberLocalProfile, normalizeProfile } from './npc-profile.js';

// Extra soft light after dark, so there is still something to see when building at night.
const NIGHT_LIFT=.45;

export class FreeplayGame extends FreeplayLook {
  constructor(ui,connection,settings) {
    super();
    this.ui=ui;this.connection=connection;this.settings=settings;this.paused=false;this.active=true;this.ready=false;
    this.transactions=[];this.applying=null;this.resyncPending=false;this.frameTimes=[];this.elapsed=0;this.lastPos=0;this.pendingPeers=[];
    this.scene=new THREE.Scene();this.camera=new THREE.PerspectiveCamera(75,1,.08,800);this.camera.rotation.order='YXZ';
    this.renderer=new THREE.WebGLRenderer({canvas:ui.canvas,antialias:false,powerPreference:'high-performance'});
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    registerSandboxBlocks();
    this.atlas=getMaterials()?.opaque.map||initMaterials();
    paintFutureAtlas(this.atlas);
    paintSandboxAtlas(this.atlas);
    paintSandboxAtlas(getMaterials()?.cutout?.map);
    this.viewDist=new AdaptiveViewDistance({renderer:this.renderer,fine:!settings.plain,freeplay:true});
    this.world=new FreeplayWorld(this.scene,FREEPLAY.seed);this.world.renderDist=this.viewDist.current;
    this.player=new Player(this.world);this.player.creative=true;this.player.god=true;this.player.fatigue=0;
    this.player.name=connection.auth.name;this.player.pitch=-.22;this.home();
    this.sky=new Sky(this.scene,this.camera);this.sky.forceClear=true;this.sky.gfx=settings.plain?'plain':'fine';
    this.season=seasonStateAtPhase(.37);this.sunSeason=sunSeason(this.season);retintAtlasForSeason(this.season);
    this.scenery=new FreeplayScenery(this);this.effects=new ExplosionEffects(this.scene,settings);
    this.audio=new AudioEngine();this.audio.setMuted(!!settings.muted);
    this.activeBlocks=new ActiveBlocksController(this);
    this.waterSync=new FreeplayWaterSync(this);
    this.homeBase=new FreeplayHomeBase(this);
    this.horizon=new HorizonSkirt(this.scene,this.world.gen.geo);
    this.underwater=new UnderwaterLayer(this.scene,this.world,this.world.gen.geo,{plain:!!settings.plain});
    this._uwState={blend:0,color:new THREE.Color()};this._talkDir=new THREE.Vector3();
    this.doors=new NpcDoorController(this);
    this.population=new FreeplayPopulation(this.scene,this.world,FREEPLAY.seed,this.doors);
    this.npcChat=new FreeplayNpcChat(this);
    this.npcAi=new FreeplayNpcAiMind(this);
    this.peers=new FreeplayPeers(this.scene,'a'+connection.auth.acct,this.world);
    this.map=new FreeplayMap(this);
    this.input=new FreeplayInput(this,ui.canvas,ui.root);this.actions=new FreeplayActions(this);
    this.highlighter=new FreeplayHighlighter(this);this.population.highlighter=this.highlighter;
    this.vehicles=new FreeplayVehicles(this);
    this.signs=new FreeplaySigns(this);this.dining=new FreeplayDining(this);this.tableFolk=new FreeplayTableFolk(this);this.population.tables=this.tableFolk;this.bedtime=this.population.beds=new FreeplayBedtime(this);
    this.battle=new FreeplayBattle(this);
    this.sleep=new FreeplaySleep(this);
    this.monsters=new FreeplayMonsters(this);
    this.resize=()=>{this.applyResolution();this.camera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();};
    this.startLook();window.addEventListener('resize',this.resize);this.resize();
    this.previous=performance.now();this.frameId=requestAnimationFrame(now=>this.frame(now));
  }
  home(){
    if(this.battle?.locked()){this.ui.message('Finish the battle or forfeit in Army before returning to your base.');this.ui.open('battle');return;}
    if(this.battle?.me){this.battle.wantHome=true;this.battle.leave();return;}
    if(this.vehicles?.driving){this.vehicles.afterPark=()=>this.home();this.vehicles.park();return;}
    const base=this.homeBase?.spawnPoint?.();
    if(base){
      Object.assign(this.player.pos,base);this.player.flying=false;this.player.vel={x:0,y:0,z:0};this.player.pitch=-.18;
      if(this.ui.fly){this.ui.fly.textContent='Fly';this.ui.fly.setAttribute('aria-pressed','false');}
      this.ui.message('🚩 Returned to your flagged base.');
      return;
    }
    const spawn=this.world.gen.findSpawn();Object.assign(this.player.pos,spawn);this.player.pos.y=Math.max(spawn.y,45);
    this.player.flying=true;this.player.vel={x:0,y:0,z:0};this.player.yaw=Math.PI;this.player.pitch=-.35;
    if(this.ui.fly){this.ui.fly.textContent='Fly: on';this.ui.fly.setAttribute('aria-pressed','true');}
  }
  transaction(value){
    if(value.snapshot||value.replace){
      // A complete authoritative state already contains all earlier operations.
      this.transactions.length=0;this.applying=null;this.resyncPending=false;this.actions.cancel();this.waterSync?.cancel();this.activeBlocks?.clearRiders();
    }else if(this.resyncPending)return;
    const retained=[...this.transactions,value];
    if(this.applying)retained.push(this.applying.transfer);
    const chunks=retained.reduce((total,transfer)=>total+transfer.edits.chunks.size,0);
    if(retained.length>FREEPLAY.maxPendingTransactions||chunks>FREEPLAY.maxChunks){
      // Hidden tabs still receive WebSocket commits while animation frames stop.
      // Bound actual allocated arrays, not merely the number of edited voxels.
      this.transactions.length=0;this.applying=null;this.ready=false;this.resyncPending=true;this.actions.cancel();
      this.ui.message('Catching up with the saved moor…');
      queueMicrotask(()=>{if(this.active&&this.resyncPending)this.connection.reconnect();});
      return;
    }
    this.transactions.push(value);this.ui.message('Preparing the shared world…');
  }
  applyTransaction(){
    if(!this.applying&&this.transactions.length){
      const transfer=this.transactions.shift();
      if(transfer.snapshot||transfer.replace){
        this.actions.cancel();this.world.replaceOverrides(transfer.edits);this.scenery.invalidate();
        const returnHome=transfer.replace||!this.ready;
        this.complete(transfer);if(returnHome)this.home();
        this.world.primeAround?.(this.player.pos.x,this.player.pos.z,2);
        return;
      }
      this.applying={transfer,iterator:transfer.edits.cells(),done:0};
    }
    const work=this.applying;if(!work)return;
    const rows=[];let next;
    for(let i=0;i<FREEPLAY.applyCellsPerFrame;i++){next=work.iterator.next();if(next.done)break;rows.push(next.value);}
    this.world.applyEdits(rows);work.done+=rows.length;
    this.ui.message('Changing the moor · '+Math.round(work.done/Math.max(1,work.transfer.count)*100)+'%');
    if(next?.done){this.applying=null;this.complete(work.transfer);}
  }
  complete(transfer){
    this.ready=true;
    if(transfer.replace){this.battle?.disconnected();this.monsters.clear();}
    this.monsters.struck(transfer);
    this.homeBase?.syncEpoch(transfer.epoch,!!transfer.replace);
    this.vehicles?.apply(transfer);this.signs?.apply(transfer);
    if(!transfer.snapshot&&transfer.kind==='weapon'){
      this.actions.weapons.impact(transfer);
      if(transfer.actor===this.player.name&&transfer.center)this.waterSync?.seedFromBlast(transfer.center,7,5);
    }
    if(!transfer.snapshot&&transfer.kind==='blast'){
      const bomb=bombById(transfer.bomb),[x,y,z]=transfer.center;
      if(bomb){
        const event={x,y,z,kind:bomb.id,radius:bomb.radius,depth:bomb.depth,id:String(transfer.revision)};
        this.effects.detonate(event);this.population.blast(event,this.npcChat);
        if(transfer.actor===this.player.name)this.waterSync?.seedFromBlast(transfer.center,bomb.radius,bomb.depth);
      }
    }
    if(transfer.replace){this.doors.dispose();this.npcAi.dispose();this.npcChat.dispose();this.tableFolk.clear();this.bedtime.clear();this.population.dispose();this.population=new FreeplayPopulation(this.scene,this.world,FREEPLAY.seed,this.doors);this.population.highlighter=this.highlighter;this.population.tables=this.tableFolk;this.population.beds=this.bedtime;this.population.apply(transfer);this.ui.message(transfer.kind==='restore'?'The saved moor is back.':'A fresh moor for both of thee.');}
    else{
      this.population.apply(transfer);
      const spawned=[...(transfer.npcs?.values()||[])].find(Boolean);
      this.ui.message(transfer.snapshot?'The moor is yours. Build, populate a town, fly or choose a bomb.':transfer.kind==='npc-spawn'?((spawned?.name||'New townsperson')+' moved in!'):transfer.kind==='npc-job'?(!spawned?'Saved for both of thee.':(spawned.name||'The villager')+(spawned.job?' is a waiter now!':' has finished being a waiter.')):transfer.kind==='npc-remove'?'Townsperson sent on their way.':transfer.kind==='undo'?'Latest shared change undone.':'Saved for both of thee.');
    }
    this.ui.undo.disabled=!this.connection.history.length;
    this.ui.error.hidden=true;
  }
  canEdit(){
    if(!this.ready||this.applying||this.transactions.length||!this.connection.connected||this.connection.stage||this.connection.pending){this.ui.message('Wait until the shared world is ready.');return false;}
    return true;
  }
  send(type,fields={}){
    if(!this.canEdit())return false;
    try{this.connection.command(type,fields);return true;}catch(error){this.ui.report(error.message);return false;}
  }
  spawnCustomNpc(role,name,pos,profile=null){
    const lim=FREEPLAY.worldLimit;
    const cleanPos=[Math.max(-lim,Math.min(lim,Math.round(pos[0]))),Math.max(1,Math.min(63,Math.round(pos[1]))),Math.max(-lim,Math.min(lim,Math.round(pos[2])))];
    const cleanProfile=profile?normalizeProfile(profile,role):null;
    if(cleanProfile)rememberLocalProfile({role,name:name||'',home:cleanPos,profile:cleanProfile});
    return this.send('npc-spawn',cleanProfile?{role,name:name||'',pos:cleanPos,profile:cleanProfile}:{role,name:name||'',pos:cleanPos});
  }
  peoplePanel(parent){renderPeoplePanel(parent,this);}
  talkPanel(parent,member){renderTalkPanel(parent,this,member);}
  openNpcChat(member){if(member)this.ui.open('talk',member);}
  talkNearest(){
    this.camera.getWorldDirection(this._talkDir);
    const m=this.actions?.aimedNpc?.(20)||this.population.nearestTalkable(this.player.pos,this._talkDir,18);
    if(m)this.openNpcChat(m); else this.ui.message('Move closer to a townsperson to talk, or open People to chat or place folk.');
  }
  use(){this.actions.use();}break(){this.actions.break();}primary(){this.actions.primary();}
  fly(){if(this.vehicles?.driving||this.battle?.me)return;this.player.flying=!this.player.flying;this.player.vel.y=0;this.ui.fly.textContent=this.player.flying?'Fly: on':'Fly';this.ui.fly.setAttribute('aria-pressed',String(this.player.flying));}
  pause(value){this.paused=value;this.input?.pause(value);}
  unlockAudio(){
    try{this.audio?.init();if(this.audio?.ctx?.state==='suspended')this.audio.ctx.resume();this.audio?.setMuted(!!this.settings.muted);}catch{}
    this.effects.unlockAudio().catch(()=>this.ui.message('Sound is unavailable; play can continue.'));
  }
  setting(key,value){
    this.settings[key]=value;this.effects[key]=value;
    if(key==='plain'){this.world.renderDist=this.viewDist.configure({fine:!value});this.effects.dispose();this.effects=new ExplosionEffects(this.scene,this.settings);this.unlockAudio();this.plainChanged();}
    if(key==='muted'){this.audio?.setMuted(!!value);this.effects.audio?.setMuted?.(value);}
  }
  frame(now){
    if(!this.active)return;
    const raw=now-this.previous,dt=Math.min(.05,raw/1000);this.previous=now;this.elapsed+=dt;
    this.frameTimes.push(raw);if(this.frameTimes.length>300)this.frameTimes.shift();
    try{
      this.applyTransaction();
      const p=this.player;
      const pcx=Math.floor(p.pos.x/16),pcz=Math.floor(p.pos.z/16);
      const centerReady=!!this.world.chunkAt(pcx,pcz)?.meshes;
      this.world.update(p.pos.x,p.pos.z,centerReady?{budgetMs:7,maxGenerate:2,maxMesh:2}:{budgetMs:18,maxGenerate:4,maxMesh:4});
      p.creative=true;p.god=true;p.fatigue=0;p.wetness=0;p.temperature=20;p.health=20;p.hunger=20;p.air=10;
      if(!this.paused&&this.ready){this.input.update(dt);if(!this.dining.update(dt)&&!this.vehicles.driving){this.activeBlocks.beforePlayer(dt);this.vehicles.carryPlayer();const prev=this._prevPos||(this._prevPos={x:0,y:0,z:0});prev.x=p.pos.x;prev.y=p.pos.y;prev.z=p.pos.z;p.update(dt,this.input,this.audio,this.season);this.vehicles.collidePlayer(prev);}}
      this.activeBlocks.update(dt);
      this.waterSync.update(dt);
      this.homeBase.update(dt,p.pos);
      this.vehicles.update(dt);
      this.battle.update(dt);
      p.pos.y=Math.min(180,Math.max(1,p.pos.y));
      p.pos.x=Math.max(-FREEPLAY.worldLimit+1,Math.min(FREEPLAY.worldLimit-1,p.pos.x));
      p.pos.z=Math.max(-FREEPLAY.worldLimit+1,Math.min(FREEPLAY.worldLimit-1,p.pos.z));
      this.camera.position.set(p.pos.x,p.pos.y+p.eye,p.pos.z);this.camera.rotation.set(p.pitch,p.yaw,0,'YXZ');this.camera.updateMatrixWorld();
      this.vehicles.camera(dt);this.monsters.update(dt);this.signs.update(dt);
      if(this.effects.applyShake)this.effects.applyShake(this.camera.position);
      this.camera.updateMatrixWorld();
      const fine=!this.settings.plain;
      this.sky.gfx=fine?'fine':'plain';this.sleep.update(dt);const day=this.connection.dayClock.total(),time=day%1;
      this.sky.day=Math.floor(day);this.sky.time=time;this.sky.update(dt,p.pos,this.sunSeason);this.sky.day=Math.floor(day);this.sky.time=time;
      this.sky.ambient.intensity+=NIGHT_LIFT*(1-this.sky.sol.dayness);
      this.population.villageClock=villageClock(day);
      const cpos=this.camera.position;
      const env=updateSharedEnvironment({
        world:this.world,scene:this.scene,sky:this.sky,horizon:this.horizon,
        underwater:this.applying?null:this.underwater,ripples:null,
        playerPos:p.pos,cameraPos:cpos,season:this.season,era:'1900',
        fine,dt,elapsed:this.elapsed,uwState:this._uwState,
      });
      if(this.audio?.ctx){
        const coast=this.world.gen?.geo?.coastT?.(p.pos.x,p.pos.z)||0;
        const nearRiver=this.world.gen?.geo?.nearRiver?.(p.pos.x,p.pos.z,8)?0.7:0;
        this.audio.setListener(p.pos,p.yaw,this._uwState.blend>0.35);
        this.audio.update(dt,{windiness:Math.min(1,Math.max(0,(p.pos.y-26)/24)),season:this.season,nearWater:nearRiver,onCoast:coast,underwater:this._uwState.blend>0.35});
      }
      if(this.population?.group)this.population.group.visible=centerReady;
      if(!this.applying){this.scenery.update(dt);this.doors.update();this.population.update(dt,p.pos,this.audio,p.yaw,this.actions?.weapons?.sheep.walking());this.npcAi.update(dt,p.pos);this.npcChat.update(dt,p.pos);}
      if(this.ui.talk&&!this.paused){
        if((this._hintT=(this._hintT||0)-dt)<=0){
          this._hintT=.08;
          this.camera.getWorldDirection(this._talkDir);
          const aimed=this.actions?.aimedNpc?.(18);
          const near=aimed||this.population.nearestTalkable(p.pos,this._talkDir,16);
          const hit=this.actions?.hit;
          const hitDoor=hit&&isDoorBlock(this.world.getBlock(hit.x,hit.y,hit.z));
          // At a sign, Write takes Talk's place in the bar, and the hint moves off the words.
          const atSign=!aimed&&!this.dining.seat&&!!this.signs.near();if(this.ui.sign.hidden===atSign){this.ui.sign.hidden=!atSign;this.ui.talkHint.classList.toggle('fp-hint-low',atSign);}
          const table=this.dining.offer(atSign||!!aimed);const hideTalk=!near||atSign||!!table;if(this.ui.talk.hidden!==hideTalk)this.ui.talk.hidden=hideTalk;
          if(near){const lbl='💬 Talk: '+(near.name||'Folk').split(' ')[0]+' (T)';if(this.ui.talk.textContent!==lbl)this.ui.talk.textContent=lbl;}
          const doorName=hitDoor&&isDoubleDoorAt(this.world,hit.x,hit.y,hit.z)?'double door':'door';
          const vHit=!this.vehicles?.driving&&this.vehicles?.aimedHit?.();
          const atVehCore=vHit&&this.vehicles.aimedAtCore?.(vHit);
          const nextHint=this.activeBlocks?.onLift?'🛗 On Lift · Hold Space = UP · Hold Shift = DOWN':atVehCore?'🚗 Click to break vehicle back into blocks · Right-click/E to drive':hitDoor?(isClosedDoor(this.world.getBlock(hit.x,hit.y,hit.z))?`🚪 Click / Place to open ${doorName}`:`🚪 Click / Place to close ${doorName}`):aimed?'💬 Click or press T to talk to '+(aimed.name||'Folk'):atSign?'✏️ Press R to write on the sign':table?.hint||'';
          if(this.ui.talkHint&&this.ui.talkHint.textContent!==nextHint)this.ui.talkHint.textContent=nextHint;
        }
      }else if(this.ui.talkHint&&this.ui.talkHint.textContent!=='')this.ui.talkHint.textContent='';
      this.effects.update(dt,p.pos);this.peers.update(dt,p.pos);this.actions.update(dt);this.highlighter?.update(dt);this.map.update(dt);
      if(this.ready&&!this.applying&&!this.paused){const nd=this.viewDist.update(raw,dt);if(nd!=null)this.world.renderDist=nd;}
      this.drawLook(dt,raw);
      if(this.elapsed-this.lastPos>.25){
        this.lastPos=this.elapsed;
        const yaw=Math.atan2(Math.sin(p.yaw||0),Math.cos(p.yaw||0));
        this.connection.position({x:p.pos.x,y:Math.min(180,Math.max(1,p.pos.y)),z:p.pos.z,yaw});
      }
    }catch(error){this.ui.report('The world paused after an error. Reconnect or reload to recover.');console.error('freeplay-runtime',error);this.pause(true);this.active=false;return;}
    this.frameId=requestAnimationFrame(time=>this.frame(time));
  }
  snapshot(){return{ready:this.ready,paused:this.paused,applying:!!this.applying,queued:this.transactions.length,epoch:this.connection.epoch,revision:this.connection.revision,
    day:this.connection.dayClock.total(),player:{...this.player.pos,health:this.player.health,flying:this.player.flying},overrides:this.world.overrides.size,chunks:this.world.chunks.size,
    meshes:[...this.world.chunks.values()].filter(c=>c.meshes).length,drawCalls:this.renderer.info.render.calls,triangles:this.renderer.info.render.triangles,
    battle:this.battle.state,battlePlayer:this.battle.me,monsters:this.monsters.stats(),alight:this.activeBlocks.traps.fire.alight.size,
    vehicles:[...this.vehicles.vehicles.values()].map(v=>({id:v.id,mode:v.mode,pose:{...v.pose},cells:v.cells,core:v.core,pilot:v.pilot})),driving:this.vehicles.driving,
    graphics:this.lookStats(),effects:this.effects.stats(),signs:this.signs.stats(),dining:this.dining.stats(),tableFolk:this.tableFolk.stats(),bedtime:this.bedtime.stats(),population:this.population.stats(),frameTimes:[...this.frameTimes]};}
  dispose(){
    this.active=false;cancelAnimationFrame(this.frameId);window.removeEventListener('resize',this.resize);
    this.transactions.length=0;this.applying=null;this.resyncPending=false;this.waterSync?.cancel();
    this.monsters.dispose();this.sleep.dispose();this.battle.dispose();this.signs.dispose();this.dining.dispose();this.vehicles.dispose();this.map.dispose();this.input.dispose();this.actions.dispose();this.highlighter?.dispose();this.peers.dispose();this.npcAi.dispose();this.npcChat.dispose();this.doors.dispose();this.tableFolk.clear();this.bedtime.clear();this.population.dispose();this.underwater.dispose();this.horizon?.dispose();this.homeBase.dispose();this.activeBlocks.dispose();this.effects.dispose();this.scenery.dispose();this.world.dispose();this.stopLook();this.sky.dispose();this.renderer.dispose();
  }
}
