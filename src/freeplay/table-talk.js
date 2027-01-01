// What villagers say at the table: the news, jokes, silly stories and gossip, plus the words
// that go with tea, games and songs. Add a row to a list to add something new to say.
// {food} {who} {player} {thing} {name} are filled in; a line that needs one we do not have is skipped.
import { SANDBOX_BLOCKS } from './sandbox-blocks.js';

// Each chat is said in turns: first speaker, second speaker, and so on round the table.
const NEWS = {
  any: [
    ['This {food} is champion!', 'Best {food} on the whole moor!', 'Save us a bit, then!'],
    ['Who laid this table? It’s grand!', 'It was {player}, I reckon!', 'Three cheers for {player}!'],
    ['Have you seen the {thing} near here?', 'The {thing}? I nearly walked into it!', 'I think it’s right clever.'],
    ['Somebody’s built a {thing} just over there!', 'Whatever next?', 'I hope I get a go on it!'],
    ['Somebody’s left a vehicle parked over yonder.', 'Can I have a ride?', 'Only if I can steer!'],
    ['This village gets bigger every day.', 'I got lost going home last night!', 'You live next door!'],
  ],
  day: [['Not a cloud in the sky!', 'Perfect weather for a picnic.', 'Perfect weather for {food}, you mean!']],
  night: [
    ['The stars are bright tonight.', 'I can see one shaped like a {food}!', 'You’re just hungry!'],
    ['It’s dark out there…', 'Did you hear a boggart?', 'No, that was my tummy!'],
  ],
  monsters: [
    ['There’s a monster creeping about!', 'Quick, hide the {food}!', 'It can have the crusts.'],
    ['I’m not scared of monsters.', 'There’s one behind you!', 'Eeek! …That’s not funny!'],
  ],
};
const JOKES = [
  ['Why did the sheep cross the road?', 'I don’t know! Why?', 'To get to the baa-ber shop!'],
  ['What do you call a sheep with no legs?', 'What?', 'A cloud!'],
  ['What’s a boggart’s favourite pudding?', 'Go on…', 'I scream!'],
  ['Why did the cake go to the doctor?', 'Why?', 'It was feeling crumby!'],
  ['Knock knock!', 'Who’s there?', 'Lettuce in, it’s freezing out here!'],
  ['What do you get if you cross a cow and a trampoline?', 'What?', 'A milkshake!'],
  ['Why don’t skeletons eat pie?', 'Why not?', 'It goes right through them!'],
  ['What did the big chair say to the little chair?', 'Tell us!', 'Tuck yourself in!'],
  ['Why was the table so good at listening?', 'Why?', 'It had four legs and no mouth!'],
  ['What do you call a pony with a sore throat?', 'What?', 'A little hoarse!'],
  ['Why did the apple stop rolling down the hill?', 'Why?', 'It ran out of juice!'],
];
const STORIES = [
  ['A sheep once stole my hat.', 'Did you get it back?', 'No. It looked better on the sheep!'],
  ['I put my boots on the wrong feet today.', 'Whose feet?', '…The dog’s!'],
  ['I once baked a pie so big we had to live in it.', 'What was it like?', 'Delicious! Then it rained gravy.'],
  ['I sneezed and blew my own hat to Whitby.', 'Did you fetch it?', 'I sneezed it back!'],
  ['Last week I got chased by a pudding.', 'What did you do?', 'I chased it back with a spoon!'],
  ['I taught my cow to dance.', 'Is she any good?', 'She’s udderly brilliant!'],
];
const GOSSIP = [
  ['Did you hear about {who}?', 'No! What?', 'They fell asleep standing up and a hen sat on their head!'],
  ['{who} says they can hop all the way home.', 'Backwards?', 'With a pie on each hand!'],
  ['{who} has been singing to the sheep again.', 'Do the sheep like it?', 'They asked for earplugs!'],
  ['Don’t tell anyone, but {who} snores.', 'Is that what that noise is?', 'I thought it was a train!'],
  ['{player} has been ever so busy building.', 'I saw! It’s amazing.', 'I want {player} to build me a castle!'],
  ['I heard {player} can fly.', 'Fly? Never!', 'It’s true! I waved and everything!'],
  ['{who} is the kindest person in the village.', 'They gave me their last apple once.', 'Aww. Bless ’em.'],
];
const ALONE = ['Ooh, all this {food} just for me!', 'I hope somebody else comes to sit with me.', 'Yoo-hoo! There’s {food} here!', 'I’ll save some for the others. Maybe.'];

