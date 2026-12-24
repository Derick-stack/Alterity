// Meridian appears in place of the old name NADIR, and Today works offline.
const { chromium } = require('playwright');
let fails=0; const ok=(c,m,x='')=>{console.log((c?'PASS ':'FAIL ')+m+(c?'':' — '+x)); if(!c) fails++;};
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ reducedMotion:'reduce' });
  await ctx.addInitScript(()=>{ if(!localStorage.getItem('lassitude')){ localStorage.setItem('lassitude',JSON.stringify({onboarding:{completed:true,skipped:true,startedAt:1}})); localStorage.setItem('lassitude-nadir-welcomed','1'); localStorage.setItem('alterity-folds',JSON.stringify({'home-more':'open'})); localStorage.setItem('lassitude-nadir-chat',JSON.stringify([{role:'assistant',text:"Hi, I'm NADIR, your coach.",at:Date.now()},{role:'user',text:'hello',at:Date.now()}])); }});
  const p = await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/index.html',{waitUntil:'networkidle'});
  const log = await p.textContent('[data-nadir-log]');
  ok(/I'm Meridian/.test(log) && !/NADIR/.test(log), 'old saved chat shows Meridian', log.slice(0,80));
  ok((await p.textContent('#nadir-title'))==='Meridian coach', 'heading says Meridian');
  ok(!/NADIR/.test(await p.locator('body').innerText()), 'no NADIR anywhere on Today');
  await p.evaluate(()=>navigator.serviceWorker.ready); await p.reload({waitUntil:'networkidle'});
  ok(await p.evaluate(()=>!!navigator.serviceWorker.controller), 'service worker in control');
  await ctx.setOffline(true); await p.reload(); ok((await p.textContent('#nadir-title'))==='Meridian coach','still loads offline');
  ok(errs.length===0,'no errors',errs.join('|'));
  await b.close(); console.log(fails?fails+' FAILED':'ALL PASS');
})();
