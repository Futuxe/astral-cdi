// Standalone browser regression check. See docs/device-blocks.md.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
 const errors=[];
 const page=await b.newPage({viewport:{width:1270,height:790}});
 page.setDefaultTimeout(7500);
 page.on('pageerror',e=>errors.push(String(e)));
 const op=(name)=>page.locator('[data-op="'+name+'"]');
 const shot=async n=>{if(process.env.DEVICE_SCREENSHOTS)await page.screenshot({path:'graph-'+n+'.png'});};
 const name=(n)=>page.getByRole('button',{name:n,exact:true});
 const status=t=>page.locator('footer').getByText(t,{exact:false}).first().waitFor();
 const pick=id=>page.locator('aside [data-id="'+id+'"]');
 await page.goto('http://127.0.0.1:9721/preview/test');
 await status('Select a device'); await shot('start');
 await name('Try a demo').click();
 await status('Demo connected'); await shot('demo');
 await page.locator('[data-action=close]').click();await op('cancel').click();
 await status('Cancelled.'); await page.locator('[data-action=close]').click(); await op('confirm').click();
 await status('is closed'); await op('reset').click(); await status('reset.');
 await pick('demo.fan').dragTo(page.locator('.db-map'));
 await page.locator('input[name=name]').fill('Ceiling fan');
 await name('Attach block').click();await status('Block attached');
 await page.locator('[data-action=on]').click(); await op('confirm').click(); await status('is on');
 await op('edit').click();await page.locator('input[name=name]').fill('Studio door');await name('Save block').click();
 await status('in use');await page.locator('input[name=name]').fill('Fan');await name('Save block').click();await status('updated');
 await op('detach').click();await status('detached');
 await pick('demo.sensor').focus();await page.keyboard.press('Enter');await name('Attach block').click();await status('Block attached');
 await page.locator('[data-id="demo.door"]').first().click();await page.locator('[data-action=close]').click();
 const res=await page.request.get('http://127.0.0.1:9721/devices');const snap=await res.json();
 await page.request.post('http://127.0.0.1:9721/devices',{data:{op:'detach',entity:'demo.door',revision:snap.revision}});
 await op('confirm').click();await status('board changed');
 await op('refresh').click();await status('Select a device');
 await op('live').click();await page.getByText('Connect a Raspberry Pi').waitFor();
 await page.goto('http://127.0.0.1:9721/preview/live');await status('Select a device');await name('Try a demo').click();await status('Demo connected');
 await op('live').click();await pick('cover.garage').click();assert.equal(await page.locator('img').count(),0);
 await page.locator('select').selectOption('binary_sensor.beam');await page.getByRole('checkbox').check();await name('Attach block').click();
 await status('Block attached');await shot('live');
 await page.locator('[data-action=close]').click(); await page.getByText(/Check that the doorway/).waitFor();
 await op('confirm').click();await status('Sent close');
 for(const [w,h] of [[1000,700],[860,680],[390,844]]){
   await page.setViewportSize({width:w,height:h}); await page.waitForTimeout(100);
   await shot('s'+w);
   const widths=await page.locator('dialog').evaluate(n=>[n.scrollWidth,n.clientWidth]);
   assert.equal(widths[0],widths[1]);
 }
 await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);console.log('PASS simulator, drag, keyboard, edit, duplicate name, detach, stale confirmation, setup, mock live connection, escape, 4 layouts');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)})