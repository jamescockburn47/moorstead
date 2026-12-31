// The same Moorstead builders, with support checks against the edited terrain.
import * as THREE from 'three';
import { Rails } from '../rails.js';
import { RoadLayer } from '../roads.js';
import { V3WorldLayer } from '../v3World.js';
import { FloraLayer } from '../floraLayer.js';
import { getMaterials } from '../mesher.js';
import { trackSupported, roadGround, footprintSupported } from './scenery-support.js';
import { FreeplayTrains } from './scenery-trains.js';
import { LongshipFleet } from '../longship.js';
import { RippleLayer } from '../ripples.js';
import { MurmurationLayer } from '../birds.js';
import { tickFires } from '../fire.js';
import { isWithinMeshedView } from '../environmentFrame.js';
import { B } from '../defs.js';

const SETTLE = .15, LONGEST = .6; // seconds to wait for more changes, so one blast is one rebuild

export class FreeplayScenery {
  constructor(game) {
    this.game = game;
    const { scene, world } = game;
    this.supportCache = new Map();
    this.placeChecks = new WeakMap();
    this.rails = new Rails(scene, world.gen.geo, {
      supported: (x, z, y, kind, viewer) => isWithinMeshedView(world, x, z, viewer) && this.trackSupported(x, z, y, kind),
    });
    this.roads = new RoadLayer(scene, world, world.gen.geo, {
      groundAt: (x, z, viewer) => (isWithinMeshedView(world, x, z, viewer) ? roadGround(world, x, z) : null),
    });
    this.places = new V3WorldLayer(game);
    this.trains = new FreeplayTrains(game);
    this.trains.trackDigs = 0;
    this.longships = new LongshipFleet(scene, world.gen.geo);
    this.ripples = new RippleLayer(scene);
    this.birds = new MurmurationLayer({ scene, world, sky: game.sky, isFine: !game.settings?.plain });
    this._ripT = 0;
    this.flora = getMaterials() ? new FloraLayer(scene, world) : null;
    this.soon = null; // what to dress again once a burst of block changes has settled
    this.quiet = 0;
    this.box = new THREE.Box3();
    this.disposed = false;
  }

  trackSupported(x, z, y, kind = 'rails') {
    const key = `${Math.round(x)},${Math.round(z)},${Math.floor(y)},${kind}`;
    if (!this.supportCache.has(key)) this.supportCache.set(key, trackSupported(this.game.world, x, z, y, kind));
    return this.supportCache.get(key);
  }

  // The whole world was replaced: start again from nothing.
  invalidate() {
    this.soon = null; this.game.world.news.take();
    this.supportCache.clear();
    this.rails.clear(); this.rails.lastPos = null; this.rails.timer = 0;
    this.roads.clear(); this.roads.timer = 0;
    if (this.flora) {
      this.flora.clear(); this.flora._pending = null;
      this.flora.center = null; this.flora.timer = 0;
    }
    this.places.elapsed = 1;
    this.trains.trackDigs++;
    for (const route of this.trains.routes) this.trains.hide(route);
    this.quiet = 0.1;
  }

  // Could digging here have taken the ground from under a line? (The widest bank is 14 blocks.)
  underTrack(area) {
    return this.game.world.gen.geo.railPaths().some(({ path }) => path.pts.some((p, i) => i % 4 === 0
      && p.x > area.x0 - 24 && p.x < area.x1 + 24 && p.z > area.z0 - 24 && p.z < area.z1 + 24));
  }

  // Somebody changed blocks. Everything stays on screen: each layer swaps its new set in when
  // that is ready, and only if the change could matter to it. A villager opening a door, or
  // building away from the track, costs nothing.
  hearNews(dt) {
    const { world, player } = this.game, news = world.news.take();
    if (news) {
      const near = (area, pad) => area && player.pos.x > area.x0 - pad && player.pos.x < area.x1 + pad
        && player.pos.z > area.z0 - pad && player.pos.z < area.z1 + pad;
      this.soon ||= { settle: 0, wait: 0 };
      this.soon.settle = SETTLE;
      if (near(news.turf, 60)) this.soon.flora = true;
      if (near(news.lane, 300)) this.soon.roads = true;
      if (news.dug && this.underTrack(news.dug)) {
        this.trains.trackDigs++; this.supportCache.clear();
        if (near(news.dug, 300)) this.soon.rails = true;
      }
    }
    if (!this.soon) return;
    this.soon.settle -= dt; this.soon.wait += dt;
    if (this.soon.settle > 0 && this.soon.wait < LONGEST) return;
    if (this.soon.rails) { this.rails.lastPos = null; this.rails.timer = 0; }
    if (this.soon.roads) { this.roads.lastPos = null; this.roads.timer = 0; }
    if (this.soon.flora) this.flora?.refresh();
    this.soon = null;
  }

  update(dt = 0) {
    if (this.disposed) return;
    const { world, player, sky, season } = this.game;
    this.hearNews(dt);
    const centerReady = !!world.chunkAt(Math.floor(player.pos.x / 16), Math.floor(player.pos.z / 16))?.meshes;
    if (!centerReady) return;
    this.places.update(dt);
    for (const root of this.places.places.values()) {
      if (this.placeChecks.get(root) === world.news.digs) continue;
      root.updateWorldMatrix(true, true);
      this.box.setFromObject(root);
      root.visible = footprintSupported(world, this.box);
      this.placeChecks.set(root, world.news.digs);
    }
    if (this.quiet > 0) { this.quiet -= dt; return; }
    this.trains.update(dt);
    tickFires(dt);
    this.longships.update(dt, Date.now() / 1000, player.pos);
    this.birds.update(dt, season || sky?.season);
    this._ripT = Math.max(0, (this._ripT || 0) - dt);
    if (this._ripT <= 0 && world.getBlock(Math.floor(player.pos.x), Math.floor(player.pos.y + 0.2), Math.floor(player.pos.z)) === B.WATER) {
      let sy = Math.floor(player.pos.y + 0.2);
      while (sy < 63 && world.getBlock(Math.floor(player.pos.x), sy + 1, Math.floor(player.pos.z)) === B.WATER) sy++;
      this.ripples.spawn(player.pos.x, sy + 0.90, player.pos.z, 1.8);
      this._ripT = 0.28;
    }
    this.rails.update(dt, player.pos, world.meshedCount);
    this.roads.update(dt, player.pos, 0);
    this.flora?.update(dt, player.pos, season || sky?.season);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.rails.dispose(); this.roads.dispose(); this.places.dispose(); this.flora?.clear(); this.trains.dispose(); this.longships.dispose(); this.ripples.dispose(); this.birds.dispose();
    this.supportCache.clear();
  }
}
