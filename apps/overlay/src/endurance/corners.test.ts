import { test, expect } from 'vitest';
import { nearbyTurns, spa, turns, coursePath } from './corners';
test('lapWrap', () => {
  expect(nearbyTurns(spa,.611,turns)?.last.name).toBe('Pouhon');
  expect(nearbyTurns(spa,.611,turns)?.next.name).toBe('Fagnes');
  expect(nearbyTurns(spa,.999,turns)?.next.name).toBe('La Source');
  expect(nearbyTurns(145,.611,turns)).toBeNull();
  expect(nearbyTurns(spa,-1,turns)).toBeNull();
});
test('positive yaw from north points east in SVG', () => {
  const d = coursePath(Array.from({length:360},(_,i)=>Math.round(i*Math.PI/180*1000)));
  const [x,y] = d.split(' L')[90]!.split(' ').map(Number);
  expect(x).toBeGreaterThan(55);
  expect(y).toBeLessThan(-55);
  expect(coursePath(Array(360).fill(0))).toBe('');
});
