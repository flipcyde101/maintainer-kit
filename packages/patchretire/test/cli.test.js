import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync,mkdirSync,rmSync} from 'node:fs';
const run=(...args)=>spawnSync(process.execPath,['bin/patchretire.js',...args],{encoding:'utf8'});
test('CLI fixture',()=>{const r=run('--input','fixtures/demo.json');assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).state,'BEHAVIOR_COVERED');assert.equal(r.stderr,'');assert.ok(r.stdout.endsWith('\n'));});
test('help and version',()=>{assert.equal(run('--help').status,0);assert.equal(run('--version').stdout.trim(),'0.1.0');assert.equal(run().status,2);});
test('malformed, capped and private diagnostics',()=>{mkdirSync('.scratch',{recursive:true});try{for(const data of ['private-rejected-value','x'.repeat(1048577)]){writeFileSync('.scratch/input.json',data);const r=run('--input','.scratch/input.json');assert.equal(r.status,2);assert.equal(r.stdout,'');assert.equal(r.stderr.trim(),'Invalid input');}}finally{rmSync('.scratch',{recursive:true});}});
