// Sources and illustration notes in docs/express-tour.md.
const chapters = [
  [
    ['desk','London · 1843','Dickens changes his weapon','A report on working children left Charles Dickens furious. He thought a ghost story would hit twenty times harder than his planned pamphlet. He wrote A Christmas Carol.'],
    ['children','A Christmas Carol · 1843','Two children under the robe','Look beneath the robe of the Ghost of Christmas Present. The boy is Ignorance, the girl is Want. When Scrooge asks who will shelter them, the spirit quotes him. “Are there no prisons?”'],
    ['hall','Kingston · Christmas 1840','Who paid for the pudding?','The Morning Chronicle asked workhouses what they would serve on Christmas Day. Kingston swapped soup for meat. To put plum pudding on the table, the guardians raised a subscription.'],
  ],
  [
    ['card','London · 1843','The people outside the party','On Henry Cole’s first Christmas card, three generations raise a glass in colour. At the edges, in black and white, strangers feed and clothe the poor. A single card cost a shilling.'],
    ['post','Parcel Post · 1883','Five eggs in a tin','Britain’s Post Office began carrying parcels in 1883. Even a Christmas turkey could go by post. One tin held butter, five eggs and a heavy bottle of cream. The bottle smashed every egg.'],
    ['door','Yorkshire · Christmastide','A knock after dark','In Yorkshire, women and children carried a “vessel box” from door to door at Christmas, singing for coins. Two dolls lay among the greenery, the Virgin Mary and the infant Jesus.'],
  ],
  [
    ['tree','The royal household','How a picture made a tradition','Christmas trees had stood in British palaces before Prince Albert arrived. Then came the illustrated press. A printed picture took the royal family’s candlelit tree into ordinary homes.'],
    ['gifts','Osborne · Christmas Eve','Downstairs with the Queen','More than a hundred servants worked at Osborne. On Christmas Eve, the royal family went down to the servants’ hall. Each member of the staff received a present from the family.'],
    ['jet','Whitby · After 1861','A fortune in black','After Albert died, Victoria kept their Christmas rituals alive at Osborne. Her mourning had an echo here in Whitby. Jet, ancient driftwood polished to a black mirror, became fashionable mourning jewellery.'],
  ],
  [
    ['storm','Whitby · 9 February 1861','The man in the cork jacket','On Henry Freeman’s first day as a lifeboatman, the Whitby boat capsized. Twelve men drowned. Freeman alone survived. He was the only one wearing the new cork lifejacket.'],
    ['moor','Whitby · 19 January 1881','A lifeboat on the moors','Twenty winters later, the brig Visitor struck rocks off Robin Hood’s Bay. The sea blocked the rescue boat’s route from Whitby. Two hundred men and eighteen horses hauled it six miles overland through snow.'],
    ['rescue','Robin Hood’s Bay · 1881','Six oars snapped','Henry Freeman was now in command. A wave broke six oars. He went back for fresh oars and a new crew, then launched again. Every member of the Visitor’s crew came home alive.'],
  ],
];

