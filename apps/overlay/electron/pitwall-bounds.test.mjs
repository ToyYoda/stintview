import {it,expect} from 'vitest';
import {restore} from './pitwall-bounds.cjs';
const main={id:1,workArea:{x:0,y:0,width:1280,height:720}};
const left={id:2,workArea:{x:-1920,y:0,width:1920,height:1080}};
const saved={display:2,x:-1820,y:50,width:1500,height:850,fullscreen:true};
it('keeps negative coordinates and fits a repositioned monitor',()=>{
  expect(restore(saved,[main,left],main)).toEqual({x:-1820,y:50,width:1500,height:850,fullscreen:true});
  expect(restore(saved,[main,{...left,workArea:{...left.workArea,x:1280}}],main).x).toBe(1280);
});
it('recovers on the primary display without fullscreen when the monitor disappears',()=>{
  expect(restore(saved,[main],main)).toEqual({width:1280,height:720,fullscreen:false});
  expect(restore({...saved,width:NaN},[main,left],main).fullscreen).toBe(false);
});
