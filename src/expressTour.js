// Three illustrated stops in the commentary per leg. Sources and dates in docs/express-tour.md.
const chapters = [
  [
    ['frog','Murder on a Christmas card','Would you send Granny a picture of a murderous frog? Someone in Victorian Britain thought it would make a splendid Christmas card. The design survives!'],
    ['card','Too busy for Christmas','Henry Cole had a mountain of letters to write in 1843. His shortcut? Get an artist to design one Christmas greeting and have copies printed.'],
    ['book','Scrooge sold out','Dickens wrote A Christmas Carol in six weeks. It went on sale on 19 December 1843. By Christmas Eve, readers had snapped up all 6,000 copies.'],
  ],
  [
    ['cracker','Love before the bang','Before the bang came a sweet. Tom Smith wrapped sugared almonds in paper and tucked in little love messages. His idea grew into the Christmas cracker.'],
    ['walnut','Treasure in the nut bowl','What looks like solid gold but weighs almost nothing? A walnut shell! Victorians gilded them to catch the light on Christmas trees.'],
    ['candle','A tree full of flames','Imagine the royal Christmas tree with real candles flickering among the needles. A picture of Victoria and Albert’s tree helped start a craze across Britain.'],
  ],
  [
    ['goose','Would you join a goose club?','Some families started saving for their Christmas goose early in the year. They paid a few pennies each week into a club to buy the bird.'],
    ['pie','A pie with four birds','Imagine unwrapping an enormous meat pie. Yorkshire pies went to London boxed as gifts. One old recipe put a pigeon inside a partridge inside a goose inside a turkey!'],
    ['bowl','Turtle soup without a turtle','At a royal Victorian Christmas dinner you might find mock turtle soup. The cook’s secret ingredient? A calf’s head. Fancy a second helping?'],
  ],
  [
    ['snap','The Queen’s riskiest game','Queen Victoria’s family played Snapdragon at Christmas. They snatched raisins from a bowl of flames. Best stick to Merrills on this train!'],
    ['gift','Who opened presents first?','At Osborne, the Queen made sure her personal servants got their presents before the royal family. The household had more than a hundred servants to buy for.'],
    ['robin','A postman with wings','Victorian Christmas cards sometimes showed robins delivering letters. Our little postman has one last delivery. Step off at Whitby to collect your own card!'],
  ],
];

