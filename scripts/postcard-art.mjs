import { Resvg } from '@resvg/resvg-js';
import { fileURLToPath } from 'node:url';
import qr from 'qrcode-generator';
import { expressArt } from './express-art.mjs';
import { expressUrl, postcardPath, postcardUrl } from '../src/postcardLinks.js';

// Typography and QR generation stay in the build. The game downloads only the
// finished card, which is also the Open Graph image for its playable URL.
export function postcardArt(gold) {
  const fontFiles = ['400Regular_Italic','700Bold'].map(style =>
    fileURLToPath(new URL('../node_modules/@expo-google-fonts/lora/'+style+'/Lora_'+style+'.ttf',import.meta.url)));
  const code = qr(0,'M');
  code.addData(expressUrl);
  code.make();
  const n = code.getModuleCount();
  let pattern = '';
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    if(code.isDark(y,x)) pattern += 'M'+(4*x)+' '+(4*y)+'h4v4h-4Z';
  }
  const green = '#10463c', red = '#902036', brass = '#b07a2e';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
  <defs>
    <linearGradient id="paper" x2="1" y2="1"><stop stop-color="#fffdf3"/><stop offset="1" stop-color="${gold?'#ffdf8b':'#ffedcf'}"/></linearGradient>
    <clipPath id="frame"><rect x="30" y="30" width="570" height="570" rx="8"/></clipPath>
  </defs>
  <rect width="1200" height="630" fill="${gold?'#ac7126':green}"/>
  <rect x="11" y="11" width="1178" height="608" fill="url(#paper)" stroke="#ffd992" stroke-width="3"/>
  <rect x="21" y="21" width="1158" height="588" fill="none" stroke="${brass}" stroke-width="2"/>
  <image x="-65" y="0" width="1200" height="630" clip-path="url(#frame)" xlink:href="data:image/png;base64,${expressArt().toString('base64')}"/>
  <g font-family="Lora" text-anchor="middle" font-weight="700" fill="${green}">
    <text x="890" y="91" font-size="21" letter-spacing="2" fill="${red}">WHITBY · CHRISTMAS EVE 1900</text>
    <path d="M682 119h184m48 0h184" stroke="${brass}" stroke-width="2"/>
    <path d="M890 103l4 12 12 4-12 4-4 12-4-12-12-4 12-4Z" fill="${brass}"/>
    <text x="890" y="198" font-size="54">Happy Christmas</text>
    <text x="890" y="262" font-size="51">from Moorstead</text>
    <text x="890" y="324" font-size="25">${gold?'All three parcels delivered!':'I rode the Christmas Express!'}</text>
    <text x="890" y="380" font-size="28" font-style="italic" font-weight="400" fill="${red}">Love from James (45) and Henry (9)</text>
    <path d="M643 415h493" stroke="${brass}" stroke-width="2"/>
    <text x="804" y="476" font-size="24">Ride the Christmas Express</text>
    <text x="804" y="515" font-size="22" fill="${red}">moorstead.app/?christmas</text>
    <text x="804" y="553" font-size="21" font-weight="400" font-style="italic">Free to play in your browser</text>
  </g>
  <g transform="translate(${1064-2*n} ${509-2*n})">
    <rect x="-16" y="-16" width="${4*n+32}" height="${4*n+32}" fill="white"/>
    <path d="${pattern}" fill="#082f29"/>
  </g></svg>`;
  return new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng();
}

// Reuse the built Express HTML, including its hashed scripts and CSP-compatible startup.
export function postcardPages() {
  return {
    name:'whitby-postcards', enforce:'post',
    configureServer(server) {
      for(const gold of [false,true]) {
        const path = postcardPath(gold);
        server.middlewares.use(path+'.png',(_,res)=>{
          res.setHeader('Content-Type','image/png');
          res.end(postcardArt(gold));
        });
      }
    },
    generateBundle(_,bundle) {
      const html = bundle['christmas.html'].source.toString();
      for(const gold of [false,true]) {
        const stem = postcardPath(gold).slice(1);
        const url = postcardUrl(gold);
        const page = html.replace('https://www.moorstead.app/christmas.html',url)
          .replace('https://www.moorstead.app/express.png',url.replace('.html','.png'))
          .replace('Steam engine No. 1275 crossing the snowy Yorkshire Moors by moonlight','Christmas postcard from Whitby with steam engine No. 1275')
          .replace('Ride the Moorstead Christmas Express',gold?'I delivered all three parcels on the Moorstead Christmas Express!':'I rode the Moorstead Christmas Express!');
        this.emitFile({type:'asset',fileName:stem+'.html',source:page});
        this.emitFile({type:'asset',fileName:stem+'.png',source:postcardArt(gold)});
      }
    }
  };
}
