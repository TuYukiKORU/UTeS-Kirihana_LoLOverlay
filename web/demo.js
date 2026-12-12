const frame = document.querySelector('#demo-output');
const status = document.querySelector('#demo-status');
const autoButton = document.querySelector('#demo-auto');
const scenes = ['draft','game','result','cover'];
const labels = {draft:'BAN / PICK',game:'試合中 · 獲得演出',result:'試合結果',cover:'中断・ふた絵'};
let sample, scene='draft', cycleTimer=null, revision=-1, effect=null, startedAt=0;
let autoplayRequested=new URLSearchParams(location.search).get('autoplay')==='1';
const discordLink=document.querySelector('#demo-discord-link');
const discordPost=document.querySelector('#demo-discord-post');
const discordForm=document.querySelector('#demo-discord-form');
const discordUrl=document.querySelector('#demo-discord-url');
const discordSave=document.querySelector('#demo-discord-save');
const discordClear=document.querySelector('#demo-discord-clear');
const discordStatus=document.querySelector('#demo-discord-status');
let webhookConfigured=null, sharing=false, connected=false, shareMessage='', shareError=false;

function updateDiscord(){
 discordPost.disabled=sharing||!webhookConfigured||!connected||scene!=='result';
 discordSave.disabled=sharing||webhookConfigured===null;
 discordClear.disabled=sharing||!webhookConfigured;
 const status=shareMessage||(webhookConfigured===null?'Webhookの登録状態を確認中…':
  !webhookConfigured?'試験用Webhook URLを登録してください。':
  !connected?'試験データに再接続しています…':
  scene==='result'?'1920 × 1080 PNGをDiscordに投稿できます。':'「試合結果」を選ぶと投稿できます。');
 if(discordStatus.textContent!==status)discordStatus.textContent=status;
 discordStatus.classList.toggle('error',shareError);
}
async function discordRequest(action,data){
 const options=data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{};
 const response=await fetch(`/demo/result-share/${action}`,options);
 const result=await response.json();
 if(!response.ok)throw Error(result.error);
 return result;
}
async function loadDiscordSettings(){
 try{webhookConfigured=(await discordRequest('settings')).configured;}
 catch{webhookConfigured=false;shareMessage='Webhookの登録状態を取得できませんでした。';shareError=true;}
 updateDiscord();
}
async function saveDiscordWebhook(url){
 if(sharing||webhookConfigured===null)return;
 sharing=true;shareError=false;shareMessage='Webhookの設定を更新中…';updateDiscord();
 try{
  webhookConfigured=(await discordRequest('settings',{url})).configured;
  discordUrl.value='';
  shareMessage=webhookConfigured?'試験用Webhook URLを保存しました。':'Webhookの登録を解除しました。';
 }catch(error){shareMessage=error.message||'Webhookの設定を更新できませんでした。';shareError=true;}
 finally{sharing=false;updateDiscord();}
}
discordLink.addEventListener('click',()=>{
 discordForm.hidden=!discordForm.hidden;
 discordLink.setAttribute('aria-expanded',String(!discordForm.hidden));
 if(!discordForm.hidden)discordUrl.focus();
});
discordForm.addEventListener('submit',event=>{
 event.preventDefault();
 const url=discordUrl.value.trim();
 if(url)saveDiscordWebhook(url);
 else{shareMessage='試験用Webhook URLを入力してください。';shareError=true;updateDiscord();}
});
discordClear.addEventListener('click',()=>saveDiscordWebhook(''));
discordPost.addEventListener('click',async()=>{
 if(discordPost.disabled)return;
 const target={revision,matchId:sample.matchId};
 sharing=true;shareError=false;shareMessage='結果のPNGを作成してDiscordに投稿中…';updateDiscord();
 try{
  await discordRequest('discord',target);
  shareMessage='試合結果をDiscordに投稿しました。';
 }catch(error){shareMessage=error.message||'Discordへの投稿に失敗しました。';shareError=true;}
 finally{sharing=false;updateDiscord();}
});

