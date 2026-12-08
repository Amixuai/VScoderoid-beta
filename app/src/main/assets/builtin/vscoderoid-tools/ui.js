'use strict';
function html(nonce, csp) {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'nonce-' + nonce + '\'; img-src data:;">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' + STYLE + '</head><body>' + BODY +
    '<script nonce="' + nonce + '">' + CLIENT + '</script></body></html>';
}
const STYLE = `<style>
*{box-sizing:border-box}
body{margin:0;padding:18px 16px 90px;font-family:var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);background:var(--vscode-editor-background)}
h1{margin:6px 0 4px;font-size:28px;letter-spacing:.5px;font-weight:800;text-transform:uppercase}
.sub{opacity:.75;margin-bottom:14px;font-size:14px}
.row{display:flex;gap:8px;align-items:center}
.search{flex:1;padding:11px 12px;border-radius:6px;border:1px solid var(--vscode-input-border,#555);background:var(--vscode-input-background);color:var(--vscode-input-foreground);font-size:15px}
button{font-family:inherit;font-size:14px;cursor:pointer;border-radius:4px;border:1px solid transparent;padding:8px 14px}
.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
.secondary{background:var(--vscode-button-secondaryBackground,#3a3d41);color:var(--vscode-button-secondaryForeground,#fff)}
.danger{background:#a1260d;color:#fff}
.icon{padding:9px 11px}
.tabs{display:flex;gap:4px;margin:16px 0 6px;border-bottom:1px solid var(--vscode-panel-border,#444);overflow-x:auto}
.tab{background:none;color:var(--vscode-foreground);opacity:.65;padding:10px 12px;border-radius:0;border-bottom:3px solid transparent;white-space:nowrap;font-size:15px}
.tab.on{opacity:1;font-weight:700;border-bottom-color:var(--vscode-focusBorder,#0e639c)}
.meta{font-size:12px;opacity:.65;margin:8px 0}
.card{display:flex;gap:12px;padding:14px 4px;border-bottom:1px solid var(--vscode-panel-border,#333)}
.logo{width:46px;height:46px;flex:none;display:flex;align-items:center;justify-content:center}
.logo svg{width:40px;height:40px}
.ini{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff}
.main{flex:1;min-width:0}
.top{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.name{font-size:20px;font-weight:700}
.tag{font-size:11px;padding:2px 7px;border-radius:5px;background:var(--vscode-badge-background,#4d4d4d);color:var(--vscode-badge-foreground,#fff)}
.desc{opacity:.8;font-size:14px;margin-top:2px}
.right{display:flex;flex-direction:column;align-items:flex-end;gap:6px;min-width:96px}
.ver{font-size:14px;opacity:.9}
.badge{font-size:13px;padding:4px 10px;border-radius:4px;color:#fff;white-space:nowrap}
.b-ready{background:#2e7d32}.b-installed{background:#546e7a}.b-update{background:#1565c0}.b-repair{background:#e65100}
.b-failed{background:#b71c1c}.b-unsupported{background:#555}.b-installing{background:#6a1b9a}
.warn{color:#ffb74d;font-size:12px;text-align:right}
.reason{font-size:12px;opacity:.7;margin-top:4px}
.acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.det{font-size:12px;opacity:.85;margin-top:8px;white-space:pre-wrap;word-break:break-word;font-family:var(--vscode-editor-font-family,monospace)}
.spin{display:inline-block;width:12px;height:12px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:s 1s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes s{to{transform:rotate(360deg)}}
#banner{display:none;margin:10px 0;padding:10px 12px;border-radius:6px;background:#5d4037;color:#fff;font-size:13px}
.pbar{height:6px;border-radius:3px;background:var(--vscode-panel-border,#444);overflow:hidden;margin-top:8px}
.pbar i{display:block;height:100%;background:#42a5f5;transition:width .3s}
.pbar.ind i{width:35%;animation:ind 1.2s ease-in-out infinite}
@keyframes ind{0%{margin-left:-35%}100%{margin-left:100%}}
.ptxt{font-size:12px;opacity:.85;margin-top:5px;word-break:break-word}
.last{font-size:11px;opacity:.6;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:var(--vscode-editor-font-family,monospace)}
.b-waiting{background:#546e7a}
#log{display:none;position:fixed;left:0;right:0;bottom:0;max-height:42vh;background:var(--vscode-editorWidget-background,#252526);border-top:1px solid var(--vscode-panel-border,#555);padding:8px 12px;z-index:5}
#log pre{margin:6px 0 0;overflow:auto;max-height:30vh;font-size:12px;white-space:pre-wrap;word-break:break-word}
#modal{display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9;align-items:center;justify-content:center;padding:18px}
#modal .box{background:var(--vscode-editorWidget-background,#252526);border:1px solid var(--vscode-panel-border,#555);border-radius:8px;padding:18px;max-width:520px;width:100%;max-height:80vh;overflow:auto}
#toast{position:fixed;left:12px;right:12px;top:10px;z-index:10;display:none;padding:12px;border-radius:6px;color:#fff}
</style>`;
const BODY = `
<div id="toast"></div>
<h1>Tools &amp; Runtimes</h1>
<div class="sub">Install and manage your development environment</div>
<div class="row"><input id="q" class="search" placeholder="Search languages, databases and tools..." autocomplete="off">
<button id="refresh" class="secondary icon" title="Refresh">&#x21bb;</button></div>
<div class="tabs"><button class="tab on" data-g="lang">Programming Languages</button><button class="tab" data-g="db">Databases</button><button class="tab" data-g="tool">Development Tools</button></div>
<div id="banner"></div><div class="meta" id="meta"></div>
<div id="list"></div>
<div class="meta">Same Debian environment as the terminal. Anything you install in the terminal appears here automatically.
<a href="#" id="lists" style="color:var(--vscode-textLink-foreground)">Update package lists</a> &middot;
<a href="#" id="term" style="color:var(--vscode-textLink-foreground)">Open terminal</a></div>
<div id="modal"><div class="box" id="mbox"></div></div>`;