export const SAY = {
  arrive: ['Ooh, {food}!', 'Is that {food} I can smell?', 'Budge up!', 'Just in time!'],
  bring: ['I’ve brought a {food} to share!', 'Look what I made! A {food}!', 'Room for one more {food}?'],
  eat: ['Mmm, {food}!', 'Nom nom nom…', 'Can I have the big bit?', 'Lovely crumbs!'],
  finish: ['That was the last bite of {food}!', 'I’m full as an egg!', 'Yum! All gone.'],
  pour: ['Who’s for a cuppa?', 'Tea’s up! Mugs out!', 'Shall I pour?'],
  cheers: ['Cheers, everybody!', 'To good friends and good {food}!', 'Cheers, {player}!', 'Cheers to whoever laid this table!'],
  reply: ['Cheers!', 'Cheers! Clink!', 'Bottoms up!'],
  cards: ['Who’s for a game of snap?', 'I’ll deal! No peeking!'],
  dominoes: ['Get the dominoes out!', 'Dominoes! Double six starts!'],
  during: ['Hmm… tricky.', 'Ooh, good one!', 'No peeking!', 'Your go!', 'I’ve got a plan…'],
  winCards: ['SNAP! I win!', 'Snap! That’s me, I’ve won!'],
  winDominoes: ['That’s my last one! I win!', 'All out! I’m the champion!'],
  lose: ['Well played!', 'Not again!', 'Best of three?', 'You were peeking!'],
  sing: ['Let’s have a song!', 'Everybody sing! One, two, three…'],
  bye: ['Ta-ra! That was grand.', 'Same time tomorrow?', 'Thank you for having me!'],
  swap: ['Here, have my seat!', 'You sit here, I’ll shift up.'],
};
// Made up for Moorstead. One line each, round the table, with everybody banging along.
export const SONGS = [
  ['♪ Oh, there’s pie upon the table ♪', '♪ and there’s tea inside the pot ♪', '♪ so we’ll sing as loud as we are able ♪', '♪ and we’ll eat the blooming lot! ♪'],
  ['♪ I met a sheep in a big top hat ♪', '♪ with a hey and a ho and a baa! ♪', '♪ She said “Good day” and I said “Fancy that!” ♪', '♪ with a hey and a ho and a BAA! ♪'],
  ['♪ Stamp thi feet on the moorland track ♪', '♪ Bang, bang, bang on the table! ♪', '♪ If a boggart comes we will chase it back ♪', '♪ Bang as loud as you’re able! ♪'],
];

export function fill(line, facts) {
  let whole = true;
  const text = line.replace(/\{(\w+)\}/g, (_, key) => facts[key] || (whole = false, ''));
  return whole ? text : null;
}
const chat = (lines, facts) => { const said = lines.map(line => fill(line, facts)); return said.includes(null) ? null : said; };

// Goes through a list in a shuffled order before repeating itself.
export class Talk {
  constructor(random = Math.random) { this.random = random; this.bags = new Map(); this.next = 0; }
  draw(list, usable = () => true) {
    let bag = this.bags.get(list);
    for (let fresh = 0; fresh < 2; fresh++) {
      if (!bag?.length || fresh) { bag = list.map(item => [this.random(), item]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]); this.bags.set(list, bag); }
      const at = bag.findIndex(usable);
      if (at >= 0) return bag.splice(at, 1)[0];
    }
    return null;
  }
  say(kind, facts) { const line = this.draw(SAY[kind], text => fill(text, facts)); return line && fill(line, facts); }
  // News, a joke, gossip and a silly story take turns. Returns { kind, lines }.
  chat(facts) {
    const lines = list => { const found = this.draw(list, rows => chat(rows, facts)); return found && chat(found, facts); };
    for (let tries = 0; tries < 4; tries++) {
      const kind = ['news', 'joke', 'gossip', 'story'][this.next++ % 4];
      if (kind === 'news') {
        const special = facts.monsters ? NEWS.monsters : this.random() < .35 ? NEWS[facts.night ? 'night' : 'day'] : null;
        const found = (special && lines(special)) || lines(NEWS.any.filter(rows => facts.vehicle || !rows[0].includes('vehicle')));
        if (found) return { kind, lines: found };
      } else {
        const found = lines(kind === 'joke' ? JOKES : kind === 'story' ? STORIES : GOSSIP);
        if (found) return { kind, lines: found };
      }
    }
    return null;
  }
  alone(facts) { return fill(this.draw(ALONE, text => fill(text, facts)) || '', facts); }
}

// Something unusual built near the table, to talk about. Traps stay secret.
const TALKED_ABOUT = new Map(SANDBOX_BLOCKS.filter(row => ['active', 'viking', 'treasure'].includes(row.cat) && !row.door).map(row => [row.id, row.name.toLowerCase()]));
export function noticeNearby(world, { x, y, z }, random = Math.random, reach = 9) {
  const seen = new Set(), cx = Math.floor(x), cz = Math.floor(z);
  for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) for (let dy = -2; dy <= 5; dy++) {
    const name = TALKED_ABOUT.get(world.getBlock(cx + dx, y + dy, cz + dz));
    if (name) seen.add(name);
  }
  return [...seen][Math.floor(random() * seen.size)] || null;
}
