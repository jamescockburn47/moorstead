// Surveyed locations shared by notices, the journal and completion triggers.
export function places(geo) {
  if (!geo?.realWorld || !geo.data?.landmarks || !geo.worksSites) return null;
  const find = name => geo.data.landmarks.find(l=>l.name===name);
  const abbey=find('Whitby Abbey'), cross=find('Young Ralph Cross');
  const kiln=geo.worksSites().find(l=>l.kind==='kiln');
  const causeway=geo.data.landmarks.find(l=>l.kind==='causeway');
  const hill=find('Roseberry Topping'), betty=find('Fat Betty');
  const village=geo.villages.find(v=>v.name==='Danby');
  const deliveries=[kiln,village,abbey,causeway].filter(Boolean);
  let bell;
  // A shallow dive in real water, within swimming distance of the cliff.
  if (abbey) for (let dx=4;dx<64;dx++) {
    const x=abbey.x+dx,z=abbey.z;
    if (geo.coastT(x,z)>0.5 && geo.height(x,z)<20) {bell={x,z}; break;}
  }
  return {deliveries,abbey,cross,kiln,causeway,hill,betty,bell};
}

export function bindHound(arc,p) {
  if (!p?.kiln || !p.cross || !p.hill || !p.betty || !p.bell) return;
  const stops=[p.cross,p.betty,p.kiln,p.bell,p.hill];
  const clues=[
    'Follow the black wool to Young Ralph Cross after dark.',
    'Place wool beside Fat Betty, the white cross.',
    'Take three pieces of jet to the Rosedale calcining kilns.',
    'Dive below the waves off Whitby Abbey to recover the bell clapper.',
    'Forge the amulet at a bench, then climb Roseberry Topping after dark.'
  ];
  stops.forEach(({x,z},i)=>{
    const def=arc['arc'+(i+1)], s=def.steps.find(v=>v.spawnAt || v.x!=null);
    Object.assign(s.spawnAt || s,{x,z});
    s.objective=def.desc=clues[i];
    def.turnIn='auto';
    def.offer=clues[i];
    def.clues=[];
    def.giver='board';
    def.reward={...def.reward,trust:[],text:i===4?'The flock can sleep safely again.':'A new clue is waiting in your journal.'};
  });
}

export function rebind(inst,p,arc) {
  if (!p || !inst?.steps) return;
  if (arc[inst.id]) {
    const def=arc[inst.id];
    inst.steps=def.steps.map((step,i)=>({...inst.steps[i],...step}));
    Object.assign(inst,{desc:def.desc,reward:def.reward,giver:def.giver,turnIn:def.turnIn});
    return;
  }
  const s=inst.steps.find(v=>v.effect==='deliver');
  if (!s || !p.deliveries.length || p.deliveries.some(v=>v.x===s.x && v.z===s.z)) return;
  const spot=p.deliveries.find(v=>inst.title.includes(v.name.split(' ')[0])) || p.deliveries[0];
  Object.assign(s,{x:spot.x,z:spot.z,objective:'Deliver to '+spot.name});
  inst.title='Parcel for '+spot.name;
  inst.desc=s.objective+'. Payment on arrival.';
}
