// Sources and illustration notes in docs/express-tour.md.
// Twelve vivid, historically grounded Victorian & Yorkshire Christmas tales
// accompanied by luminous procedural storybook plates (100% inline SVG).
const chapters = [
  [
    ['incline', 'Pickering & Whitby Line · 1836', 'Horses Before Steam',
      'When this very moorland line opened in 1836, no steam engines ran it at all. Horses trotted ahead of wooden carriages through snowy Newton Dale — and on the fierce Goathland bank, a heavy water-tank wagon plunged downhill on hemp ropes to haul passengers up into the clouds.'],
    ['dickens', 'London · December 1843', 'The Ghost Story That Saved Christmas',
      'Furious after reading Parliament’s bleak report on child miners, Charles Dickens scrapped a dry pamphlet to strike “a sledge-hammer blow” with a ghost story instead. He wrote A Christmas Carol in six feverish weeks, pacing fifteen miles through freezing midnight London as he conjured Scrooge.'],
    ['snapdragon', 'Yorkshire Parlours · c. 1890', 'Snapdragon & Blue Brandy Flames',
      'On Christmas Eve in stone moorland cottages, every lamp was blown out and a wide brass dish of warm brandy was set alight in the pitch dark. Ghostly cobalt flames danced across the beams as children darted bare fingers into the fire to snatch burning raisins from the dragon’s jaws.'],
  ],
  [
    ['post', 'Parcel Post · Christmas 1883', 'Turkeys, Lobsters & Sixpence Post',
      'When Britain’s Parcel Post launched in 1883, Victorian senders tested every limit — posting live lobsters, plucked Yorkshire turkeys with address tags tied to their legs, and one hopeful tin of butter, five eggs, and a heavy bottle of cream that arrived as a single festive omelette.'],
    ['vessel', 'Yorkshire Dales · Christmas Eve', 'The Vessel Cup Singers',
      'After dusk on the snowy moors, women and children knocked on cottage doors carrying a holly-wreathed wooden “vessel box” cradling two tiny figures, singing for a halfpenny and spiced Yule cake. Turning a Vessel Cup singer away from your threshold was whispered to bring twelve months of ill luck.'],
    ['yulelog', 'North York Moors · Midwinter', 'The Yule Log & the Half-Burnt Brand',
      'A great ash log was dragged into the hearth and kindled from a charred brand saved from the Christmas before. While it burned, no neighbour dared borrow a glowing coal from the fire — and a blackened scrap was tucked safely under the bed to guard the cottage from lightning all year.'],
  ],
  [
    ['tree', 'Windsor · Christmas 1848', 'One Picture Lit a Million Parlours',
      'Christmas trees had stood quietly in royal palaces for decades, almost unknown outside court — until the Illustrated London News printed a glowing engraving of Victoria, Albert, and their children round a candlelit spruce. Within ten winters, real wax tapers sparkled in parlours across Yorkshire.'],
    ['barghest', 'Victorian Christmas Eve', 'When Christmas Was for Ghost Stories',
      'Before Christmas became purely cosy, Victorians huddled by dying coal fires specifically to chill one another’s blood. Families traded tales of the spectral black hound Barghest padding across snowy moors, and magazines sold out their December ghost specials faster than carol sheets.'],
    ['jet', 'Whitby · After 1861', 'Fossilised Forests Turned to Black Gold',
      'After Prince Albert’s death, Queen Victoria’s lifelong mourning turned Whitby’s cliff-seam jet — 180-million-year-old monkey-puzzle driftwood compressed into black glass — into the most prized jewellery in the Empire. Over a thousand Whitby carvers worked by oil lamp polishing Christmas keepsakes.'],
  ],
  [
    ['storm', 'Whitby · 9 February 1861', 'The Only Man in a Cork Jacket',
      'In a howling February gale, Whitby’s lifeboat launched five times to rescue wrecked crews — on the sixth, a mountain of North Sea water flipped her upside down. Twelve local men drowned within sight of the piers; only Henry Freeman survived, the sole man wearing the new cork lifejacket.'],
    ['moor', 'Whitby to Robin Hood’s Bay · 1881', 'The Lifeboat That Crossed the Snowy Moors',
      'Twenty winters later, the brig Visitor struck the rocks in a blinding blizzard with seas too wild to launch from Whitby harbour. Two hundred men dug through seven-foot snowdrifts while eighteen cart-horses hauled the heavy lifeboat six miles overland across the frozen moor to reach the bay.'],
    ['rescue', 'Robin Hood’s Bay · 19 January 1881', 'Six Snapped Oars, Every Soul Saved',
      'Henry Freeman — the lone survivor of 1861 — took the tiller at the water’s edge. The first surge smashed six oars to splinters; undaunted, he dragged the boat ashore, took fresh ash oars and a second crew, and drove back through the surf to bring every last sailor home alive.'],
  ],
];

