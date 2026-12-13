const test = require('node:test');
const assert = require('node:assert/strict');
const { searchPattern, searchCatalogue, searchController } = require('../zr-browse.js');
function mock(respond) {
  const calls = [];
  return {calls, from(table) {
    const filters = [];
    const query = {select() {return query}, eq(k,v) {filters.push([k,v]);return query},
      ilike(k,v) {filters.push([k,v]);return query}, order(){return query},
      limit(n) {calls.push({table,filters,n});return Promise.resolve(respond(filters));}};
    return query;
  }};
}
test('query wildcards are escaped and empty input is ignored', async () => {
  assert.equal(searchPattern(' 100%_ '), '%100\\%\\_%');
  const client=mock(()=>({data:[]}));
  assert.deepEqual(await searchCatalogue(client,'  '), []);
  assert.equal(client.calls.length,0);
});
test('search queries active media, deduplicates results and sorts by plays', async () => {
  const client=mock(filters=>({data:filters.some(([k])=>k==='title')?
    [{id:'a',plays:1},{id:'b',plays:8}]:[{id:'b',plays:8}]}));
  assert.deepEqual((await searchCatalogue(client,'Kenya')).map(x=>x.id),['b','a']);
  assert.equal(client.calls.length,3);
  assert.ok(client.calls.every(c=>c.table==='media_items' && c.n===30 && c.filters.some(([k,v])=>k==='status'&&v==='active')));
});
test('category searches use the expected columns and restrict podcasts', async () => {
  const client=mock(()=>({data:[]}));
  await searchCatalogue(client,'Nairobi','counties');
  assert.ok(client.calls[0].filters.some(([k])=>k==='county'));
  await searchCatalogue(client,'Music','podcasts');
  assert.ok(client.calls.slice(1).every(c=>c.filters.some(([k,v])=>k==='kind'&&v==='episode')));
});
test('database errors are propagated rather than shown as empty results', async () => {
  const client=mock(()=>({error:new Error('offline')}));
  await assert.rejects(searchCatalogue(client,'music'),/offline/);
});
test('clearing the query invalidates queued results', async () => {
  const client=mock(()=>({data:[{id:'a'}]}));
  const states=[];
  const c=searchController(client,{},(_,state)=>states.push(state),5);
  c.run('music'); c.run('');
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.deepEqual(states,['loading','idle']);
  assert.equal(client.calls.length,0);
});
