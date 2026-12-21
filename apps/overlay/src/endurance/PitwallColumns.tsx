import {useEffect,useState} from 'react';
import {STANDINGS_COLUMNS} from '../widgets/StandingsWidget';
import type {ColumnOptions,StandingsColumn} from '../feed';

type Options = ColumnOptions<StandingsColumn>;
const key = 'pitwall.columns.v1';
function read():Options {
  let raw:Partial<Options> | null = null;
  try { raw = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { /* use defaults */ }
  const columns = {} as Options['columns'];
  for (const c of STANDINGS_COLUMNS) columns[c] = raw?.columns?.[c] !== false;
  const order = Array.isArray(raw?.order) ? STANDINGS_COLUMNS.filter(c=>raw?.order?.includes(c))
    .sort((a,b)=>raw!.order!.indexOf(a)-raw!.order!.indexOf(b)) : [];
  return {columns,order};
}

export function usePitwallColumns() {
  const [options,set] = useState(read);
  useEffect(()=>{
    const sync = (e:StorageEvent)=>{ if(e.key===key) set(read()); };
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  function save(next:Options) {
    set(next);
    try { localStorage.setItem(key,JSON.stringify(next)); } catch { /* storage disabled */ }
  }
  return [options,save] as const;
}