// Luminous Victorian storybook / hand-tinted chromolithograph plates.
// 100% procedural inline SVG with deterministic seeds; only the active plate is mounted.
function illustration(key, title) {
  let seed = 137;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  const p = (d, f = '#0d1b2a', s = 'none', w = 1, op = 1) =>
    `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}"${op < 1 ? ` opacity="${op}"` : ''}/>`;
  const l = (d, s = '#f7e7c4', w = 1, op = 1) => p(d, 'none', s, w, op);
  const r = (x, y, w, h, f = '#0d1b2a', rx = 0, op = 1) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${rx ? ` rx="${rx}"` : ''}${op < 1 ? ` opacity="${op}"` : ''}/>`;
  const c = (x, y, rad, f = '#fff6d8', op = 1) =>
    `<circle cx="${x}" cy="${y}" r="${rad}" fill="${f}"${op < 1 ? ` opacity="${op}"` : ''}/>`;
  const e = (x, y, a, b, f = '#0d1b2a', op = 1) =>
    `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}"${op < 1 ? ` opacity="${op}"` : ''}/>`;
  const g = (x, y, k, body, rot = 0) =>
    `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${k})">${body}</g>`;

  const stars = (n = 28, maxY = 76) => many(n, () =>
    c((rand() * 308 + 6) | 0, (rand() * maxY + 6) | 0, (0.5 + rand() * 1.1).toFixed(1), '#fff7dc', (0.45 + rand() * 0.55).toFixed(2))
  );
  const snow = (n = 55, col = '#f2f7fc') => many(n, () =>
    c((rand() * 316 + 2) | 0, (rand() * 154 + 3) | 0, (0.7 + rand() * 1.5).toFixed(1), col, (0.45 + rand() * 0.5).toFixed(2))
  );
  const moon = (x, y, rad = 16) =>
    c(x, y, rad * 2.6, 'url(#tg-moon)', 0.55) + c(x, y, rad, '#fff8df') + c(x - rad * 0.25, y - rad * 0.15, rad * 0.25, '#e7dcba', 0.35);
  const pine = (x, y, k = 1, col = '#133529') => g(x, y, k,
    r(-2.5, -6, 5, 10, '#2a1c14') +
    p('M0 -34L-12 -18H12Z', col) + p('M0 -25L-15 -8H15Z', col) + p('M0 -15L-18 2H18Z', col) +
    p('M0 -34L-7 -24H7Z', '#e4eff8', 'none', 1, 0.85) + p('M-9 -16Q0 -13 9 -16L11 -12Q0 -9 -11 -12Z', '#dce9f5', 'none', 1, 0.8)
  );
  const lantern = (x, y, k = 1) => g(x, y, k,
    c(0, 0, 22, 'url(#tg-amber)', 0.78) + r(-4, -7, 8, 12, '#fff5cc', 1) +
    r(-5, -9, 10, 2.5, '#1d1814') + r(-5, 5, 10, 2.5, '#1d1814') + l('M-4 -7V5M4 -7V5M0 -7V5', '#2a2018', 1)
  );
  const holly = (x, y, k = 1) => g(x, y, k,
    p('M0 0Q-9 -7 -14 0Q-7 4 0 0Z', '#1b5e34') + p('M0 0Q9 -7 14 0Q7 4 0 0Z', '#1b5e34') +
    p('M0 0Q-4 -10 0 -13Q4 -10 0 0Z', '#257643') + c(-2.2, 0.5, 2.1, '#d1262c') + c(2.2, 0.5, 2.1, '#d1262c') + c(0, -2, 2.1, '#e83b42')
  );
  const horse = (x, y, k = 1, col = '#201815') => g(x, y, k,
    p('M-18 0Q-14 -14 4 -12L16 -24L25 -17L22 -13L15 -15L12 -4L16 14H12L8 1L2 14H-2L1 0L-10 1L-14 14H-18L-15 1L-23 7L-20 -3Z', col) +
    l('M15 -17L19 -16', '#f2d394', 1.2)
  );

  const scenes = {
    // 1. 1836 Horse-drawn Pickering & Whitby coach on snowy Newton Dale viaduct
    incline: () =>
      r(0, 0, 320, 160, 'url(#tg-night)') + stars(32, 74) + moon(264, 34, 15) +
      p('M0 98Q62 60 132 82T260 66L320 80V160H0Z', '#192d44') +
      p('M0 112Q90 88 188 106T320 92V160H0Z', '#c9dceb') +
      // Curved stone viaduct across Newton Dale
      p('M0 102H320V160H292V124A16 16 0 0 0 260 124V160H228V124A16 16 0 0 0 196 124V160H164V124A16 16 0 0 0 132 124V160H100V124A16 16 0 0 0 68 124V160H36V124A16 16 0 0 0 4 124V160H0Z', '#3b4a59') +
      r(0, 99, 320, 4, '#eef5fb') + l('M0 103H320', '#182430', 1.5) +
      // 1836 wooden rail carriage + glowing windows + trotting horse + hemp incline rope
      g(88, 99, 1,
        r(-38, -22, 68, 17, '#7e2624', 2) + r(-40, -25, 72, 4, '#eef5fb', 1) +
        many(3, i => r(-31 + i * 21, -18, 14, 9, '#ffdf88', 1)) +
        c(-24, -3, 6, '#1a1a1f') + c(16, -3, 6, '#1a1a1f') + c(-24, -3, 2, '#d9a94c') + c(16, -3, 2, '#d9a94c') +
        l('M30 -10L64 -8', '#d9b574', 1.8) + lantern(32, -16, 0.72)
      ) +
      horse(172, 85, 1.02, '#2b1d17') + horse(205, 85, 0.96, '#3c291f') +
      pine(22, 134, 0.95) + pine(294, 138, 1.1) + snow(48),

    // 2. Dickens at his midnight candlelit London desk with ghostly mist
    dickens: () =>
      r(0, 0, 320, 160, '#141926') +
      // Frosted Gothic window looking out over snowy midnight London & St Paul's dome
      r(18, 12, 118, 98, 'url(#tg-night)') + stars(18, 56) + moon(48, 32, 10) +
      p('M18 82L34 70L48 82V110H18Z', '#0f1b2b') + p('M56 76Q78 46 100 76V110H56Z', '#101d2e') +
      r(76, 48, 4, 10, '#101d2e') + p('M102 80L118 68L136 80V110H102Z', '#0f1b2b') +
      many(4, i => r(26 + i * 26, 86, 6, 8, '#f5c76b', 0, 0.85)) +
      l('M18 12H136V110H18ZM77 12V110M18 60H136', '#2a221c', 4) +
      // Swirling ghostly apparition rising from the candle smoke
      p('M154 94Q144 52 178 30Q205 16 218 46Q224 72 192 92Q178 100 154 94Z', 'url(#tg-ghost)', 'none', 1, 0.55) +
      c(184, 46, 7, '#dff3ff', 0.45) + c(195, 58, 14, 'url(#tg-amber)', 0.5) +
      // Warm glowing writing desk, parchment, brass candlestick & sweeping goose quill
      c(244, 62, 74, 'url(#tg-amber)', 0.72) +
      p('M0 116L320 104V160H0Z', '#3a2216') + l('M0 116L320 104', '#6d452a', 2) +
      p('M96 122L204 106L262 134L146 154Z', '#f9edd1', '#b69764', 1) +
      many(6, i => l(`M${122 + i * 7} ${124 + i * 3}l68 -11`, '#5c4b3c', 0.9, 0.7)) +
      // Brass candlestick + glowing flame
      r(242, 66, 8, 34, '#fbf3dc', 1) + p('M246 48Q239 62 246 66Q253 62 246 48Z', '#fff7cc') +
      e(246, 102, 16, 4.5, '#d6a43e') + r(238, 100, 16, 3, '#a47720') +
      // Inkwell & sweeping white feather quill
      e(202, 114, 11, 5, '#1b2230') + r(197, 106, 10, 8, '#263246', 1) +
      p('M198 112Q222 44 294 18Q280 34 268 42L276 41Q248 76 208 92Z', '#fdf7ea', '#8b7a62', 0.9) +
      l('M196 114Q234 62 290 22', '#4a3a2c', 1.6),

    // 3. Snapdragon — eerie cobalt-blue brandy flames in a dark Yorkshire stone parlour
    snapdragon: () =>
      r(0, 0, 320, 160, '#0c1120') +
      // Stone parlour wall & holly-decked timber mantelpiece
      r(0, 106, 320, 54, '#241814') + r(16, 18, 288, 14, '#3b2418') +
      many(7, i => holly(34 + i * 42, 24, 0.95)) +
      // Luminous ethereal blue-and-violet brandy fire halo illuminating the room
      c(160, 96, 98, 'url(#tg-bluefire)', 0.85) +
      // Wide brass dish overflowing with leaping cobalt & white-blue flames
      p('M102 114Q160 132 218 114L204 128Q160 139 116 128Z', '#c99634', '#6d4a12', 1.2) +
      e(160, 114, 58, 11, '#26140c') +
      // Glowing raisins inside the dish
      many(11, i => c(124 + i * 7, 112 + (i % 3) * 2, 3.2, '#4c1d18')) +
      // Dancing cobalt & violet flames
      p('M116 112Q112 76 132 62Q128 84 142 74Q144 42 162 28Q174 52 178 72Q192 56 196 76Q208 86 204 112Z', '#3b9dff', 'none', 1, 0.82) +
      p('M130 112Q136 80 154 64Q160 48 164 40Q174 68 186 86Q192 100 186 112Z', '#a8e2ff', 'none', 1, 0.88) +
      p('M146 112Q156 84 162 66Q168 86 174 112Z', '#ffffff', 'none', 1, 0.82) +
      // Reaching hands in dramatic rim-lit silhouette
      p('M12 134L74 96L94 90L98 95L82 104L96 102L97 107L74 114L20 150Z', '#151c2e', '#6cbcff', 1.1) +
      p('M308 134L246 96L226 90L222 95L238 104L224 102L223 107L246 114L300 150Z', '#151c2e', '#6cbcff', 1.1) +
      many(18, () => c(110 + rand() * 100, 34 + rand() * 74, (0.8 + rand() * 1.4).toFixed(1), '#ffe694', 0.85)),

    // 4. 1883 Victorian Parcel Post table — ribbons, wax seals, hamper, turkey tag & cream bottle
    post: () =>
      r(0, 0, 320, 160, '#2a1d17') +
      // Pigeon-hole postal sorting rack in warm gas-lamp glow
      c(160, 44, 118, 'url(#tg-amber)', 0.55) +
      many(18, i => g((i % 6) * 51 + 10, Math.floor(i / 6) * 26 + 8, 1,
        r(0, 0, 47, 22, '#1b120e', 1) + r(3, 14, 24 + (i % 3) * 6, 5, i % 2 ? '#f5e7c8' : '#dfc79b')
      )) +
      // Wooden counter
      r(0, 94, 320, 66, '#5c3922') + l('M0 94H320', '#8c5d39', 2) +
      // Crimson & evergreen tied parcels with gold ribbons and wax seals
      g(26, 86, 1, r(0, 0, 74, 52, '#9e2624', 3) + r(31, 0, 12, 52, '#e6b848') + r(0, 21, 74, 10, '#e6b848') + c(37, 26, 8, '#c81d25') + c(37, 26, 5, '#e6b848', 0.45)) +
      g(218, 76, 1, r(0, 0, 82, 62, '#1c5a38', 3) + r(35, 0, 12, 62, '#d83630') + r(0, 26, 82, 10, '#d83630') + r(12, 10, 22, 12, '#faf1d8', 1)) +
      // Open tin with eggs & tilted heavy glass bottle of cream!
      g(106, 94, 1,
        r(0, 8, 102, 46, '#6d7c86', 4) + r(5, 13, 92, 36, '#394650', 2) +
        e(24, 36, 10, 7, '#f7edd4') + e(44, 38, 10, 7, '#f7edd4') + e(66, 36, 12, 6, '#f4c74e') +
        g(62, 22, 1, r(-26, -9, 42, 18, '#a6d2e8', 5) + r(16, -5, 14, 10, '#a6d2e8', 2) + r(-22, -5, 34, 10, '#fff7e0', 3), -16) +
        // Postage luggage label tied with twine
        g(82, -6, 1, p('M0 0L28 -6L34 4L28 14L0 8Z', '#f6e7c4', '#7a5934', 1.2) + c(5, 4, 2, '#9e2624'), -12)
      ) +
      holly(160, 14, 1.15),

    // 5. Yorkshire Vessel Cup singers at a glowing snowy cottage doorway
    vessel: () =>
      r(0, 0, 320, 160, 'url(#tg-night)') + stars(26, 62) + moon(56, 32, 13) +
      p('M0 116Q120 104 320 118V160H0Z', '#dbe8f4') +
      // Yorkshire stone cottage facade & warm amber open doorway spilling gold onto snow
      r(148, 22, 172, 114, '#363a42') + p('M138 26L234 -4L326 26Z', '#eef5fb') +
      r(178, 44, 62, 92, 'url(#tg-hearth)') +
      p('M178 136L108 160H278L240 136Z', 'url(#tg-amber)', 'none', 1, 0.55) +
      // Leaded cottage window glowing warm gold
      r(256, 52, 42, 36, '#ffd67a', 2) + l('M277 52V88M256 70H298', '#2a221c', 2.5) +
      // Caroller silhouettes in cloaks holding the holly-trimmed Vessel Cup box
      g(104, 142, 1,
        p('M-16 0Q-14 -44 0 -54Q14 -44 16 0Z', '#1b2636') + c(0, -61, 8, '#1b2636') + e(0, -66, 11, 4, '#6e1e24') +
        p('M-34 0Q-32 -28 -22 -36Q-14 -28 -12 0Z', '#223142') + c(-22, -41, 6, '#223142')
      ) +
      // Glowing open wooden Vessel Box with holly rim and two golden figures
      g(128, 96, 1,
        r(0, 0, 44, 30, '#6e231e', 2) + r(4, 4, 36, 22, '#241914', 1) +
        c(22, 16, 18, 'url(#tg-amber)', 0.65) +
        p('M11 25Q15 11 19 25Z', '#e8f1fa') + c(15, 11, 3.2, '#f9e5c0') +
        p('M25 25Q28 16 31 25Z', '#f4c75c') + c(28, 15, 2.5, '#fff6dc') +
        holly(6, 2, 0.65) + holly(38, 2, 0.65)
      ) + snow(56),

    // 6. Roaring Yorkshire stone inglenook hearth & Yule Log
    yulelog: () =>
      r(0, 0, 320, 160, '#1c1412') +
      // Dressed gritstone chimneybreast & heavy oak mantel beam
      r(30, 8, 260, 144, '#433c39') +
      many(10, i => r(36 + (i % 5) * 50, 14 + Math.floor(i / 5) * 16, 44, 12, '#554d49', 1)) +
      r(22, 42, 276, 14, '#4f2f1a', 2) +
      many(6, i => holly(46 + i * 45, 48, 0.95)) +
      // Brass candlestick & stockings on the mantel
      r(268, 24, 5, 18, '#fbf1d6') + c(270, 20, 10, 'url(#tg-amber)', 0.8) +
      p('M66 56V76Q66 84 78 84H82V74H75V56Z', '#a32428') +
      p('M232 56V76Q232 84 244 84H248V74H241V56Z', '#1b5c34') +
      // Deep arched hearth glowing with blazing firelight
      p('M68 148V74Q160 54 252 74V148Z', '#190e0a') +
      c(160, 118, 86, 'url(#tg-amber)', 0.82) +
      // Gnarled ash Yule log + roaring layered flames + rising embers
      p('M86 134Q160 120 236 134L232 148Q160 140 88 148Z', '#3b2012', '#1a0c06', 1.5) +
      e(88, 141, 6, 7, '#754629') + e(233, 141, 6, 7, '#a8421b') +
      p('M102 132Q114 88 136 104Q148 64 164 78Q178 58 192 98Q210 88 218 132Z', '#e04819') +
      p('M118 132Q134 94 156 104Q166 78 180 106Q194 98 202 132Z', '#f6a828') +
      p('M138 132Q156 102 164 96Q176 108 184 132Z', '#fff6c4') +
      many(20, () => c(104 + rand() * 112, 66 + rand() * 58, (0.8 + rand() * 1.5).toFixed(1), '#ffe07a', 0.9)) +
      r(0, 148, 320, 12, '#2d2420'),

    // 7. Candlelit Victorian Parlour Norway Spruce (1848 Windsor / Illustrated London News)
    tree: () =>
      r(0, 0, 320, 160, '#182430') +
      // Crimson velvet parlour curtains & frosted moonlit window
      r(28, 12, 56, 86, 'url(#tg-night)') + moon(56, 36, 9) + l('M56 12V98M28 54H84', '#2c1e16', 3) +
      r(236, 12, 56, 86, 'url(#tg-night)') + stars(10, 80) + l('M264 12V98M236 54H292', '#2c1e16', 3) +
      p('M0 0H34Q26 60 12 132H0Z', '#7c1a22') + p('M320 0H286Q294 60 308 132H320Z', '#7c1a22') +
      r(0, 132, 320, 28, '#3b2518') +
      // Warm radial golden halo behind the grand spruce
      c(160, 74, 96, 'url(#tg-amber)', 0.78) +
      // Oak barrel planter & 6-tier sculpted Norway spruce
      r(148, 124, 24, 18, '#5a351c', 2) + l('M148 130H172M148 137H172', '#221a14', 2) +
      many(6, i => p(`M160 ${14 + i * 16}L${160 + 18 + i * 9} ${38 + i * 16}Q160 ${44 + i * 16} ${160 - 18 - i * 9} ${38 + i * 16}Z`, i % 2 ? '#164c2e' : '#1f633c')) +
      // Golden Bethlehem Star & 16 twinkling wax candles + baubles
      p('M160 4L163 11L170 12L164 16L166 23L160 19L154 23L156 16L150 12L157 11Z', '#fff2a6') +
      many(15, i => {
        const y = 32 + i * 6.2;
        const x = 160 + (i % 2 ? 1 : -1) * (6 + ((i * 19) % Math.max(10, (y * 0.42) | 0)));
        return c(x, y, 6.5, 'url(#tg-amber)', 0.72) + c(x, y, 2.2, '#fff8d4') +
          c(x + (i % 2 ? -6 : 6), y + 4, 2.6, i % 3 === 0 ? '#d8282e' : '#f2c44a');
      }) +
      // Wrapped gifts beneath the boughs
      r(112, 126, 22, 16, '#b0242a', 1) + r(121, 126, 4, 16, '#f0c450') +
      r(182, 128, 24, 14, '#245288', 1) + r(192, 128, 4, 14, '#f6e8c2') +
      r(136, 134, 16, 10, '#1e663c', 1),

    // 8. Moonlit North York Moors & the spectral Barghest with glowing red eyes
    barghest: () =>
      r(0, 0, 320, 160, 'url(#tg-night)') + stars(38, 72) + moon(92, 38, 19) +
      p('M0 98Q84 64 164 88T320 74V160H0Z', '#17293d') +
      p('M0 116Q110 92 224 110T320 98V160H0Z', '#c8dceb') +
      // Ancient moorland stone cross / drystone wall & wind-bent hawthorn
      p('M46 112V72H36V64H46V54H54V64H64V72H54V112Z', '#223040') +
      l('M0 124Q70 118 134 128', '#334252', 5) +
      p('M262 114Q260 80 282 62M272 84L296 74M266 92L244 82', 'none', '#182430', 3) +
      // Spectral shadowy Barghest hound prowling the ridge with piercing crimson eyes!
      g(196, 112, 1.15,
        e(0, 0, 44, 16, '#0a121d', 0.45) +
        p('M-34 0Q-26 -24 2 -20L18 -30L24 -38L26 -28L36 -24L32 -16L22 -14L18 0L24 18H18L11 2L4 18H-2L1 0L-14 2L-20 18H-26L-22 0L-38 8L-30 -6Z', '#090f18') +
        // Piercing glowing crimson-amber Barghest eyes!
        c(24, -24, 7.5, 'url(#tg-redglow)', 0.9) + c(29, -23, 6.5, 'url(#tg-redglow)', 0.9) +
        c(24, -24, 1.9, '#ff4848') + c(29, -23, 1.8, '#ff4848')
      ) + snow(64),

    // 9. Whitby Jet mourning locket on crimson velvet with Whitby Abbey silhouette
    jet: () =>
      r(0, 0, 320, 160, 'url(#tg-velvet)') +
      // Subtle gold filigree background rays
      many(16, i => l(`M160 82L${160 + Math.cos(i * Math.PI / 8) * 170 | 0} ${82 + Math.sin(i * Math.PI / 8) * 110 | 0}`, '#f0c45c', 0.7, 0.16)) +
      // Ornate gold locket bezel & bail ring
      c(160, 18, 9, 'none') + l('M152 20A8 8 0 1 1 168 20', '#e6b848', 4) +
      e(160, 86, 86, 58, '#d4a034') + e(160, 86, 81, 53, '#f7dc88') +
      // Mirror-polished black Whitby Jet oval with crisp faceted specular sheen
      e(160, 86, 75, 48, '#0c0e14') + e(160, 86, 66, 41, '#161b24') +
      // Carved cameo of Whitby Abbey cliffs on the jet surface!
      p('M102 104L118 92H186L216 106Q160 128 102 104Z', '#0b0e14') +
      p('M134 92V66H142V76H150V62H158V78H166V64H174V92Z', '#2d3748', '#8aa2bc', 0.8) +
      p('M108 66Q144 42 198 54', 'none', '#ffffff', 3.2, 0.45) +
      p('M118 112Q160 124 202 108', 'none', '#c4d8ee', 1.6, 0.35) +
      // Gold pearl border studs around the bezel
      many(28, i => c(160 + Math.cos(i * Math.PI / 14) * 82.5, 86 + Math.sin(i * Math.PI / 14) * 54.5, 2.3, '#fff0b2')),

    // 10. 1861 Whitby storm — lighthouse beam, crashing North Sea waves & cork lifejacket
    storm: () =>
      r(0, 0, 320, 160, 'url(#tg-storm)') +
      // Forked lightning in the storm clouds
      l('M232 6L218 32L228 34L212 64', '#e8f4ff', 2, 0.85) +
      // Whitby twin stone piers & sweeping lighthouse beam
      p('M264 62L64 16L64 56Z', 'url(#tg-beam)', 'none', 1, 0.45) +
      r(254, 54, 18, 52, '#222b38') + r(258, 42, 10, 14, '#e6edf4') + c(263, 47, 9, 'url(#tg-amber)', 0.9) +
      // Towering North Sea waves
      p('M0 98Q46 66 98 94T206 86T320 98V160H0Z', '#132a40') +
      l('M0 98Q46 66 98 94T206 86T320 98', '#e4f2fb', 2.2) +
      // Capsized/tossing lifeboat silhouette & cork lifejacket lifebelt in foreground
      g(116, 98, 1.05, p('M-48 -6Q0 12 48 -10L34 8Q0 18 -34 10Z', '#101b28', '#e4f2fb', 1.4) + l('M-42 0Q0 14 42 -3', '#c82e28', 3.5), -18) +
      p('M0 122Q64 96 132 122T264 114L320 126V160H0Z', '#0c1d2e') +
      l('M0 122Q64 96 132 122T264 114L320 126', '#ffffff', 2.2) +
      // Iconic cork lifejacket emblem glowing on the right
      g(218, 118, 1, c(0, 0, 20, '#d89c42') + c(0, 0, 10, '#0c1d2e') +
        many(4, i => r(-3, -21, 6, 8, '#c82e28', 1)) +
        l('M0 -20V-10M0 10V20M-20 0H-10M10 0H20', '#faf1d8', 3.5)) +
      snow(65, '#d8ecfa'),

    // 11. 1881 — 200 men & 18 horses hauling the Whitby lifeboat across the snowy moors
    moor: () =>
      r(0, 0, 320, 160, 'url(#tg-night)') + stars(24, 58) + moon(44, 30, 13) +
      p('M0 84Q92 50 184 74T320 52V160H0Z', '#22364d') +
      p('M0 114Q124 98 228 84L320 68V160H0Z', '#dde9f5') +
      p('M0 128Q140 116 320 88V160H0Z', '#b4cce0') +
      // Heavy lifeboat on wheeled carriage hauled up the snowy slope
      g(94, 96, 1.08,
        p('M-48 -10Q0 4 48 -14L36 6Q0 14 -36 8Z', '#182436', '#f2f7fc', 1.4) +
        l('M-43 -4Q0 8 43 -8', '#c62e28', 3.6) +
        c(-22, 13, 10, '#2a1c14') + c(22, 9, 10, '#2a1c14') +
        c(-22, 13, 4, '#d6a43e') + c(22, 9, 4, '#d6a43e'), -9
      ) +
      // Hauling ropes + team of horses + lantern-bearing rescuers cutting through snowdrifts
      l('M138 92L252 72M138 98L254 78', '#3c2b1e', 2.2) +
      horse(182, 82, 0.96, '#231a16') + horse(226, 74, 0.96, '#2f221c') + horse(268, 66, 0.92, '#1d1614') +
      lantern(152, 108, 0.72) + lantern(244, 94, 0.72) +
      many(5, i => p(`M${42 + i * 54} ${128 - i * 6}v-16l6 16Z`, '#182434')) +
      snow(72),

    // 12. Dawn breaking crimson & gold over Robin Hood's Bay — Freeman's lifeboat reaches the Visitor
    rescue: () =>
      r(0, 0, 320, 160, 'url(#tg-dawn)') +
      // Golden dawn rays breaking through storm clouds
      many(7, i => p(`M244 48L${40 + i * 44} 0H${64 + i * 44}Z`, '#ffe294', 'none', 1, 0.16)) +
      c(244, 52, 22, 'url(#tg-amber)', 0.9) + c(244, 52, 11, '#fff7d4') +
      // Dramatic cliffs of Robin Hood's Bay & listing silhouette of the brig Visitor
      p('M0 54L62 42L96 86H0Z', '#1f2938') +
      g(236, 78, 0.95,
        p('M-34 0L34 -4L24 12H-24Z', '#18212e') +
        l('M-10 -2V-42M12 -3V-36M-24 -26H4M-4 -20H24', '#18212e', 2.2) +
        l('M-34 0L-10 -42L12 -36L34 -4', '#384659', 1), 11
      ) +
      // Foaming dawn-lit surf
      p('M0 94Q72 78 156 96T320 88V160H0Z', '#19354d') +
      l('M0 94Q72 78 156 96T320 88', '#ffe4b4', 1.8) +
      // Henry Freeman's lifeboat slicing forward with gleaming ash oars!
      g(118, 114, 1.15,
        p('M-52 -8Q0 6 54 -14L38 8Q0 18 -38 10Z', '#132234', '#f8ecd4', 1.4) +
        l('M-46 -2Q0 10 47 -8', '#c82e28', 3.6) +
        many(5, i => c(-24 + i * 12, -10, 3.6, '#132234') + l(`M${-24 + i * 12} -4l18 22`, '#f0c458', 2.4)), -5
      ) +
      p('M0 132Q86 112 178 134T320 124V160H0Z', '#0f2438') +
      l('M0 132Q86 112 178 134T320 124', '#fff2d2', 2.2),
  };

  // Ornate antique gold Victorian storybook border + subtle corner filigree
  const frame =
    `<rect x="2.5" y="2.5" width="315" height="155" fill="none" stroke="#d8ad54" stroke-width="2.5"/>` +
    `<rect x="6.5" y="6.5" width="307" height="147" fill="none" stroke="#f7e3b0" stroke-width="0.8" opacity="0.72"/>` +
    l('M6 18L18 6M314 18L302 6M6 142L18 154M314 142L302 154', '#f0c868', 1.6, 0.85);

  return `<svg viewBox="0 0 320 160" role="img" aria-label="Illustrated plate — ${title}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="tg-night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#091324"/><stop offset=".55" stop-color="#183252"/><stop offset="1" stop-color="#2b4e6e"/></linearGradient>
      <linearGradient id="tg-storm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1320"/><stop offset=".5" stop-color="#1e3147"/><stop offset="1" stop-color="#2d4860"/></linearGradient>
      <linearGradient id="tg-dawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2b49"/><stop offset=".45" stop-color="#7c3e48"/><stop offset=".78" stop-color="#df8642"/><stop offset="1" stop-color="#f7cf78"/></linearGradient>
      <linearGradient id="tg-velvet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d0d16"/><stop offset=".5" stop-color="#7a1622"/><stop offset="1" stop-color="#33080e"/></linearGradient>
      <linearGradient id="tg-hearth" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7b944"/><stop offset="1" stop-color="#fff0bc"/></linearGradient>
      <radialGradient id="tg-amber"><stop offset="0" stop-color="#fff8d6"/><stop offset=".45" stop-color="#f4b942" stop-opacity=".75"/><stop offset="1" stop-color="#c44e1d" stop-opacity="0"/></radialGradient>
      <radialGradient id="tg-moon"><stop offset="0" stop-color="#fff9e2" stop-opacity=".85"/><stop offset=".5" stop-color="#b8d4f2" stop-opacity=".35"/><stop offset="1" stop-color="#183252" stop-opacity="0"/></radialGradient>
      <radialGradient id="tg-ghost"><stop offset="0" stop-color="#e8f8ff"/><stop offset=".6" stop-color="#7ec4e8" stop-opacity=".45"/><stop offset="1" stop-color="#141926" stop-opacity="0"/></radialGradient>
      <radialGradient id="tg-bluefire"><stop offset="0" stop-color="#b4e8ff"/><stop offset=".42" stop-color="#2e88ff" stop-opacity=".68"/><stop offset=".75" stop-color="#4b28a8" stop-opacity=".32"/><stop offset="1" stop-color="#0c1120" stop-opacity="0"/></radialGradient>
      <radialGradient id="tg-redglow"><stop offset="0" stop-color="#ff6a6a"/><stop offset=".5" stop-color="#d61a24" stop-opacity=".6"/><stop offset="1" stop-color="#090f18" stop-opacity="0"/></radialGradient>
      <linearGradient id="tg-beam" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#fff6c8" stop-opacity=".95"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></linearGradient>
    </defs>
    ${scenes[key]()}
    ${frame}
  </svg>`;
}

