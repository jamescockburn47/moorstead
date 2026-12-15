// Optional projects are measured from the blocks that still exist. Everybody
// helping inside the flag circle contributes, including a second builder.
import { B, isSolid, HEIGHT } from './defs.js';
import { inHome, contributions, homeSurvey, homeMessage } from './homestead.js';

const NEWS = {
  fold: 'The neighbours brought wool for the new fold.',
  workshop: 'The joiner sent four windows for the workshop.',
  lookout: 'Three new lanterns mark the way to the lookout.'
};

export function projects(home, entries) {
  let gate=false, bench=false, lamp=false, window=false, box=false;
  const rails=new Set(), tower=new Set();
  if (!home) return [];
  for (const [k,id] of entries) {
    const [x,y,z]=k.split(',').map(Number);
    if (!inHome(home,x,z)) continue;
    if (id===B.FENCE) rails.add(x+','+z);
    if (id===B.GATE) gate=true;
    if (id===B.BENCH) bench=true;
    if (id===B.STRONGBOX) box=true;
    if (id===B.TORCH || id===B.LANTERN) lamp=true;
    if (id===B.WINDOW && y>=home.y+5) window=true;
    if (isSolid(id) && y>=home.y+5) tower.add(x+','+z);
  }
  return [
    {key:'fold',name:'A sheepfold',detail:'Eight fence posts and a gate',ready:rails.size>=8 && gate,
      gift:B.WOOL,n:5,news:NEWS.fold},
    {key:'workshop',name:'A working byre',detail:'A bench, a strongbox and a light',ready:bench && box && lamp,
      gift:B.WINDOW,n:4,news:NEWS.workshop},
    {key:'lookout',name:'A lookout',detail:'A window and six solid blocks across, five levels above the flag',ready:tower.size>=6 && window,
      gift:B.LANTERN,n:3,news:NEWS.lookout}
  ];
}

export function homeNews(q) {
  const stories=[];
  if (q.lambHome) stories.push('The Castleton lamb found its ewe. Nell noticed black wool caught on the gate.');
  if (q.croftStage===4) stories.push('Neighbours brought wool and a lantern to the housewarming.');
  for (const [key,news] of Object.entries(NEWS)) if (q.thanks?.[key]) stories.push(news);
  return stories;
}

export function projectPage(g) {
  const u=g.ui, q=g.quests, h=homeSurvey(g);
  g.state='board'; g.clearKeys(); g.mouseDown=[false,false,false];
  document.exitPointerLock?.();
  const panel=u.boardPanel;
  panel.innerHTML='';
  u.el('div','inv-title',panel,g.era==='viking' ? 'Around the hearth' : 'Around the croft');
  u.el('div','r-needs home-note',panel,homeMessage(g));
  if (h) {
    u.el('div','r-needs',panel,'Choose any project. Friends can help. Each thank-you is yours once per world.');
    const list=u.el('div','recipes board-list',panel);
    for (const def of projects(h,contributions(g.world))) {
      const row=u.el('div','recipe quest-row',list);
      const done=q.thanks[def.key];
      u.el('div','r-name',row,'<b>'+def.name+'</b><br><span class="r-needs">'+(done?def.news:def.detail)+'</span>');
      const b=u.el('button','mc chat-btn',row,done?'Received':def.ready?'Collect gift':'Building');
      b.disabled=!!done || !def.ready;
      b.onclick=()=>{
        if (q.thanks[def.key]) return;
        const current=projects(homeSurvey(g),contributions(g.world)).find(v=>v.key===def.key);
        if (!current?.ready) { projectPage(g); return; }
        q.thanks[def.key]=true;
        const left=g.player.addItem(def.gift,def.n);
        if (left>0) g.dropAtPlayer(def.gift,left);
        u.invDirty=true;
        g.saveNow(false); g.closeScreens();
        g.ui.toast(def.news,5200,'milestone');
      };
    }
  }
  if (!h) u.el('div','r-needs',panel,'Start a sheepfold, a workshop or a lookout. Mark a site to see what your neighbours can contribute.');
  u.el('button','mc',panel,'Back outside').onclick=()=>g.closeScreens();
  u.show('boardScreen');
}

// A single local visitor, separate from the travelling roster. Never materialise
// them inside the house or on a roof. Spawn them walking in from its outskirts.
export function visit(q,h) {
  const g=q.game, w=g.world;
  if (!h || !g.entities?.spawnVillager || q.neighbour || Math.hypot(g.player.pos.x-h.x,g.player.pos.z-h.z)>20) return;
  for (let i=0;i<16;i++) {
    const x=h.x+Math.round(7*Math.cos(i*Math.PI/8)),z=h.z+Math.round(7*Math.sin(i*Math.PI/8));
    const y=w.gen.height(x,z)+1;
    if (y>=HEIGHT-2 || !w.isLoaded(x,z) || !isSolid(w.getBlock(x,y-1,z)) ||
        w.getBlock(x,y,z)!==B.AIR || w.getBlock(x,y+1,z)!==B.AIR || w.isProtected(x,z)) continue;
    const vk=g.era==='viking';
    const mob=g.entities.spawnVillager('home-neighbour',vk?'Eydís':'Nell',x+.5,y+.1,z+.5,{role:'shepherd'});
    if (!mob) return;
    mob.homeVisitor=true;
    q.neighbour=mob;
    mob.nosyApproach={until:8,build:true};
    g.entities.speak(mob,q.lambHome?'I remember that little lamb! Shall we put up a fold?':
      vk?'A fair hearth. Raise a lookout for the valley?':'A light in the window! What will you build next?',10);
    return;
  }
}
