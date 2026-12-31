import { captureMouse } from '../preferences.js';
import { isTypingTarget } from '../interactions.js';
import { weaponById } from './weapons.js';

export class FreeplayInput {
  constructor(game, canvas, root) {
    this.game=game; this.canvas=canvas; this.keys={}; this.jumpTapped=false; this.paused=false;
    this.controller=new AbortController(); const options={signal:this.controller.signal};
    const listen=(target,type,fn,extra={})=>target.addEventListener(type,fn,{...options,...extra});
    listen(window,'keydown',e=>{
      if(e.code==='KeyM'&&!e.repeat&&!isTypingTarget(e.target)){
        e.preventDefault();if(game.sleep?.abed)return;if(game.ui.panel.open)game.ui.panel.close();else game.ui.open('map');return;
      }
      if((e.code==='KeyN'||e.code==='Escape'&&game.sleep?.abed)&&!e.repeat&&!isTypingTarget(e.target)&&!game.ui.panel.open){
        e.preventDefault();game.sleep?.toggle();return;
      }
      if (this.paused || isTypingTarget(e.target)) return;
      if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
      this.keys[e.code]=true;
      if (!e.repeat) {
        if (e.code==='Space') this.jumpTapped=true;
        if (e.code==='KeyF') game.fly();
        if (e.code==='KeyB') game.ui.open('build');
        if (e.code==='KeyX') game.ui.open('bombs');
        if (e.code==='KeyG') game.ui.open('weapons');
        if (e.code==='KeyP') game.ui.open('people');
        if (e.code==='KeyK') game.homeBase?.plantHere();
        if (e.code==='KeyH') game.home?.();
        if (e.code==='KeyT') game.talkNearest?.();
        if (e.code==='KeyR') { if((game.dining?.seat&&game.dining.act())||game.signs?.openNear()||game.dining?.act()) e.preventDefault(); else game.ui.rotateBuild(); }
        if (e.code==='KeyE') { if(!game.actions.interact?.() && !game.vehicles?.interact(game.actions.target())) game.talkNearest?.(); }
        if (e.code==='KeyV') game.vehicles?.toggleView();
        if (e.code==='Escape') game.ui.open('menu');
      }
    });
    listen(window,'keyup',e=>{ delete this.keys[e.code]; });
    listen(window,'blur',()=>this.clear());
    listen(document,'visibilitychange',()=>{ if(document.hidden)this.clear(); });
    listen(canvas,'contextmenu',e=>e.preventDefault());
    listen(canvas,'pointerdown',e=>{
      if(this.paused)return;
      game.unlockAudio();
      if(e.pointerType==='mouse' && document.pointerLockElement===canvas){
        if(e.button===2)game.use(); else if(e.button===0){this.firing=true;game.primary();} return;
      }
      this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,button:e.button,type:e.pointerType};
      canvas.setPointerCapture(e.pointerId);
    });
    listen(canvas,'pointermove',e=>{
      if(this.paused)return;
      if(document.pointerLockElement===canvas){this.look(e.movementX,e.movementY);return;}
      if(this.drag?.id!==e.pointerId)return;
      this.look(e.clientX-this.drag.x,e.clientY-this.drag.y); this.drag.x=e.clientX;this.drag.y=e.clientY;
    });
    listen(canvas,'pointerup',e=>{
      this.firing=false;
      const drag=this.drag;if(!drag||drag.id!==e.pointerId)return;this.drag=null;
      if(drag.type==='mouse'&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5){
        if(drag.button===2){ if(!game.actions.talkAtScreen?.(e.clientX,e.clientY))game.use(); }
        else if(game.actions.talkAtScreen?.(e.clientX,e.clientY)) return;
        else captureMouse(canvas,()=>game.ui.message('Drag to look. Use Place or Break to build.'));
      }else if(drag.type!=='mouse'&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<8){
        game.actions.talkAtScreen?.(e.clientX,e.clientY);
      }
    });
    listen(canvas,'pointercancel',()=>{this.drag=null;this.firing=false;});
    listen(window,'pointerup',()=>{this.firing=false;});
    listen(document,'pointerlockchange',()=>{if(document.pointerLockElement!==canvas)this.firing=false;});
    const fire=game.ui.place;
    listen(fire,'pointerdown',e=>{
      this.pointerShot=false;
      if(!this.paused&&game.actions.selected.type==='weapon'){
        e.preventDefault();this.pointerShot=true;this.firing=!!weaponById(game.actions.selected.id)?.automatic;
        fire.setPointerCapture(e.pointerId);game.use();
      }
    });
    listen(fire,'click',e=>{if(this.pointerShot&&e.detail>0){this.pointerShot=false;e.stopImmediatePropagation();}},{capture:true});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(fire,event,()=>{this.firing=false;});
    for(const button of root.querySelectorAll('[data-key]')){
      listen(button,'pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);this.keys[button.dataset.key]=true;});
      const release=()=>{delete this.keys[button.dataset.key];};
      listen(button,'pointerup',release);listen(button,'pointercancel',release);listen(button,'lostpointercapture',release);
    }
  }
  look(dx,dy){
    this.game.player.yaw=(this.game.player.yaw-dx*.003)%(Math.PI*2);
    this.game.player.pitch=Math.max(-1.5,Math.min(1.5,this.game.player.pitch-dy*.003));
  }
  update(dt){
    if(this.paused||this.game.vehicles?.driving)return;
    this.look(((this.keys.ArrowRight?1:0)-(this.keys.ArrowLeft?1:0))*dt*350,
      ((this.keys.ArrowDown?1:0)-(this.keys.ArrowUp?1:0))*dt*350);
  }
  clear(){this.keys={};this.jumpTapped=false;this.drag=null;this.firing=false;}
  pause(value){this.paused=value;this.clear();}
  dispose(){this.controller.abort();this.clear();document.exitPointerLock?.();}
}