export function mountTour(c, panel, button) {
  let enabled = false, leg = 0, page = 0, since = 0, last = '';
  panel.innerHTML = `<div class="tour-art"></div><div class="tour-story" aria-live="polite" aria-atomic="true">
    <small></small><strong></strong><span></span></div>
    <div class="tour-nav"><button aria-label="Previous story">‹</button><button aria-label="Next story">›</button></div>`;
  const [prev, next] = panel.querySelectorAll('button');
  function show(index) {
    page = index;
    since = c.legElapsed;
    const key = leg + '-' + page;
    if (key === last) return;
    last = key;
    const [art, date, title, body] = chapters[leg - 1][page];
    panel.querySelector('.tour-art').innerHTML = illustration(art, title);
    panel.querySelector('small').textContent = date + '   ❖   ' + (page + 1) + '/3';
    panel.querySelector('strong').textContent = title;
    panel.querySelector('span').textContent = body;
  }
  prev.onclick = () => show((page + 2) % 3);
  next.onclick = () => show((page + 1) % 3);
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
      button.textContent = enabled ? 'Hide tour' : 'Guided tour';
    }
    if (!active) return false;
    if (leg !== c.routeCursor) {
      leg = c.routeCursor;
      show(0);
    } else if (page < 2 && c.legElapsed - since >= Math.min(16, (c.legDuration - 6) / 3)) show(page + 1);
    return true;
  };
  sync.setEnabled = setEnabled;
  sync.isEnabled = () => enabled;
  return sync;
}
