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
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.goto(origin);
    await page.waitForFunction(()=>!!window.app);
    assert.equal(await page.evaluate(()=>window.app.tracks.length),0);
    assert.equal(await page.evaluate(()=>window.app.currentView),'home');
    const go=async view=>{
      await page.locator('button.nav-tab-btn[data-view="'+view+'"]').click();
      await page.waitForFunction(v=>window.app.currentView===v,view);
      assert.equal(await page.locator('#view-'+view).evaluate(e=>e.classList.contains('hidden')),false);
    };
    await go('explore');
    await go('library');
    await go('home');
    await page.locator('#header-signin-btn').click();
    assert.equal(await page.locator('#login-modal').evaluate(e=>e.classList.contains('open')),true);
    await page.evaluate(()=>window.app.closeLoginModal());
    await page.locator('#mini-player-play-btn').click();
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
