// Sources and illustration notes in docs/express-tour.md.
// Twenty classic, genuinely fascinating Victorian & Yorkshire Christmas facts (5 per leg)
// paired with painted Victorian storybook plates in public/tour/*.jpg.
const chapters = [
  [
    ['tree', 'Windsor · Christmas 1848', 'Prince Albert & the Christmas Tree',
      'Christmas trees were a German royal custom almost unknown in ordinary British homes until 1848, when the Illustrated London News published an engraving of Queen Victoria, Prince Albert, and their children gathered round a candlelit spruce at Windsor. Overnight, every parlour in Britain wanted one!'],
    ['mistletoe', 'Yorkshire Parlours · 1860s', 'Mistletoe & the Victorian Kissing Bough',
      'Before Christmas trees took over every parlour, Yorkshire families hung a giant woven Kissing Bough of evergreen hoops, glossy red apples, satin ribbons, lit candles, and mistletoe from the ceiling beams. For every kiss stolen beneath it, one white berry was plucked until none remained!'],
    ['card', 'London · Christmas 1843', 'The Very First Christmas Card',
      'Sir Henry Cole was far too busy to write seasonal letters in 1843, so he hired artist John Callcott Horsley to print 1,000 illustrated cards showing a family raising a toast, sold at a shilling each. Some puritans protested the wine glasses — yet the Christmas card craze never stopped.'],
    ['cracker', 'London · Christmas 1847', 'Tom Smith’s Crackling Christmas Crackers',
      'Confectioner Tom Smith copied French twist-wrapped sugared almonds, then heard a log pop in his fireplace and invented a tiny gunpowder strip that snapped when pulled. Soon he tucked paper crowns, love mottoes, and miniature trinkets inside — creating the Victorian Christmas cracker.'],
    ['incline', 'Pickering & Whitby Line · 1836', 'Horses Before Steam on This Very Line',
      'When this very moorland railway opened in 1836, no steam engines ran it at all! Horses trotted ahead of wooden carriages through snowy Newton Dale — and on the steep Goathland bank, a heavy water-tank wagon plunged downhill on hemp ropes to haul passengers up into the clouds.'],
  ],
  [
    ['turkey', 'Victorian Christmas Feast', 'How Turkey Beat Roast Goose',
      'For centuries Yorkshire families ate roast goose, beef, or even boar’s head at Christmas. Then Victorian steam railways began rushing plump Norfolk turkeys to market overnight — and once Queen Victoria put turkey on the royal menu, it became Britain’s undisputed Christmas centrepiece.'],
    ['pudding', 'Stir-Up Sunday · November', 'The Silver Sixpence in the Pudding',
      'Five Sundays before Christmas, every member of a Victorian household took a turn stirring the rich plum pudding from east to west for luck. Hidden inside were charms: a silver sixpence for wealth, a ring for marriage, a thimble for a quiet life, and a wishbone for good fortune.'],
    ['snapdragon', 'Yorkshire Parlours · c. 1890', 'Snapdragon & Flaming Blue Brandy',
      'On Christmas Eve in darkened Yorkshire stone cottages, every lamp was blown out and a wide brass dish of warm brandy was set alight. Ghostly cobalt flames danced across the ceiling as children darted bare fingers into the fire to snatch glowing raisins from the “dragon’s jaws.”'],
    ['post', 'Parcel Post · Christmas 1883', 'Turkeys, Lobsters & Sixpence Post',
      'When Britain’s Parcel Post launched in 1883, Victorian senders tested every limit — posting live lobsters, plucked Yorkshire turkeys with address tags tied to their legs, and one hopeful tin of butter, five eggs, and a heavy bottle of cream that arrived as a single festive omelette.'],
    ['vessel', 'Yorkshire Dales · Christmas Eve', 'The Yorkshire Vessel Cup Singers',
      'After dusk on the snowy moors, women and children knocked on cottage doors carrying a holly-wreathed wooden “vessel box” cradling two Nativity figures, singing for a halfpenny and spiced Yule cake. Turning a Vessel Cup singer away was whispered to bring twelve months of ill luck.'],
  ],
  [
    ['boxingday', '26 December · Victorian Britain', 'Why Boxing Day Is Called Boxing Day',
      'On 26 December Victorian servants finally got their day off to visit family, carrying home a “Christmas box” packed with coins, leftovers, and small gifts from their employers — while parish churches unlocked their wooden alms-boxes to share donations with the poor.'],
    ['carols', 'The 1840s Carol Revival', 'How Victorians Rescued Christmas Carols',
      'By 1800 many medieval carols had nearly vanished from English churches. Victorian song-collectors rescued old village tunes and penned classics like Good King Wenceslas, Once in Royal David’s City, and In the Bleak Midwinter — filling snowy parish greens with choirs and brass bands.'],
    ['barghest', 'Victorian Christmas Eve', 'When Christmas Was for Ghost Stories',
      'Before Christmas became purely cosy, Victorians huddled round dying coal fires specifically to chill one another’s blood. Families traded tales of haunted abbeys and the spectral red-eyed black hound Barghest prowling the snowy moors, and December ghost annuals sold out overnight.'],
    ['yulelog', 'North York Moors · Midwinter', 'The Yule Log & the Half-Burnt Brand',
      'A massive ash log was dragged into the hearth and kindled from a charred piece saved from the Christmas before. While it burned, no neighbour dared borrow a glowing coal from the fire — and a blackened scrap was tucked under the bed to guard the cottage from lightning all year.'],
    ['jet', 'Whitby · After 1861', 'Whitby Jet: Fossilised Forests Turned to Black Gold',
      'After Prince Albert’s death, Queen Victoria’s lifelong mourning turned Whitby’s cliff-seam jet — 180-million-year-old monkey-puzzle driftwood compressed into black glass — into the most prized jewellery in the Empire. Over a thousand Whitby carvers worked by oil lamp polishing Christmas keepsakes.'],
  ],
  [
    ['fatherxmas', 'Victorian Folklore · c. 1850', 'When Father Christmas Wore Holly Green',
      'Long before crimson suits took over, Victorian Old Father Christmas often wore a hooded holly-green velvet robe trimmed with snowy fur and a crown of ivy — a jolly, lantern-carrying spirit of winter feasting, kindness, and good cheer across the frosty English countryside.'],
    ['frostfair', 'The Little Ice Age · 1814', 'Why We Still Dream of a White Christmas',
      'Charles Dickens grew up during the tail end of the Little Ice Age — in 1814 the River Thames froze so solid that Londoners held a Frost Fair with roasting oxen right on the ice! His snowy childhood memories shaped Victorian Christmas cards and our dream of a white Christmas ever since.'],
    ['storm', 'Whitby · 9 February 1861', 'The Only Man in a Cork Jacket',
      'In a howling February gale, Whitby’s lifeboat launched five times to rescue wrecked crews — on the sixth, a mountain of North Sea water flipped her upside down. Twelve local men drowned within sight of the piers; only Henry Freeman survived, the sole man wearing the new cork lifejacket.'],
    ['moor', 'Whitby to Robin Hood’s Bay · 1881', 'The Lifeboat That Crossed the Snowy Moors',
      'Twenty winters later, the brig Visitor struck the rocks in a blinding blizzard with seas too wild to launch from Whitby harbour. Two hundred men dug through seven-foot snowdrifts while eighteen cart-horses hauled the heavy lifeboat six miles overland across the frozen moor to reach the bay.'],
    ['rescue', 'Robin Hood’s Bay · 19 January 1881', 'Six Snapped Oars, Every Soul Saved',
      'Henry Freeman — the lone survivor of 1861 — took the tiller at the water’s edge. The first surge smashed six oars to splinters; undaunted, he dragged the boat ashore, took fresh ash oars and a second crew, and drove back through the surf to bring every last sailor home alive.'],
  ],
];

