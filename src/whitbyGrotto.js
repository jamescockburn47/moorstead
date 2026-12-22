import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bake the cabin, helpers, lights and present separately so only moving parts
// need draw calls. All positions are local to the platform-facing doorway.
function bake(draw, glow=false) {
  const parts=[];
  const add=(geo,color,x,y,z,angle=0)=>{
    geo.rotateZ(angle).translate(x,y,z);
    const c=new THREE.Color(color), rgb=new Float32Array(geo.attributes.position.count*3);
    for(let i=0;i<rgb.length;i+=3) c.toArray(rgb,i);
    geo.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    parts.push(geo);
  };
  draw((x,y,z,w,h,d,c,a)=>add(new THREE.BoxGeometry(w,h,d),c,x,y,z,a),
    (x,y,z,r,c)=>add(new THREE.SphereGeometry(r,10,7),c,x,y,z),
    (x,y,z,r,h,c,a)=>add(new THREE.ConeGeometry(r,h,10),c,x,y,z,a));
  const mesh=new THREE.Mesh(mergeGeometries(parts),glow ?
    new THREE.MeshBasicMaterial({vertexColors:true}) :
    new THREE.MeshLambertMaterial({vertexColors:true,emissive:0x160907}));
  parts.forEach(g=>g.dispose());
  return mesh;
}

const pine=0x126144, berry=0xbe1431, wool=0xfff2cd, gold=0xffc74f, boot=0x34171b;
function elf(coat,hat,skin) {
  return bake((box,ball,cone)=>{
    for(const s of [-1,1]){
      box(s*.1,.08,.04,.15,.15,.26,boot);
      box(s*.1,.23,0,.1,.2,.1,hat);
      box(s*.1,.23,0,.11,.055,.11,wool);
      box(s*.227,.535,0,.12,.34,.14,coat,s*.44);
      ball(s*.3,.4,.04,.083,hat);
      cone(s*.23,1.01,0,.083,.22,skin,-s*.95);
      ball(s*.19,.93,-.04,.12,boot);
    }
    cone(0,.61,0,.27,.66,coat);
    box(0,.47,0,.41,.07,.37,boot);
    box(0,.47,.2,.09,.08,.035,gold);
    ball(0,.72,0,.171,wool);
    ball(0,.97,0,.24,skin);
    for(const s of [-1,1]){
      ball(s*.085,1,.22,.029,boot);
      ball(s*.125,.935,.192,.038,0xe87967);
      box(s*.035,.894,.226,.045,.015,.015,boot,s*.46);
    }
    cone(0,1.335,0,.288,.5,hat,-.17);
    ball(.052,1.59,0,.087,wool);
    for(let i=0;i<16;i++) ball(.237*Math.sin(i*.393),1.127,.237*Math.cos(i*.393),.064,wool);
  });
}

export function makeGrotto(){
  const root=new THREE.Group();
  const cabin=bake((box,ball)=>{
    box(0,-.59,-.13,4.1,1.19,2.1,0x653223);
    box(0,.012,.05,3.6,.026,1.6,berry);
    box(0,-.22,1.02,4.06,.44,.22,0x8c4922);
    for(let j=0;j<13;j++) box(0,.1+.2*j,-1,4,.193,.22,j%2?0x804025:0x74341d);
    for(const s of [-1,1]){
      box(s*1.91,1.3,.42,.23,2.6,.24,0x683622);
      box(s*1.05,2.986,-.16,2.44,.21,2.33,0x76232c,-s*.36);
      box(s*1.08,3.12,-.16,2.47,.12,2.37,0xf8faff,-s*.36);
      for(let j=0;j<12;j++) ball(s*j*.196,3.55-j*.074,1,.128,0xfffafa);
      for(let j=0;j<14;j++) ball(s*1.91,.21+j*.183,.49,.175,pine);
      for(let j=0;j<13;j++) ball(s*j*.16,2.92-j*.036,.65,.16,pine);
      for(let j=0;j<5;j++) ball(s*1.92,.45+j*.47,.657,.072,j%2?berry:gold);
      box(s*1.09,1.6,-.848,1.04,1.39,.12,boot);
      for(let i=0;i<2;i++) {
        const x=s*(1.55-i*.31),h=.27+i*.14;
        box(x,h/2,.49,.35,h,.33,i?berry:pine);
        box(x,h/2,.49,.071,h+.02,.35,gold);
      }
    }
    box(0,2.8,-.48,3.3,.51,1.25,0x77391e);
    box(0,3.155,-.48,1.63,.23,1.25,0x803e1f);
  });
  const bulbs=bake((box,ball)=>{
    for(const s of [-1,1]){
      for(const i of [-1,1]) for(const j of [-1,1])
        box(s*1.09+i*.21,1.6+j*.28,-.767,.37,.51,.045,0xffcd71);
      for(let j=0;j<7;j++) ball(s*j*.30,2.8-j*.073,.78,.054,j%2?0xffe199:0xfff9cd);
      for(let j=0;j<6;j++) ball(s*1.91,.29+j*.423,.67,.047,0xffedab);
    }
    for(let i=0;i<4;i++) box(0,3.23,1.06,.07,i%2?.4:.59,.07,0xffea84,i*Math.PI/4);
  },true);
  const helpers=[elf(berry,pine,0xffb284),elf(pine,berry,0xc9805a)];
  const gift=bake((box,ball)=>{
    box(0,0,0,.57,.438,.48,berry);
    box(0,.18,0,.63,.102,.52,0xe2293a);
    box(0,0,0,.108,.473,.54,gold);
    box(0,0,0,.65,.47,.089,gold);
    for(const s of [-1,1]) box(s*.099,.291,0,.23,.095,.095,gold,s*.48);
    ball(0,.259,0,.065,gold);
  });
  const light=new THREE.PointLight(0xffd598,4.6,6,1.37);
  light.position.set(0,2.39,1.76);
  root.add(cabin,bulbs,...helpers,gift,light);
  root.visible=false;
  return {root,gift,update(t,opened){
    helpers.forEach((e,i)=>{
      e.position.set(i?1.05:-1.05,.032+.06*Math.max(0,Math.sin(t*3+i*3)),.09);
      e.rotation.z=Math.sin(t*2.2+i*3)*.065;
    });
    gift.visible=!opened;
    gift.position.set(0,.43+.06*Math.sin(t*2.6),.86);
    gift.rotation.y=.28*Math.sin(t*1.8);
    bulbs.material.color.setScalar(.88+.12*Math.sin(t*4));
  }};
}
