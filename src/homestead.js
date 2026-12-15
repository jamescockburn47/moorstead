// Bounded stewardship. A home preserves placed blocks and a small cellar.
// It never grants land ownership, bypasses an inn, or licences deep mining.
import { B } from './defs.js';

export const WORK_DAYS = 144; // 72 hours at 30 minutes per day
export const CHILD_WORK_DAYS = 336; // one real week on the shared clock
export const CELLAR = 3;
export const distance2 = (h,x,z) => (x-h.x)**2 + (z-h.z)**2;
export const inHome = (h,x,z) => !!h && distance2(h,x,z) <= h.radius**2;
export const structure = id => id > 0 && ![B.WATER,B.HOME_FLAG,B.LEAVES,B.MONKEY_LEAVES,B.ORCHARD_LEAVES].includes(id);

// Count occupied columns once, even under a tall tower. The inner plot has
// to be used before the outer garden unlocks. Scope is independent of wealth.
export function survey(flag, blocks) {
  if (!flag) return null;
  const inner = new Set(), garden = new Set();
  for (const [key, id] of blocks) {
    if (!structure(id)) continue;
    const [x,,z] = key.split(',').map(Number), d = distance2(flag,x,z);
    if (d <= 100) inner.add(x+','+z);
    if (d <= 196) garden.add(x+','+z);
  }
  const radius = inner.size < 24 ? 10 : garden.size < 64 ? 14 : 18;
  return { ...flag, radius, more: radius === 10 ? 24-inner.size : radius === 14 ? 64-garden.size : 0 };
}
export function* contributions(world) {
  if (world.netEdits) {
    for (const entry of world.netEdits) yield entry;
    return;
  }
  for (const [key,e] of world.editLedger) {
    if (e.cat !== 'build') continue;
    yield [key, e.id ?? world.getBlock(...key.split(',').map(Number))];
  }
}
export function homeSurvey(game) {
  if (!game.player?.home || !game.world || game.freeWorld()) return null;
  if (game.netActive && !game.net?.homesEnabled) return null;
  const h = game.player.home;
  if (game.netActive && game.world.netEdits?.get([h.x,h.y,h.z].join(',')) !== B.HOME_FLAG) return null;
  const w=game.world;
  const signature=[h.x,h.y,h.z,w.editLedger.size,w.netEdits?.size,w.homeRevision].join(':');
  if (w.lastSurvey?.signature!==signature) w.lastSurvey={signature,home:survey(h,contributions(w))};
  return w.lastSurvey.home;
}
export function homeMessage(g) {
  const h = homeSurvey(g);
  if (g.freeWorld()) return 'Free Moor · builds stay without a flag.';
  if (g.netActive && !g.net?.homesEnabled) return 'The flag marks your return point. This server has not confirmed building protection.';
  if (!h) return 'Build first, then plant one flag in the middle. Unflagged work lasts at least ' +
    (g.netActive ? (g.player.childrensWorld ? 'a week.' : '72 hours.') : '144 game days.');
  return 'Your home protects builds within <b>'+h.radius+' blocks</b> and a cellar three blocks below ground. '+
    (h.more ? 'Build on '+h.more+' more ground squares inside to grow to '+(h.radius+4)+' blocks.' : 'Full garden reached. Use deeds for more land.');
}

// One-shot housewarming per save. The player chooses the site. Exclude generated
// scenery and count the roof only when it spans a usable space over the floor.
export function shelterStage(home, entries) {
  if (!home) return 0;
  const walls = new Set([B.STONEBRICK,B.COBBLE,B.PLANKS,B.LOG,B.STONE,B.WOOL,B.RBRICK,B.SLATE]);
  const roof = new Set([...walls,B.THATCH]);
  let count=0, window=false, light=false, bench=false;
  const high = new Set(), low = new Set();
  for (const [k,id] of entries) {
    const [x,y,z]=k.split(',').map(Number);
    if (!inHome(home,x,z) || y < home.y-4 || y > home.y+12) continue;
    if (walls.has(id)) { count++; if (y < home.y+2) low.add(x+','+z); }
    if (roof.has(id) && y>=home.y+2) high.add(x+','+z);
    if (id===B.WINDOW) window=true;
    if (id===B.TORCH || id===B.LANTERN) light=true;
    if (id===B.BENCH || id===B.RANGE) bench=true;
  }
  if (count<10) return 0;
  if (count<24 || low.size<8) return 1;
  if (high.size<10) return 2;
  return window && light && bench ? 4 : 3;
}

// A builder might start with a trench. Keep shallow cuts in the immediate
// footprint of an unfinished build for the same time as the blocks around it.
export function worksites(ledger,now,limit) {
  const set=new Set();
  for (const [key,e] of ledger) {
    if (!structure(e.id) || now-e.day>=limit) continue;
    const [x,,z]=key.split(',').map(Number);
    set.add(Math.floor(x/6)+','+Math.floor(z/6));
  }
  return (x,z)=>{
    for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++)
      if (set.has((Math.floor(x/6)+a)+','+(Math.floor(z/6)+b))) return true;
    return false;
  };
}
