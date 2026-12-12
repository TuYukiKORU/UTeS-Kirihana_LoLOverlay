const demoMode=new URLSearchParams(location.search).get('demo')==='1';
const stateEndpoint=demoMode?'/demo/state':'/state';
const publishEndpoint=demoMode?'/demo/publish':'/publish';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const objects={dragon:'ドラゴン',baron:'バロン',herald:'ヘラルド',grubs:'ヴォイドグラブ'};
const sponsorDataLimit=1_333_400;
const sponsorCountLimit=20;
const tournamentLogoFileLimit=1_000_000;
const tournamentLogoDataLimit=4*Math.ceil(tournamentLogoFileLimit/3)+'data:image/jpeg;base64,'.length;
const imageTypes=['image/png','image/jpeg','image/webp'];
const sceneLabels={vs:'VS',draft:'BAN / PICK',game:'試合中',result:'試合結果',cover:'中断',slide:'スライド',movie:'ムービー',waiting:'待機画面',off:'オーバーレイOFF'};
const sceneTabs={vs:'teams',draft:'draft',game:'match',result:'result',cover:'cover',slide:'slide',movie:'movie',waiting:'waiting'};
const bgmFilePattern=/^[a-f0-9]{64}\.(?:mp3|wav|ogg|m4a)$/;
const bgmPreview=createBgmPlayer();
let bgmScene='waiting';
let bgmUploadPending=false;
let rosterTag='OECU';
let output, outputGeneration=0;
let draftCursor, draftFirstSide;
let resultCsvBusy=false;
let resultShareBusy=false, webhookConfigured=null, resultShareMessage='', resultShareError=false;
let draft,live,revision=0,tab=new URLSearchParams(location.search).get('tab')==='vision'?'vision':'teams',dirty=false,busy=false,objectiveTeam='a',objectiveKind='dragon';
function message(text,error=false){if(demoMode)text=text.replaceAll('本番','試験表示');$('#message').textContent=text;$('#message').className=error?'error':'';}
function confirmAction(text){
 return new Promise(resolve=>{
  const modal=document.createElement('dialog');modal.className='confirm-dialog';
  const prompt=document.createElement('p');prompt.textContent=text;
  const actions=document.createElement('div');actions.className='button-row';
  const cancel=document.createElement('button');cancel.textContent='キャンセル';
  const accept=document.createElement('button');accept.textContent='実行する';accept.className='primary';
  const finish=value=>{modal.close();modal.remove();resolve(value);};
  cancel.addEventListener('click',()=>finish(false));accept.addEventListener('click',()=>finish(true));
  modal.addEventListener('cancel',e=>{e.preventDefault();finish(false);});
  actions.append(cancel,accept);modal.append(prompt,actions);document.body.append(modal);modal.showModal();cancel.focus();
 });
}
function preview(){if(draft)$('#preview').contentWindow.postMessage({type:'preview',state:draft},location.origin);}
function visibleScene(state){return state.cover.visible?'cover':state.scene;}
function showBroadcastStatus(){
 const scene=output?.state&&sceneLabels[visibleScene(output.state)];
 const status=$('#live-scene');
 const label=scene||'接続を確認できません';
 if(status.textContent!==label)status.textContent=label;
 const badge=$('#dirty');
 const outdated=draft&&output&&output.revision!==revision;
 badge.textContent=dirty?'未反映の変更あり':outdated?'再読込が必要':draft?'変更なし':output?'読み込み中…':'未接続';
 badge.classList.toggle('pending',Boolean(dirty||outdated));
 updateResultShare();
}
function showScenePicker(){
 for(const button of document.querySelectorAll('#scene-picker button')){
  button.disabled=!draft;
  button.setAttribute('aria-pressed',String(draft&&visibleScene(draft)===button.dataset.scene||false));
 }
}
function setTab(next){
 if(next!=='bgm')bgmPreview.stop();
 tab=next;
 for(const button of document.querySelectorAll('.control-editor [data-tab]')){
  const active=button.dataset.tab===tab;
  button.classList.toggle('active',active);
  if(active)button.setAttribute('aria-current','true');
  else button.removeAttribute('aria-current');
 }
 if(tab==='vision'||tab==='storage')$('#settings-menu').open=true;
 render();
 if(draft)showBroadcastStatus();
 if(tab==='result'&&!demoMode&&!resultShareBusy)loadWebhookStatus();
}
function changed(){dirty=true;showBroadcastStatus();showScenePicker();preview();}

