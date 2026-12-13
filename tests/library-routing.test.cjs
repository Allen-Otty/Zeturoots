const test=require('node:test');
const assert=require('node:assert/strict');
const {parseRoute,shareUrl,readTrack,readPlaylist}=require('../zr-library.js');
const id='12345678-abcd-1234-abcd-123456789012';
const exists=v=>['home','library','playlists'].includes(v);
test('canonical links use the public domain and route to a stable record',()=>{
  for(const kind of ['track','artist','playlist']){
    const url=new URL(shareUrl(kind,id));assert.equal(url.origin,'https://www.zeturoots.com');
    assert.deepEqual(parseRoute(url.hash,exists),{view:'shared-detail',route:kind+'-'+id,kind,id});
  }
  assert.throws(()=>shareUrl('track','bad'));
});
test('unknown and malformed routes never produce a blank page',()=>{
  for(const route of ['nonsense','track-invalid','shared-detail','<script>'])assert.equal(parseRoute(route,exists).view,'home');
  assert.equal(parseRoute('wallet',exists).view,'wallet');
});
test('authentication callback fragments are preserved',()=>assert.equal(parseRoute('#access_token=abc&type=recovery',exists).auth,true));
function mock(respond){const calls=[];return {calls,from(table){const filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},order(){return q},maybeSingle(){calls.push({table,filters});return Promise.resolve(respond(table))},then(resolve,reject){calls.push({table,filters});return Promise.resolve(respond(table)).then(resolve,reject)}};return q}}}
test('track resolution reads only active catalogue records',async()=>{const db=mock(()=>({data:{id}}));assert.equal((await readTrack(db,id)).id,id);assert.deepEqual(db.calls[0].filters,[['status','active'],['id',id]]);});
test('private or missing playlist does not fetch tracks',async()=>{const db=mock(()=>({data:null}));assert.equal(await readPlaylist(db,id),null);assert.equal(db.calls.length,1);});
test('playlist playback excludes unpublished or invisible entries',async()=>{const db=mock(t=>t==='playlists'?{data:{id}}:{data:[{media_items:{id,status:'active'}},{media_items:{status:'blocked'}},{media_items:null}]});assert.deepEqual((await readPlaylist(db,id)).tracks,[{id,status:'active'}]);});
test('database errors do not look like empty results',async()=>{const db=mock(()=>({error:Error('offline')}));await assert.rejects(readTrack(db,id),/offline/);await assert.rejects(readPlaylist(db,id),/offline/);});

test('application scripts compile and library routes load before the application',()=>{
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
  const root=path.join(__dirname,'..');
  for(const name of ['app.js','zr-library.js','zr-cloud.js','zr-browse.js','sw.js'])
    assert.doesNotThrow(()=>new vm.Script(fs.readFileSync(path.join(root,name),'utf8'),{filename:name}));
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.ok(html.indexOf('src="zr-library.js"')>=0 && html.indexOf('src="zr-library.js"')<html.indexOf('src="app.js"'));
  assert.match(html,/id="view-shared-detail"/);
  assert.match(html,/property="og:url" content="https:\/\/www\.zeturoots\.com\/"/);
});
test('legacy artist navigation does not generate synthetic profile metrics',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
  const method=app.slice(app.indexOf('  async openArtistProfile('),app.indexOf('  renderArtistProfile('));
  assert.match(method,/ZRLibrary\.openArtist/);
  assert.doesNotMatch(method,/monthlyListeners|followersCount|certified|\/api\/artists/);
});
