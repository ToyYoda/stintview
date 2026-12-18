import { expect, it } from 'vitest';
import { Course } from './course.ts';

it('publishes after two matching laps and suppresses identical refinements', () => {
  const course = new Course();
  const updates = [];
  for (let i=0; i<=1080; i++) {
    const pct = (i%360 + .5)/360;
    if (course.add(pct, 2*Math.PI*pct)) updates.push(i);
  }
  expect(updates).toHaveLength(1);
  expect(updates[0]).toBe(720);
  expect(course.headings).toHaveLength(360);
});

it('rejects invalid samples and a path that does not close', () => {
  const course = new Course();
  for (let i=0; i<360; i++) course.add((i+.5)/360, 0);
  expect(course.add(-1, 0)).toBe(false);
  expect(course.add(.5, NaN)).toBe(false);
  expect(course.headings).toBeUndefined();
});