const repeat = (n, draw) => Array.from({length:n}, (_,i)=>draw(i)).join('');
const ink='#172e39', snow='#fff3cf', gold='#edbb60', red='#b83032', green='#135449';
const path = (d,fill,stroke=ink,width=1.5) => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`;
const dot = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const letter = `<g transform="rotate(-12 49 47)">${path('M18 29H80V68H18Z',snow)}${path('M18 68L49 42L80 68M18 29L49 53L80 29','none','#97552c')}${dot(49,51,6,red)}${dot(48,50,2,gold)}</g>`;
const pine = (x,y,s) => `<g transform="translate(${x} ${y}) scale(${s})">${path('M0 -50L-10 -28H-6L-15 -13H-10L-20 0H20L10 -13H15L6 -28H10Z',green)}${path('M-10 -28L0 -50L10 -28L0 -34Z',snow,'none')}</g>`;
const pictures = {
  frog: () => path('M15 77Q4 57 27 56Q10 27 47 25Q84 27 67 56Q89 59 78 77Z','#48935a')+
    dot(47,59,19,'#add074')+repeat(2,i=>dot(30+i*34,29,12,green)+dot(30+i*34,29,9,snow)+dot(33+i*34,28,5,ink))+
    path('M24 44Q45 54 70 42','none',ink,2)+path('M32 60L47 65L62 60V74L47 68L32 74Z',red)+dot(47,66,4,gold),
  card: () => letter+pine(72,46,.62)+[0,1,2].map(i=>dot(68+i*4,43-i%2*6,2.6,red)).join(''),
  book: () => `<g transform="rotate(-12 47 47)">${path('M20 12H73V81H20Z',red)}${path('M25 15V78H70V15Z','none',gold)}${path('M31 26H64M36 32H58M37 65H58','none',gold,2)}${pine(47,59,.46)}${dot(47,36,3,gold)}</g>`,
  cracker: () => `<g transform="rotate(-29 47 47)">${path('M4 31L23 40H71L90 31V63L71 54H23L4 63Z',gold)}${path('M22 33H72V61H22Z',red)}${repeat(3,i=>path(`M${28+i*16} 33v28`,'none',snow,4))}${dot(47,47,10,green)}${path('M47 53Q32 37 47 43Q62 37 47 53Z',gold,'none')}</g>`,
  walnut: () => pine(44,99,2.1)+path('M49 0V36','none',gold,2)+
    path('M48 26C20 38 25 70 49 76C77 68 73 38 48 26Z',gold)+path('M48 27Q38 46 49 75M50 32Q68 49 53 68M40 36Q28 49 40 63','none','#985022',2)+path('M48 28Q15 37 28 13L48 24Q77 3 70 29Z',red),
  candle: () => pine(44,99,2)+path('M40 43H55V80H40Z',snow)+path('M47 42Q30 34 49 9Q64 35 47 42Z','#ff942f')+
    dot(47,34,5,gold)+path('M47 43V36','none',ink)+path('M28 73H66L57 82H36Z',gold)+dot(23,54,6,red)+dot(71,68,6,red),
  goose: () => path('M10 53Q35 64 46 52L49 27Q49 10 65 18Q75 29 61 35L64 56Q65 75 40 76Q17 75 10 53Z',snow)+
    path('M66 23L84 32L66 33Z',gold)+dot(60,24,2.5,ink)+path('M47 39L64 41L65 48L45 46Z',red)+path('M22 59Q59 47 45 65Q30 72 22 59Z','#e3cb98')+
    dot(72,71,10,ink)+dot(72,71,9,gold)+dot(72,71,6,'#c48635'),
  pie: () => path('M9 46L16 74H78L85 46Z','#ab542a')+path('M8 47Q15 19 47 26Q75 17 86 47Z',gold)+
    repeat(9,i=>dot(12+i*9,47,5,'#e89343'))+path('M32 32L27 39M49 32L44 39M66 32L61 39','none','#8b4725',3)+path('M5 75Q47 87 89 75Z',snow),
  bowl: () => path('M13 46Q47 29 81 46L76 53H18Z',gold)+path('M11 46H83Q76 79 47 76Q18 78 11 46Z',snow)+
    path('M15 53H79M24 65H70','none',red,4)+repeat(3,i=>path(`M${32+i*14} 36q8 -7 0 -13q-5 -5 1 -11`,'none',snow,2)),
  snap: () => path('M15 54Q4 37 28 17Q21 41 43 28L52 6Q54 40 75 20Q92 38 77 54Z','#5ec7ea')+
    path('M28 54L32 34L42 42L51 25L68 51Z',snow,'none')+repeat(7,i=>dot(24+i*8,49-i%2*5,5,'#693e38'))+path('M11 48H83Q72 86 26 74Z',red)+path('M15 56H79','none',gold,4),
  gift: () => path('M17 38H77V79H17Z',green)+path('M11 30H83V43H11Z',red)+path('M41 30H54V79H41Z',gold)+
    path('M47 30Q10 30 28 13Q41 10 47 30Q58 5 69 16Q79 30 47 30Z',gold)+dot(47,30,6,red),
  robin: () => path('M4 82L91 66','none','#603d28',6)+path('M18 72L38 49Q46 13 70 31Q86 47 64 67L24 63Z','#845135')+dot(58,51,18,'#e95229')+
    path('M17 64Q39 25 48 48Q47 64 17 64Z','#503635')+dot(65,38,3,ink)+dot(66,37,1,snow)+path('M74 39L86 44L75 47Z',gold)+`<g transform="translate(61 34) scale(.38)">${letter}</g>`,
};

function illustration(key) {
  return `<svg viewBox="0 0 94 94" aria-hidden="true">
    <rect width="94" height="94" fill="#235268"/>${dot(68,19,12,'#ffe5a5')}
    ${repeat(28,i=>dot(i*43%94,i*29%57, i%2 ? .85:1.35,snow))}
    ${path('M0 62L24 47L50 59L94 40V94H0Z','#82afb5','none')}
    ${path('M0 83Q29 57 94 75V94H0Z',snow,'none')}
    ${pictures[key]()}
    <rect x="2" y="2" width="90" height="90" fill="none" stroke="#ebc383"/>
  </svg>`;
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
    const [art,title,body]=chapters[leg-1][page];
    panel.querySelector('.tour-art').innerHTML=illustration(art);
    panel.querySelector('small').textContent=c.stations[c.targetStationIdx].name+'  ·  '+(page+1)+' of 3';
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
