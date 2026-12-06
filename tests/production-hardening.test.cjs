const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('media parser rejects malformed or insecure links',()=>{
 const src=read('zr-cloud.js');
 const fn=src.slice(src.indexOf('function parseLink('),src.indexOf('  const canon'));
 const parse=vm.runInNewContext(fn+';parseLink',{URL});
 assert.equal(parse('https://youtu.be/abcdefghijk').id,'abcdefghijk');
 for(const url of ['http://youtu.be/abcdefghijk','https://youtu.be/short','https://youtu.be/abcdefghijkl','https://youtube.com/watch?v=bad','https://youtube.com.evil.test/watch?v=abcdefghijk','https://user@youtu.be/abcdefghijk']) assert.equal(parse(url),null,url);
});
test('worker does not intercept API, cross-origin, authenticated or range requests',()=>{
 const handlers={};
 vm.runInNewContext(read('sw.js'),{URL,self:{location:{origin:'https://example.test'},registration:{scope:'https://example.test/'},addEventListener:(n,f)=>handlers[n]=f}});
 const intercepted=(url,headers={},method='GET')=>{let hit=false;handlers.fetch({request:{url,method,headers:new Headers(headers)},respondWith:()=>{hit=true}});return hit;};
 for(const url of ['https://example.test/api/auth/me','https://example.test/rest/v1/wallets','https://backend.test/rest/v1/wallets','https://example.test/app.js?token=x']) assert.equal(intercepted(url),false,url);
 assert.equal(intercepted('https://example.test/app.js',{Authorization:'Bearer x'}),false);
 assert.equal(intercepted('https://example.test/app.js',{Range:'bytes=0-1'}),false);
});
test('legacy auth never trusts cached identity on failure',()=>{
 const src=read('app.js');
 assert.ok(!src.includes('Active session verified from local cache'));
 assert.ok(!src.includes("headers['x-user-id']"));
});

test('gift RPC and client share mandatory request identifier contract',()=>{
 const sql=read('supabase/migrations/20261128_phase1_artists_regions.sql');
 const js=read('zr-cloud.js');
 assert.match(sql,/primary key\(sender_id, request_id\)/);
 assert.match(sql,/check \(coins = artist_share \+ platform_share\)/);
 assert.match(sql,/drop function if exists public.send_gift\(text,uuid\)/);
 assert.match(sql,/p_request uuid/);
 assert.match(sql,/if found then[\s\S]*?request ID already used[\s\S]*?return;/);
 assert.match(js,/p_request: pendingGift.request/);
 assert.match(js,/giftInFlight = true/);
});
