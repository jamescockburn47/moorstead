// Exercise a built game in a disposable browser profile. Run against local Vite preview only.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await preview({ preview: { host: '127.0.0.1', port: 4193 } });
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('console', msg => {
    if (msg.type()==='error' && /Shader Error|VALIDATE_STATUS/.test(msg.text())) errors.push(msg.text());
  });
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  page.on('websocket', ws => errors.push(ws.url()));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base || /^\/(dash|brain|api)\//.test(url.pathname)) {
      errors.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    window.AudioContext = window.webkitAudioContext = undefined;
  });
  for (const stem of ['whitby','whitby-gold']) {
    await page.goto(base+'/'+stem+'.html');
    await page.locator('.express-start button').waitFor();
    assert.ok(await page.evaluate(()=>game.christmasMode && !game.world));
    const link = 'https://www.moorstead.app/'+stem;
    for (const [prop,ext] of [['url','.html'],['image','.png']])
      assert.equal(await page.locator('meta[property="og:'+prop+'"]').getAttribute('content'),link+ext);
  }
  await page.goto(base + '/?christmas');
  const save = write => page.evaluate(seed => new Promise((resolve, reject) => {
    const req = indexedDB.open('moorcraft', 1);
    req.onupgradeneeded = () => { for (const key of ['meta','chunks']) req.result.createObjectStore(key); };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['meta','chunks'], seed ? 'readwrite' : 'readonly');
      const meta = tx.objectStore('meta'), chunks = tx.objectStore('chunks');
      if (seed) { meta.put({ savedAt: 1275 }, 'game'); chunks.put('untouched', '0,0'); }
      const a = meta.get('game'), b = chunks.getAll();
      tx.oncomplete = () => { db.close(); resolve([a.result, b.result]); };
      tx.onabort = () => reject(tx.error);
    };
  }), write);
  const old = await save(true);
  assert.equal(await page.evaluate(() => !!game.world), false);
  await page.locator('.express-start button').tap();
  const ready = () => page.waitForFunction(() => game.state === 'playing', null, { timeout: 60000 });
  await ready();
  const capture = async name => {
    if (process.env.EXPRESS_SHOTS) await page.screenshot({path:process.env.EXPRESS_SHOTS+'/'+name+'.jpg'});
  };
  const lighting = () => page.evaluate(() => {
    let n=0;
    game.christmasExpress.root.traverseVisible(o => { if (o.isPointLight) n++; });
    return n;
  });
  assert.equal(await lighting(),2);
  await capture('pickering40');
  await page.locator('.express-settings').tap();
  await capture('settings40');
  await page.getByRole('button',{name:'Mute all sounds',exact:true}).tap();
  assert.ok(await page.evaluate(()=>game.audio.muted));
  await page.getByRole('button',{name:'Unmute all sounds'}).tap();
  await page.locator('.express-close').tap();
  await page.evaluate(async () => {
    game.pingTimer = game.autosaveTimer = 0;
    await game.saveNow();
    const c = game.christmasExpress;
    // Force the former pre-boarding race at Pickering, even when the
    // random attempt made by the real station tick didn't pick anybody.
    const random = Math.random;
    try {
      Math.random = () => .95;
      game.boardTrainFolk(c.stationIdx);
      game.boardTrainFolk(c.stationIdx);
    } finally {
      Math.random = random;
    }
    if (c.fathers.length !== 1 || c.fathers[0].where !== 'Whitby' || c.fathers[0].mesh.visible)
      throw Error('Father Christmas should only appear at Whitby');
    // Bulls must never turn aggressive, and Boggarts must never crash on close-approach dissolve!
    const bull = game.entities.spawnMob('bull', game.player.pos.x + 1.5, game.player.pos.z);
    if (bull) {
      game.entities.update(0.1, game.player, game.sky, game.audio);
      if (bull.state === 'chase') throw Error('Bull chased player during Christmas Express');
    }
    const bog = game.entities.spawnMob('boggart', game.player.pos.x + 3.0, game.player.pos.z);
    if (bog) {
      game.entities.update(0.1, game.player, game.sky, game.audio);
      if (Math.hypot(bog.pos.x - game.player.pos.x, bog.pos.z - game.player.pos.z) < 12)
        throw Error('Boggart did not dissolve cleanly to the distance');
    }
  });
  for (const [width,height] of [[320,640],[390,844],[844,390]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => {
      game.ui.toastBox.replaceChildren();
      game.ui.toast('🐺 <b>Beware the Barghest!</b> Its red eyes circle out on the snowy moor — keep to the lantern-lit paths!',7500,'folklore');
      const toast = game.ui.toastBox.lastElementChild;
      const rect = toast.getBoundingClientRect();
      if (rect.left < 0 || rect.right > innerWidth || rect.width < 100 || rect.bottom > innerHeight ||
          toast.scrollWidth > toast.clientWidth) throw Error('Clipped folklore warning');
      toast.remove();
    });
  }
  await page.keyboard.press('e');
  assert.match(await page.locator('dialog').innerText(), /gold postcard/);
  await page.locator('.express-action').tap();
  await page.waitForFunction(() => game.christmasExpress.trainMode === 'run');
  const assertSeat = async () => {
    await page.waitForFunction(() => game.train.carriage.group.parent && game.rideView==='seat' && game.rideYawSet);
    await page.evaluate(() => {
      const car = game.train.carriage.group;
      const opponent=car.getObjectByName('Mrs Whitmore');
      if (!opponent || opponent.position.x!==.6 || opponent.position.z!==.86) throw Error('Missing Merrills opponent');
      const eye = car.worldToLocal(game.camera.position.clone());
      for (const {mob} of game.trainFolk) {
        const passenger = car.worldToLocal(car.position.clone().copy(mob.pos));
        if (Math.hypot(passenger.x-eye.x, passenger.z-eye.z) < .55) throw Error('Occupied seat on boarding');
      }
      // The static Christmas cast is attached to the carriage in local space.
      for (const actor of car.children) {
        if (!actor.isGroup || !actor.visible || actor.position.y < 1 || actor.position.y > 1.4) continue;
        if (Math.hypot(actor.position.x-eye.x,actor.position.z-eye.z) < .55) throw Error('Camera inside carriage actor');
      }
    });
  };
  await assertSeat();
  const trim = await page.evaluate(()=>game.train.carriage.group.children.filter(o=>o.name==='Christmas trim').length);
  assert.ok(trim>0 && trim<=14);
  await capture('choice42');
  const stories = page.locator('#express-stories');
  const chooser = page.locator('dialog.activity-chooser');
  await chooser.waitFor();
  assert.ok(await stories.isHidden());
  const tour = () => page.evaluate(() => {
    const c = game.christmasExpress;
    c.viewTime = 10;
    c.update(.01);
    return game.rideView;
  });
  // Consciously choose the Guided Victorian Scenery & Stories tour from the carriage chooser!
  await chooser.locator('[data-act="tour"]').tap();
  await stories.waitFor({ state: 'visible' });
  assert.match(await stories.innerText(), /Prince Albert & the Christmas Tree/);
  await capture('dickens43');
  await page.getByRole('button', { name: 'Next story' }).tap();
  assert.match(await stories.innerText(), /Mistletoe & the Victorian Kissing Bough/);
  await page.getByRole('button', { name: 'Previous story' }).tap();
  assert.equal(await tour(), 'overhead');
  assert.equal(await tour(), 'driver');
  assert.equal(await tour(), 'seat');
  // Also verify switching to Victorian English Draughts via the single Journey Activity button!
  await page.locator('.express-activity').tap();
  await chooser.locator('[data-act="draughts"]').tap();
  await page.locator('dialog.draughts').waitFor();
  await capture('draughts46');
  await page.evaluate(() => {
    const dlg = document.querySelector('dialog.draughts');
    const brd = dlg.querySelector('.d-board');
    const dr = dlg.getBoundingClientRect(), br = brd.getBoundingClientRect();
    if (br.right > dr.right + 1 || br.right > innerWidth + 1 || br.left < 0) throw Error('Draughts board cut off at side');
  });
  await page.locator('dialog.draughts .d-sq.movable').first().tap();
  await page.locator('dialog.draughts .d-sq.target').first().tap();
  await page.locator('dialog.draughts .express-close').tap();
  const play = async () => {
    await page.locator('.express-activity').tap();
    await chooser.locator('[data-act="merrills"]').tap();
  };
  const point = i => page.locator('[data-point="' + i + '"]').tap();
  const match = () => page.evaluate(() => game.christmasExpress.match);
  await play();
  assert.ok(await stories.isHidden());
  assert.equal(await tour(), 'seat');
  const level = page.locator('.m-level [aria-pressed="true"]');
  assert.equal(await level.textContent(),'Medium');
  await page.getByRole('button',{name:'Easy',exact:true}).tap();
  assert.equal(await level.textContent(),'Easy');
  await page.getByRole('button',{name:'Hard',exact:true}).tap();
  assert.equal(await level.textContent(),'Hard');
  await capture('difficulty42');
  await page.locator('.m-guide').tap();
  await capture('rules41');
  assert.match(await page.locator('.m-instructions').innerText(),/nine/);
  await page.locator('.m-return').tap();
  const reply = n => page.waitForFunction(count => game.christmasExpress.match.state.placed[1]===count,n);
  await point(0);
  await reply(1);
  let savedMatch = await match();
  assert.equal(savedMatch.state.turn,0);
  await page.keyboard.press('Escape');
  await page.locator('.merrills').waitFor({state:'detached'});
  // Re-enable Guided Tour via the chooser so all 4 legs' stories are verified below
  await page.locator('.express-activity').tap();
  await chooser.locator('[data-act="tour"]').tap();
  assert.ok(await stories.isVisible());

  assert.deepEqual(await match(),savedMatch);
  await page.keyboard.press('b');
  await page.keyboard.press('Escape');
  // Simulate a previous sky view far behind the current coach.
  await page.evaluate(()=>{ game._rideChasePos={x:0,y:0,z:0}; });
  await page.locator('[data-view=overhead]').tap();
  assert.ok(await page.evaluate(()=>!game._rideChasePos ||
    Math.hypot(game._rideChasePos.x-game.trainState.x,game._rideChasePos.z-game.trainState.z)<45));
  assert.equal(await page.evaluate(() => game.rideView), 'overhead');
  assert.equal(await tour(),'overhead');
  await page.locator('.express-auto').tap();
  assert.equal(await tour(),'driver');
  await page.waitForFunction(()=>game.rideView==='driver' && game.rideYawSet);
  await page.locator('[data-view=seat]').tap();
  console.log('Seat selection',await page.evaluate(()=>[game.rideView,game.state,game.christmasExpress.autoViews, game.christmasExpress.legElapsed]));
  await assertSeat();
  await page.waitForFunction(()=>game.sky._precipShared.uRailView.value===2 && game.sky.snowAmount>0);
  assert.ok(await page.evaluate(()=>{
    const sky=game.sky;
    const local=game.camera.position.clone().applyMatrix4(sky._precipShared.uWorldToCoach.value);
    return sky.snow.position.distanceTo(game.camera.position)<.01 && Math.abs(local.x)<1.2 && Math.abs(local.z)<3.6;
  }));
  // Advance the real train controller without waiting for every rendered frame.
  const seen = new Set();
  for (let leg = 1; leg <= 4; leg++) {
    await stories.waitFor({state:'visible'});
    const slides = await page.evaluate(() => {
      const el=document.querySelector('#express-stories');
      const rect=el.getBoundingClientRect();
      if(Math.abs(rect.x+rect.width/2-innerWidth/2)>3 || Math.abs(rect.y+rect.height/2-innerHeight/2)>6) throw Error('Off-centre story');
      if(!game.audio.railPassenger) throw Error('Animal audio not gated on train');
      const items=[];
      for (let i=0;i<5;i++) {
        if (!el.querySelector('img') || !el.querySelector('span').innerText) throw Error('Missing story');
        items.push(el.querySelector('strong').innerText);
        el.querySelector('[aria-label="Next story"]').click();
      }
      return items;
    });
    slides.forEach(title=>seen.add(title));
    assert.equal(seen.size,leg*5);
    await capture('leg42-'+leg);
    const state = await page.evaluate(() => {
      const c = game.christmasExpress, geo = game.world.gen.geo;
      if (game.state !== 'riding') throw Error('Lost the train');
      if (c.legDuration < 42 || c.legCruiseV>11.51) throw Error('Rushed leg');
      for (let i=0; i<3000; i++) {
        const previous = c.trainS, speed=c.trainV;
        c.stepTrain(.05, geo);
        if (c.trainS < previous - 1e-6 || c.trainS - previous > .58 || Math.abs(c.trainV-speed)>.12)
          throw Error('Abrupt movement');
        if (c.trainMode === 'dwell') break;
      }
      c.update(.016);
      return [c.routeCursor,c.trainMode,c.stations[c.stationIdx].name];
    });
    assert.equal(await lighting(),2);
    assert.equal(await page.evaluate(()=>game.christmasExpress.parcels.some(p=>p.mesh.userData.sign.visible)),false);
    assert.ok(await stories.isHidden());
    console.log('Arrived', state);
    assert.deepEqual(state.slice(0,2), [leg, 'dwell']);
    if (leg === 1) {
      await page.locator('.express-skip').tap();
      await page.locator('.express-close').tap();
      await page.locator('.express-activity').tap();
      await chooser.locator('[data-act="tour"]').tap();
    }
    if (leg === 4) assert.equal(await page.evaluate(()=>game.christmasExpress.grotto.root.visible),false);
    await page.keyboard.press('b');
    if (leg === 4) break;
    await page.waitForFunction(() => {
      const c = game.christmasExpress;
      const pr = c.parcels.find(x=>x.stIdx === c.stationIdx);
      return pr._verifiedLoaded;
    }, null, {timeout: 90000});
    assert.match(await page.locator('.express-hop').innerText(),/Leave without parcel/);
    const distance = await page.evaluate(()=>{
      const c=game.christmasExpress, pr=c.hereParcel, p=game.player.pos;
      return Math.hypot(pr.pos.x-p.x,pr.pos.z-p.z);
    });
    console.log('Parcel distance',distance);
    assert.ok(distance>=13 && distance<=25);
    await capture('parcel41-'+leg);
    if (leg === 1) {
      await play();
      assert.equal(await level.textContent(),'Hard');
      assert.deepEqual(await match(),savedMatch);
      await point(savedMatch.state.board.indexOf(null));
      await reply(2);
      savedMatch = await match();
      await page.locator('.express-close').tap();
      await page.locator('.express-activity').tap();
      await chooser.locator('[data-act="tour"]').tap();
    }
    await page.evaluate(() => {
      const c = game.christmasExpress;
      const pr = c.parcels.find(x=>x.stIdx === c.stationIdx);
      game.player.pos = {...pr.pos};
      c.update(.016);
      c.talkToFatherChristmas();
      if (c.completed || c.cardEl) throw Error('Early postcard');
      c._hop();
    });
    if (leg === 1) {
      await page.waitForFunction(() => game.christmasExpress.trainMode === 'run');
      await assertSeat();
      await play();
      assert.equal(await level.textContent(),'Hard');
      assert.deepEqual(await match(),savedMatch);
      assert.deepEqual(savedMatch.state.placed,[2,2]);
      await page.locator('.express-close').tap();
      await page.locator('.express-activity').tap();
      await chooser.locator('[data-act="tour"]').tap();
    }
  }
  await page.waitForFunction(()=>game.christmasExpress.grotto.root.visible);
  assert.equal(await page.locator('dialog').count(),0);
  assert.equal(await lighting(),2);
  await capture('grotto40');
  await page.locator('.express-hop').tap();
  assert.equal(await page.locator('.whitby-postcard p a').getAttribute('href'),'/');
  await page.locator('.express-dialog').waitFor();
  assert.equal(await page.evaluate(() => game.christmasExpress.found.size),3);
  assert.match(await page.locator('dialog').innerText(), /All three parcels/);
  assert.ok(await page.evaluate(() => game.christmasExpress.fathers[0].mesh.visible));
  await page.evaluate(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{ window.shared = data; }}));
  for (const count of [0,2,3]) {
    await page.evaluate(n => {
      const c = game.christmasExpress;
      c._closeCard();
      c.completed = false;
      c.found = new Set(c.parcels.slice(0,n).map(p=>p.id));
      c.talkToFatherChristmas();
    },count);
    assert.equal(await page.locator('.express-gold').count(),count===3?1:0);
    assert.match(await page.locator('dialog').innerText(),/Happy Christmas/);
    const stem = count===3 ? 'whitby-gold' : 'whitby';
    const link = 'https://www.moorstead.app/'+stem+'.html';
    const share = new URL(await page.locator('.postcard-share a').last().getAttribute('href'));
    assert.equal(share.origin+share.pathname,'https://www.linkedin.com/sharing/share-offsite/');
    assert.equal(share.searchParams.get('url'),link);
    await page.locator('.whitby-postcard img').evaluate(img=>img.decode());
    assert.equal(await page.locator('.whitby-postcard img').getAttribute('src'),'/'+stem+'.png');
    await page.getByRole('button',{name:'Share…'}).tap();
    assert.equal(await page.evaluate(()=>window.shared.url),link);
    if (count===2) {
      await page.evaluate(()=>Object.defineProperty(navigator, 'clipboard', {value:undefined, configurable:true}));
      await page.getByRole('button',{name:'Copy link'}).tap();
      assert.equal(await page.locator('.postcard-share input:visible').inputValue(),link);
    } else {
      const pending = page.waitForEvent('download');
      await page.locator('.postcard-share a[download]').tap();
      const download = await pending;
      assert.deepEqual(await readFile(await download.path()),await readFile('dist/'+stem+'.png'));
      assert.equal(download.suggestedFilename(),count===3?'Moorstead-Whitby-Gold.png':'Moorstead-Whitby.png');
    }
  }
  await page.evaluate(() => {
    window.released = new Set();
    const c = game.christmasExpress;
    for (const [key,item] of Object.entries({trim:game.train.carriage.group.getObjectByName('Christmas trim').geometry,
        sign:c.parcels[0].mesh.userData.sign.material.map, sky:game.sky.snow.geometry}))
      item.addEventListener('dispose',()=>window.released.add(key));
  });
  await page.locator('.express-action').tap();
  await ready();
  assert.equal(await page.evaluate(()=>window.released.size),3);
  assert.equal(await page.evaluate(() => game.christmasExpress.found.size), 0);
  assert.equal(await match(), null);
  await page.keyboard.press('m');
  assert.deepEqual((await match()).state.placed,[0,0]);
  await page.reload();
  assert.deepEqual(await save(false), old);
  assert.deepEqual(errors, []);
  console.log('PASS Christmas Express, silent mode, solo Merrills, station progression, postcards, replay, backend isolation and save preservation');
} finally {
  await browser.close();
  server.httpServer.close();
}
