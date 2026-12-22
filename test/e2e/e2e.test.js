const {chromium}=require('playwright');const {srv,ctl,rows,props,sheets,g}=require('./server.js');
const sl=ms=>new Promise(r=>setTimeout(r,ms));let bad=0;const T=(n,got,want)=>{const o=want instanceof RegExp?want.test(got):JSON.stringify(got)===JSON.stringify(want);if(!o)bad++;console.log((o?'ok   ':'FAIL ')+n+(o?'':'  got '+JSON.stringify(got)))};
const U='http://localhost:8097/';const one=s=>s.replace(/\n/g,' | ');
(async()=>{await new Promise(r=>srv.listen(8097,r));const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox']});
const T0=Date.now()-6*3600e3;
const ctx=()=>b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,timezoneId:'America/Los_Angeles',hasTouch:true});
async function open(c,who,t){const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>{bad++;console.log('PAGEERROR',e.message)});await p.clock.install({time:new Date(t)});await p.goto(U+'?k='+(props['KEY_'+who]||who));await sl(500);return p}
const loc=t=>new Date(t).toLocaleString('sv',{timeZone:'America/Los_Angeles'}).replace(' ','T').slice(0,16);
let A=await ctx();let a=await open(A,'p1',T0);
const dob=loc(T0-1.2*864e5).slice(0,10);
await a.fill('.sheet input >> nth=0','Baby');await a.fill('input[type=date] >> nth=0',dob);await a.click('.sheet >> text=Save');await sl(500);
let B=await ctx();const p2=await open(B,'p2',T0);
await a.click('.big:has-text("Bottle")');T('early presets',one(await a.locator('.sheet .chips >> nth=0').innerText()),/^5 ml \| 10 ml \| 15 ml \| 30 ml \| Skip/);await a.screenshot({path:__dirname+'/shots/n_bottle.png'});await a.click('.sheet .chip >> nth=2');await sl(500);
T('bottle stored, not deleted',rows().map(r=>[r.quantityMl,r.deleted,r.loggedBy]),[['15','FALSE','p1']]);
await p2.clock.fastForward(46000);await sl(500);T('other parent sees it',one(await p2.locator('.strip').innerText()),/bottle · 15 ml/);
await a.click('.big:has-text("Sleep")');await sl(500);
// iPhone forgets everything
await A.close();A=await ctx();a=await open(A,'p1',T0+20*60000);
T('storage wiped: timer correct, no sign-in',await a.locator('.timer-elapsed').innerText(),/^(19:5|20:0)\d$/);
if(await a.locator('.sheet').count()){T('no setup prompt after wipe',1,0)}
await a.click('text=Woke up');await sl(500);
let n=rows().length;await A.setOffline(true);for(const k of['Wet','Dirty','Mixed','Wet','Dirty']){await a.click('.big:has-text("Diaper")');await a.click(`.sheet >> text=${k}`);await sl(150)}
await sl(300);T('unsaved banner',await a.locator('.unsaved').innerText(),/5 entries are only on this phone/);await a.screenshot({path:__dirname+'/shots/n_offline.png'});
await A.setOffline(false);await sl(1500);T('offline five saved once',[rows().length-n,await a.locator('.unsaved').count()],[5,0]);
n=rows().length;ctl.lostReply=1;await a.click('.big:has-text("Vitamin D")');await sl(500);await a.click('text=UNDO');await sl(300);await a.clock.fastForward(46000);await sl(1200);
T('lost reply + undo -> one row, deleted',rows().slice(n).map(r=>r.deleted),['TRUE']);
n=rows().length;ctl.failAppend=1;await a.click('text=Bath');await sl(700);T('failed save is held + shown',[rows().length-n,await a.locator('.unsaved').count()],[0,1]);await a.clock.fastForward(11000);await sl(900);T('then saved',[rows().length-n,await a.locator('.unsaved').count()],[1,0]);
await a.click('.big:has-text("Vitamin D")');await sl(500);n=rows().length;await a.click('.big:has-text("Vitamin D")');T('second vitamin D warns',await a.locator('.sheet').innerText(),/already given today[\s\S]*Parent 1 logged it/);await a.click("text=Don't log");T('none added',rows().length-n,0);
// forgotten timer
await a.click('.big:has-text("Nurse")');await a.click('.sheet >> text=Left');await a.clock.fastForward(2*3600e3);await sl(400);await a.click('.timer .tbtn.primary');await sl(500);
const row=a.locator('.rowitem:has-text("Nursed")').first();await row.click();await a.fill('.sheet input[type=number] >> nth=0','10');await a.fill('.sheet input[type=number] >> nth=1','5');await a.screenshot({path:__dirname+'/shots/n_edit.png'});await a.click('.sheet >> text=Save');await sl(500);
T('forgotten timer corrected',one(await row.innerText()),/Nursed · 15m \| L→R/);
await a.click('.big:has-text("Nurse")');T('suggests next side',await a.locator('.sheet').innerText(),/Left · next/);await a.click('.sheet >> text=Left');await a.clock.fastForward(10*60000);await sl(300);await a.click('.timer >> text=Pause');await a.clock.fastForward(20*60000);await sl(300);await a.click('.timer .tbtn.primary');await sl(500);await a.click('text=UNDO');await sl(500);T('pause/done/undo',await a.locator('.timer-elapsed').innerText(),/^10:0\d$/);await a.click('.timer .tbtn.primary');await sl(500);
// start, switch, undo quickly
n=rows().length;await a.click('.big:has-text("Nurse")');await a.click('.sheet >> text=Right');await sl(1300);await a.click('text=Switch side');await sl(400);await a.click('text=UNDO');await sl(600);T('start+switch+undo removes timer',[rows()[n].deleted,await a.locator('.timer').count()],['TRUE',0]);
// stale edit
const now=await a.evaluate(()=>Date.now());await p2.close();const q=await open(B,'p2',now+60000);
const edit=async(p,v)=>{await p.locator('.rowitem:has-text("Bottle")').first().click();await p.fill('.sheet input[type=number]',v);await p.click('.sheet >> text=Save');await sl(500)};
await A.setOffline(true);await edit(a,'20');await edit(q,'25');await A.setOffline(false);await sl(1200);T('newest edit wins',rows().find(r=>r.type==='feed_bottle').quantityMl,'25');
await A.setOffline(false);await a.clock.fastForward(11000);await sl(900);T('phone A shows it too',one(await a.locator('.rowitem:has-text("Bottle")').first().innerText()),/25 ml/);
// earlier, med, temp, past sleep, past nursing
await a.click('.big:has-text("Diaper")');await a.click('.sheet >> text=1h');await a.click('.sheet >> text=Wet');await sl(400);T('logged 1h ago',Math.round((await a.evaluate(()=>Date.now())-Date.parse(rows().at(-1).startedAt))/60000),60);
for(let i=0;i<2;i++){await a.click('.more-row >> text=Med');if(i){await a.click('.sheet .chip >> nth=0');T('last dose shown',await a.locator('.sheet .alert').innerText(),/Last given .* by Parent 1, 0.3 ml/);await a.click('.scrim',{position:{x:9,y:9}})}else{await a.fill('.sheet input >> nth=0','Drops');await a.fill('.sheet input >> nth=1','0.3 ml');await a.click('.sheet .btn.primary');await sl(500)}}
await a.click('.more-row >> text=Temp');await a.fill('.sheet input[type=number]','100.4');await a.click('.sheet .btn.primary');await sl(300);T('fever alert',await a.locator('.sheet').innerText(),/Call the pediatrician now/);await a.screenshot({path:__dirname+'/shots/n_fever.png'});await a.click('.sheet .btn');
await a.click('text=+ Past sleep');await a.click('.sheet .btn.primary');await sl(400);T('past sleep',rows().at(-1).type+(!!rows().at(-1).endedAt),'sleeptrue');
await a.click('text=+ Past nursing');await a.fill('.sheet input[type=number] >> nth=1','7');await a.click('.sheet .btn.primary');await sl(400);T('past nursing',one(await a.locator('.rowitem:has-text("Nursed · 7m")').first().innerText()),/R/);
await sl(200);await a.evaluate(()=>scrollTo(0,0));await a.clock.fastForward(7000);await sl(200);await a.screenshot({path:__dirname+'/shots/n_log.png'});await a.click('.nav >> text=24 hours');await sl(200);await a.screenshot({path:__dirname+'/shots/n_day.png',fullPage:true});
await a.click('[aria-label=Earlier]');T('past day',await a.locator('.daynav').innerText(),/Yesterday/);await a.close();
// just after midnight
const m=new Date(loc(now+864e5).slice(0,10)+'T00:20:00-08:00');const mid=await open(A,'p1',+m);await mid.click('.nav >> text=24 hours');T('12:20am still has data',one(await mid.locator('.stats').innerText()),/^[1-9]/);await mid.close();
// caregiver
const C=await ctx();const c=await open(C,'care',now+3600e3);T('no setup prompt for caregiver',await c.locator('.sheet').count(),0);
await c.click('.big:has-text("Diaper")');await c.click('.sheet >> text=Wet');await sl(500);T('stamped as caregiver',rows().at(-1).loggedBy,'care');
T('parent entries locked',await c.locator('.rowitem:has-text("Bottle")').first().isDisabled(),true);T('own entry editable',await c.locator('.rowitem').first().isDisabled(),false);
await c.click('.nav >> text=Settings');T('limited settings',await c.locator('.shell').innerText().then(s=>/Export|JSON|Baby|Guide/.test(s)),false);
const K=props.KEY_care,post=ops=>JSON.parse(g.doPost({postData:{contents:JSON.stringify({token:K,rev:'0',ops})}}).s).results[0].error;
const bid=rows()[0].id;T('server blocks settings/import/delete/export',[post([{kind:'setSettings',entries:{}}]),post([{kind:'importGuide',rows:[]}]),post([{kind:'deleteEvent',id:bid}]),JSON.parse(g.doGet({parameter:{action:'export',token:K}}).s).error],['forbidden','forbidden','forbidden','forbidden']);
await q.close();const q2=await open(B,'p2',now+3600e3);await q2.click('.big:has-text("Sleep")');await sl(500);await c.click('.nav >> text=Log');await c.clock.fastForward(46000);await sl(600);await c.click('text=Woke up');await sl(500);T('caregiver can stop a parent timer',!!rows().at(-1).endedAt,true);
g.replaceKey_('care');await c.clock.fastForward(46000);await sl(700);T('revoked: locked and data cleared',[/turned off/.test(await c.locator('body').innerText()),await c.evaluate(()=>localStorage.nw_cache||null)],[true,null]);
await c.fill('input','https://x/exec?k='+props.KEY_care);await c.click('text=Continue');await sl(600);T('new link works when pasted',await c.locator('.strip').count(),1);
// v1 repair
const H=sheets.Events.d[0];const mk=(id,e)=>H.map(k=>({id,type:'diaper',createdAt:'2026-12-01T00:00:00Z',editedAt:e,deleted:'TRUE'})[k]??'');sheets.Events.d.push(mk('r1','2026-12-01T00:00:00Z'),mk('r2','2026-12-01T00:05:00Z'));props.DATA_VERSION='1';g.migrate();T('v1 repair restores only untouched rows',rows().slice(-2).map(r=>r.deleted),['FALSE','TRUE']);
console.log(bad+' problems');await b.close();process.exit(bad?1:0)})().catch(e=>{console.error(e);process.exit(1)});
