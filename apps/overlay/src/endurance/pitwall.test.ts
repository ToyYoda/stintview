// @vitest-environment jsdom
import {test,expect} from 'vitest';
import {InputBuffer} from '../feed';
import {standingsColumns} from '../widgets/StandingsWidget';

test('twelve seconds retain 360 raw samples and the actual steering range',()=>{
  const buffer = new InputBuffer();
  for(let i=0;i<121;i++) buffer.push({t:'inputs',st:i/10,dt:1/30,speed:30,gear:3,steerMax:7,
    samples:[[0,0,0,0],[1,1,1,0],[0,0,0,0]]});
  expect(buffer.samples).toHaveLength(360);
  expect(buffer.times[0]).toBe(.1);
  expect(buffer.samples.slice(-3).map(s=>s[2])).toEqual([0,1,0]);
  expect(buffer.steerMax).toBe(7);
});
test('position and pitwall use the same session-specific columns',()=>{
  const visible=(best:boolean)=>{
    const {order,col}=standingsColumns([],best);
    return order.filter(col);
  };
  expect(visible(true)).toContain('best');
  expect(visible(true)).not.toContain('gap');
  expect(visible(false)).not.toContain('best');
  expect(visible(false)).toContain('tyre');
  expect(visible(false)).not.toContain('team');
});
