const fs=require('fs'),vm=require('vm'),http=require('http');const D=require('path').join(__dirname,'..','..')+'/';
class Range{constructor(s,r,c,n=1,m=1){Object.assign(this,{s,r,c,n,m})}
 getValues(){let o=[];for(let i=0;i<this.n;i++){let row=[];for(let j=0;j<this.m;j++)row.push((this.s.d[this.r-1+i]||[])[this.c-1+j]??'');o.push(row)}return o}
 getValue(){return this.getValues()[0][0]}
 setValues(v){v.forEach((row,i)=>row.forEach((x,j)=>{const R=this.r-1+i;(this.s.d[R]=this.s.d[R]||[])[this.c-1+j]=x}));return this}
 setValue(v){return this.setValues([[v]])} clearContent(){for(let i=0;i<this.n;i++)this.s.d[this.r-1+i]=[];return this}
 setFontWeight(){return this} setNumberFormat(){return this} getRow(){return this.r}
 createTextFinder(t){const me=this;return{matchEntireCell(){return this},findNext(){const v=me.getValues();for(let i=0;i<v.length;i++)if(String(v[i][0]).toLowerCase()===t.toLowerCase())return new Range(me.s,me.r+i,me.c);return null}}}}
class Sheet{constructor(){this.d=[]}getLastRow(){let l=0;this.d.forEach((r,i)=>{if(r&&r.some(x=>x!==''&&x!=null))l=i+1});return l}
 getMaxRows(){return 1000}getRange(r,c,n,m){return new Range(this,r,c,n,m)}setFrozenRows(){}
 appendRow(v){if(ctl.failAppend>0){ctl.failAppend--;throw new Error('Service Spreadsheets failed (simulated)')}this.d[this.getLastRow()]=v.slice()}
 getDataRange(){return new Range(this,1,1,Math.max(1,this.getLastRow()),Math.max(...this.d.map(r=>(r||[]).length),1))}}
const ctl={failAppend:0,down:false,slowAfter:false};const sheets={},props={};
const ss={getSheetByName:n=>sheets[n]||null,insertSheet:n=>sheets[n]=new Sheet()};
const out=s=>({s,setMimeType(){return this},downloadAsFile(){return this}});
const g={SpreadsheetApp:{getActive:()=>ss},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>{props[k]=v}})},
LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},ContentService:{createTextOutput:out,MimeType:{JSON:1,CSV:2}},
Utilities:{getUuid:()=>require('crypto').randomUUID(),formatDate:d=>d.toISOString()},Session:{getScriptTimeZone:()=>''},Logger:{log(){}},Date,JSON,console,ScriptApp:{getService:()=>({getUrl:()=>'/exec'})}};
vm.createContext(g);vm.runInContext(fs.readFileSync(D+'Code.gs','utf8'),g);if(process.env.V1)require('fs');g.setup();
const rd=f=>fs.readFileSync(D+f,'utf8');
g.HtmlService={createTemplateFromFile:()=>{const t={evaluate(){return{setTitle(){return this},addMetaTag(){return this},boot:t.boot}}};return t}};const html=k=>rd('Index.html').replace("<?!= include('Styles'); ?>",()=>rd('Styles.html')).replace("<?!= include('App'); ?>",()=>rd('App.html')).replace('<?!= boot ?>',()=>g.serveApp_(k).boot)
 .replace(/<script crossorigin src="[^"]*react-dom[^"]*"><\/script>/,'').replace(/<script crossorigin src="[^"]*react\.[^"]*"><\/script>/,'<script src="/react.js"></script>');
const srv=http.createServer((q,r)=>{const u=new URL(q.url,'http://x');
 if(u.pathname==='/react.js')return r.end(fs.readFileSync(__dirname+'/react.js'));
 if(q.method==='POST'){let b='';q.on('data',c=>b+=c).on('end',()=>{const x=g.doPost({postData:{contents:b}}).s;if(ctl.lostReply>0){ctl.lostReply--;return q.socket.destroy()}r.end(x)});return}
 r.setHeader('content-type','text/html');r.end(html(u.searchParams.get('k')))});
const rows=()=>{const[h,...b]=sheets.Events.d;return b.filter(x=>x&&x.length).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])))};
module.exports={srv,ctl,rows,props,sheets,g};