function renderResultShare(){
 if(demoMode)return '';
 return `<article class="panel" id="result-share"><h2>試合結果の共有</h2>
  <p>本番へ反映した試合結果を、配信と同じレイアウトの 1920 × 1080 PNG で共有します。</p>
  <div class="button-row"><button type="button" data-action="result-png" disabled>PNGを保存</button>
  <button type="button" data-action="result-discord" disabled>Discordに投稿</button></div>
  <p class="hint" id="result-share-availability"></p>
  <details><summary>Discord Webhookの設定</summary>
   <p id="result-webhook-status" class="hint"></p>
   <label>Webhook URL<input id="result-webhook" type="password" autocomplete="off" spellcheck="false" maxlength="500"></label>
   <div class="button-row"><button type="button" data-action="result-webhook-save">URLを保存</button>
   <button type="button" data-action="result-webhook-clear" disabled>登録を解除</button></div>
  </details>
  <p id="result-share-status" role="status" aria-live="polite"></p>
 </article>`;
}
function resultShareTarget(){
 const state=output?.state;
 if(!dirty&&state&&state.matchId===draft?.matchId&&output.revision===revision&&visibleScene(state)==='result'){
  return {revision,matchId:state.matchId};
 }
 return null;
}
function updateResultShare(){
 const panel=$('#result-share');
 if(!panel)return;
 const target=resultShareTarget();
 for(const [action,disabled] of [
  ['result-png',!target],['result-discord',!target||!webhookConfigured],
  ['result-webhook-save',false],['result-webhook-clear',!webhookConfigured]
 ])panel.querySelector(`[data-action="${action}"]`).disabled=resultShareBusy||disabled;
 $('#result-share-availability').textContent=target
  ? (!webhookConfigured?'Discordに投稿するにはWebhook URLを登録してください。':'')
  : '共有する試合結果を本番へ反映してください。';
 $('#result-webhook-status').textContent=webhookConfigured===null?'登録状態を確認中':webhookConfigured?'登録済み':'未登録';
 const status=$('#result-share-status');
 if(status.textContent!==resultShareMessage)status.textContent=resultShareMessage;
 status.classList.toggle('share-error',resultShareError);
}
function showResultShareMessage(text,error=false){
 resultShareMessage=text;
 resultShareError=error;
 updateResultShare();
}
async function loadWebhookStatus(){
 try{
  const response=await fetch('/result-share/settings');
  if(!response.ok)throw Error();
  const {configured}=await response.json();
  if(!resultShareBusy)webhookConfigured=configured;
 }catch{
  if(!resultShareBusy){
   webhookConfigured=false;
   showResultShareMessage('Discord Webhookの登録状態を取得できませんでした。',true);
  }
 }
 updateResultShare();
}
async function runResultShare(action){
 if(resultShareBusy||demoMode)return;
 const settings=action==='result-webhook-save'||action==='result-webhook-clear';
 const download=action==='result-png';
 const input=$('#result-webhook');
 const url=action==='result-webhook-save'?input.value.trim():'';
 if(action==='result-webhook-save'&&!url){showResultShareMessage('Webhook URLを入力してください。',true);return;}
 const data=settings?{url}:resultShareTarget();
 if(!data)return;
 const path=settings?'settings':download?'png':'discord';
 resultShareBusy=true;
 showResultShareMessage(settings?'設定を更新中…':download?'PNGを作成中…':'PNGを作成してDiscordに投稿中…');
 try{
  const response=await fetch(`/result-share/${path}`,{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  });
  if(!response.ok)throw Error((await response.json()).error);
  if(settings){
   ({configured:webhookConfigured}=await response.json());
   if(input.value.trim()===url)input.value='';
   showResultShareMessage(webhookConfigured?'Webhook URLを保存しました。':'Webhookの登録を解除しました。');
  }else if(download){
   const link=document.createElement('a');
   link.href=URL.createObjectURL(await response.blob());
   link.download=response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]||'lol-result.png';
   link.click();
   const objectUrl=link.href;
   setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
   showResultShareMessage('結果のPNGを作成しました。');
  }else showResultShareMessage('Discordに結果を投稿しました。');
 }catch(error){showResultShareMessage(error.message||'試合結果の共有に失敗しました。',true);}
 finally{resultShareBusy=false;updateResultShare();}
}
function hasUnpublishedDraft(){return JSON.stringify(draft)!==JSON.stringify({...live,effect:null});}
function field(label,path,value,type='text'){return `<label>${esc(label)}<input data-path="${path}" type="${type}" ${type==='number'?'min="0" max="100000000" step="1"':'maxlength="100"'} value="${esc(value)}" placeholder="${type==='number'?'未入力':'未設定'}"></label>`;}
function teamLogoFields(team,id){
 const scale=TeamDisplay.logoScale(team.logoScale);
 return `<label>チーム略称（#を除いて5文字まで）
  <input data-team-tag="${id}" value="${esc(TeamDisplay.tag(team.tag))}" placeholder="未設定">
 </label><div class="logo-upload">
  ${team.logo?`<span class="team-logo"><img src="${esc(team.logo)}" alt="チームロゴ" style="--logo-scale:${scale/100}"></span>`:'<span class="logo-placeholder">LOGO</span>'}
  <label>ローカル画像<input type="file" data-logo="${id}" accept="image/png,image/jpeg,image/webp"></label>
  <button data-action="remove-logo" data-team="${id}">解除</button>
  <label>ロゴの表示倍率 <output for="logo-scale-${id}">${scale}%</output>
   <input type="range" id="logo-scale-${id}" data-logo-scale="${id}" min="${TeamDisplay.minLogoScale}" max="${TeamDisplay.maxLogoScale}" value="${scale}" ${team.logo?'':'disabled'}>
  </label>
  <button data-action="reset-logo-scale" data-team="${id}" ${team.logo?'':'disabled'}>100%に戻す</button>
 </div><p class="hint">PNG / JPEG / WebP・2MB以下。表示倍率は配信内のすべてのチームロゴ表示に適用されます。</p>`;
}
function teamPresetField(id){
 return '<label>登録チームを呼び出す<select data-team-preset="'+id+'"><option value="">チームを選択</option>'+
  TeamDisplay.presets.map(team=>'<option value="'+esc(team.tag)+'">'+
   esc(team.tag+' — '+team.name)+'</option>').join('')+'</select></label>';
}
function rosterEntries(preset){
 return (draft.rosters?.[preset.tag]??preset.players).map(entry=>
  typeof entry==='string'?{name:entry,riotId:''}:{...entry});
}
function rosterPreset(team){
 return TeamDisplay.findPreset(team.playerProfile?.tag)||
  TeamDisplay.findPreset(team.tag)||TeamDisplay.findPreset(team.name);
}
function lineupFields(team,id){
 const preset=rosterPreset(team);
 const slots=team.playerProfile?.slots??Array(5).fill(null);
 const entries=preset?rosterEntries(preset):[];
 const group=`lineup-${id}`;
 const rows=team.players.map((player,index)=>{
  const assigned=slots[index];
  const manualSelected=assigned===null&&player.manualName;
  const currentName=assigned===null&&!manualSelected&&player.name!==`Player ${index+1}`?player.name:'';
  const shownName=player.name&&player.name!==`Player ${index+1}`?player.name:'';
  const riotId=assigned!==null?entries[assigned]?.riotId:'';
  const controls=`<label class="lineup-select">割り当て<select data-lineup-team="${id}" data-lineup-slot="${index}">
   <option value="">${currentName?'現在の表示名 — '+esc(currentName):'未割り当て'}</option>
   <option value="manual" ${manualSelected?'selected':''}>直接入力</option>
   ${entries.map(({name,riotId},slot)=>`<option value="${slot}" ${slot===assigned?'selected':''}
    ${(!name.trim()||slots.includes(slot))&&slot!==assigned?'disabled':''}>${esc(name||'（未登録）')}${riotId?' — '+esc(riotId):''}</option>`).join('')}
   </select></label>`;
  const manual=manualSelected?field('表示する選手名',`teams.${id}.players.${index}.name`,player.name):'';
  const defaultCamera=Cameras.number({},index,draft.sides.blue===id?'blue':'red');
  const camera=`<label>カメラ<select data-camera-player="${id}.${index}">
   <option value="">自動（${defaultCamera}番）</option>
   ${Array.from({length:Cameras.count},(_,i)=>`<option value="${i+1}" ${player.camera===i+1?'selected':''}>${i+1}番</option>`).join('')}
   </select></label>`;
  return `<div class="lineup-row" data-drop-group="${group}" data-lineup-row="${index}">
   <span class="role-badge">${TeamDisplay.roles[index]}</span>
   <button type="button" class="lineup-chip${shownName?'':' empty'}" data-drag-group="${group}" data-drag-handle aria-pressed="false"
    title="ドラッグで別のロールと入れ替え（クリックして入れ替え先をクリックでも可）" aria-label="${TeamDisplay.roles[index]}の選手 ${esc(shownName||'未割り当て')}を移動">
    <span class="drag-grip" aria-hidden="true">⠿</span><strong>${esc(shownName||'未割り当て')}</strong>${riotId?`<small>${esc(riotId)}</small>`:''}
   </button>
   ${controls}${manual}${camera}
  </div>`;
 }).join('');
 const bench=entries.map((entry,slot)=>({...entry,slot})).filter(entry=>entry.name.trim()&&!slots.includes(entry.slot));
 const benchZone=preset?`<div class="lineup-bench" data-drop-group="${group}" data-lineup-bench>
  <span class="lineup-bench-label">控え</span>
  ${bench.map(({name,riotId,slot})=>`<button type="button" class="lineup-chip" data-drag-group="${group}" data-drag-handle data-roster-slot="${slot}" aria-pressed="false"
   title="ロールの枠へドラッグして割り当て" aria-label="控えの${esc(name)}を移動"><span class="drag-grip" aria-hidden="true">⠿</span><strong>${esc(name)}</strong>${riotId?`<small>${esc(riotId)}</small>`:''}</button>`).join('')||'<span class="hint">控えの選手はいません</span>'}
 </div>`:'';
 return `${rows}${benchZone}`;
}
// Roles (= pick slots) are fixed; only the player in each slot moves. Champions and stats stay on the role.
function swapLineup(teamId,a,b){
 const team=draft.teams[teamId], players=team.players;
 for(const key of ['name','manualName','camera']){
  const [x,y]=[players[a][key],players[b][key]];
  if(y===undefined)delete players[a][key];else players[a][key]=y;
  if(x===undefined)delete players[b][key];else players[b][key]=x;
 }
 const slots=team.playerProfile?.slots;
 if(slots)[slots[a],slots[b]]=[slots[b],slots[a]];
}
function assignLineup(teamId,index,rosterSlot){
 const team=draft.teams[teamId], preset=rosterPreset(team), player=team.players[index];
 if(rosterSlot===null){
  if(team.playerProfile)team.playerProfile.slots[index]=null;
  player.name='';
 }else{
  if(!preset)return;
  const profile=team.playerProfile??={tag:preset.tag,slots:Array(5).fill(null)};
  if(profile.slots.includes(rosterSlot))return;
  profile.slots[index]=rosterSlot;
  player.name=rosterEntries(preset)[rosterSlot].name;
 }
 delete player.manualName;
}
DragSwap.init($('#editor'));
DragSwap.on('lineup-',(source,target)=>{
 if(busy||!draft)return;
 const teamId=source.dataset.dragGroup.slice('lineup-'.length);
 const from=source.closest('[data-lineup-row]'), to=target.dataset.lineupRow;
 const chipAt=index=>$(`#lineup-${teamId} [data-lineup-row="${index}"] .lineup-chip`);
 if(from&&to!==undefined){
  const a=Number(from.dataset.lineupRow), b=Number(to);
  const rects=[a,b].map(index=>chipAt(index).getBoundingClientRect());
  swapLineup(teamId,a,b);
  changed();
  render();
  DragSwap.animateFrom(chipAt(a),rects[1]);
  DragSwap.animateFrom(chipAt(b),rects[0]);
  chipAt(b)?.focus({preventScroll:true});
  return;
 }
 if(from&&target.hasAttribute('data-lineup-bench'))assignLineup(teamId,Number(from.dataset.lineupRow),null);
 else if(source.dataset.rosterSlot!==undefined&&to!==undefined)assignLineup(teamId,Number(to),Number(source.dataset.rosterSlot));
 else return;
 changed();
 render();
 if(to!==undefined)chipAt(to)?.focus({preventScroll:true});
});
function rosterEditor(){
 const preset=TeamDisplay.findPreset(rosterTag);
 const entries=rosterEntries(preset);
 return `<article class="panel"><h2>選手プロフィール</h2><label>編集する大学<select id="roster-team">
  ${TeamDisplay.presets.map(team=>`<option value="${team.tag}" ${team.tag===rosterTag?'selected':''}>${esc(team.name)}</option>`).join('')}
  </select></label><p class="hint">各大学に最大8人を登録できます。上の対戦チーム設定で、登録一覧から選手1〜5を選んでください。</p>
  <div class="players">${entries.map(({name,riotId},index)=>`<fieldset><legend>登録枠 ${index+1}</legend>
   <label>選手名（配信表示）<input data-roster-index="${index}" data-roster-field="name" maxlength="100" value="${esc(name)}"></label>
   <label>Riot ID<input data-roster-index="${index}" data-roster-field="riotId" maxlength="100" value="${esc(riotId)}" placeholder="GameName#TAG"></label>
   </fieldset>`).join('')}</div></article>`;
}
function select(label,path,value,options){return `<label>${label}<select data-path="${path}">${Object.entries(options).map(([k,v])=>`<option value="${k}" ${String(value??'')===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;}
function teamOptions(){return {a:draft.teams.a.name,b:draft.teams.b.name};}
function renderTournamentLogoControls(){
 const logo=draft.tournamentLogo;
 return `<article class="panel tournament-logo-controls">
  <h2>大会ロゴ</h2>
  <div class="logo-upload">
   ${logo?`<img src="${esc(logo)}" alt="大会ロゴ">`:''}
   <label>画像ファイル<input id="tournament-logo-file" type="file" accept="${imageTypes.join(',')}"></label>
   ${logo?'<button data-action="remove-tournament-logo">解除</button>':''}
  </div>
  <p class="hint">推奨 210 × 120 px。縦横比を保って中央に表示します。PNG / JPEG / WebP・1 MB以下。透過画像に対応しています。</p>
 </article>`;
}
function renderSponsorControls(){
 const images=draft.sponsors??[];
 return `<article class="panel sponsor-controls">
  <h2>スポンサーバナー</h2>
  <label>画像ファイルを追加<input id="sponsor-files" type="file" accept="${imageTypes.join(',')}" multiple></label>
  <p class="hint">推奨 302 × 114 px。縦横比を保って枠いっぱいに表示するため、比率が異なる画像は端が切れます。</p>
  <p class="hint">PNG / JPEG / WebP・20枚まで、合計1 MBまで。登録順に10秒ごとに切り替わり、切り替えは0.5秒です。</p>
  <ol class="events">${images.map((image,index)=>`<li>
   <img src="${esc(image)}" alt="スポンサー画像 ${index+1}">
   <button data-action="remove-sponsor" data-index="${index}">削除</button>
  </li>`).join('')}</ol>
 </article>`;
}
async function readImage(file){
 const data=await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(file);
 });
 const image=new Image();
 image.src=data;
 await image.decode();
 return data;
}
let tournamentLogoRequest=0;
async function setTournamentLogo(file){
 if(!file)return;
 const request=++tournamentLogoRequest;
 if(!imageTypes.includes(file.type)||file.size>tournamentLogoFileLimit){
  message('PNG / JPEG / WebP、1 MB以下の大会ロゴを選んでください。',true);
  return;
 }
 const target=draft;
 try{
  const image=await readImage(file);
  if(draft!==target||request!==tournamentLogoRequest)return;
  draft.tournamentLogo=image;
  changed();
  render();
 }catch{
  if(draft===target&&request===tournamentLogoRequest)message('大会ロゴを読み込めませんでした。',true);
 }
}
async function addSponsors(files){
 if(!files.length)return;
 const target=draft;
 const saved=target.sponsors;
 const previous=saved??[];
 if(previous.length+files.length>sponsorCountLimit||
    files.some(file=>!imageTypes.includes(file.type))||
    files.reduce((total,file)=>total+4*Math.ceil(file.size/3)+23,previous.reduce((total,image)=>total+image.length,0))>sponsorDataLimit){
  message('PNG / JPEG / WebP、20枚まで、合計1 MB以内で選んでください。',true);
  return;
 }
 try{
  const images=await Promise.all(files.map(readImage));
  if(draft!==target||draft.sponsors!==saved){
   message('下書きが更新されました。スポンサー画像を選び直してください。',true);
   return;
  }
  draft.sponsors=[...previous,...images];
  changed();
  render();
 }catch{message('スポンサー画像を読み込めませんでした。',true);}
}
function renderBgmControls(){
 const settings=draft.bgm??{};
 const track=settings[bgmScene];
 const tracks=new Map(Object.values(settings).map(item=>[item.file,item.name]));
 const fileOptions=[...tracks].map(([file,name])=>
  '<option value="'+esc(file)+'" '+(file===track?.file?'selected':'')+'>'+esc(name)+'</option>').join('');
 return '<article class="panel"><h2>シーン別BGM</h2><label>シーン<select id="bgm-scene">'+
  Object.entries(sceneLabels).filter(([scene])=>scene!=='off').map(([scene,label])=>'<option value="'+scene+'" '+
   (scene===bgmScene?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
  '<label>音楽<select id="bgm-track" '+(bgmUploadPending?'disabled':'')+'><option value="">音楽なし</option>'+
  fileOptions+'</select></label><label>音楽ファイル<input id="bgm-file" type="file" accept=".mp3,.wav,.ogg,.m4a" '+
  (bgmUploadPending?'disabled':'')+'></label><div class="button-row">'+
  '<button data-action="play-bgm" '+(track?'':'disabled')+'>BGMを試聴</button>'+
  '<button data-action="stop-bgm">試聴を停止</button></div>'+
  '<p class="hint">MP3 / WAV / OGG / M4A、150 MiB以下。本番へ反映後、設定したシーンでループ再生します。</p></article>';
}

async function uploadBgm(file, scene) {
 if(!file||bgmUploadPending)return;
 const extension=file.name.match(/\.(mp3|wav|ogg|m4a)$/i)?.[0].toLowerCase();
 if(!extension||!file.size||file.size>150*1024*1024){
  message('MP3・WAV・OGG・M4Aの150 MiB以下のファイルを選択してください。',true);
  return;
 }
 const editedDraft=draft;
 bgmUploadPending=true;
 render();
 try{
  const response=await fetch('/bgm/upload/'+extension,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
  const result=await response.json();
  if(!response.ok||!bgmFilePattern.test(result.file))throw new Error(result.error||'BGMの登録に失敗しました。');
  if(draft!==editedDraft)return;
  bgmPreview.stop();
  (draft.bgm??={})[scene]={name:file.name.slice(0,160),file:result.file};
  changed();
 }catch(error){message(error.message,true);}
 finally{bgmUploadPending=false;render();}
}

function render(){if(!draft)return;
 $('#vision').hidden=tab!=='vision'; if(tab==='vision')window.dispatchEvent(new Event('vision-open'));
 const teamPanels=fn=>`<div class="two-col">${['blue','red'].map(side=>{let id=draft.sides[side],t=draft.teams[id];return `<article class="panel ${side}"><div class="panel-heading"><h2>${esc(t.name)}</h2><span class="badge">${side.toUpperCase()} / TEAM ${id.toUpperCase()}</span></div>${fn(t,id)}</article>`;}).join('')}</div>`;
 let html='';
 if(tab==='cameras')html=`<article class="panel"><h2>カメラ</h2>
  <p class="hint">VDO.Ninja の視聴URLを設定します。試合中のプレビューで、両チームのカメラが10秒ごとにロール順で切り替わります。</p>
  <div class="two-col">${Array.from({length:Cameras.count},(_,index)=>`<label>カメラ ${index+1}
   <input type="url" data-camera-url="${index}" maxlength="2048" value="${esc(draft.cameras?.[index]??'')}"
    placeholder="https://vdo.ninja/?view=…"></label>`).join('')}</div></article>`;
 if(tab==='bgm')html=renderBgmControls();
 if(['slide','movie','waiting'].includes(tab))html=Intermission.editor(tab,draft.intermission??Intermission.defaults());
 if(tab==='teams') html=`<article class="panel"><h2>VS画面</h2><div class="two-col">${field('DAYNAME','dayName',draft.dayName)}${field('MATCHNAME','matchName',draft.matchName)}</div></article>
 <div class="toolbar"><p>ロール（TOP〜SUP）は固定で、PICK順もこの順番です。選手カード（⠿）をドラッグすると選手が入れ替わり、控えの選手は枠へドラッグして割り当てます。</p><button data-action="swap">Blue / Red を交換</button></div>`+teamPanels((t,id)=>`${teamPresetField(id)}${field('チーム名',`teams.${id}.name`,t.name)}${teamLogoFields(t,id)}<div class="players" id="lineup-${id}">${lineupFields(t,id)}</div>`)+rosterEditor();
 if(tab==='match') html=teamPanels((t,id)=>`${teamPresetField(id)}${field('キル数',`teams.${id}.kills`,t.kills,'number')}${field('チーム合計ゴールド',`teams.${id}.gold`,t.gold,'number')}`)+`<article class="panel"><h2>オブジェクト獲得</h2><div class="two-col"><label>獲得チーム<select id="objective-team">${Object.entries(teamOptions()).map(([id,n])=>`<option value="${id}" ${id===objectiveTeam?'selected':''}>${esc(n)}</option>`).join('')}</select></label><label>種類<select id="objective-kind">${Object.entries(objects).map(([id,n])=>`<option value="${id}" ${id===objectiveKind?'selected':''}>${n}</option>`).join('')}</select></label></div><div class="button-row"><button data-action="effect">演出をプレビュー</button><button data-action="record">取得を記録（下書き）</button><button data-action="stop">演出を終了</button></div><p class="hint">演出は6秒間。再生だけでは取得数を加算しません。本番反映時に演出が始まります。</p><ul class="events">${draft.events.map(e=>`<li><span>${esc(draft.teams[e.team].name)} · ${objects[e.kind]}</span><button data-action="delete-event" data-id="${esc(e.id)}">取消</button></li>`).join('')||'<li>取得記録なし</li>'}</ul></article>`;
 if(tab==='cover') html=`<article class="panel"><h2>中断画面</h2>${field('見出し','cover.title',draft.cover.title)}${field('補足','cover.subtitle',draft.cover.subtitle)}<p class="hint">プレビューで「中断」を選ぶと、画面全体を覆うふた絵を確認できます。</p></article>`;
 if(tab==='draft')html=renderDraftControls()+renderTournamentLogoControls();
 if(tab==='result')html=`<article class="panel"><h2>試合結果</h2><label>試合結果CSVを読み込む<input id="result-csv-file" type="file" accept=".csv,text/csv"></label><div class="two-col">${select('勝利チーム','winner',draft.winner,{'':'未確定',...teamOptions()})}${field('試合時間（分:秒）','gameTime',draft.gameTime)}${field('大会名','tournamentName',draft.tournamentName??'Komaba CUP')}${field('ダメージの集計対象','damageLabel',draft.damageLabel)}</div><p class="hint">試合時間は 40:12 の形式で入力してください。最終ゴールドは「試合中」の値を使用します。未確認の値は空欄にしてください。</p></article>`+teamPanels((t,id)=>t.players.map((p,i)=>`<div class="stats-row"><h3>${esc(p.name)} <small>${esc(Champions.find(p.champion)?.name||p.champion)}</small></h3><div class="stat-inputs">${[['K','kills'],['D','deaths'],['A','assists'],['総ダメージ','damage']].map(([label,key])=>field(label,`teams.${id}.players.${i}.${key}`,p[key],'number')).join('')}</div></div>`).join(''));
 if(tab==='storage')html=`<div class="two-col"><article class="panel"><h2>保存・復元</h2><p>本番反映時に、このPCの <code>data/live.json</code> へ自動保存します。操作画面の下書きはJSONで別途保存できます。</p><div class="button-row"><button data-action="export">下書きをJSON保存</button><button data-action="reload">本番から読み直す</button></div><label>JSONをプレビューへ読み込む<input id="import" type="file" accept=".json,application/json"></label><p class="hint">読込だけでは本番表示は変わりません。確認後に本番へ反映してください。</p></article><article class="panel"><h2>次の試合</h2><p>名前・ロゴ・サイドを残し、キル・ゴールド・取得記録・BAN / PICK・個人スタッツ・勝敗を空にします。ふた絵は表示している場合そのまま維持します。</p><button data-action="reset" class="danger">下書きの試合データをリセット</button><h3>OBSブラウザソース</h3><code>${esc(location.origin)}/overlay</code><p>幅1920 / 高さ1080。操作画面ではなく、このURLを指定してください。</p></article></div>`;
 if(tab==='match')html+=renderSponsorControls();
 if(tab==='result')html=renderResultShare()+html;
 $('#editor').innerHTML=demoMode?html.replaceAll('本番','試験表示').replaceAll('data/live.json','data/demo.json').replaceAll(`${location.origin}/overlay`,`${location.origin}/overlay?demo=1`):html;
 updateResultShare();
}
function assign(path,value){const keys=path.split('.');if(keys[0]==='intermission')draft.intermission??=Intermission.defaults();let obj=draft;for(const k of keys.slice(0,-1))obj=obj[k];obj[keys.at(-1)]=value;}
function updateTeamTag(input){
 const id=input.dataset.teamTag;
 if(!id)return;
 const tag=TeamDisplay.tag(input.value);
 if(input.value!==tag)input.value=tag;
 if(draft.teams[id].tag!==tag){
  draft.teams[id].tag=tag;
  changed();
 }
}
$('#editor').addEventListener('compositionend',e=>updateTeamTag(e.target));
$('#editor').addEventListener('input',e=>{
 const input=e.target;
 if(input.id==='movie-url'){
  const value=input.value.trim();
  input.setCustomValidity(Intermission.validMovieUrl(value)?'':'ACCUP Slides の視聴URLを入力してください。');
  if(input.validity.valid){assign('intermission.movieUrl',value);changed();}
  return;
 }
 if(input.dataset.cameraUrl!==undefined){
  const value=input.value.trim();
  input.setCustomValidity(!value||Cameras.viewerUrl(value)?'':'VDO.Ninja の視聴URLを入力してください。');
  if(input.validity.valid){
   (draft.cameras??=Array(Cameras.count).fill(''))[Number(input.dataset.cameraUrl)]=value;
   changed();
  }
  return;
 }
 if(input.dataset.rosterIndex!==undefined){
  const preset=TeamDisplay.findPreset(rosterTag);
  const index=Number(input.dataset.rosterIndex);
  const key=input.dataset.rosterField;
  const entries=rosterEntries(preset);
  entries[index][key]=input.value;
  (draft.rosters??={})[preset.tag]=entries;
  for(const [teamId,team] of Object.entries(draft.teams)){
   if(rosterPreset(team)!==preset)continue;
   team.playerProfile?.slots.forEach((slot,player)=>{
    if(slot===index&&key==='name')team.players[player].name=input.value;
   });
   $('#lineup-'+teamId).innerHTML=lineupFields(team,teamId);
  }
  changed();
  return;
 }
 if(input.dataset.teamTag&&!e.isComposing)updateTeamTag(input);
 const id=input.dataset.logoScale;
 if(!id)return;
 const scale=TeamDisplay.logoScale(Number(input.value));
 draft.teams[id].logoScale=scale;
 const fields=input.closest('.logo-upload');
 fields.querySelector('output').value=`${scale}%`;
 fields.querySelector('.team-logo img').style.setProperty('--logo-scale',scale/100);
 changed();
});
$('#editor').addEventListener('input',e=>{const path=e.target.dataset.path;if(!path)return;let v=e.target.type==='checkbox'?e.target.checked:e.target.value;if(e.target.type==='number'){if(!e.target.checkValidity())return;v=v===''&&!path.startsWith('intermission.')?null:Number(v);}if(path==='winner'&&v==='')v=null;assign(path,v);changed();});
$('#editor').addEventListener('change',async e=>{
 const cameraPath=e.target.dataset.cameraPlayer;
 if(cameraPath){
  const [team,index]=cameraPath.split('.');
  const player=draft.teams[team].players[index];
  if(e.target.value)player.camera=Number(e.target.value);
  else delete player.camera;
  changed();
  return;
 }
 if(e.target.id==='roster-team'){
  rosterTag=e.target.value;
  render();
  return;
 }
 const lineupTeam=e.target.dataset.lineupTeam;
 if(lineupTeam){
  const team=draft.teams[lineupTeam];
  const preset=rosterPreset(team);
  const index=Number(e.target.dataset.lineupSlot);
  const player=team.players[index];
  const choice=e.target.value;
  const slot=choice===''||choice==='manual'?null:Number(choice);
  if(slot!==null){
   if(!preset)return;
   const profile=team.playerProfile??={tag:preset.tag,slots:Array(5).fill(null)};
   if(profile.slots.includes(slot)&&profile.slots[index]!==slot)return;
   profile.slots[index]=slot;
   player.name=rosterEntries(preset)[slot].name;
  }else{
   if(team.playerProfile)team.playerProfile.slots[index]=null;
   if(choice===''||player.name===`Player ${index+1}`)player.name='';
  }
  if(choice==='manual')player.manualName=true;
  else delete player.manualName;
  changed();
  render();
  const focusTarget=choice==='manual'?`[data-path="teams.${lineupTeam}.players.${index}.name"]`:
   `[data-lineup-team="${lineupTeam}"][data-lineup-slot="${index}"]`;
  $('#editor').querySelector(focusTarget)?.focus();
  return;
 }
 const teamId=e.target.dataset.teamPreset;
 if(teamId){
  const preset=TeamDisplay.findPreset(e.target.value);
  if(!preset)return;
  const team=draft.teams[teamId];
  const sameTeam=TeamDisplay.findPreset(team.tag)===preset&&TeamDisplay.findPreset(team.name)===preset;
  const hasMatchData=team.kills!==null||team.gold!==null||team.bans.some(Boolean)||
   team.players.some(player=>player.champion||['kills','deaths','assists','damage'].some(key=>player[key]!==null))||
   draft.events.some(event=>event.team===teamId)||draft.winner===teamId;
  if(!sameTeam&&hasMatchData&&!await confirmAction('この枠には試合データがあります。記録を残したまま登録チームに切り替えますか？')){
   e.target.value='';
   return;
  }
  if(team.logo!==preset.logo)delete team.logoScale;
  Object.assign(team,{name:preset.name,tag:preset.tag,logo:preset.logo});
  if(!sameTeam){
   team.playerProfile={tag:preset.tag,slots:Array(5).fill(null)};
   team.players.forEach(player=>{player.name='';delete player.manualName;delete player.camera;});
  }
  rosterTag=preset.tag;
  changed();
  render();
  return;
 }
 if(e.target.id==='bgm-scene'){
  bgmPreview.stop();
  bgmScene=e.target.value;
  render();
  return;
 }
 if(e.target.id==='bgm-track'){
  const track=Object.values(draft.bgm??{}).find(item=>item.file===e.target.value);
  bgmPreview.stop();
  if(track)(draft.bgm??={})[bgmScene]=track;
  else if(draft.bgm)delete draft.bgm[bgmScene];
  changed();
  render();
  return;
 }
 if(e.target.id==='bgm-file'){await uploadBgm(e.target.files[0],bgmScene);return;}
 if(e.target.id==='result-csv-file'){
  const file=e.target.files[0];
  e.target.value='';
  if(!file||resultCsvBusy)return;
  resultCsvBusy=true;
  const sourceDraft=draft;
  const matchId=draft.matchId;
  try{
   const data=await ResultCsv.readFile(file);
   await Champions.ready.catch(()=>{});
   if(tab!=='result'||draft!==sourceDraft||draft.matchId!==matchId)return;
   const registered={};
   const riotIds=Object.fromEntries(Object.entries(draft.teams).map(([id,team])=>{
    const preset=rosterPreset(team);
    const entries=preset?rosterEntries(preset):[];
    registered[id]=entries;
    return [id,team.playerProfile?.slots.map(slot=>entries[slot]?.riotId||'')];
   }));
   const selection=await ResultCsv.review(data,draft,file.name,riotIds,registered);
   if(!selection)return;
   if(draft!==sourceDraft||draft.matchId!==matchId)throw Error('試合データが更新されました。CSVを読み直してください。');
   draft=ResultCsv.apply(draft,data,selection.teamOne,selection.slots,Champions.find);
   changed();
   render();
   message('CSVの10人分を下書きへ取り込みました。確認後に本番へ反映してください。');
  }catch(error){
   message(error.message||'試合結果CSVを読み込めませんでした。',true);
  }finally{
   resultCsvBusy=false;
  }
  return;
 }
 if(e.target.id==='objective-team')objectiveTeam=e.target.value;
 if(e.target.id==='objective-kind')objectiveKind=e.target.value;
 if(e.target.id==='sponsor-files'){
  const files=Array.from(e.target.files);
  await addSponsors(files);
  e.target.value='';
  return;
 }
 if(e.target.id==='tournament-logo-file'){
  const file=e.target.files[0];
  e.target.value='';
  await setTournamentLogo(file);
  return;
 }
 const id=e.target.dataset.logo;
 if(id){const f=e.target.files[0];if(!f)return;if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>2000000){message('PNG / JPEG / WebP、2MB以下の画像を選んでください。',true);return;}try{const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(f);});const img=new Image();img.src=data;await img.decode();const team=draft.teams[id];if(team.logo!==data)delete team.logoScale;team.logo=data;changed();render();}catch{message('画像を読み込めませんでした。',true);}}
 if(e.target.id==='import'){const f=e.target.files[0];if(!f)return;try{if(f.size>7000000)throw Error();const s=JSON.parse(await f.text());validateImport(s);if(!await confirmAction('現在の下書きを読み込んだデータで置き換えますか？'))return;draft=s;resetDraftControls();draft.effect=null;changed();render();message('プレビューへ読み込みました。本番は変更していません。');}catch{message('対応する保存JSONではありません。',true);}}
});
function validateImport(s){
 if(s?.cameras!==undefined&&(!Array.isArray(s.cameras)||s.cameras.length!==Cameras.count||
    s.cameras.some(url=>typeof url!=='string'||url.length>2048||(url&&!Cameras.viewerUrl(url)))))throw Error();
 const validName=value=>typeof value==='string'&&value.length<=100;
 if(s?.rosters!==undefined&&(!s.rosters||Array.isArray(s.rosters)||typeof s.rosters!=='object'||
    Object.entries(s.rosters).some(([tag,names])=>!TeamDisplay.validTag(tag)||!Array.isArray(names)||
     names.length!==TeamDisplay.rosterSize||!names.every(entry=>validName(entry)||
      (entry&&validName(entry.name)&&validName(entry.riotId))))))throw Error();
 for(const team of Object.values(s?.teams??{})){
  const profile=team?.playerProfile;
  if(profile!==undefined&&(!profile||!TeamDisplay.validTag(profile.tag)||!TeamDisplay.validSlots(profile.slots)))throw Error();
  if(Array.isArray(team?.players)&&team.players.some(player=>player?.manualName!==undefined&&typeof player.manualName!=='boolean'))throw Error();
  if(Array.isArray(team?.players)&&team.players.some(player=>player?.camera!==undefined&&
    (!Number.isInteger(player.camera)||player.camera<1||player.camera>Cameras.count)))throw Error();
 }
 if(s?.bgm!==undefined&&(!s.bgm||Array.isArray(s.bgm)||typeof s.bgm!=='object'||
    Object.entries(s.bgm).some(([scene,track])=>scene==='off'||!Object.hasOwn(sceneLabels,scene)||!track||
     typeof track.name!=='string'||track.name.length>160||typeof track.file!=='string'||!bgmFilePattern.test(track.file))))throw Error();
 if(s?.draftSound!==undefined&&typeof s.draftSound!=='boolean')throw Error();
 if(s?.intermission!==undefined&&!Intermission.valid(s.intermission))throw Error();
 if(s?.sponsors!==undefined&&(!Array.isArray(s.sponsors)||s.sponsors.length>sponsorCountLimit||
    s.sponsors.some(image=>typeof image!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(image))||
    s.sponsors.reduce((total,image)=>total+image.length,0)>sponsorDataLimit))throw Error();
 if(s?.draftFlow&&(!Number.isInteger(s.draftFlow.step)||s.draftFlow.step<0||s.draftFlow.step>20||typeof s.draftFlow.enabled!=='boolean'||!['blue','red'].includes(s.draftFlow.firstSide??'blue')||(s.draftFlow.last!=null&&(!Number.isInteger(s.draftFlow.last)||s.draftFlow.last<0||s.draftFlow.last>=s.draftFlow.step))))throw Error();
 if(s?.draftFlow?.pickOrder!==undefined){
  const order=s.draftFlow.pickOrder;
  if(!order||typeof order!=='object'||Array.isArray(order)||
     Object.entries(order).some(([team,slots])=>!['a','b'].includes(team)||!Array.isArray(slots)||
      slots.length!==5||![0,1,2,3,4].every(slot=>slots.includes(slot))))throw Error();
 }
 if(s?.draftFlow?.roleDraft!==undefined){
  const teams=s.draftFlow.roleDraft;
  if(!draftTurnsComplete(s)||!teams||Object.keys(teams).sort().join()!=='a,b')throw Error();
  for(const {picks,assigned} of Object.values(teams)){
   if(!Array.isArray(picks)||picks.length!==5||!picks.every(pick=>typeof pick==='string'&&pick.length<=100)||
      !Array.isArray(assigned)||assigned.length!==5)throw Error();
   const used=assigned.filter(slot=>slot!==null);
   if(new Set(used).size!==used.length||!used.every(slot=>Number.isInteger(slot)&&picks[slot]))throw Error();
  }
 }
 if(s?.draftFlow?.completedAt!==undefined&&
  (s.draftFlow.step!==20||!Number.isInteger(s.draftFlow.completedAt)||s.draftFlow.completedAt<0||s.draftFlow.completedAt>1e15))throw Error();
 if(!s||s.schema!==1||typeof s.scene!=='string'||!Object.hasOwn(sceneLabels,s.scene)||s.scene==='cover'||typeof s.matchId!=='string'||typeof s.damageLabel!=='string'||!s.sides||Object.keys(s.sides).sort().join()!=='blue,red'||Object.values(s.sides).sort().join()!=='a,b'||![null,'a','b'].includes(s.winner)||!s.cover||typeof s.cover.visible!=='boolean'||typeof s.cover.title!=='string'||typeof s.cover.subtitle!=='string'||!Array.isArray(s.events)||s.events.length>1000)throw Error();
 const str=v=>typeof v==='string'&&v.length<=100;const num=v=>v===null||(Number.isInteger(v)&&v>=0&&v<=100000000);
 for(const id of ['a','b']){const t=s.teams?.[id];if(!t||!str(t.name)||(t.logoScale!==undefined&&!TeamDisplay.validLogoScale(t.logoScale))||(t.tag!==undefined&&!str(t.tag))||typeof t.logo!=='string'||t.logo.length>3000000||(t.logo&&!/^data:image\/(png|jpeg|webp);base64,/.test(t.logo)&&!TeamDisplay.presets.some(team=>team.logo===t.logo))||!num(t.kills)||!num(t.gold)||!Array.isArray(t.players)||t.players.length!==5||!Array.isArray(t.bans)||t.bans.length!==5||!t.bans.every(str))throw Error();for(const p of t.players)if(!str(p.name)||!str(p.champion)||!['kills','deaths','assists','damage'].every(k=>num(p[k])))throw Error();}
 if(s.tournamentName!==undefined&&!str(s.tournamentName))throw Error();
 for(const key of ['dayName','matchName'])if(s[key]!==undefined&&!str(s[key]))throw Error();
 const tournamentLogo=s.tournamentLogo;
 if(tournamentLogo!==undefined&&(typeof tournamentLogo!=='string'||tournamentLogo.length>tournamentLogoDataLimit||
    (tournamentLogo&&!/^data:image\/(png|jpeg|webp);base64,/.test(tournamentLogo))))throw Error();
 if(s.gameTime!==undefined&&(typeof s.gameTime!=='string'||(s.gameTime!==''&&!/^[0-9]{1,3}:[0-5][0-9]$/.test(s.gameTime))))throw Error();
 const ids=new Set();for(const e of s.events){if(!e||!str(e.id)||ids.has(e.id)||!['a','b'].includes(e.team)||!Object.hasOwn(objects,e.kind))throw Error();ids.add(e.id);}
}
$('#editor').addEventListener('click',async e=>{const b=e.target.closest('button[data-action]');if(!b)return;const action=b.dataset.action;
 if(b.closest('#result-share')){await runResultShare(action);return;}
 if(action==='play-bgm'){
  bgmPreview.select(draft.bgm?.[bgmScene]?.file);
  try{await bgmPreview.play();}catch(error){if(error.name!=='AbortError')message('BGMを再生できませんでした。',true);}
  return;
 }
 if(action==='stop-bgm'){bgmPreview.stop();return;}
 if(action==='export'){const url=URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`lol-overlay-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
 if(action==='reload'){if(await confirmAction('未反映の編集を破棄して、本番から読み直しますか？'))load();return;}
 if(action==='swap'){
  [draft.sides.blue,draft.sides.red]=[draft.sides.red,draft.sides.blue];
  if(draft.draftFlow?.enabled){
   draft.draftFlow.firstSide=draft.draftFlow.firstSide==='red'?'blue':'red';
   if(draftFirstSide)draftFirstSide=draftFirstSide==='red'?'blue':'red';
  }
 }
 if(action==='start-wait-clock'||action==='stop-wait-clock'){
  const settings=draft.intermission??=Intermission.defaults();
  settings.endsAt=action==='start-wait-clock'&&settings.duration?Date.now()+settings.duration*1000:0;
 }
 if(action==='remove-logo'){
  const team=draft.teams[b.dataset.team];
  team.logo='';
  delete team.logoScale;
 }
 if(action==='reset-logo-scale')delete draft.teams[b.dataset.team].logoScale;
 if(action==='remove-tournament-logo'){
  tournamentLogoRequest++;
  draft.tournamentLogo='';
 }
 if(action==='remove-sponsor')draft.sponsors=draft.sponsors.filter((_,index)=>index!==Number(b.dataset.index));
 if(action==='effect')draft.effect={id:crypto.randomUUID(),team:objectiveTeam,kind:objectiveKind,until:Date.now()+6000};
 if(action==='stop')draft.effect=null;
 if(action==='record')draft.events.push({id:crypto.randomUUID(),team:objectiveTeam,kind:objectiveKind});
 if(action==='delete-event')draft.events=draft.events.filter(item=>item.id!==b.dataset.id);
 if(action==='reset'){if(!await confirmAction('下書きの試合情報をリセットしますか？本番は反映するまで変わりません。'))return;resetDraftControls();draft.draftFlow={enabled:false,step:0};draft.matchId=crypto.randomUUID();draft.events=[];draft.winner=null;draft.gameTime='';draft.effect=null;draft.scene='game';for(const t of Object.values(draft.teams)){t.kills=null;t.gold=null;t.bans=['','','','',''];for(const p of t.players){p.champion='';p.kills=p.deaths=p.assists=p.damage=null;}}}
 changed();render();
});
$('.control-editor').addEventListener('click',event=>{
 const button=event.target.closest('button[data-tab]');
 if(button)setTab(button.dataset.tab);
});
$('#scene-picker').addEventListener('click',event=>{
 const scene=event.target.closest('button[data-scene]')?.dataset.scene;
 if(!scene||!draft)return;
 if(visibleScene(draft)!==scene){
  draft.cover.visible=scene==='cover';
  if(scene!=='cover')draft.scene=scene;
  changed();
 }
 if(sceneTabs[scene]&&tab!==sceneTabs[scene]){
  setTab(sceneTabs[scene]);
  if($('#tabs').getBoundingClientRect().top<$('.publish-bar').getBoundingClientRect().bottom){
   $('#tabs').scrollIntoView({block:'start'});
  }
 }
});
$('#preview').addEventListener('load',preview);
async function readOutput(){
 const response=await fetch(stateEndpoint,{signal:AbortSignal.timeout(5000)});
 if(!response.ok)throw Error();
 return response.json();
}
function acceptOutput(data){
 outputGeneration++;
 output=data;
 revision=data.revision;
 live=data.state;
}
function resetDraft(data){
 bgmPreview.stop();
 acceptOutput(data);
 resetDraftControls();
 draft=structuredClone(live);
 draft.effect=null;
 dirty=false;
 render();
 showScenePicker();
 preview();
 message('');
}
async function watchOutput(){
 const generation=outputGeneration;
 let latest;
 try{latest=await readOutput();}catch{/* Update the connection indicator below. */}
 if(generation===outputGeneration){
  if(latest&&!draft&&!busy){
   resetDraft(latest);
   $('#publish').disabled=false;
  }else output=latest;
  showBroadcastStatus();
 }
 setTimeout(watchOutput,1000);
}
async function load(){
 if(busy)return;
 busy=true;
 $('#publish').disabled=true;
 try{
  resetDraft(await readOutput());
 }catch{message('ローカルサーバーに接続できません。起動状態を確認してください。',true);}
 finally{
  showBroadcastStatus();
  busy=false;
  $('#publish').disabled=!draft;
 }
}
async function publishState(state){
 const response=await fetch(publishEndpoint,{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({revision,state})
 });
 const data=await response.json();
 if(!response.ok)throw Error(data.error);
 acceptOutput(data);
}
$('#publish').addEventListener('click',async()=>{
 if(busy||!draft)return;
 if(![...document.querySelectorAll('#editor input')].every(i=>i.reportValidity()))return;
 busy=true;
 $('#publish').disabled=true;
 const localDraft=draft;
 const snapshot=JSON.stringify(localDraft);
 const sent=structuredClone(draft);
 if(sent.draftFlow){delete sent.draftFlow.roleDraft;delete sent.draftFlow.pickOrder;}
 const pendingSlots=unpublishedDraftSlots(sent);
 for(const slot of pendingSlots)Champions.set(sent,slot,'');
 if(sent.draftFlow?.enabled&&sent.draftFlow.step===Champions.steps.length&&sent.draftFlow.completedAt===undefined){
  sent.draftFlow.completedAt=Date.now();
 }
 if(sent.effect&&sent.effect.id!==live.effect?.id)sent.effect.until=Date.now()+6000;
 try{
  await publishState(sent);
  bgmPreview.stop();
  if(draft===localDraft&&JSON.stringify(draft)===snapshot){
   draft=structuredClone(live);
   draft.effect=null;
   for(const slot of pendingSlots)Champions.set(draft,slot,Champions.get(localDraft,slot));
   dirty=hasUnpublishedDraft();
   showScenePicker();
   preview();
   if(tab==='draft')render();
  }
  message(demoMode?'試験表示へ反映しました。':'本番へ反映し、このPCに保存しました。');
 }catch(error){message(error.message||'反映できませんでした。',true);}
 finally{
  showBroadcastStatus();
  busy=false;
  $('#publish').disabled=false;
 }
});
if(demoMode){document.body.classList.add('test-mode');document.title='LoL Overlay · 試験操作';$('#publish').textContent='試験表示へ反映';$('#mode-banner').hidden=false;$('#reset-demo').hidden=false;$('#output-link').href='/overlay?demo=1';$('#output-link').textContent='試験表示 ↗';}
$('#reset-demo').addEventListener('click',async()=>{if(!await confirmAction('試験用の下書きを初期サンプルに戻しますか？'))return;try{const r=await fetch('/demo/sample');if(!r.ok)throw Error();draft=await r.json();resetDraftControls();changed();render();message('試験サンプルを読み込みました。試験表示へ反映すると保存されます。');}catch{message('サンプルを読み込めません。',true);}});
addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
addEventListener('DOMContentLoaded',()=>{
 setTab(tab);
 load().then(watchOutput);
});
