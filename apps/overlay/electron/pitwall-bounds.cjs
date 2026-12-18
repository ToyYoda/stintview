function restore(saved, displays, primary) {
  const area = displays.find(d => d.id === saved?.display)?.workArea;
  if (!area || ![saved.x, saved.y, saved.width, saved.height].every(Number.isSafeInteger)) {
    return { width: Math.min(1280, primary.workArea.width), height: Math.min(800, primary.workArea.height), fullscreen: false };
  }
  const width = Math.min(area.width, Math.max(480, saved.width));
  const height = Math.min(area.height, Math.max(480, saved.height));
  return {
    x: Math.max(area.x, Math.min(saved.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(saved.y, area.y + area.height - height)),
    width, height, fullscreen: saved.fullscreen === true,
  };
}
module.exports = { restore };
