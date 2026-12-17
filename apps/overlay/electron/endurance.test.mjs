import {test,expect} from 'vitest';
import {endurance} from './endurance.cjs';

test('desktop reads and writes only the selected cloud team with a main-process credential',async()=>{
  const team={teamId:'t',origin:'https://test.invalid'};
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'};
  const paths=[];
  async function fake(url,options){
    expect(options.headers.authorization).toBe('Bearer device');
    expect(options.redirect).toBe('error');
    expect(url.startsWith(team.origin+'/api/v1/teams/t/')).toBe(true);
    const path=new URL(url).pathname.split('/').pop();
    paths.push(path);
    if(path==='commands'){
      expect(options.method).toBe('POST');
      expect(JSON.parse(options.body).key).toEqual(key);
      return Response.json({error:'conflict'},{status:409});
    }
    return Response.json(path==='roster'?{memberId:'d'}:path==='races'?[{key,race:{rules:{fairShare:true}}}]:{key,live:true});
  }
  const data=await endurance(team,'device',undefined,fake);
  expect(data).toMatchObject({roster:{memberId:'d'},active:[{snapshot:{key},fairShare:true}]});
  expect(JSON.stringify(data)).not.toContain('device');
  expect(await endurance(team,'device',{key},fake)).toEqual({error:'conflict'});
  expect(paths).toEqual(['roster','races','snapshot','commands']);
});
