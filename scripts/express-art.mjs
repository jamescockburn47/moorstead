// A seeded railway poster, rendered at build time. No runtime renderer or image assets.
import { Resvg } from '@resvg/resvg-js';

export function expressArt() {
  let seed = 1275;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#10233d"/><stop offset=".56" stop-color="#516887"/><stop offset="1" stop-color="#ffbe95"/></linearGradient>
      <radialGradient id="glow"><stop stop-color="#fff3b8"/><stop offset="1" stop-color="#ff9a32" stop-opacity="0"/></radialGradient>
    </defs><rect width="1200" height="630" fill="url(#sky)"/>`;
  const dot = (x,y,r,c) => { svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`; };
  const rect = (x,y,w,h,c) => { svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`; };
  const path = (d,c) => { svg += `<path d="${d}" fill="${c}"/>`; };
  const snow = '#edf7ff', ink = '#101d2c', gold = '#ffcd70';
  dot(231,145,110,'url(#glow)'); dot(231,145,59,'#fff3ce');
  for (const [level,color] of [[246,'#91a6be'],[291,'#57728e'],[349,'#2f5068']]) {
    for (let x=0;x<1200;x+=8) {
      const y=level+35*Math.sin(x/114+level)+6*random();
      rect(x,y,9,400,color); rect(x,y,9,8,'#ccdeed');
    }
  }
  const fir = (x,y,h) => {
    for (let i=0;i<4;i++) {
      const w=h*(.11+.04*i), b=y-h*(.53-.17*i);
      for (const [dy,c] of [[0,'#132f3a'],[-h*.08,snow]]) path(`M${x-w} ${b+dy}l${w} ${-h*.34}l${w} ${h*.34}l${-w} ${-h*.055}Z`,c);
    }
  };
  for (let x=0;x<1200;x+=37) fir(x,400,50+random()*130);
  rect(0,405,1200,225,'#c7deed');
  for (const x of [635,928]) {
    rect(x,338,285,145,'#822c30'); rect(x,332,285,18,ink); rect(x,326,285,8,snow);
    for (let i=0;i<7;i++) {
      const wx=x+12+i*38;
      rect(wx,366,30,66,ink); rect(wx+3,370,24,57,gold); rect(wx+3,389,24,4,'#934729');
      dot(wx+15,402,45,'url(#glow)');
    }
    rect(x,451,285,4,gold); rect(x,481,285,14,ink);
    for (const wx of [x+40,x+237]) dot(wx,499,26,ink);
  }
  for (let i=0;i<65;i++) {
    const t=i/64;
    dot(300+810*t,280-186*Math.sqrt(t)+random()*45,21+random()*32+25*t,'#dfe9f0');
  }
  rect(222,449,412,49,ink); rect(209,466,422,16,'#bd3530');
  rect(279,282,44,99,ink); rect(269,274,64,18,ink); rect(279,297,44,6,gold);
  dot(397,355,29,'#976733'); rect(368,355,58,22,gold);
  rect(248,354,268,100,'#17463d'); rect(248,354,70,100,ink);
  for (const x of [320,380,448]) rect(x,354,6,100,'#b79151');
  rect(475,297,134,163,'#163e38'); rect(460,287,163,20,ink); rect(460,280,163,9,snow);
  for (const x of [487,546]) {rect(x,317,51,67,ink); rect(x+4,321,43,59,gold);}
  rect(496,398,92,39,'#913425');
  // Pixel numerals on the engine plate.
  ['010110010010111','111001111100111','111001010010010','111100111001111'].forEach((n,i)=>{
    [...n].forEach((v,j)=>{ if (+v) rect(504+i*20+j%3*5,405+Math.floor(j/3)*5,5,5,gold); });
  });
  for (const x of [301,418,535]) {
    dot(x,482,52,ink); dot(x,482,43,'#9e3a33'); dot(x,482,36,ink);
    for(let j=0;j<6;j++) svg+=`<path d="M${x-34} 482h68" stroke="#9e3a33" stroke-width="5" transform="rotate(${j*30} ${x} 482)"/>`;
    dot(x,482,12,gold);
  }
  rect(298,478,242,9,'#c3a877'); rect(0,531,1200,10,ink);
  dot(243,421,80,'url(#glow)'); dot(243,421,14,'#fff5bf');
  fir(30,580,348); fir(115,604,220); fir(1160,610,340);
  path('M0 558Q260 601 420 571T780 569T1200 549V630H0Z',snow);
  for(let i=0;i<420;i++) dot(random()*1200,random()*630,random()*3+.4,snow);
  return new Resvg(svg+'</svg>').render().asPng();
}
