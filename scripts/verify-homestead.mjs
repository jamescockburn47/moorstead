import { projects, homeNews } from '../src/neighbours.js';
import assert from 'node:assert/strict';
import { survey, shelterStage, inHome, worksites } from '../src/homestead.js';
import { isExpired } from '../src/editledger.js';
import { B, I } from '../src/defs.js';
import { Gen } from '../src/worldgen.js';
import { Quests } from '../src/quests.js';
import { SEED_1900, SEED_VIKING } from '../src/era.js';

const flag={x:0,y:32,z:0}, blocks=new Map();
const radius=()=>survey(flag,blocks).radius;
for(let j=0;j<40;j++) blocks.set('1,'+(10+j)+',0',B.LOG);
assert.equal(radius(),10);
for(let j=0;j<64;j++) {
  blocks.set([j%8,32,Math.floor(j/8)].join(','),B.PLANKS);
  if(j===23) assert.equal(radius(),14);
}
const home=survey(flag,blocks);
assert.equal(home.radius,18);
assert(inHome(home,18,0)); assert(!inHome(home,18,1));
assert(!inHome(null,0,0));
assert.equal(shelterStage(home,blocks),2);
for(let i=0;i<10;i++) blocks.set([i,35,1].join(','),B.THATCH);
assert.equal(shelterStage(home,blocks),3);
blocks.set('1,33,1',B.WINDOW); blocks.set('2,33,1',B.TORCH); blocks.set('3,33,1',B.BENCH);
assert.equal(shelterStage(home,blocks),4);
assert.equal(shelterStage(null,blocks),0);

assert(projects(home,blocks).every(p=>!p.ready));
blocks.set('3,33,3',B.STRONGBOX);
for(let x=1;x<=8;x++) blocks.set([x,32,9].join(','),B.FENCE);
blocks.set('0,32,9',B.GATE);
for(let x=1;x<=6;x++) blocks.set([x,38,0].join(','),B.PLANKS);
blocks.set('1,39,1',B.WINDOW);
assert(projects(home,blocks).every(p=>p.ready));
assert(projects({...home,x:500},blocks).every(p=>!p.ready));
assert.deepEqual(homeNews({}),[]);
assert.equal(homeNews({lambHome:true,thanks:{fold:true}}).length,2);

const wall={id:B.PLANKS,was:B.AIR,cat:'build',day:0};
const hole={id:B.AIR,was:B.DIRT,cat:'dig',day:0};
const due=(e,day,scale=1,x=40,y=32,base=home,work=null)=>isExpired(e,day,[],scale,x,y,0,()=>32,false,base,work);
assert(!due(wall,143.99)); assert(due(wall,144));
assert(!due(wall,335.99,2)); assert(due(wall,336,2));
assert(!due(wall,50000,1,18)); assert(due(wall,50000,1,19));
assert(due(wall,50000,1,18,32,null));
assert(!due(hole,500,1,0,29)); assert(due(hole,500,1,0,28));
assert(due({cat:'harvest',id:0,was:B.IRON_ORE,day:0},25,1,0));
assert(due({cat:'build',id:0,was:B.STONEBRICK,day:0},31,1,0));
const work=worksites(new Map([['40,32,0',wall]]),60,144);
assert(!due(hole,60,1,41,31,null,work)); assert(due(hole,60,1,79,31,null,work));

for (const [seed,era] of [[SEED_1900,'1900'],[SEED_VIKING,'viking']]) {
  const gen=new Gen(seed);
  const game={world:{gen},era,seed,player:{pos:{x:0,z:0},countItem:()=>0},sky:{day:1}};
  const q=new Quests(game);
  if (era==='viking') {
    assert.equal(q.boardOffers.length,0);
    game.player.countItem=id=>id===B.LOG?4:0;
    q.recordSaga(); game.hasSailedLongship=true;
    const d=JSON.parse(JSON.stringify(q.serialize()));
    game.player.countItem=()=>0; game.hasSailedLongship=false;
    q.deserialize(d);
    assert(game.hasSailedLongship && q.saga.timber);
    assert(q.trackerLines()[0].text.includes('Hnefatafl'));
    continue;
  }
  assert.equal(q.sites.deliveries.length,4);
  for (let i=0;i<4;i++) {
    const a=q.buildDelivery(()=>i/4);
    const point=q.sites.deliveries[i],s=a.steps[0];
    assert.equal(s.x,point.x); assert.equal(s.z,point.z);
    assert(gen.geo.height(s.x,s.z)>26);
    assert(a.title.includes(point.name));
  }
  assert(gen.geo.height(q.sites.bell.x,q.sites.bell.z)<20);
  assert.equal(q.arc.arc2.steps[0].x,q.sites.betty.x);
  assert.equal(q.arc.arc5.steps.at(-1).spawnAt.z,q.sites.hill.z);
  const d=q.serialize(); d.boardOffers[0]=q.buildDelivery(()=>0);
  d.boardOffers[0].steps[0].x=1e6;
  q.deserialize(d); assert.equal(q.boardOffers[0].steps[0].x,q.sites.kiln.x);
  q.active=[{turnIn:'Amos Sleightholm',state:'return'}];
  assert(q.turnInFor('amos sleightholm')); assert(!q.turnInFor('Amos Sleightholm Junior'));
}
console.log('PASS homesteads, boundaries, expiry, sheltered digs, mapped parcels and saga saves');