// Original limited-palette woodcut-style plates. Fixed seeds keep the impressions
// identical on replay. Only the visible plate is mounted.
function illustration(key,title) {
  const ink='#142633', blue='#3c5560', mist='#92a09b', paper='#f6e6c6', gold='#ebac51', red='#963c2c';
  let seed=79;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const many=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const p=(d,f=ink,s='none',w=1)=>`<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}"/>`;
  const l=(d,s=ink,w=1)=>p(d,'none',s,w);
  const r=(x,y,w,h,f=ink)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
  const e=(x,y,a,b,f=ink)=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}"/>`;
  const g=(x,y,k,body,rot=0)=>`<g transform="translate(${x} ${y}) rotate(${rot}) scale(${k})">${body}</g>`;
  const hatch='url(#tour-lines)', glow='url(#tour-light)';
  const flurry=many(100,()=>l(`M${rand()*330|0} ${rand()*165|0}l-4 3`,paper,.8));
  const person=(x,y,k,skirt=false,coat=ink,left=false)=>g(x,y,k,
    (left?'<g transform="scale(-1 1)">':'<g>')+
    p('M-5 -49Q-8 -61 2 -61L6 -58L6 -55L8 -52L6 -52L5 -48L2 -48L3 -44H-5Z',coat)+
    (skirt?e(-6,-55,4,5,coat):k<1.5?e(-2,-59,7,4,coat):p('M-10 -56L-6 -57L-7 -64L4 -64L5 -57L10 -56V-55H-10Z',coat))+
    p('M-5 -46Q-12 -45 -10 -32L-12 -15H8L6 -35L14 -29L22 -32L21 -35L14 -34L5 -44Z',coat)+
    (skirt?p('M-7 -32Q-15 -19 -19 -2L14 -1L6 -32Z',coat):p('M-9 -20L-8 -1H2L-3 -4L-2 -17L5 -1H14L8 -5L6 -20Z',coat))+
    l('M-5 -44L2 -39L0 -33M-6 -36L-4 -28L3 -25M4 -58L5 -54',paper,.8)+'</g>');
  const parcel=(x,y,k)=>g(x,y,k,p('M0 0L24 -5L38 1L14 7Z',paper)+p('M0 0L14 7V21L0 14Z',red)+p('M14 7L38 1V15L14 21Z',gold)+l('M7 17V4L30 -2M7 -1L24 4V19',ink,1.6));
  const frame=(x,y,k)=>g(x,y,k,r(-3,-3,44,69,ink)+r(0,0,38,63,glow)+l('M19 0V63M0 20H38M0 41H38',ink,2));
  const room=r(0,0,320,160,blue)+many(16,i=>r(i*21,0,2,160,ink))+r(0,0,320,160,hatch)+r(0,125,320,35,ink);
  const candle=(x,y,k)=>g(x,y,k,e(0,0,16,16,glow)+p('M0 -10Q-9 4 0 4Q5 4 0 -10',paper)+r(-3,5,6,22,paper)+e(0,28,10,2,gold));
  const sea=many(9,i=>g(0,75+i*11,1,p('M-20 0Q18 -23 58 0T145 0T230 0T342 0V36H-20Z',i%2?ink:blue)+l('M-20 0Q18 -23 58 0T145 0T230 0T342 0',paper,1.4),i%2?-3:2));
  const boat=(x,y,k,angle)=>g(x,y,k,p('M-74 -16Q-9 -5 72 -22L54 0Q0 9 -50 4Z',ink,paper,1.6)+l('M-67 -10Q0 0 66 -17',red,4)+l('M-58 -3Q0 6 59 -10',paper),angle);
  const roofs=many(14,i=>g(i*25,89,1,p('M-2 0L6 -9V-22H10V-11L24 0V40H-2Z',ink)+r(4,4,3,5,gold)+r(12,4,3,5,paper)));
  const scenes={
    desk:()=>room+frame(20,5,1.65)+frame(88,5,1.65)+roofs+e(224,64,94,94,glow)+
      p('M-20 126L246 82L340 117V170H0Z')+p('M52 125L171 98L259 122L136 155Z',paper)+
      many(8,i=>l('M'+(80+i*9)+' '+(123+i*3)+'l75 -18',blue,.8))+candle(239,30,2.3)+e(197,112,13,5,red)+
      p('M177 117Q202 21 294 8L281 23L263 30L276 29Q245 67 199 76Z',paper,ink)+l('M174 121Q220 48 289 12',ink,2)+many(12,i=>l('M'+(200+i*6)+' '+(77-i*4.5)+'l12 -18',blue,.7)),
    children:()=>r(0,0,320,160,glow)+p('M32 -5Q67 39 6 154L94 143L123 52L148 30L199 48L234 154L322 160Q267 47 282 -5Z')+
      p('M97 0L121 46L91 152L73 139ZM215 0L193 47L239 154L263 141Z',hatch)+
      l('M132 -5Q130 30 112 54T86 148M195 -4Q191 21 214 57T244 153',paper,5)+person(138,150,1.46)+person(185,151,1.16,true,ink,true)+
      many(9,i=>l('M'+(35+i*7)+' 9l-27 116M'+(230+i*6)+' 18l23 105',blue,1.5)),
    hall:()=>room+many(5,i=>frame(46+i*49,10,.85))+p('M132 63H188L335 164H-15Z',paper)+
      many(6,i=>{const x=i*8+i*i*2,y=69+3*i+i*i*2.5,k=.43+i*.22;
        return e(130-x,y,10*k,3*k,blue)+e(190+x,y,10*k,3*k,blue)+person(112-x,y+12*k,k)+person(208+x,y+12*k,k,true,ink,true);})+
      e(160,120,34,8,ink)+p('M134 119Q160 69 186 119Z',red)+l('M144 105Q163 115 177 103',paper,3),
    card:()=>r(0,0,320,160,paper)+many(3,i=>g(i===0?9:i===1?81:251,8,1,r(0,0,i===1?158:60,144,ink)+r(3,3,i===1?152:54,138,i===1?gold:mist)+r(4,4,i===1?150:52,136,hatch)))+
      person(24,133,1.25,true)+person(57,133,.79)+person(267,132,1.25)+person(299,133,.75,true)+
      person(107,145,1.85,true,red)+person(159,139,1.25)+person(200,145,1.88,false,ink,true)+r(86,106,148,39,paper)+
      many(3,i=>g(144+i*37,68+i%2*23,.9,p('M-6 -12H6L1 -4V3H5V5H-5V3H-1V-4Z',red,ink)))+
      many(15,i=>e(15+i*21,11,6,3,ink)),
    post:()=>room+many(24,i=>g(i%8*41,Math.floor(i/8)*24,1,r(0,0,39,22,ink)+many(4,j=>r(3,18-j*4,20+rand()*14,2.6,j%2?paper:mist))))+
      parcel(13,100,2.4)+parcel(189,102,2)+p('M85 98L170 78L241 111L145 145Z',red,paper,2)+
      g(121,103,1,p('M0 -12H45L56 -6H73V6H56L45 12H0Z',blue,paper,2)+r(10,-10,22,20,paper),12)+
      many(5,i=>e(121+i*17,117-i%2*21,7,10,paper)),
    door:()=>room+r(115,0,112,160,glow)+frame(240,23,1.35)+flurry+person(200,146,2.1,true,ink,true)+person(78,158,2.22,true)+person(35,157,1.32)+
      g(103,76,1,r(0,0,51,39,red)+r(3,3,45,32,ink)+person(19,34,.45,true,paper)+person(34,34,.25,false,gold)+p('M0 39H51L63 48H9Z',gold)),
    tree:()=>room+frame(23,14,1.4)+frame(244,14,1.4)+e(160,64,105,105,glow)+r(156,100,8,46)+
      many(6,i=>p(`M160 ${4+i*14}l${19+10*i} ${34+i*3}q-30 7 -${38+i*20} 0Z`,ink,blue))+
      many(18,i=>{const y=33+i*5;return candle(160+(i%2?1:-1)*(8+rand()*y*.37),y-10,.36);})+
      person(72,151,1.7,true)+person(237,150,1.85,false,ink,true)+person(118,154,.92)+parcel(154,137,.96),
    gifts:()=>room+many(4,i=>frame(16+80*i,10,1))+many(9,i=>person(22+i*34,125,1.22,i%2,ink))+
      r(0,110,320,50,red)+many(10,i=>parcel(4+i*31,111+i%2*16,.92))+person(84,158,2.07,true)+person(246,160,2.13,true,ink,true),
    jet:()=>r(0,0,320,160,blue)+many(30,i=>l(`M${i*17} 0l-122 160`,ink,7))+
      many(40,i=>e(160+99*Math.cos(i*Math.PI/20),80+65*Math.sin(i*Math.PI/20),7,7,gold))+
      e(160,80,99,64)+e(160,80,86,56,mist)+e(160,81,84,54)+e(160,79,77,49,hatch)+
      p('M121 116Q159 95 144 89Q100 68 147 42Q181 30 190 61L201 75L190 78Q192 96 173 93L189 115Z',ink,paper,1.4)+
      many(9,i=>e(131+Math.sin(i)*13,56+i*4,8,7,blue))+l('M82 60Q126 8 204 32M182 55L186 62',paper,3),
    storm:()=>roofs+sea+boat(103,87,1.09,162)+g(215,147,1,person(0,0,1.48)+many(5,i=>r(-13+i*5,-62,4,33,gold)),12)+flurry,
    moor:()=>p('M0 74L99 37L180 75L273 37L320 48V165H0Z',blue)+p('M0 122Q180 118 320 77V160H0Z',paper)+
      boat(96,87,1.17,-6)+e(61,107,15,15)+e(142,100,15,15)+l('M61 107L240 78M144 101L242 82',ink,3)+
      g(197,68,1,p('M0 19Q0 5 31 9L48 -12L65 2L60 7L50 3L45 22L54 34H48L39 26L31 41H26L30 21L12 22L5 40H0L3 23L-9 31L-3 14Z'))+
      many(7,i=>person(9+i*45,136-i*4,.82))+flurry,
    rescue:()=>p('M200 61L309 69L287 89H212ZM228 0L234 59H228ZM270 6L277 80H272Z')+
      l('M193 66L228 4L270 12L310 72M228 4L274 62M212 19L245 17M254 26L292 24',ink,2)+sea+
      many(7,i=>person(37+i*24,124-i*4,.68))+boat(114,108,1.45,-8)+many(6,i=>l(`M${45+i*24} ${92-i*4}l49 50`,gold,3))+flurry,
  };
  return `<svg viewBox="0 0 320 160" role="img" aria-label="Artist’s impression — ${title}" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="tour-light"><stop stop-color="${paper}"/><stop offset=".6" stop-color="${gold}"/><stop offset="1" stop-color="${red}"/></radialGradient>
    <pattern id="tour-lines" width="5" height="5" patternUnits="userSpaceOnUse">${l('M0 5L5 0',paper,.65)}</pattern></defs>
    ${r(0,0,320,160,mist)}${scenes[key]()}<g opacity=".19">${r(0,0,320,160,hatch)}</g>
    <rect x="3" y="3" width="314" height="154" fill="none" stroke="${paper}"/></svg>`;
}

