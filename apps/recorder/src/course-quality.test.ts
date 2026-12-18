import { expect, it } from 'vitest';
import { Course } from './course.ts';

function lap(c:Course,bias=0,broken=false) {
  for(let i=0;i<360;i++){
    const p=(i+.5)/360;
    c.add(p,2*Math.PI*p+bias,!broken||i!==65);
  }
  return c.add(.0001,bias,true);
}
it('learns multiple clean laps, skips yellow/off-track laps and refines the mean across north',()=>{
  const c=new Course();
  lap(c,0,true);
  lap(c,-.02);
  expect(c.headings).toBeUndefined();
  lap(c,.02);
  expect(c.headings).toHaveLength(360);
  expect(Math.abs(c.headings![180]!)).toBeGreaterThan(3100);
  const old=c.headings;
  lap(c,.06);
  expect(c.headings).not.toBe(old);
  expect(c.headings![90]).toBeGreaterThan(old![90]!);
});
it('rejects a spin, reset or path that does not close',()=>{
  const c=new Course();
  for(let round=0;round<4;round++)for(let i=0;i<360;i++){
    const p=(i+.5)/360;
    c.add(p,round===3?0:2*Math.PI*p+(i===65?Math.PI:0));
    if(i===200)c.add(.2,0);
  }
  expect(c.headings).toBeUndefined();
});
it('repeats a published map after a dropped update without sending every frame',()=>{
  const c=new Course();
  lap(c);lap(c);
  expect(c.shouldPublish(1)).toBe(true);
  expect(c.shouldPublish(2)).toBe(false);
  expect(c.shouldPublish(61)).toBe(true);
  expect(c.shouldPublish(0)).toBe(true);
});
it('accepts small negative finish line readings but rejects a missing position',()=>{
  for(const [reading,valid] of [[-.0001,true],[-1,false]] as const){
    const c=new Course();
    for(let n=0;n<2;n++){
      for(let i=0;i<360;i++)c.add((i+.5)/360,2*Math.PI*i/360);
      c.add(reading,0);
    }
    expect(!!c.headings).toBe(valid);
  }
});
