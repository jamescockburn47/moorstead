// One Victorian Father Christmas for the railway and the winter village cast.
// Bake fixed details into a single coloured mesh per moving part, shared by all copies.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const pine = 0x126341, deep = 0x0a432e, wool = 0xffeed0, snow = 0xfffaf1;
const gold = 0xe9a63f, leather = 0x44271d, berry = 0xcd2430, skin = 0xffb184;
const cache = new Map();
const fabric = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x100907 });
function piece(name, draw) {
  if (!cache.has(name)) {
    const bits = [];
    const add = (geo, color, x,y,z, roll = 0) => {
      geo.rotateZ(roll).translate(x,y,z);
      const c = new THREE.Color(color);
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) c.toArray(colors,i);
      geo.setAttribute('color', new THREE.BufferAttribute(colors,3));
      bits.push(geo);
    };
    draw({
      oval: (x,y,z,w,h,d,c,r) => add(new THREE.SphereGeometry(.5,12,8).scale(w,h,d),c,x,y,z,r),
      box: (x,y,z,w,h,d,c,r) => add(new THREE.BoxGeometry(w,h,d),c,x,y,z,r),
      coat: (x,y,z,top,base,h,c) => add(new THREE.CylinderGeometry(top,base,h,16).scale(1,1,.84),c,x,y,z),
    });
    cache.set(name, mergeGeometries(bits));
    bits.forEach(g => g.dispose());
  }
  const mesh = new THREE.Mesh(cache.get(name),fabric);
  mesh.userData.sharedRig = true;
  return mesh;
}

function portrait({ oval, box, coat }) {
  // Rounded hood behind the face. The fur frame leaves the eyes completely clear.
  oval(0,1.55,-.075,.71,.72,.58,deep);
  oval(0,1.60,-.04,.70,.67,.58,pine);
  oval(0,1.52,.093,.55,.54,.45,skin);
  for (let i=0; i<=14; i++) {
    const a = i * Math.PI / 14;
    oval(.293*Math.cos(a),1.525+.246*Math.sin(a),.145,.125,.135,.145,wool);
  }
  oval(0,1.31,.176,.53,.34,.29,snow);
  for (const s of [-1,1]) {
    for (let i=0; i<5; i++) {
      oval(s*(.235-.046*i),1.41-.073*i,.185+.039*i,.152,.216,.158,i%2 ? wool : snow,-s*.32);
    }
    oval(.157*s,1.47,.267,.118,.083,.04,0xeb765d);
    oval(.105*s,1.55,.302,.058,.075,.034,0x241915);
    oval(.105*s-.009,1.565,.32,.018,.023,.01,snow);
    oval(.115*s,1.623,.286,.146,.046,.059,snow,-s*.16);
    oval(.098*s,1.397,.342,.232,.092,.082,snow,-s*.29);
  }
  oval(0,1.461,.337,.124,.10,.103,0xf78c66);
  oval(0,1.335,.324,.115,.056,.022,0x632226);
  oval(0,1.319,.337,.071,.017,.009,0xf28370);
  oval(0,1.184,.296,.27,.30,.14,snow);
  oval(0,1.022,.366,.148,.171,.111,snow);
  // Holly spray and three red berries.
  for (const [x,y,a] of [[-.28,1.77,.9],[-.205,1.84,.18],[-.11,1.81,-.95]]) {
    oval(x,y,.221,.087,.214,.045,0x29844c,a);
    box(x,y,.246,.009,.12,.008,0x80a649,a);
  }
  for (const [x,y] of [[-.24,1.753],[-.17,1.749],[-.201,1.70]]) oval(x,y,.267,.078,.077,.065,berry);
}

function robe({ oval, box, coat }) {
  coat(0,.51,0,.299,.438,.78,deep);
  coat(0,.59,0,.302,.421,.71,pine);
  oval(0,.936,0,.694,.678,.562,pine);
  coat(0,1.136,0,.26,.454,.224,deep);
  coat(0,.159,0,.43,.453,.104,wool);
  for (let i=0;i<11;i++) {
    const a = i*Math.PI/10;
    oval(.365*Math.cos(a),1.204-.08*Math.sin(a),.258*Math.sin(a),.152,.133,.151,wool);
  }
  for (let i=0;i<8;i++) oval(0,.236+.104*i,.345-.012*i,.102,.146,.066,wool);
  coat(0,.767,0,.343,.354,.112,leather);
  box(0,.765,.323,.18,.133,.043,gold);
  box(0,.765,.348,.117,.076,.016,leather);
  box(.045,.765,.359,.081,.017,.012,gold);
  for (const y of [.35,.51,.67,.9]) oval(.079,y,.357-.08*y,.036,.036,.028,gold);
  // Sack carried over the shoulder with two ribboned presents.
  oval(-.32,.77,-.32,.626,.78,.53,0x94342b);
  oval(-.36,1.085,-.324,.36,.13,.34,leather);
  for (const [x,y,c,r] of [[-.55,1.174,berry,.27],[-.327,1.245,0x258767,-.18]]) {
    box(x,y,-.299,.204,.237,.211,c,r);
    box(x,y,-.299,.044,.244,.221,gold,r);
    box(x,y,-.299,.214,.034,.217,gold,r);
  }
}

export function makeFatherChristmas(scale = 1) {
  const group = new THREE.Group(), root = new THREE.Group();
  root.scale.setScalar(scale);
  group.add(root);
  const head = piece('portrait',portrait), body = piece('robe',robe);
  root.add(head,body);
  const legs = [], arms = [];
  for (const s of [-1,1]) {
    const boot = piece('boot',({oval})=>oval(0,-.208,.066,.208,.165,.348,leather));
    boot.position.set(.166*s,.29,0);
    const arm = piece('sleeve',({oval})=>{
      oval(0,-.17,0,.198,.434,.22,deep);
      oval(0,-.337,0,.209,.13,.232,wool);
      oval(0,-.435,.023,.154,.184,.18,0x802520);
    });
    arm.position.set(.39*s,1.135,0);
    arm.rotation.z = .22*s;
    root.add(boot,arm);
    legs.push(boot); arms.push(arm);
  }
  const lamp = piece('brass lamp',({box,coat})=>{
    box(0,.183,0,.159,.018,.019,leather);
    for (const s of [-1,1]) {
      box(s*.078,.132,0,.014,.113,.018,leather);
      for (const z of [-.074,.074]) box(.074*s,-.048,z,.016,.205,.016,gold);
    }
    coat(0,.068,0,.051,.157,.083,gold);
    coat(0,-.155,0,.135,.125,.045,leather);
  });
  lamp.position.set(0,-.615,.033);
  arms[1].add(lamp);
  const flame = new THREE.Mesh(new THREE.BoxGeometry(.13,.176,.13),new THREE.MeshBasicMaterial({color:0xffe18a}));
  flame.position.y = -.048;
  lamp.add(flame);
  const light = new THREE.PointLight(0xffc37a,1.48,5,1.65);
  light.position.set(0,0,.12);
  lamp.add(light);
  // Soft front fill keeps eyes and smile readable at twilight.
  const fill = new THREE.PointLight(0xffedcf,.83,2.8,1.5);
  fill.position.set(-.16,1.84,1.16);
  root.add(fill);
  group.userData.wizLights = [{light,base:1.48}];
  return { group, head, body, legs: legs.concat(arms), arms, lamp, light };
}
