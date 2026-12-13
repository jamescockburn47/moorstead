// Centralized interaction priority & typing-input guard shared across ALL worlds.
// Guarantees consistent verb order everywhere:
//   1. Active vehicle interaction (enter/park/convert)
//   2. Aimed NPC talk (click / right-click / E / T)
//   3. Special interactive block (TNT, fireworks, sign, door, strongbox)
//   4. Terrain block place / break

export function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || !!target.isContentEditable;
}

// Run the first matching handler in canonical priority order.
// Returns the winning action name ('vehicle' | 'npc' | 'special' | 'terrain' | null).
export function resolveInteraction({
  tryVehicle = null,
  tryNpc = null,
  trySpecial = null,
  tryTerrain = null,
} = {}) {
  if (tryVehicle && tryVehicle()) return 'vehicle';
  if (tryNpc && tryNpc()) return 'npc';
  if (trySpecial && trySpecial()) return 'special';
  if (tryTerrain && tryTerrain()) return 'terrain';
  return null;
}
