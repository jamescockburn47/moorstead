// Profile-aware local dialogue summaries, direct question answering, and surprise conversation asides.
import { villageTime } from './npc-brain.js';

export const SURPRISE_ASIDES = Object.freeze([
  'Wait — did that sheep just wink at me?!',
  'Between you and me, I once tried to ride a conveyor belt to the bakery!',
  'Ooh, I nearly forgot I hid my lucky pebble under a dandelion!',
  'Hold on — I suddenly really fancy splashing in the river!',
  'Random thought: do you think clouds taste like Yorkshire pudding?',
  'Shh — I was supposed to be working, not nattering!',
]);

export function profileSummary(member, clock = 0) {
  const p = member.profile;
  if (!p) return '';
  const bits = [];
  if (p.ageGroup) bits.push(`${p.ageGroup} (age ${p.age}, ${p.gender || 'boy'})`);
  if (p.parents) bits.push(`parents: ${p.parents}`);
  if (p.family) bits.push(`family: ${p.family}`);
  if (p.friends?.length) bits.push(`friends: ${p.friends.join(', ')}`);
  if (p.dream) bits.push(`hopes to be: ${p.dream}`);
  if (p.hobby) bits.push(`hobby: ${p.hobby}`);
  if (p.personality) bits.push(`personality: ${p.personality}`);
  const vt = villageTime(clock);
  if (p.routines?.[vt.period]) bits.push(`${vt.period} routine: ${p.routines[vt.period]}`);
  if (member.mood === 'grumpy') bits.push('currently grumpy because someone was unkind earlier');
  return bits.join('; ');
}

export function smartLocalReply(member, message, cls, clock) {
  const p = member.profile || {};
  const m = String(message || '').toLowerCase();
  if (p.ageGroup === 'baby') {
    if (cls.tone === 'unkind') return 'Waaah! *pouts and frowns*';
    if (cls.tone === 'funny') return 'Giggle! Goo-goo ha-ha!';
    if (cls.tone === 'apology' || cls.tone === 'kind') return 'Goo-goo! *big toothless baby smile*';
    return member.carriedBy ? `Ba-ba! *waves from ${member.carriedBy}'s arms*` : 'Goo-gaa! *crawls happily*';
  }
  if (cls.tone === 'apology') {
    return member.mood === 'grumpy'
      ? 'Aww, alright then — apology accepted! Let us be friends again!'
      : 'No need to be sorry, friend! All is grand!';
  }
  if (cls.tone === 'unkind') {
    return cls.huff
      ? "Hmph! That's really unkind — I'm walking away until you say sorry!"
      : "Hey, that's not very nice at all! I'm feeling grumpy now.";
  }
  if (member.mood === 'grumpy' && cls.tone !== 'kind' && cls.tone !== 'funny') {
    return "Hmph... I'm still grumpy about what you said earlier. Say something nice or sorry first!";
  }
  if (cls.tone === 'funny') return 'Hahaha! Oh, that really made me laugh!';
  if (cls.tone === 'surprise') return 'Whoa!! Really?! You properly surprised me there!';
  if (cls.tone === 'kind') return 'Aww, thank you! That really made me smile!';

  if (/\b(how old|your age|age)\b/.test(m) && p.age != null) {
    return `I'm ${p.age} years old — a proud ${p.ageGroup || 'villager'}!`;
  }
  if (/\b(parent|mum|mom|dad|mother|father|whose child)\b/.test(m) && p.parents) {
    return `My parents are ${p.parents}!`;
  }
  if (/\b(family|brother|sister|gran|grandma|grandad|relatives)\b/.test(m)) {
    return p.family ? `My family are ${p.family}!` : (p.parents ? `I live with ${p.parents}!` : 'Everyone in this village feels like family!');
  }
  if (/\b(friend|mate|pal|bestie)\b/.test(m)) {
    return p.friends?.length ? `My friends are ${p.friends.join(' and ')}!` : "I'm always happy to make new friends around the village!";
  }
  if (/\b(grow up|dream|hope|future|want to be)\b/.test(m) && p.dream) {
    return p.ageGroup === 'child' ? `When I grow up, I really want to be ${p.dream}!` : `My big dream is ${p.dream}!`;
  }
  if (/\b(hobby|hobbies|fun|free time|like doing)\b/.test(m) && p.hobby) {
    return `My favourite hobby is ${p.hobby}!`;
  }
  if (/\b(routine|morning|midday|afternoon|evening|up to|doing|today)\b/.test(m)) {
    const vt = villageTime(clock);
    if (member.surpriseKind) return `Haha, I'm supposed to be doing my routine, but I'm ${member.currentActivity}`;
    const r = p.routines?.[vt.period];
    return r ? `This ${vt.period}, my routine is: ${r}.` : `Just enjoying a lovely ${vt.period} around the village!`;
  }
  if (/\b(live|house|home|where)\b/.test(m)) {
    return `I live over at (${Math.round(member.home.x)}, ${Math.round(member.home.z)}) in our village!`;
  }
  if (/\b(personality|like|describe yourself)\b/.test(m) && p.personality) {
    return `Folk say I'm ${p.personality}!`;
  }
  return '';
}
