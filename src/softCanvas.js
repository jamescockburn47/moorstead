// Every painted texture must be drawn through softContext(). When Chrome's graphics process
// restarts, it wipes canvases that live on the graphics card, and Three.js then re-uploads
// them blank: that is how animals, people and roads once turned black. `willReadFrequently`
// keeps the pixels in ordinary memory, so they survive and upload again.
export function softContext(canvas) {
  return canvas.getContext ? canvas.getContext('2d', { willReadFrequently: true }) : null;
}
