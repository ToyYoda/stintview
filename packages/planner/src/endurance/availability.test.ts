import { expect, test } from 'vitest';
import { covers, mergeWindows, localChoices, parseWindow, conflicts, hasForeignDuty } from './availability';

test('dstIntervals', () => {
  expect(mergeWindows([[1,2],[2,4],[8,9]])).toEqual([[1,4],[8,9]]);
  expect(Date.parse("2026-10-25T02:30+01:00")-Date.parse("2026-10-25T02:30+02:00")).toBe(3600000);
  expect(covers([],1,2)).toBe(false);
  expect(covers([[2,4],[1,2]],1,4)).toBe(true);
  const zone = 'Europe/Berlin';
  const choices = localChoices('2026-10-25T02:30',zone);
  expect(choices).toEqual(['2026-10-25T02:30+02:00','2026-10-25T02:30+01:00']);
  expect(parseWindow(choices,zone)).toEqual(choices.map(Date.parse));
  for (const date of ['2026-03-29T02:30','2026-02-29T12:15','2026-02-01T24:15'])
    expect(localChoices(date,zone)).toEqual([]);
  expect(()=>parseWindow(['2026-03-29T02:30+01:00',choices[1]],zone)).toThrow();
  expect(()=>parseWindow(choices.reverse(),zone)).toThrow();
});

test('preparation between blocks on different cars',()=>{
  expect(conflicts([[0,1]],[[1200001,2000000]])).toBe(false);
  expect(conflicts([[0,1]],[[1200000,2000000]])).toBe(true);
});

test('foreign bookings only apply to this member in this team',()=>{
  const key = {teamId:'a',eventId:'1',slotId:'x',carEntryId:'first'};
  const duty = {key,memberId:'m',interval:[0,1] as [number,number]};
  const second = {...duty,key:{...key,carEntryId:'second'},interval:[1200000,2000000] as [number,number]};
  expect(hasForeignDuty(duty,[second])).toBe(true);
  expect(hasForeignDuty(duty,[duty,{...second,memberId:'n'},
    {...second,key:{...second.key,teamId:'b'}}])).toBe(false);
});
