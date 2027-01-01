// Words for villagers with a job as a waiter: being asked, and talking to guests.
const WAITERS = 'wait(?:er|ers|ress|resses)\\b';
const SOME = '(?:(?:an?|my|our|the|another|one|of|new|best|head|please|restaurant|now|le|gourmet(?:\'s)?)\\s+)*';
// "I'm your waiter" is a player waiting at tables, not somebody being given the job.
const SELF = new RegExp(`\\b(?:i|i'm|i'll|i'd|let me)\\s+(?:(?:am|will|be|can|now|going|to|want|like|would|play|as|your)\\s+)*${SOME}${WAITERS}`, 'i');
const HIRE = new RegExp(`\\b(?:be|become|work(?:ing)?(?: here)? as|act as|hire you(?: as)?|hired as|job (?:of|as)|you are|you're|make you|need|looking for|want(?: you)?(?: as)?)\\s+${SOME}${WAITERS}`, 'i');
const NOT = /\b(stop|quit|no longer|not|don't|do not|finished?|retire|any ?more|never)\b/i;
const FIRED = /\byou('re| are) (fired|sacked)\b|\bstop (working|waiting)\b|\b(day|rest of the day) off\b/i;
const plain = text => String(text).replace(/’/g, "'").replace(/\bwhy (don't|not) (you )?/gi, 'you ').replace(/\b(don't|do) you (want|fancy|like)/gi, 'you $2');

export const hired = new RegExp(WAITERS + '|\\bwhat (would|will) you (like|have)\\b', 'i'); // talking shop
export const wantsWaiter = message => plain(message).split(/[.,!?;]/).some(part => HIRE.test(part) && !SELF.test(part.trim()) && !NOT.test(part) && !/\b(who|when|where|what)\b/i.test(part));
export const endsJob = message => { const text = plain(message); return FIRED.test(text) || text.split(/[.!?;]/).some(part => NOT.test(part) && new RegExp(WAITERS, 'i').test(part)); };
export const asksJob = message => new RegExp(`\\bare you (?:${SOME})${WAITERS}|\\bwhat('s| is) your job\\b|\\bwhat are you (up to|doing)\\b|\\bwhat do you do\\b|\\b(do you )?(like|enjoy) (being|your) `, 'i').test(plain(message));

const LINES = {
  hired: ['Me, a waiter{at}? I’d love to, {player}! I’ll start right away!', 'Ooh, yes please! I’ll fetch my apron, {player}!', 'A waiter{at}! I’ll look after everybody, I promise!'],
  hiredNight: ['I’d love to be a waiter{at}, {player}! I’ll start first thing in the morning!'],
  already: ['I’m already a waiter here, {player}! And I love it!'],
  full: ['Ooh, there are four waiters here already! That’s plenty for one restaurant!'],
  noTables: ['I’d love to! But where are the tables? Ask me again near the restaurant!'],
  mounted: ['I’d love to, but my pony would eat all the cakes!'],
  ended: ['Right you are, {player}! I’ll hang up my apron. That was grand fun!', 'All done, then! Thank you for having me, {player}!'],
  job: ['I’m a waiter{at}! I ask folk what they’d like, and I bring it to them.', 'I’m waiting at tables{at}! Busy, busy, busy!'],
  together: ['I’m a waiter too! Let’s look after everybody together!'],
  welcome: ['Welcome{to}, {player}!', 'Hello, {player}! Come in, come in!'],
  ask: ['Hello, {guest}! What would you like today?', 'Welcome{at}! What can I get you?', 'Good day, {guest}! Are you ready to order?', 'Now then, {guest}! Pie, bread, cake or apples?'],
  coming: ['Coming right up!', 'One {food}, on its way!', 'Right away!', 'Lovely choice! Back in a tick!'],
  finished: ['All gone! That {food} was champion!', 'Not a crumb left!', 'Ooh, I’m full as an egg!'],
};
export function say(kind, facts, random) { const rows = LINES[kind]; return rows[Math.floor(random() * rows.length)].replace(/\{(\w+)\}/g, (_, key) => facts[key] ?? ''); }