export function mountTour(c, panel, button) {
  let enabled=false, leg=0, page=0, since=0, last='';
  panel.innerHTML = `<div class="tour-art"></div><div class="tour-story" aria-live="polite" aria-atomic="true">
    <small></small><strong></strong><span></span></div>
    <div class="tour-nav"><button aria-label="Previous story">‹</button><button aria-label="Next story">›</button></div>`;
  const [prev,next]=panel.querySelectorAll('button');
  function show(index) {
    page=index;
    since=c.legElapsed;
    const key=leg+'-'+page;
    if (key===last) return;
    last=key;
    const [art,date,title,body]=chapters[leg-1][page];
    panel.querySelector('.tour-art').innerHTML=illustration(art,title);
    panel.querySelector('small').textContent=date+'   ❖   '+(page+1)+'/3';
    panel.querySelector('strong').textContent=title;
    panel.querySelector('span').textContent=body;
  }
  prev.onclick=()=>show((page+2)%3);
  next.onclick=()=>show((page+1)%3);
  button.onclick=()=>{
    enabled=!enabled;
    if (enabled) {
      since=c.legElapsed;
      if (!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        c.autoViews=true;
        c.viewTime=0;
      }
    }
    c._syncButtons();
  };
  return () => {
    const moving=c.trainMode==='run' && c.game.state==='riding';
    if (button.hidden===moving) button.hidden=!moving;
    const active=moving && enabled && !c.cardEl;
    if (panel.hidden===active) {
      panel.hidden=!active;
      if (active) since=c.legElapsed;
    }
    if (button.getAttribute('aria-pressed')!==String(enabled)) {
      button.setAttribute('aria-pressed',String(enabled));
      button.textContent=enabled?'Hide tour':'Guided tour';
    }
    if (!active) return false;
    if (leg!==c.routeCursor) {
      leg=c.routeCursor;
      show(0);
    } else if (page<2 && c.legElapsed-since>=Math.min(16,(c.legDuration-6)/3)) show(page+1);
    return true;
  };
}
