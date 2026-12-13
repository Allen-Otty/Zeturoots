/* Canonical sharing, safe routes and real personal playlists. */
(function () {
  'use strict';
  const ORIGIN = 'https://www.zeturoots.com';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const COLS = 'id,title,artist_name,provider,provider_id,media_type,thumbnail_url,added_by,kind,county,status';
  const DYNAMIC = ['chat','following','wallet','admin'];
  function parseRoute(value, exists) {
    const route = String(value || '').replace(/^#/, '');
    // Supabase owns its authentication callback fragment. Never replace it during boot.
    if (/(?:^|&)(?:access_token|refresh_token|error|error_code|type)=/.test(route))
      return { view:'home', route:'home', auth:true };
    const match = /^(track|artist|playlist)-(.+)$/.exec(route);
    if (match && UUID.test(match[2])) return { view:'shared-detail',route:match[1]+'-'+match[2].toLowerCase(),kind:match[1],id:match[2].toLowerCase() };
    if (/^[a-z][a-z0-9-]*$/.test(route) && (exists(route) || DYNAMIC.includes(route)) && route !== 'shared-detail') return {view:route,route};
    return {view:'home',route:'home'};
  }
  function shareUrl(kind,id) {
    if (!['track','artist','playlist'].includes(kind) || !UUID.test(String(id))) throw Error('Invalid share target');
    return ORIGIN + '/#' + kind + '-' + String(id).toLowerCase();
  }
  async function readTrack(client,id) {
    if (!UUID.test(String(id))) throw Error('Invalid track');
    const {data,error}=await client.from('media_items').select(COLS).eq('status','active').eq('id',id).maybeSingle();
    if(error) throw error;
    return data || null;
  }
  async function readPlaylist(client,id) {
    if (!UUID.test(String(id))) throw Error('Invalid playlist');
    const {data,error}=await client.from('playlists').select('id,title,description,owner_id,is_public').eq('id',id).maybeSingle();
    if(error) throw error;
    if(!data) return null;
    const items=await client.from('playlist_items').select('position,added_at,media_items('+COLS+')').eq('playlist_id',id).order('position').order('added_at');
    if(items.error) throw items.error;
    return {playlist:data,tracks:(items.data||[]).map(x=>x.media_items).filter(x=>x && x.status==='active')};
  }
  if(typeof module!=='undefined' && module.exports){module.exports={parseRoute,shareUrl,readTrack,readPlaylist};return;}
  const $=id=>document.getElementById(id);
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  const btn=(txt,fn)=>{const b=el('button',txt,'rounded-xl border border-surface-border px-3 py-2 text-xs font-bold text-ink');b.type='button';b.onclick=fn;return b;};
  const Z=()=>window.ZR;
  const user=()=>Z()?.user();
  const client=()=>Z()?.sb();
  const toast=msg=>window.app?.showToast(msg);
  let version=0, currentMedia=null;
  function active(token){return token===version;}
  function boxMessage(box,msg,retry){box.replaceChildren(el('p',msg,'p-3 text-sm text-text-muted'));if(retry)box.append(btn('Retry',retry));}
  async function share(kind,id,title){
    let url;
    try{url=shareUrl(kind,id);}catch{return toast('This item does not have a shareable published link.');}
    if(navigator.share){try{await navigator.share({title:title||'ZetuRoots',text:'Discover on ZetuRoots',url});return;}catch(e){if(e.name==='AbortError')return;}}
    try{await navigator.clipboard.writeText(url);toast('Link copied.');}
    catch{window.prompt('Copy this ZetuRoots link:',url);}
  }
  function signIn(){window.app.navigate('login');}
  function play(list,i=0){if(list.length)Z().play(i,list);else toast('No published tracks to play.');}
  function trackRows(box,list,remove){
    list.forEach((m,i)=>{
      const row=el('div',null,'surface-card rounded-xl p-3 flex flex-wrap items-center gap-2');
      const label=el('div',null,'min-w-0 flex-1');label.append(el('strong',m.title,'block text-sm text-ink'),el('p',m.artist_name||m.provider,'text-xs text-text-muted'));
      row.append(label,btn('Play',()=>play(list,i)),btn('Share',()=>share('track',m.id,m.title)),btn('Add to playlist',()=>choosePlaylist(m)));
      if(remove)row.append(btn('Remove',()=>remove(m)));
      box.append(row);
    });
  }
  async function listPlaylists(mineOnly=false){
    const u=user();
    if(mineOnly&&!u)return [];
    let q=client().from('playlists').select('id,title,description,owner_id,is_public');
    if(mineOnly)q=q.eq('owner_id',u.id);
    const {data,error}=await q.order('created_at',{ascending:false}).limit(100);
    if(error)throw error;
    return data||[];
  }
  async function choosePlaylist(m){
    const u=user();
    if(!u){toast('Sign in to save music to a playlist.');return signIn();}
    const old=$('zr-playlist-picker');if(old)old.remove();
    const panel=el('div',null,'fixed bottom-24 left-2 right-2 sm:left-auto sm:w-96 z-[100] surface-card rounded-2xl p-4 border border-primary-gold/40 shadow-xl space-y-2');
    panel.id='zr-playlist-picker';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Save to playlist');
    panel.append(el('h3','Save '+m.title,'font-bold text-ink'),btn('Close',()=>panel.remove()));
    const body=el('div','Loading playlists…','space-y-2 text-sm');panel.append(body);document.body.append(panel);
    try{
      const list=await listPlaylists(true);
      if(user()?.id!==u.id||!panel.isConnected){panel.remove();return;}
      body.replaceChildren();
      if(!list.length)body.append(el('p','Create a playlist first.','text-text-muted'));
      for(const p of list){
        const b=btn(p.title,async()=>{
          if(user()?.id!==u.id)return panel.remove();
          b.disabled=true;
          try{const {error}=await client().from('playlist_items').insert({playlist_id:p.id,media_id:m.id});
            if(error&&error.code!=='23505')throw error;
            toast(error?'Already saved in this playlist.':'Saved to playlist.');panel.remove();
          }catch{toast('Could not save the track. Try again.');b.disabled=false;}
        });body.append(b);
      }
      body.append(btn('Manage playlists',()=>{panel.remove();window.app.navigate('playlists');}));
    }catch{boxMessage(body,'Could not load your playlists.',()=>{panel.remove();choosePlaylist(m);});}
  }
  async function renderPlaylists(){
    const grid=$('playlists-grid-container');if(!grid)return;
    const token=++version,u=user(),section=$('playlist-detail-section');
    if(section)section.classList.add('hidden');
    if(!client())return boxMessage(grid,'Connecting to your music library…');
    boxMessage(grid,'Loading playlists…');
    try{
      const list=await listPlaylists();if(!active(token)||user()?.id!==u?.id)return;
      grid.replaceChildren();
      const toolbar=el('div',null,'col-span-full surface-card rounded-xl p-4 space-y-2');
      if(u){
        const form=el('form',null,'flex flex-wrap gap-2'),input=el('input');input.type='text';input.placeholder='New playlist name';input.setAttribute('aria-label','New playlist name');input.maxLength=100;input.required=true;input.className='flex-1 rounded-xl border border-surface-border bg-surface px-3 py-2 text-sm text-ink';
        const submit=btn('Create private playlist',()=>{});submit.type='submit';form.append(input,submit);
        form.onsubmit=async e=>{e.preventDefault();const title=input.value.trim();if(!title||user()?.id!==u.id)return;submit.disabled=true;
          try{const {error}=await client().from('playlists').insert({title,owner_id:u.id,is_public:false});if(error)throw error;toast('Private playlist created.');renderPlaylists();}
          catch{toast('Could not create your playlist.');submit.disabled=false;}};
        toolbar.append(form,el('p','New playlists are private by default.','text-xs text-text-muted'));
      }else toolbar.append(btn('Sign in to create playlists',signIn));
      grid.append(toolbar);
      const groups=[['Your playlists',list.filter(p=>u&&p.owner_id===u.id)],['Community playlists',list.filter(p=>p.is_public&&(!u||p.owner_id!==u.id))]];
      for(const [label,items] of groups){
        if(label==='Your playlists'&&!u)continue;
        grid.append(el('h3',label,'col-span-full font-bold text-ink'));
        if(!items.length)grid.append(el('p','No playlists yet.','col-span-full text-sm text-text-muted'));
        for(const p of items){
          const card=el('div',null,'surface-card rounded-xl p-4 space-y-2');card.append(el('h4',p.title,'font-bold text-ink'),el('p',p.is_public?'Public playlist':'Private playlist','text-xs text-text-muted'));
          if(p.description)card.append(el('p',p.description,'text-sm text-text-muted'));
          card.append(btn('Open playlist',()=>window.app.navigate('playlist-'+p.id)));
          if(p.is_public)card.append(btn('Share',()=>share('playlist',p.id,p.title)));
          grid.append(card);
        }
      }
    }catch{if(active(token))boxMessage(grid,'Could not load playlists.',renderPlaylists);}
  }
  async function renderDetail(route){
    const root=$('zr-shared-content');if(!root)return;
    const token=++version;boxMessage(root,'Loading published content…');
    if(!client())return;
    try{
      if(route.kind==='track'){
        const m=await readTrack(client(),route.id);if(!active(token))return;
        if(!m)return boxMessage(root,'This track is unavailable or no longer published.');
        root.replaceChildren(el('h1',m.title,'font-display font-black text-2xl text-ink'),el('p',(m.artist_name||'')+' · '+m.provider,'text-sm text-text-muted'));
        trackRows(root,[m]);
        if(m.added_by&&UUID.test(m.added_by))root.append(btn('View contributor',()=>window.app.navigate('artist-'+m.added_by)));
      }else if(route.kind==='artist'){
        const a=await client().from('artist_directory').select('id,display_name,county,links,plays').eq('id',route.id).maybeSingle();
        if(a.error)throw a.error;if(!active(token))return;
        if(!a.data)return boxMessage(root,'This contributor is unavailable.');
        const tracks=await client().from('media_items').select(COLS).eq('added_by',route.id).eq('status','active').order('plays',{ascending:false}).limit(100);
        if(tracks.error)throw tracks.error;if(!active(token))return;
        root.replaceChildren(el('h1',a.data.display_name,'font-display font-black text-2xl text-ink'),el('p','Catalogue contributor · '+(a.data.county||'County not specified'),'text-sm text-text-muted'),btn('Share profile',()=>share('artist',route.id,a.data.display_name)));
        root.append(el('p','Published links attributed to this contributor; not proof of artist identity or ownership.','text-xs text-text-muted'));
        const u=user();
        if(!u||u.id!==route.id){
          const follow=btn('Follow',async()=>{
            const me=user();if(!me)return signIn();
            follow.disabled=true;
            try{
              const {error}=await client().from('follows').insert({follower_id:me.id,followee_id:route.id});
              if(error&&error.code!=='23505')throw error;
              toast(error?'Already following.':'Following contributor.');
              follow.textContent='Following';
            }catch{toast('Could not follow this contributor.');follow.disabled=false;}
          });
          root.append(follow,btn('Message',()=>{if(!user())return signIn();if(Z().startDm)return Z().startDm(route.id).catch(()=>toast('Could not open messaging.'));toast('Messaging is unavailable.');}));
        }
        trackRows(root,tracks.data||[]);
        if(!(tracks.data||[]).length)root.append(el('p','No published tracks.','text-sm text-text-muted'));
      }else if(route.kind==='playlist'){
        const result=await readPlaylist(client(),route.id);if(!active(token))return;
        if(!result)return boxMessage(root,'This playlist is private, unavailable or no longer exists.');
        const {playlist:p,tracks}=result,owner=user()?.id===p.owner_id;
        root.replaceChildren(el('h1',p.title,'font-display font-black text-2xl text-ink'),el('p',p.is_public?'Public playlist':'Private playlist','text-sm text-text-muted'));
        if(p.description)root.append(el('p',p.description,'text-sm text-text-muted'));
        root.append(btn('Play all',()=>play(tracks)));
        if(p.is_public)root.append(btn('Share playlist',()=>share('playlist',p.id,p.title)));
        if(owner){
          const b=btn(p.is_public?'Make private':'Make public',async()=>{
            if(user()?.id!==p.owner_id)return;b.disabled=true;
            try{const {error}=await client().from('playlists').update({is_public:!p.is_public}).eq('id',p.id).eq('owner_id',p.owner_id).select('id').single();if(error)throw error;renderDetail(route);}
            catch{toast('Could not change playlist visibility.');b.disabled=false;}
          });root.append(b);
        }
        trackRows(root,tracks,owner?async m=>{
          if(user()?.id!==p.owner_id)return;
          try{const {error}=await client().from('playlist_items').delete().eq('playlist_id',p.id).eq('media_id',m.id);if(error)throw error;renderDetail(route);}
          catch{toast('Could not remove the track.');}
        }:null);
        if(!tracks.length)root.append(el('p','No published tracks in this playlist yet.','text-sm text-text-muted'),btn('Find music',()=>window.app.navigate('search')));
      }
    }catch{if(active(token))boxMessage(root,'Content could not be loaded. Check your connection.',()=>renderDetail(route));}
  }
  function refresh(){
    const app=window.app;if(!app)return;
    ++version;
    const route=app.routeInfo;
    if(route?.kind)renderDetail(route);
    else if(app.currentView==='playlists')renderPlaylists();
    else if(app.currentView==='liked-songs'){
      const root=$('liked-songs-container');if(root)boxMessage(root,'Account-synced likes are not available yet. Save songs to a private playlist instead.');
      const subtitle=$('liked-songs-subtitle');if(subtitle)subtitle.textContent='Use private playlists to save music';
    }else if(app.currentView==='library'){
      const stat=$('lib-stat-liked');if(stat)stat.textContent='Use private playlists to save music';
    }
  }
  function start(){
    refresh();
    if(DYNAMIC.includes(window.app?.currentView))window.app.navigate(window.app.currentView,{replace:true});
    document.addEventListener('zr:auth',()=>{ $('zr-playlist-picker')?.remove();refresh(); });
    document.addEventListener('zr:play',event=>{
      currentMedia=event.detail;
      const player=$('zr-player');if(!player)return;
      let actions=$('zr-player-library-actions');
      if(!actions){actions=el('div',null,'flex gap-2 pt-2');actions.id='zr-player-library-actions';player.append(actions);}
      actions.replaceChildren(btn('Share',()=>share('track',currentMedia.id,currentMedia.title)),btn('Save to playlist',()=>choosePlaylist(currentMedia)),btn('Track details',()=>window.app.navigate('track-'+currentMedia.id)));
    });
  }
  async function openArtist(value){
    if(UUID.test(String(value)))return window.app.navigate('artist-'+value);
    if(!client())return toast('The catalogue is still connecting.');
    try{
      const {data,error}=await client().from('artist_directory').select('id').eq('display_name',String(value).trim()).limit(2);
      if(error)throw error;
      if(data?.length===1)return window.app.navigate('artist-'+data[0].id);
      toast(data?.length?'Multiple contributors share this name. Choose one in Artists.':'No matching contributor profile found.');
      window.app.navigate('artists');
    }catch{toast('Could not load contributor profile.');}
  }
  window.ZRLibrary={parseRoute,shareUrl,share,refresh,choosePlaylist,openArtist};
  document.addEventListener('zr:ready',()=>setTimeout(start,0),{once:true});
})();