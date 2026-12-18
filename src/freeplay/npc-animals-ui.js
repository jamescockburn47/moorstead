// Free Play Animals & Pen Spawners UI tab:
// Choose an animal, add a small animal personality, and either place the animal directly
// or place a Pen Spawner inside a fenced pen so animals spawn right inside that pen.
import { NPC_CATALOGUE } from './npc-catalogue.js';
import { element } from './ui.js';

const ANIMAL_TRAIT_IDEAS = ['Playful & bouncy', 'Sleepy & cosy', 'Greedy for grass', 'Curious & friendly', 'Cheeky troublemaker', 'Shy & gentle'];

export function renderAnimalsTab(parent, game) {
  let chosenAnimal = 'sheep';
  element('p', '', 'Place individual village animals with their own little personality — or put a Pen Spawner inside a pen so animals spawn right inside it!', parent);

  const grid = element('div', 'fp-npc-grid', null, parent);
  const cards = [];
  for (const row of NPC_CATALOGUE.filter(r => r.category === 'animal')) {
    const card = element('button', 'fp-npc-card', null, grid);
    card.type = 'button';
    card.dataset.animalId = row.id;
    element('strong', '', row.name, card);
    element('span', '', row.description, card);
    card.addEventListener('click', () => {
      chosenAnimal = row.id;
      cards.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.animalId === chosenAnimal)));
    });
    cards.push(card);
  }
  cards.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.animalId === chosenAnimal)));

  const nameRow = element('label', 'fp-npc-name-row', 'Optional pet / pen name ', parent);
  const nameInput = element('input', '', null, nameRow);
  nameInput.type = 'text';
  nameInput.maxLength = 32;
  nameInput.placeholder = 'e.g. Woolly, Daisy, Sheep Pen';

  const persLabel = element('label', 'fp-creator-field', 'Small animal personality', parent);
  const persInput = element('input', '', null, persLabel);
  persInput.type = 'text';
  persInput.maxLength = 100;
  persInput.placeholder = 'e.g. playful and bouncy, sleepy, cheeky, loves chasing friends…';

  const chips = element('div', 'fp-chip-row', null, parent);
  for (const idea of ANIMAL_TRAIT_IDEAS) {
    const chip = element('button', 'fp-chip', idea, chips);
    chip.type = 'button';
    chip.addEventListener('click', () => { persInput.value = idea; });
  }

  const buildProfile = (isSpawner) => ({
    ageGroup: 'adult',
    age: 3,
    gender: 'boy',
    animalPersonality: persInput.value.trim().slice(0, 100),
    spawner: isSpawner,
    clothesSeed: Math.floor(Math.random() * 999999999),
  });

  const actions = element('div', 'fp-creator-actions', null, parent);
  const placeOne = element('button', 'fp-primary', 'Place Single Animal', actions);
  placeOne.type = 'button';
  placeOne.addEventListener('click', () => {
    game.ui.select({
      type: 'npc',
      role: chosenAnimal,
      name: nameInput.value.trim().slice(0, 32),
      profile: buildProfile(false),
    });
  });

  const placeSpawner = element('button', 'fp-spawner-btn', '🏠 Place Pen Spawner', actions);
  placeSpawner.type = 'button';
  placeSpawner.addEventListener('click', () => {
    game.ui.select({
      type: 'npc',
      role: `spawner-${chosenAnimal}`,
      name: nameInput.value.trim().slice(0, 32),
      profile: buildProfile(true),
    });
  });

  element('p', 'fp-creator-hint', 'Tip: Aim inside a fenced pen and press Place to drop a Pen Spawner — up to 3 animals will automatically spawn right in that pen!', parent);
}
