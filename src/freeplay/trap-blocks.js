// Trap materials (IDs 230..236, atlas tiles 150..156): data rows and procedural art.
// Behaviour lives in traps.js; sandbox-blocks.js registers and paints these with the rest.
export const PLATE_ID = 230;
export const TRICK_FLOOR_ID = 231;
export const SPRING_ID = 232;
export const STICKY_ID = 233;
export const CAGE_ID = 234;
export const SHEEP_ID = 235;
export const BARS_ID = 236;

export const TRAP_BLOCKS = Object.freeze([
  { id: PLATE_ID, tile: 150, name: 'Pressure plate', cat: 'trap', kind: 'cutout', plate: true, description: 'Sets off whatever it touches: TNT, a fuse line, fireworks or any trap. Works bare, or hidden under one block. Goes off when a player, villager or animal stands on it.' },
  { id: TRICK_FLOOR_ID, tile: 151, name: 'Trick floor', cat: 'trap', description: 'Looks like floorboards, but it drops away with every trick floor block joined to it. Dig a pit underneath first!' },
  { id: SPRING_ID, tile: 152, name: 'Spring trap', cat: 'trap', description: 'Boing! Flings whoever steps on it high into the air, back the way they came.' },
  { id: STICKY_ID, tile: 153, name: 'Sticky trap', cat: 'trap', description: 'Gooey glue! Holds your feet for five seconds. Tap jump to wriggle free faster.' },
  { id: CAGE_ID, tile: 154, name: 'Cage trap', cat: 'trap', description: 'Clang! An iron cage springs up around whoever steps on it. Break a bar to escape.' },
  { id: SHEEP_ID, tile: 155, name: 'Sheep trap', cat: 'trap', description: 'Baa! Three sheep drop out of the sky onto whoever steps on it.' },
  { id: BARS_ID, tile: 156, name: 'Cage bars', cat: 'trap', description: 'Solid iron bars. The cage trap makes these, and you can build your own jail with them.' },
]);

// Rows from elsewhere in the catalogue that also belong in the Traps section.
export const TRAP_PARTS = Object.freeze([213, 229]);

// Paint one 16×16 tile with the caller's helpers. Returns false for a non-trap ID.
export function paintTrapTile(id, { rect, dot, frame }) {
  if (id === PLATE_ID) { // brushed iron plate, bolted corners
    rect(0, 0, 16, 16, 0x9aa3ab); frame(0, 0x59626a); frame(1, 0xc5ccd2);
    rect(4, 4, 8, 8, 0x828c95); frame(4, 0x6a747d);
    for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13]]) dot(x, y, 0x3d454c);
  } else if (id === TRICK_FLOOR_ID) { // floorboards; the hairline crack is the only giveaway
    rect(0, 0, 16, 16, 0xa97c4a);
    for (let y = 3; y < 16; y += 4) rect(0, y, 16, 1, 0x7d5730);
    for (let i = 0; i < 16; i += 3) { dot(i, (i * 5) % 16, 0xbd9160); dot((i + 7) % 16, (i * 3 + 1) % 16, 0x946a3c); }
    for (const [x, y] of [[4, 5], [5, 6], [6, 6], [7, 8], [8, 9], [9, 9], [10, 10]]) dot(x, y, 0x3f2a16);
  } else if (id === SPRING_ID) { // steel box with a coiled spring
    rect(0, 0, 16, 16, 0x47525c); frame(0, 0x29313a);
    for (let y = 3; y < 13; y += 3) { rect(4, y, 8, 1, 0xf2c14e); rect(y % 2 ? 11 : 4, y + 1, 1, 2, 0xc48f22); }
    rect(3, 13, 10, 1, 0xdfe5ea);
  } else if (id === STICKY_ID) { // amber goo with bubbles
    rect(0, 0, 16, 16, 0xd98a1c); frame(0, 0x9c5c0c);
    rect(2, 3, 6, 4, 0xf0ad3a); rect(8, 8, 6, 5, 0xf0ad3a); rect(3, 4, 2, 1, 0xffe7a0); rect(10, 9, 2, 1, 0xffe7a0);
    dot(11, 4, 0xffd670); dot(4, 11, 0xffd670); dot(6, 13, 0xb36c10);
  } else if (id === CAGE_ID) { // steel plate with a barred window
    rect(0, 0, 16, 16, 0x56606b); frame(0, 0x2d343c); rect(3, 3, 10, 10, 0x14181d);
    for (let x = 4; x < 13; x += 3) rect(x, 3, 1, 10, 0xb9c3cc);
    rect(3, 7, 10, 1, 0xb9c3cc);
  } else if (id === SHEEP_ID) { // a woolly face on grass green
    rect(0, 0, 16, 16, 0x5f9a45); frame(0, 0x457a30);
    rect(3, 3, 10, 9, 0xf4f0e4); rect(4, 2, 8, 11, 0xf4f0e4); rect(5, 5, 6, 7, 0x2e2a28);
    rect(6, 7, 1, 1, 0xffffff); rect(9, 7, 1, 1, 0xffffff); rect(7, 10, 2, 1, 0xd98c8c);
  } else if (id === BARS_ID) { // iron bars against shadow
    rect(0, 0, 16, 16, 0x171b20);
    for (let x = 1; x < 16; x += 4) { rect(x, 0, 2, 16, 0x8e99a4); rect(x, 0, 1, 16, 0xc3ccd4); }
    rect(0, 2, 16, 2, 0x6d7883); rect(0, 12, 16, 2, 0x6d7883);
  } else return false;
  return true;
}