const preloaded = new Set();
function preload(art) {
  if (typeof Image === 'undefined' || preloaded.has(art)) return;
  preloaded.add(art);
  const im = new Image();
  im.src = `/tour/${art}.jpg`;
}

export function mountTour(c, panel, button) {
  let enabled = true, leg = 0, page = 0, since = 0, last = '';
  panel.innerHTML = `<div class="tour-art"></div><div class="tour-story" aria-live="polite" aria-atomic="true">
    <small></small><strong></strong><span></span></div>
    <div class="tour-nav"><button aria-label="Previous story">‹</button><button aria-label="Next story">›</button><button class="tour-close" aria-label="Hide stories">✕</button></div>`;
  const [prev, next, hideBtn] = panel.querySelectorAll('button');
  const artHost = panel.querySelector('.tour-art');
  function show(index) {
    const chapter = chapters[leg - 1];
    const total = chapter.length;
    page = ((index % total) + total) % total;
    since = c.legElapsed;
    const key = leg + '-' + page;
    if (key === last) return;
    last = key;
    const [art, date, title, body] = chapter[page];
    artHost.innerHTML = `<img src="/tour/${art}.jpg" alt="${title}" width="720" height="405" decoding="async">`;
    preload(chapter[(page + 1) % total][0]);
    panel.querySelector('small').textContent = date + '   ❖   ' + (page + 1) + '/' + total;
    panel.querySelector('strong').textContent = title;
    panel.querySelector('span').textContent = body;
  }
  prev.onclick = () => show(page - 1);
  next.onclick = () => show(page + 1);
  hideBtn.onclick = () => setEnabled(false);
  function setEnabled(on) {
    enabled = !!on;
    if (enabled) {
      since = c.legElapsed;
      if (!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        c.autoViews = true;
        c.viewTime = 0;
      }
    }
    c._syncButtons();
  }
  if (button) button.onclick = () => setEnabled(!enabled);
  const sync = () => {
    const moving = c.trainMode === 'run' && c.game.state === 'riding';
    if (button && button.hidden === moving) button.hidden = !moving;
    const active = moving && enabled && !c.cardEl;
    if (panel.hidden === active) {
      panel.hidden = !active;
      if (active) since = c.legElapsed;
    }
    if (button && button.getAttribute('aria-pressed') !== String(enabled)) {
      button.setAttribute('aria-pressed', String(enabled));
      button.textContent = enabled ? '📖 Stories: On' : '📖 Stories';
    }
    if (!active) return false;
    if (leg !== c.routeCursor) {
      leg = c.routeCursor;
      show(0);
    } else {
      const total = chapters[leg - 1].length;
      if (page < total - 1 && c.legElapsed - since >= Math.min(11, (c.legDuration - 5) / total)) show(page + 1);
    }
    return true;
  };
  sync.setEnabled = setEnabled;
  sync.isEnabled = () => enabled;
  return sync;
}
