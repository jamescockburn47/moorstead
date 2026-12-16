// Keep the landscape clear until a player opens a world or a menu.
// The sheets borrow the real controls, including their listeners and save state.
const paths = {
  views: 'M3 4h22v20H3z M3 20l7-9 6 8 4-5 5 6 M19 8a2 2 0 1 0 .01 0',
  menu: 'M5 7h18M5 14h18M5 21h18',
  close: 'M7 7l14 14M21 7L7 21',
  block: 'M2 8l12-6 12 6v12l-12 6-12-6z M2 8l12 6 12-6M14 14v12M8 5l12 6v6l-3 1.5v-6L5 6.5',
  ship: 'M2 15q2 9 12 9t12-9l-4 3H6zM14 18V2l6 2-6 1M14 6Q10 11 5 14h7M17 7l6 7h-6',
  train: 'M3 20h22l-3-4v-5H12V6H3z M2 6h11M6 9h3v5H6z M17 11l-1-5h5l-1 5M6 20a3 3 0 1 0 6 0m3 0a3 3 0 1 0 6 0M2 26h24',
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="' + paths[name] + '"/></svg>';
}

export function mountCompactTitle(ui) {
  const screen = ui.titleScreen;
  const el = ui.el.bind(ui);
  const root = el('div', 'compact-title', screen);
  const head = el('header', 'compact-head', root);
  const choices = el('nav', 'world-choices', root);
  choices.setAttribute('aria-label', 'Choose a world');
  const sheet = el('dialog', 'title-sheet', root);
  sheet.setAttribute('aria-labelledby', 'sheet-title');
  const bar = el('div', 'sheet-bar', sheet);
  const heading = el('h2', '', bar);
  heading.id = 'sheet-title';
  const body = el('div', 'sheet-body', sheet);
  const links = screen.querySelector('.title-links');
  const account = ui.whoBox.parentElement;
  const foot = screen.querySelector('.title-foot');
  const layout = matchMedia('(pointer: coarse), (max-width: 1180px), (max-height: 680px)');
  let current, era;
  const borrowed = [];

  function button(parent, label, action, symbol) {
    const btn = el('button', '', parent, (symbol ? icon(symbol) : '') + (parent === head || parent === bar ? '' : label));
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.addEventListener('click', action);
    return btn;
  }
  button(head, 'Scenery', () => open('Scenery'), 'views');
  el('h1', '', head, 'Moorstead<small>North York Moors</small>');
  button(head, 'Menu', () => open('Menu'), 'menu');
  const free = el('a', '', choices, icon('block') + 'Family Free Play');
  free.href = screen.querySelector('.freeplay-entry').href;
  button(choices, 'Viking Age', () => open('Viking Age'), 'ship');
  button(choices, '1900 Moors', () => open('1900 Moors'), 'train');
  const dismiss = button(bar, 'Close', close, 'close');

  function borrow(node) {
    const marker = document.createComment('title control');
    node.replaceWith(marker);
    body.append(node);
    borrowed.push(() => marker.replaceWith(node));
  }
  function reset() {
    for (const restore of borrowed.splice(0)) restore();
    body.replaceChildren();
    if (current === 'Admin') ui.adminLoginBox.classList.add('hidden');
  }
  function close() {
    if (!current) return;
    sheet.close();
    reset();
    current = era = null;
  }
  function open(page) {
    reset();
    current = heading.textContent = page;
    if (page === 'Menu') {
      if (!ui.loginBox.classList.contains('hidden')) button(body, 'Sign in with an invite', () => open('Sign in'));
      borrow(account);
      borrow(links);
      borrow(foot);
    } else if (page === 'Admin') {
      borrow(ui.adminLoginBox);
    } else if (page === 'Scenery') {
      borrow(ui.titlePlateBar);
    } else if (page === 'Sign in') {
      borrow(ui.loginBox);
    } else {
      era = page;
      const viking = page === 'Viking Age';
      el('p', '', body, viking
        ? 'Sail the coast, explore oak forests and build a longhouse in 900 AD.'
        : 'Ride the steam train, explore the dales and build a stone cottage in 1900.');
      if (ui.loginBox.classList.contains('hidden')) {
        borrow(viking ? ui.vikingPlayBox : ui.vicPlayBox);
      } else {
        borrow(ui.loginGuest);
        button(body, 'Sign in with an invite', () => open('Sign in'));
      }
      borrow(viking ? ui.btnPreviewViking : ui.btnPreview1900);
    }
    if (!sheet.open) sheet.showModal();
    dismiss.focus({ preventScroll: true });
    body.scrollTop = 0;
  }

  // The normal Admin handler reveals and focuses the form after it moves.
  ui.btnAdminLink.addEventListener('click', () => { if (sheet.open) open('Admin'); });
  for (const btn of [ui.whatsNewBtn, ui.btnPreviewViking, ui.btnPreview1900]) btn.addEventListener('click', close);
  ui.titlePlateBar.addEventListener('click', e => { if (e.target.closest('button')) close(); });
  sheet.addEventListener('cancel', e => { e.preventDefault(); close(); });
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  // The kiosk's first tap may finish entering fullscreen AFTER showModal.
  // In that order the fullscreen root covers an otherwise interactive dialog.
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement && sheet.open) {
      const focus = document.activeElement;
      sheet.close();
      sheet.showModal();
      focus?.focus({ preventScroll: true });
    }
  });
  function sync() {
    close();
    screen.classList.toggle('compact', layout.matches);
  }
  layout.addEventListener('change', sync);
  sync();
  return {
    close,
    accountChanged(loggedIn) {
      if (!sheet.open) return;
      if (!loggedIn) open('Sign in');
      else if (era) open(era);
      else if (current === 'Sign in') close();
    },
  };
}
