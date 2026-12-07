import {afterEach,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {environmentIdentity,environmentProblems} from '@/lib/release-environment';
import {verifyReleaseSchema} from '@/lib/release-health';
import {operationalError} from '@/lib/operational-error';
import {validJobAuthorization} from '@/lib/job-auth';
import {artifactDigest} from '@/scripts/lib/release-build.mjs';
const production={CRM_ENVIRONMENT:'production',DATABASE_URL:'postgresql://crm_runtime:secret@prod.example.test/crm?sslmode=require',NEXT_PUBLIC_SITE_URL:'https://crm.example.test',NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_live_public',CLERK_SECRET_KEY:'sk_live_secret',STRIPE_SECRET_KEY:'sk_live_secret',STRIPE_STANDARD_PRICE_ID:'price_standard',STRIPE_PREMIUM_PRICE_ID:'price_premium',STRIPE_WEBHOOK_SECRET:'whsec_secret',CRM_ENCRYPTION_KEY:'ab'.repeat(32),CRM_JOB_SECRET:'a'.repeat(40),RESEND_API_KEY:'re_secret',EMAIL_FROM:'sales@example.test',RESEND_WEBHOOK_SECRET:'whsec_secret',TURNSTILE_SITE_KEY:'public',TURNSTILE_SECRET:'secret',TURNSTILE_HOSTNAMES:'crm.example.test'};
afterEach(()=>vi.restoreAllMocks());
it('rejects mixed auth/payment modes and unsafe runtime connection without exposing secrets',()=>{
 expect(environmentProblems(production)).toEqual([]);
 const errors=environmentProblems({...production,CLERK_SECRET_KEY:'sk_test_sensitive',DATABASE_URL:'postgresql://neondb_owner:private@localhost/crm'});
 expect(errors.join(' ')).toContain('CLERK_SECRET_KEY');expect(errors.join(' ')).toContain('DATABASE_URL');expect(errors.join(' ')).not.toContain('sensitive');expect(errors.join(' ')).not.toContain('private');
});
it('reports environment modes and capabilities without repeating any key',()=>{
 const identity=environmentIdentity({...production,CRM_BUILD_SHA:'abc123',CRM_SOURCE_DIGEST:'d'.repeat(64),CRM_SCHEMA_DIGEST:'e'.repeat(64)});
 expect(identity).toMatchObject({environment:'production',release:'abc123',authMode:'live',billingMode:'live',schedulerConfigured:true,mailConfigured:true,encryptionConfigured:true,leadFormsConfigured:true});
 // Nothing secret may appear in a diagnostic an operator will paste into a ticket.
 const serialized=JSON.stringify(identity);
 for(const secret of [production.CLERK_SECRET_KEY,production.STRIPE_SECRET_KEY,production.RESEND_API_KEY,production.TURNSTILE_SECRET,production.CRM_ENCRYPTION_KEY,production.CRM_JOB_SECRET,production.DATABASE_URL])
  expect(serialized).not.toContain(secret);
 // A variable nobody set and one set to something unexpected need different fixes.
 expect(environmentIdentity({}).authMode).toBe('absent');
 expect(environmentIdentity({NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_x',STRIPE_SECRET_KEY:'rk_live_x'})).toMatchObject({authMode:'test',billingMode:'unrecognized',schedulerConfigured:false,mailConfigured:false});
});
it('requires staging to use separate origin/database and test keys',()=>{
 const stage={...production,CRM_ENVIRONMENT:'staging',CLERK_SECRET_KEY:'sk_test_secret',NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_public',STRIPE_SECRET_KEY:'sk_test_secret',CRM_PRODUCTION_ORIGIN:production.NEXT_PUBLIC_SITE_URL,CRM_PRODUCTION_DATABASE_ID:'prod.example.test/crm'};
 expect(environmentProblems(stage)).toEqual(expect.arrayContaining(['Staging must not use the production origin.','Staging must not use the production database.']));
 expect(environmentProblems({...stage,NEXT_PUBLIC_SITE_URL:'https://stage.example.test',TURNSTILE_HOSTNAMES:'stage.example.test',DATABASE_URL:'postgresql://crm_runtime:secret@stage.example.test/crm?sslmode=require'})).toEqual([]);
});
it('fails release health for missing or altered migrations, and serves when the database is only ahead',()=>{
 const rows=[{filename:'0001.sql',sha256:'a'},{filename:'0002.sql',sha256:'b'}];const digest=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
 expect(verifyReleaseSchema([...rows].reverse(),digest)).toBe('current');
 for(const wrong of [rows.slice(0,1),[{...rows[0],sha256:'x'},rows[1]]])expect(()=>verifyReleaseSchema(wrong,digest)).toThrow('mismatch');
 // A later migration used to be a mismatch too, which made the documented order — migrate, then release — an outage. tests/operations/release-schema.test.ts has the cases.
 expect(verifyReleaseSchema([...rows,{filename:'0003.sql',sha256:'c'}],digest)).toBe('ahead');
});
it('logs diagnostic identifiers without exception messages or request credentials',()=>{
 const log=vi.spyOn(console,'error').mockImplementation(()=>{});
 operationalError('request_error',{message:'customer secret',stack:'token=private',digest:'12345',code:'23505'},{route:'/deals/[id]',method:'POST'});
 const record=JSON.parse(log.mock.calls[0][0]);expect(record).toMatchObject({event:'request_error',digest:'12345',sqlCode:'23505'});expect(JSON.stringify(record)).not.toMatch(/customer secret|token=private/);
});
it('requires a strong exact operator bearer token',()=>{
 expect(validJobAuthorization('Bearer short','short')).toBe(false);expect(validJobAuthorization('Bearer '+'a'.repeat(32),'a'.repeat(32))).toBe(true);expect(validJobAuthorization('Bearer '+'b'.repeat(32),'a'.repeat(32))).toBe(false);
});
it('detects artifact tampering and allows only internal symlinks',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'crm-artifact-'));
 try{mkdirSync(path.join(dir,'nested'));writeFileSync(path.join(dir,'worker.js'),'original');symlinkSync('../worker.js',path.join(dir,'nested','worker.js'));const first=artifactDigest(dir);writeFileSync(path.join(dir,'crm-release.json'),'receipt');expect(artifactDigest(dir)).toBe(first);writeFileSync(path.join(dir,'worker.js'),'modified');expect(artifactDigest(dir)).not.toBe(first);symlinkSync(tmpdir(),path.join(dir,'escape'));expect(()=>artifactDigest(dir)).toThrow('escapes');}finally{rmSync(dir,{recursive:true,force:true});}
});
