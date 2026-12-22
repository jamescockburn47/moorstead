// Optional, local activities. One stamp per leg and one per mail stop.
// The controller owns the dialog and the train keeps its normal timetable.
const bells = ['Low', 'Middle', 'High'];
const notes = [523.25, 659.26, 783.99];
const addresses = [
  ['The Stationmaster', 'Pickering'],
  ['The Gamekeeper', 'Levisham'],
  ['The Schoolmistress', 'Goathland'],
  ['The Engine Shed', 'Grosmont'],
  ['The Harbour Master', 'Whitby'],
];

function shuffled(items) {
  const order = [...items];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function playExpressGame(controller, aboard) {
  const c = controller;
  if (c.cardEl) return;
  const key = (aboard ? 'bell' : 'post') + c.routeCursor;
  const dialog = document.createElement('dialog');
  dialog.className = 'express-dialog express-round';
  dialog.innerHTML = `<small>North Eastern Railway · ${aboard ? 'Carriage concert' : 'Christmas post'}</small>
    <h2>${aboard ? 'Echo the bells' : 'Sort the letters'}</h2>
    <div class="round-task"></div>
    <div class="round-options"></div>
    <p class="round-message" role="status"></p>
    <button class="round-repeat"></button><button class="express-close">Back to the journey</button>`;
  const task = dialog.querySelector('.round-task');
  const options = dialog.querySelector('.round-options');
  const message = dialog.querySelector('.round-message');
  const repeat = dialog.querySelector('.round-repeat');
  const close = dialog.querySelector('.express-close');
  const timers = new Set();
  const later = (fn, delay) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, delay);
    timers.add(id);
  };
  const cancel = () => { timers.forEach(clearTimeout); timers.clear(); };
  c.endRound = cancel;
  close.onclick = () => c._closeCard();
  dialog.oncancel = e => { e.preventDefault(); c._closeCard(); };
  document.exitPointerLock?.();
  c.game.clearKeys();
  c.cardEl = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();

  function win() {
    cancel();
    c.stamps.add(key);
    task.textContent = aboard ? 'A fine peal! The whole carriage applauds.' : 'All three letters are on their way.';
    options.innerHTML = '<strong>★ Christmas post ★</strong>';
    message.textContent = 'Souvenir stamps · ' + c.stamps.size + ' / 7';
    repeat.textContent = 'Play again';
    repeat.onclick = start;
    close.focus();
  }

  function start() {
    cancel();
    options.replaceChildren();
    let index = 0;
    const towns = shuffled(addresses).slice(0,3);
    const sequence = shuffled([0,1,2]);
    if (aboard && c.routeCursor > 2) sequence.push((sequence[2]+1)%3);
    function ring(i) {
      if (!c.carolsMuted) c.game.audio.chime(notes[i],.19);
      const btn = options.children[i];
      btn.classList.add('ringing');
      later(() => btn.classList.remove('ringing'), 370);
    }
    function letter() {
      const [who, town] = towns[sequence[index]];
      task.innerHTML = `<div class="post-letter"><i>${who}</i><br><b>${town}</b></div>`;
      message.textContent = 'Choose the matching postbag · ' + (index + 1) + ' / 3';
    }
    function listen() {
      cancel();
      index = 0;
      task.textContent = 'Watch the bells, then tap them in the same order.';
      for (const btn of options.children) { btn.disabled = true; btn.classList.remove('ringing'); }
      message.textContent = 'Listen…';
      sequence.forEach((n, i) => later(() => {
        ring(n);
        message.textContent = 'Bell ' + (n+1) + ' · ' + bells[n];
      }, 400 + i*720));
      later(() => {
        for (const btn of options.children) btn.disabled = false;
        message.textContent = 'Your turn · 0 / ' + sequence.length;
      }, 400 + sequence.length*720);
    }
    for (let i=0; i<3; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = aboard ? `<span aria-hidden="true">♬</span>${i+1} · ${bells[i]}` : towns[i][1];
      btn.onclick = () => {
        if (aboard) ring(i);
        if (i !== sequence[index]) {
          message.textContent = aboard ? 'Try that note again or repeat the tune.' : 'Try the town on the envelope.';
          return;
        }
        index++;
        if (index === sequence.length) return win();
        if (aboard) message.textContent = 'Your turn · ' + index + ' / ' + sequence.length;
        else letter();
      };
      options.appendChild(btn);
    }
    repeat.textContent = aboard ? 'Repeat tune' : 'New letters';
    repeat.onclick = aboard ? listen : start;
    if (aboard) listen();
    else letter();
  }
  start();
}
