import assert from 'node:assert/strict';
import { Scene } from 'three';
import { buildTrain } from '../src/train.js';
import { collideTrain } from '../src/trainCollision.js';
import { B } from '../src/defs.js';

const scene = new Scene(), train = buildTrain();
const world = { getBlock: () => B.AIR };
const body = (x,y,z) => ({ pos:{x,y,z}, vel:{x:0,y:0,z:0}, hw:.3, h:1.8 });
const near = (a,b) => assert.ok(Math.abs(a-b) < .005, a + ' differs from ' + b);
for (const part of train.parts) {
  const group = part.group;
  scene.add(group);
  for (const yaw of [0,Math.PI/2,.73,-2.42]) {
    group.rotation.y = yaw;
    const x = Math.cos(yaw), z = -Math.sin(yaw);
    for (const sign of [-1,1]) {
      const p = body(x*sign,0,z*sign);
      p.vel = {x: -x*sign-z, y:0, z:-z*sign+x};
      assert.ok(collideTrain(world,p,{x:x*sign*2,y:0,z:z*sign*2},train));
      near(Math.hypot(p.pos.x,p.pos.z),part.halfWidth+p.hw);
      near(p.vel.x,-z); near(p.vel.z,x);
      const l = part.length/2;
      const end = body(-z*sign*l,0,x*sign*l);
      assert.ok(collideTrain(world,end,{...end.pos},train));
      near(Math.hypot(end.pos.x,end.pos.z),l+.3);
    }
  }
  group.rotation.set(-.08,0,0);
  const falling = body(0,part.height-.1,1);
  falling.vel.y = -3;
  assert.ok(collideTrain(world,falling,{...falling.pos,y:part.height+.3},train));
  near(falling.pos.y,part.height+Math.tan(.08));
  assert.equal(falling.onGround,true);
  for (const y of [-3,6]) {
    const p = body(0,y,0);
    assert.equal(collideTrain(world,p,p.pos,train),false);
  }
  group.visible = false;
  const p = body(0,0,0);
  assert.equal(collideTrain(world,p,p.pos,train),false);
  group.removeFromParent();
  group.visible = true;
  assert.equal(collideTrain(world,p,p.pos,train),false);
}
// A walker standing on the rails is pushed out of a moving coach without damage.
const coach = train.carriage.group;
scene.add(coach);
coach.rotation.set(0,0,0);
const p = body(.1,0,0);
for (let i=-60;i<=60;i++) {
  coach.position.z = i*.1;
  collideTrain(world,p,{...p.pos},train);
  assert.ok(Math.abs(p.pos.x)>=1.59 || Math.abs(p.pos.z-coach.position.z)>=4.1);
}
console.log('PASS train bodies, rotated sides, sliding, end stops, slopes, bridges and hidden stock');
