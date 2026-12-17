import {test, expect, vi} from 'vitest';
import {publisher} from './training.cjs';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('retry, restart and team switch',async ({onTestFinished})=>{
  const dir = mkdtempSync(join(tmpdir(),'training-'));
  onTestFinished(()=>rmSync(dir,{recursive:true}));
  let enabled = true;
  const request = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue({ok:true});
  const make = ()=>publisher({origin:'http://localhost:8797',teamId:'a'},()=> 'fake',
    ()=>enabled,request,join(dir,'sent.json'));
  const send = make();
  const row = {track:1,car:2,pace:100};
  await Promise.all([send([row]),send([row]),send([row])]);
  await make()([row]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledWith('http://localhost:8797/api/v1/teams/a/training',
    expect.objectContaining({body:JSON.stringify(row),redirect:'error',headers:expect.objectContaining({Authorization:'Bearer fake'})}));
  enabled = false;
  await send([{...row,pace:101}]);
  expect(request).toHaveBeenCalledTimes(2);
});
