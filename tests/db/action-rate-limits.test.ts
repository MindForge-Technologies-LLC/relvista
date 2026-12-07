import {afterAll,beforeEach,expect,it} from 'vitest';
import {app,closeAll,truncateAll} from './harness';
import {withOrg,endPool} from '@/lib/db/client';
import {consumeActionQuota} from '@/lib/db/action-rate-limit';
let org:number,user:number,rival:number,other:number;
beforeEach(async()=>{await truncateAll();const [a]=await app`SELECT * FROM app_signup('CRM','crm','owner@example.test','Owner')`;org=Number(a.org_id);user=Number(a.user_id);const [b]=await app`SELECT * FROM app_signup('Rival','rival','rival@example.test','Other')`;rival=Number(b.org_id);other=Number(b.user_id);});
afterAll(async()=>{await Promise.all([closeAll(),endPool()]);});
it('atomically caps concurrent export requests and isolates tenants',async()=>{
 const results=await Promise.all(Array.from({length:12},()=>consumeActionQuota(org,user,'export')));expect(results.filter(Boolean)).toHaveLength(5);
 expect(await consumeActionQuota(rival,other,'export')).toBe(true);
 expect(await withOrg(rival,async tx=>(await tx.query('SELECT * FROM action_rate_limits')).rows,other)).toHaveLength(1);
 expect(await withOrg(org,async tx=>(await tx.query('SELECT * FROM action_rate_limits')).rows,other)).toHaveLength(0);
});
it('resets the window without accumulating per-minute rows',async()=>{
 for(let i=0;i<6;i++)await consumeActionQuota(org,user,'export');
 await withOrg(org,async tx=>{await tx.query("UPDATE action_rate_limits SET window_start=now()-interval '2 minutes'");},user);
 expect(await consumeActionQuota(org,user,'export')).toBe(true);
 expect(await withOrg(org,async tx=>(await tx.query('SELECT requests FROM action_rate_limits')).rows,user)).toEqual([{requests:1}]);
});