function paint(){
 if(!sample)return;
 const state=structuredClone(sample);
 state.scene=scene==='cover'?'game':scene;state.cover.visible=scene==='cover';state.effect=effect;state.demo=true;
 frame.contentWindow.postMessage({type:'preview',state},location.origin);
 document.querySelectorAll('[data-scene]').forEach(b=>{const active=b.dataset.scene===scene;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 document.querySelector('#scene-label').textContent=labels[scene];
 document.querySelector('#scene-number').textContent='0'+(scenes.indexOf(scene)+1)+' / 04';
 updateDiscord();
}
const artButton = document.querySelector('#reload-art');
const artStatus = document.querySelector('#art-status');
function reloadArt(){
 artButton.disabled=true;
 artStatus.textContent='素材を確認しています…';
 frame.contentWindow.postMessage({type:'reload-art'},location.origin);
}
frame.addEventListener('load',()=>{
 paint();
 reloadArt();
});
artButton.addEventListener('click',reloadArt);
addEventListener('message',event=>{
 if(event.origin!==location.origin||event.source!==frame.contentWindow||event.data?.type!=='art-status')return;
 const descriptions={loaded:'適用済み',size:'標準表示（1920×1080のPNGが必要）',missing:'標準表示（素材なし・読込不可）'};
 const items=scenes.map(name=>{
  const item=document.createElement('li');
  item.textContent=`${name}.png · ${descriptions[event.data.statuses[name]]}`;
  return item;
 });
 document.querySelector('#art-files').replaceChildren(...items);
 artStatus.textContent='読み込んだ素材は、このデモの対応シーンに表示します。';
 artButton.disabled=false;
});
if(frame.contentDocument?.readyState==='complete'&&frame.contentWindow.location.pathname==='/overlay')reloadArt();
function progress(){
 const elapsed=cycleTimer?Math.min(12000,performance.now()-startedAt):0;
 document.querySelector('#scene-progress').style.width=elapsed/120+'%';
 document.querySelector('#playback-status').textContent=cycleTimer?'自動上映 · 次へ '+Math.ceil((12000-elapsed)/1000)+'秒':'手動操作';
}
function stop(){clearInterval(cycleTimer);cycleTimer=null;autoButton.textContent='▶ 自動上映';autoButton.setAttribute('aria-pressed','false');progress();}
function selectScene(next,withEffect=false){
 scene=next;effect=withEffect&&scene==='game'?{id:crypto.randomUUID(),team:sample.sides.blue,kind:'baron',until:Date.now()+6000}:null;
 startedAt=performance.now();paint();progress();
}
function toggleAuto(){
 if(!sample)return;if(cycleTimer){stop();return;}
 selectScene('draft');autoButton.textContent='Ⅱ 上映を停止';autoButton.setAttribute('aria-pressed','true');
 cycleTimer=setInterval(()=>{if(performance.now()-startedAt>=12000)selectScene(scenes[(scenes.indexOf(scene)+1)%scenes.length],true);progress();},100);progress();
}
document.querySelectorAll('[data-scene]').forEach(b=>b.addEventListener('click',()=>{if(!sample)return;stop();selectScene(b.dataset.scene);}));
document.querySelector('#demo-effect').addEventListener('click',()=>{if(!sample)return;stop();selectScene('game');effect={id:crypto.randomUUID(),team:sample.sides.blue,kind:'dragon',until:Date.now()+6000};paint();});
autoButton.addEventListener('click',toggleAuto);
async function fullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.querySelector('#showcase').requestFullscreen();}catch{status.textContent='全画面表示を開始できません。ブラウザの全画面操作を使用してください。';}}
document.querySelector('#demo-fullscreen').addEventListener('click',fullscreen);
document.addEventListener('keydown',event=>{
 if(event.altKey||event.ctrlKey||event.metaKey||event.repeat||/INPUT|TEXTAREA|SELECT|BUTTON|A/.test(event.target.tagName)||event.target.isContentEditable)return;
 if(event.code==='Space'){event.preventDefault();toggleAuto();}
 if(event.key.toLowerCase()==='f')fullscreen();
 if(sample&&/^[1-4]$/.test(event.key)){stop();selectScene(scenes[Number(event.key)-1]);}
});
async function sync(){
 try{
  const r=await fetch('/demo/state',{signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error();
  const data=await r.json();
  if(data.revision!==revision){sample=data.state;revision=data.revision;document.querySelector('h1').textContent=sample.teams[sample.sides.blue].name+' vs '+sample.teams[sample.sides.red].name;document.querySelectorAll('[data-needs-data]').forEach(b=>{b.disabled=false;});paint();}
  if(autoplayRequested){autoplayRequested=false;toggleAuto();}
  connected=true;updateDiscord();
  status.textContent='接続済み · 架空のサンプルデータ / 本番データには影響しません';status.classList.remove('disconnected');
 }catch{connected=false;updateDiscord();status.textContent=sample?'接続が途切れました。最後に取得したデータで表示中 · 自動再接続しています…':'サーバーに接続できません · 自動再接続しています…';status.classList.add('disconnected');}
 setTimeout(sync,1500);
}
sync();
loadDiscordSettings();