const CLIENT = `
(function(){
var vs = acquireVsCodeApi();
var S = {tools:[], icons:{}, checking:true, jobs:{}, ts:0, cached:false, banner:'', local:{}, last:{}}, group='lang', open={}, term='', details={};
function $(i){return document.getElementById(i)}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function lum(h){var n=parseInt(h,16),r=n>>16,g=n>>8&255,b=n&255;return .299*r+.587*g+.114*b}
function logo(t){
  var ic=t.icon&&S.icons[t.icon];
  if(ic&&ic.path){var hex=ic.hex||'888888'; if(lum(hex)<60)hex='d0d0d0';
    return '<svg viewBox="0 0 24 24" role="img"><path fill="#'+hex+'" d="'+esc(ic.path)+'"/></svg>';}
  var c=0;for(var i=0;i<t.name.length;i++)c=(c*31+t.name.charCodeAt(i))%360;
  return '<div class="ini" style="background:hsl('+c+',45%,38%)">'+esc(t.name.slice(0,2))+'</div>';
}
function fmtB(n){if(n==null)return '?';var u=['B','KB','MB','GB'],i=0;while(n>=1000&&i<3){n/=1000;i++}return (i>1?n.toFixed(1):Math.round(n))+' '+u[i]}
function fmtEta(s){if(s==null)return 'Calculating';s=Math.round(s);return s<60?s+' s left':Math.floor(s/60)+' min '+(s%60)+' s left'}
var PHASE={preparing:'Preparing',downloading:'Downloading',installing:'Installing',verifying:'Verifying',recovering:'Repairing package manager',waiting:'Waiting'};
function job(t){return S.jobs&&S.jobs[t.id]}
function badge(t){
  var j=job(t);
  if(j&&j.state==='waiting')return '<span class="badge b-waiting">Waiting'+(j.position?' ('+j.position+')':'')+'</span>';
  if(j)return '<span class="badge b-installing"><span class="spin"></span>'+esc(PHASE[j.phase]||'Working')+'</span>';
  if(t.failed)return '<span class="badge b-failed">Installation failed</span>';
  var m={ready:['b-ready','&#10003; Ready'],installed:['b-installed','Verifying...'],update:['b-update','Update available'],repair:['b-repair','Needs repair'],unsupported:['b-unsupported','Unsupported']}[t.status];
  return m?'<span class="badge '+m[0]+'">'+m[1]+'</span>':'';
}
/* ONE primary action per tool, shown on the right. Locked as soon as it is tapped. */
function primary(t){
  if(job(t)||S.local[t.id])return null;
  if(t.failed)return {a:t.failed.kind==='uninstall'?'uninstall':'install',l:'Retry'};
  if(t.status==='not_installed')return {a:'install',l:'Install'};
  if(t.status==='update')return {a:'update',l:'Update'};
  if(t.status==='repair')return {a:'repair',l:'Repair'};
  return null;
}
function progressHtml(t){
  var j=job(t); if(!j)return '';
  if(j.state==='waiting')return '<div class="ptxt">Waiting for the running installation to finish...</div>'+'<div class="acts"><button class="secondary" data-a="cancel" data-id="'+t.id+'">Cancel</button></div>';
  var pct=j.percent, bar=pct==null?'<div class="pbar ind"><i></i></div>':'<div class="pbar"><i style="width:'+pct.toFixed(1)+'%"></i></div>';
  var txt=[PHASE[j.phase]||'Working'];
  if(j.phase==='downloading'){
    txt=['Downloading '+fmtB(j.done)+(j.total?' / '+fmtB(j.total):'')];
    txt.push(j.percent!=null?Math.floor(j.percent)+'%':'Unknown size');
    txt.push(j.speed!=null?(fmtB(j.speed)+'/s'):'Calculating speed');
    txt.push(fmtEta(j.eta));
  } else if(j.phase==='installing'){ txt=['Installing'+(j.percent!=null?' '+Math.floor(j.percent)+'%':'')]; if(j.text)txt.push(j.text); }
  else if(j.text){ txt.push(j.text); }
  var last=S.last[t.id]?'<div class="last">'+esc(S.last[t.id])+'</div>':'';
  return bar+'<div class="ptxt">'+esc(txt.join(' \u00b7 '))+'</div>'+last;
}
function card(t){
  var arch=(t.status==='ready'||t.status==='update')&&t.arch==='arm64'?'<span class="tag">arm64</span>':'';
  var needs=(t.status==='not_installed'&&t.missingDeps&&t.missingDeps.length&&!job(t))?'<div class="warn">&#9888; Requires '+esc(t.missingDeps.map(function(d){return d.name}).join(', '))+'</div>':'';
  var p=primary(t);
  var right=p?'<button class="primary" data-a="'+p.a+'" data-id="'+t.id+'">'+p.l+'</button>':badge(t);
  if(p&&t.failed)right='<span class="badge b-failed">Installation failed</span><button class="primary" data-a="'+p.a+'" data-id="'+t.id+'">'+p.l+'</button>';
  if(S.local[t.id]&&!job(t))right='<span class="badge b-waiting">Starting...</span>';
  var reason='';
  if(t.failed)reason='<div class="reason" style="color:#ef9a9a">'+esc(t.failed.message.split('\\n').slice(-3).join(' '))+'</div>';
  else if((t.status==='unsupported'||t.status==='repair')&&t.reason)reason='<div class="reason">'+esc(t.reason)+'</div>';
  else if(t.note&&t.status==='not_installed')reason='<div class="reason">'+esc(t.note)+'</div>';
  var more='';
  if(open[t.id]){
    var b=['<button class="secondary" data-a="details" data-id="'+t.id+'">Details</button>'];
    if(!job(t)&&(t.status==='ready'||t.status==='update')&&t.method!=='apt')b.push('<button class="secondary" data-a="update" data-id="'+t.id+'">Check for update</button>');
    if(!job(t)&&!t.base&&(t.status==='ready'||t.status==='update'||t.status==='repair'))b.push('<button class="danger" data-a="uninstall" data-id="'+t.id+'">Uninstall</button>');
    more='<div class="acts">'+b.join('')+'</div>'+(details[t.id]?'<div class="det">'+esc(details[t.id])+'</div>':'')+(t.note&&t.status!=='not_installed'?'<div class="reason">'+esc(t.note)+'</div>':'');
  }
  return '<div class="card" data-open="'+t.id+'"><div class="logo">'+logo(t)+'</div><div class="main"><div class="top"><span class="name">'+esc(t.name)+'</span>'+arch+'</div>'+
    '<div class="desc">'+esc(t.desc)+'</div>'+reason+progressHtml(t)+more+'</div><div class="right">'+(t.version?'<div class="ver">v'+esc(t.version)+'</div>':'')+right+needs+'</div></div>';
}
function render(){
  var q=term.toLowerCase();
  var rows=S.tools.filter(function(t){return t.group===group&&(!q||(t.name+' '+t.desc).toLowerCase().indexOf(q)>=0)});
  var all=S.tools.filter(function(t){return !q||(t.name+' '+t.desc).toLowerCase().indexOf(q)>=0});
  if(q&&!rows.length&&all.length){rows=all}
  $('list').innerHTML=rows.map(card).join('')||'<div class="meta">Nothing found.</div>';
  var ts=S.ts?new Date(S.ts).toLocaleTimeString():'', n=Object.keys(S.jobs||{}).length;
  $('meta').textContent=(S.checking?'Checking the installed software'+(S.cached?' (showing last known state)':'')+'...':'Checked '+ts)+(n?'  \u00b7  '+n+' operation'+(n>1?'s':'')+' in the queue':'');
  var bn=$('banner'); bn.style.display=S.banner?'block':'none'; bn.textContent=S.banner||'';
}
function toast(t,k){var e=$('toast');e.textContent=t;e.style.background=k==='err'?'#b71c1c':k==='warn'?'#e65100':'#2e7d32';e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(function(){e.style.display='none'},k==='err'?9000:4500)}
function modal(html,onOk,okText,danger){
  $('mbox').innerHTML=html+'<div class="acts" style="margin-top:16px"><button class="'+(danger?'danger':'primary')+'" id="mok">'+esc(okText)+'</button><button class="secondary" id="mno">Cancel</button></div>';
  $('modal').style.display='flex';
  $('mno').onclick=function(){$('modal').style.display='none'};
  $('mok').onclick=function(){$('modal').style.display='none';onOk()};
}
$('list').addEventListener('click',function(e){
  var b=e.target.closest('button[data-a]');
  if(b){e.stopPropagation();var a=b.getAttribute('data-a'),id=b.getAttribute('data-id');
    if(a==='details'){open[id]=true;vs.postMessage({type:'details',id:id});return}
    if(a==='install'||a==='repair'||a==='update'||a==='uninstall'){S.local[id]=true;render()}
    vs.postMessage({type:a,id:id});return}
  var c=e.target.closest('[data-open]'); if(c){var id2=c.getAttribute('data-open');open[id2]=!open[id2];render()}
});
document.querySelectorAll('.tab').forEach(function(t){t.onclick=function(){document.querySelectorAll('.tab').forEach(function(x){x.classList.remove('on')});t.classList.add('on');group=t.getAttribute('data-g');render()}});
$('q').oninput=function(){term=this.value;render()};
$('refresh').onclick=function(){vs.postMessage({type:'refresh'})};
$('lists').onclick=function(e){e.preventDefault();vs.postMessage({type:'updateLists'})};
$('term').onclick=function(e){e.preventDefault();vs.postMessage({type:'terminal'})};
window.addEventListener('message',function(ev){
  var m=ev.data;
  if(m.type==='state'){S.tools=m.tools;S.checking=m.checking;S.jobs=m.jobs||{};S.ts=m.ts;S.cached=m.cached;S.banner=m.banner||'';if(m.icons)S.icons=m.icons;Object.keys(S.local).forEach(function(k){if(S.jobs[k])delete S.local[k]});render()}
  else if(m.type==='logStart'){$('logt').textContent=m.title;$('logp').textContent='';$('log').style.display='block'}
  else if(m.type==='log'){var p=$('logp');p.textContent+=m.line+'\\n';p.scrollTop=p.scrollHeight}
  else if(m.type==='toast'){S.local={};toast(m.text,m.kind);render()}
  else if(m.type==='details'){var d=m.d;details[d.id]=[
    'Status: '+d.status+(d.version?'  Version: '+d.version:''),
    d.path?'Program: '+d.path+(d.realpath&&d.realpath!==d.path?' -> '+d.realpath:''):'Program: not found',
    d.arch?'Architecture: '+d.arch:'', d.source?'Installed by: '+d.source:'',
    'Packages: '+d.pkgs.join(', '),'Terminal equivalent: '+d.terminalEquivalent,
    d.verifyOut?'Check output: '+d.verifyOut:'',(d.log&&d.log.length)?'\\nLast operation log:\\n'+d.log.join('\\n'):''].filter(Boolean).join('\\n');open[d.id]=true;render()}
  else if(m.type==='confirm'){
    if(m.kind==='deps'){var names=m.deps.map(function(x){return esc(x.name)}).join(', ');
      modal('<b>'+esc(m.name)+' needs '+names+'</b><p>'+names+' is not installed yet. Install it first, then '+esc(m.name)+'?</p>',function(){vs.postMessage({type:'install',id:m.id,withDeps:true})},'Install both',false)}
    else if(m.kind==='remove'){
      modal('<b>Uninstall '+esc(m.name)+'?</b><p>Packages that will be removed:</p><div class="det">'+esc(m.packages.join('\\n'))+'</div>'+
        (m.affected.length?'<p style="color:#ffb74d">&#9888; These installed tools may stop working: '+esc(m.affected.join(', '))+'</p>':'')+
        '<p class="meta">Your projects and settings are not touched.</p>',function(){vs.postMessage({type:'uninstall',id:m.id,confirmed:true})},'Uninstall',true)}
  }
});
vs.postMessage({type:'ready'});
})();`;
module.exports = { html };
