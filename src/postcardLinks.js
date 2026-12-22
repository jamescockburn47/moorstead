// Two public, static variants. No journey identifiers or player data in shared URLs.
export const expressUrl = 'https://www.moorstead.app/?christmas';
export const postcardPath = gold => gold ? '/whitby-gold' : '/whitby';
export const postcardUrl = gold => new URL(postcardPath(gold) + '.html', expressUrl).href;
export const isExpressPage = path => ['/christmas.html', ...[false,true].map(g => postcardPath(g)+'.html')].includes(path);
