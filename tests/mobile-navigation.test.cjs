/* Real browser, empty catalogue and unavailable backend; no live API calls. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
(async () => {
  const server = http.createServer((req,res)=>{
    const url = new URL(req.url,'http://localhost');
    const file = path.resolve(ROOT, '.'+(url.pathname==='/'?'/index.html':url.pathname));
    if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
    res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('crash',()=>errors.push('Browser renderer crashed'));
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.goto(origin);
    await page.waitForFunction(()=>!!window.app);
    assert.equal(await page.evaluate(()=>window.app.tracks.length),0);
    assert.equal(await page.evaluate(()=>window.app.currentView),'home');
    const go=async view=>{
      const button=page.locator('button.nav-tab-btn[data-view="'+view+'"]');
      // Use a physical touchscreen tap at the verified visible target, as on Android.
      const target=await button.evaluate(b=>{const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,hit:b.contains(document.elementFromPoint(x,y))};});
      assert.ok(target.hit,'Navigation target obstructed: '+view+' '+JSON.stringify(target));
      await page.touchscreen.tap(target.x,target.y);
      await page.waitForFunction(v=>window.app.currentView===v,view);
      assert.equal(await page.locator('#view-'+view).evaluate(e=>e.classList.contains('hidden')),false);
    };
    // Verify geometry AND browser hit-testing, not forced or scripted navigation.
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});
      const geometry=await page.evaluate(()=>{
        const nav=document.querySelector('.bottom-nav-bar'),player=document.getElementById('mini-player');
        const n=nav.getBoundingClientRect(),p=player.getBoundingClientRect();
        return {navTop:n.top,playerBottom:p.bottom,navBottom:n.bottom,viewport:innerHeight,
          hits:[...nav.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})};
      });
      assert.ok(geometry.playerBottom<=geometry.navTop+1,JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.navBottom-geometry.viewport)<=1,JSON.stringify(geometry));
      assert.ok(geometry.hits.every(Boolean),JSON.stringify(geometry));
      await go('explore');
      await go('channels');
      await go('about');
      await go('library');
      await go('home');
      console.log('PASS mobile touch targets at '+width+'px');
    }
    await page.setViewportSize({width:390,height:844});
    await go('explore');
    await go('library');
    await go('home');
    await page.locator('#header-signin-btn').click();
    assert.equal(await page.locator('#login-modal').evaluate(e=>e.classList.contains('open')),true);
    await page.evaluate(()=>window.app.closeLoginModal());
    await page.evaluate(()=>{window.__playCalls=0;const a=window.app.audio;const old=a.togglePlay.bind(a);a.togglePlay=()=>{window.__playCalls++;return old();};});
    // Fixed controls must be physically tappable without scrolling the document.
    const playTarget=await page.locator('#mini-player-play-btn').evaluate(b=>{
      const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {x,y,hit:b.contains(document.elementFromPoint(x,y))};
    });
    assert.ok(playTarget.hit,'Player control obstructed: '+JSON.stringify(playTarget));
    await page.touchscreen.tap(playTarget.x,playTarget.y);
    assert.equal(await page.evaluate(()=>window.__playCalls),1,'One tap must trigger exactly one playback action');
    assert.match(await page.locator('#app-toast').textContent(),/Choose a published track/);
    assert.equal(await page.evaluate(()=>window.app.audio.isPlaying),false);
    await page.evaluate(()=>window.app.navigate('toppers'));
    assert.equal(await page.evaluate(()=>window.app.currentView),'toppers');
    assert.deepEqual(errors,[]);
    console.log('PASS mobile navigation, sign-in modal, empty music player, Top 100 with empty catalogue');
  } finally {
    if(browser)await browser.close();
    await new Promise(r=>server.close(r));
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
