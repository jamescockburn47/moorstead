// Static model resources belong to the instance unless supplied by a shared rig/cache.
export function disposeModel(root, shared = new Set()) {
  const owned = new Set();
  root.removeFromParent();
  root.traverse(o => {
    if (o.userData.sharedRig) return;
    if (o.geometry && !o.isSprite) owned.add(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || shared.has(m)) continue;
      if (m.map && !m.map.userData.sharedSwatch) owned.add(m.map);
      owned.add(m);
    }
  });
  for (const resource of owned) resource.dispose();
}
