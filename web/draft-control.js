let draftSearch='', draftFreeEdit=false;

function resetDraftControls(){
 draftCursor=draftFirstSide=undefined;
 draftSearch='';
 draftFreeEdit=false;
}

function isLiveDraft(){
 return live?.matchId===draft.matchId&&Boolean(live.draftFlow?.enabled);
}

function draftControlState(){
 const guided=isLiveDraft();
 const firstSide=guided?live.draftFlow.firstSide??'blue':draftFirstSide??draft.draftFlow?.firstSide??'blue';
 const order=Champions.order({draftFlow:{firstSide}});
 const next=guided?live.draftFlow.step:0;
 const index=draftCursor??next;
 const choices=guided?{teams:draft.teams,sides:live.sides}:draft;
 return {guided,order,next,index,step:order[index],choices};
}

function copyDraftChoices(target,source){
 for(const [id,team] of Object.entries(target.teams)){
  const saved=source?.teams[id];
  team.bans=saved?[...saved.bans]:team.bans.map(()=>'');
  team.players.forEach((player,i)=>{player.champion=saved?.players[i].champion??'';});
 }
}

function restrictSettingsPublish(sent){
 const guided=isLiveDraft();
 if(!guided&&draftFreeEdit)return false;
 const sameMatch=sent.matchId===live.matchId;
 copyDraftChoices(sent,sameMatch?live:null);
 if(sameMatch&&live.draftFlow)sent.draftFlow=structuredClone(live.draftFlow);
 else delete sent.draftFlow;
 // Changing sides during a guided draft would reinterpret the on-air pick order.
 if(guided)sent.sides={...live.sides};
 return true;
}

function draftStepLabel(step){
 const side=step.side==='blue'?'青側':'赤側';
 return `${side} ${step.kind.toUpperCase()} ${step.slot+1}`;
}

function draftChoiceName(value){
 return Champions.find(value)?.name||value;
}

function renderDraftChoices(context){
 const {guided,order,next,index,step,choices}=context;
 if(!step)return '';
 const query=Champions.normalize(draftSearch);
 const confirmed=new Set(), drafted=new Map();
 for(const [i,slot] of order.entries()){
  if(i===index)continue;
  const value=Champions.get(choices,slot);
  if(value)drafted.set(Champions.normalize(Champions.find(value)?.id||value),i);
  if(guided&&i<next){
   const aired=Champions.get(live,slot);
   if(aired)confirmed.add(Champions.normalize(Champions.find(aired)?.id||aired));
  }
 }
 const selected=Champions.find(Champions.get(choices,step))?.id;
 return Champions.items.filter(c=>[c.id,c.name,c.nameEn].some(v=>Champions.normalize(v).includes(query))).map(c=>{
  const key=Champions.normalize(c.id), other=drafted.get(key);
  const aired=confirmed.has(key);
  const move=guided&&index===next&&other>next&&!aired;
  const disabled=aired||(other!==undefined&&!move);
  const status=aired?'配信で使用済み':other===undefined?c.nameEn:
   `${other+1}手目で選択済み${move?' · 今の枠へ移す':''}`;
  return `<button type="button" data-draft-champion="${esc(c.id)}" aria-pressed="${c.id===selected}" ${move?`data-move-from="${other}"`:''} ${disabled?'disabled':''}>
   <img src="${esc(c.image)}" alt="" loading="lazy"><strong>${esc(c.name)}</strong><small>${esc(status)}</small>
  </button>`;
 }).join('')||(Champions.items.length?' <p>一致するチャンピオンがありません。</p>':' <p>チャンピオン一覧を読み込み中です。</p>');
}

function renderDraftSlot({order,guided,next,index,choices},i,label,playerName){
 const slot=order[i];
 const value=Champions.get(choices,slot), champion=Champions.find(value);
 const status=guided&&i<next?(value===Champions.get(live,slot)?'確定済み':'修正の下書き'):
  guided&&i===next?'次の手':value?'下書き':'';
 return `<li><button type="button" data-draft-step="${i}" data-side="${slot.side}" aria-pressed="${i===index}" ${guided&&i===next?'aria-current="step"':''}>
  <span class="draft-timeline-label">${esc(label)}${playerName?`<strong>${esc(playerName)}</strong>`:''}</span>
  <span class="draft-timeline-choice">${champion?`<img src="${esc(champion.image)}" alt="" loading="lazy">`:''}${esc(draftChoiceName(value)||'未入力')}</span>
  ${status?`<small>${status}</small>`:''}
 </button></li>`;
}

function renderDraftTimeline(context){
 const {order}=context;
 const phases=[['前半 BAN',0,6],['前半 PICK',6,12],['後半 BAN',12,16],['後半 PICK',16,20]];
 return `<article class="panel draft-timeline"><h2>全20手の流れ</h2><div class="draft-phases">${phases.map(([label,start,end])=>`
  <section><h3>${label}</h3><ol>${order.slice(start,end).map((slot,offset)=>
   renderDraftSlot(context,start+offset,`${start+offset+1}. ${draftStepLabel(slot)}`)).join('')}</ol></section>`).join('')}</div></article>`;
}

function renderDraftRosters(context){
 const {order,choices}=context;
 return `<article class="panel draft-timeline draft-rosters"><h2>チーム別のPICK</h2><div class="draft-phases">${['blue','red'].map(side=>{
  const team=choices.teams[choices.sides[side]];
  const sideLabel=side==='blue'?'青側':'赤側';
  return `<section><h3>${sideLabel} · ${esc(team.name)}</h3><ol>${team.players.map((player,slot)=>{
   const i=order.findIndex(turn=>turn.side===side&&turn.kind==='pick'&&turn.slot===slot);
   return renderDraftSlot(context,i,`PICK ${slot+1}`,player.name);
  }).join('')}</ol></section>`;
 }).join('')}</div></article>`;
}

function renderDraftControls(){
 const context=draftControlState();
 const {guided,order,next,index,step,choices}=context;
 const correcting=guided&&index<next;
 const takingTurn=guided&&index===next&&Boolean(step);
 const selected=step?Champions.get(choices,step):'';
 const saved=correcting?Champions.get(live,step):'';
 const firstSide=draftFirstSide??draft.draftFlow?.firstSide??'blue';
 const aired=guided?(order[next]?`${next+1} / ${order.length} · ${draftStepLabel(order[next])}`:'20 / 20 · 完了'):'配信開始前';
 const editing=step?`${index+1}手目 · ${draftStepLabel(step)}`:'全20手を確定しました';
 const action=correcting?(selected?'修正を反映':'解除を反映'):'確定して次へ';
 const canCommit=correcting?selected!==saved:Boolean(selected);
 const actionButton=takingTurn||correcting?`<button type="button" class="primary" data-draft-command="confirm" ${canCommit?'':'disabled'}>${action}</button>`:'';
 const setup=`<label>先攻<select id="draft-first-side">${['blue','red'].map(side=>`
  <option value="${side}" ${side===firstSide?'selected':''}>${side==='blue'?'青側':'赤側'} · ${esc(draft.teams[draft.sides[side]].name)}</option>`).join('')}</select></label>
  <div class="button-row"><button type="button" data-draft-command="start" ${guided?'':'class="primary"'}>${guided?'ドラフトを配信で最初からやり直す':'ドラフトを配信で開始'}</button>
  ${guided?'':`<button type="button" data-draft-command="free" aria-pressed="${draftFreeEdit}">${draftFreeEdit?'進行の準備に戻る':'自由編集に切り替える'}</button>`}</div>`;
 return `<article class="panel draft-desk">
  ${guided?'':`<section class="draft-setup"><h2>${draftFreeEdit?'BAN / PICK 自由編集':'BAN / PICK 準備'}</h2>${setup}</section>`}
  <div class="draft-status">
   <div><span>配信の次の手</span><strong>${aired}</strong></div>
   <div><span>${correcting?'修正中':guided&&index>next&&step?'下書き中':'選択枠'}</span><strong>${editing}</strong></div>
   ${guided&&index!==next?'<button type="button" data-draft-command="current">配信の次の手に戻る</button>':''}
  </div>
  ${step?`<div class="draft-selection">
   <div><span class="hint">${esc(choices.teams[choices.sides[step.side]].name)}</span><strong>${esc(draftChoiceName(selected)||'チャンピオン未選択')}</strong></div>
   <div class="button-row">${selected?'<button type="button" data-draft-command="clear">選択を解除</button>':''}${actionButton}</div>
  </div>
  <label for="draft-champion-search">チャンピオンを検索</label>
  <input id="draft-champion-search" type="search" value="${esc(draftSearch)}" placeholder="アーリ / Ahri" autocomplete="off">
  <div id="draft-champion-grid" class="draft-champion-grid">${renderDraftChoices(context)}</div>`:
  '<p class="hint">試合中の画面へ切り替えるか、時系列から確定済みの枠を修正できます。</p>'}
  ${guided?`<details class="draft-setup"><summary>ドラフトの開始設定</summary>${setup}</details>`:''}
 </article>${renderDraftTimeline(context)}${renderDraftRosters(context)}`;
}

function focusDraftSearch({scroll=false}={}){
 $('#draft-champion-search')?.focus({preventScroll:!scroll});
}

function selectDraftStep(index){
 draftCursor=index;
 draftSearch='';
 render();
 focusDraftSearch({scroll:true});
}

async function publishDraftTurn(startSide){
 if(busy)return;
 const {guided,order,next,index,step,choices}=draftControlState();
 if(startSide&&(live.matchId!==draft.matchId||live.sides.blue!==draft.sides.blue)){
  message('試合やサイドの設定を確認してください。先に配信に反映してから開始してください。',true);
  return;
 }
 const state=structuredClone(live);
 const correcting=guided&&index<next;
 if(startSide){
  state.draftFlow={enabled:true,firstSide:startSide,step:0};
  state.scene='draft';
  state.cover.visible=false;
  copyDraftChoices(state,null);
 }else{
  if(!guided||!step||index>next)return;
  const value=Champions.get(choices,step);
  if(correcting?value===Champions.get(live,step):!value)return;
  if(value&&Champions.used(state,value,step)){
   message('配信済みのBAN / PICKと重複しています。選び直してください。',true);
   return;
  }
  Champions.set(state,step,value);
  if(!correcting){
   state.draftFlow.step=index+1;
   state.draftFlow.last=index;
   if(state.draftFlow.step===order.length)state.draftFlow.completedAt=Date.now();
  }
 }
 busy=true;
 $('#publish').disabled=true;
 $('#editor').inert=true;
 try{
  await publishState(state);
  draft.draftFlow=structuredClone(live.draftFlow);
  if(startSide){
   draft.scene=live.scene;
   draft.cover.visible=live.cover.visible;
   resetDraftControls();
  }else{
   draftCursor=correcting?index:undefined;
   draftSearch='';
  }
  dirty=hasUnpublishedDraft();
  showScenePicker();
  preview();
  render();
  message(startSide?'ドラフトを配信で開始しました。':correcting?'選んだ枠の修正を配信に反映しました。':'確定した1手を配信に反映しました。');
 }catch(error){
  message(error.message||'配信に反映できませんでした。',true);
 }finally{
  busy=false;
  $('#editor').inert=false;
  $('#publish').disabled=false;
  showBroadcastStatus();
 }
 if(tab==='draft'&&!correcting)focusDraftSearch();
}

$('#editor').addEventListener('click',async event=>{
 if(busy||!draft)return;
 const button=event.target.closest('[data-draft-step],[data-draft-champion],[data-draft-command]');
 if(!button||button.disabled)return;
 const {order,next,index,step,choices}=draftControlState();
 if(button.dataset.draftStep!==undefined){
  selectDraftStep(Number(button.dataset.draftStep));
  return;
 }
 if(button.dataset.draftChampion&&step){
  if(button.dataset.moveFrom!==undefined)Champions.set(choices,order[Number(button.dataset.moveFrom)],'');
  Champions.set(choices,step,button.dataset.draftChampion);
  changed();
  render();
  const commit=$('[data-draft-command="confirm"]');
  if(commit&&!commit.disabled)commit.focus({preventScroll:true});
  else focusDraftSearch();
  return;
 }
 switch(button.dataset.draftCommand){
 case 'start': {
  const startSide=draftFirstSide??draft.draftFlow?.firstSide??'blue';
  const side=startSide==='red'?'赤側':'青側';
  if(await confirmAction(`${side}先攻で、空の第1手から配信します。この試合の候補は管理画面に残ります。`))await publishDraftTurn(startSide);
  break;
 }
 case 'current': selectDraftStep(next); break;
 case 'confirm': await publishDraftTurn(); break;
 case 'clear':
  if(!step)return;
  Champions.set(choices,step,'');
  changed();
  render();
  focusDraftSearch();
  break;
 case 'free':
  draftFreeEdit=!draftFreeEdit;
  selectDraftStep(index);
  showBroadcastStatus();
  break;
 }
});

$('#editor').addEventListener('input',event=>{
 if(event.target.id!=='draft-champion-search')return;
 draftSearch=event.target.value;
 const grid=$('#draft-champion-grid');
 grid.innerHTML=renderDraftChoices(draftControlState());
 grid.scrollTop=0;
});
$('#editor').addEventListener('change',event=>{
 if(event.target.id!=='draft-first-side')return;
 draftFirstSide=event.target.value;
 if(isLiveDraft())return;
 draftCursor=undefined;
 draftSearch='';
 render();
 $('#draft-first-side')?.focus({preventScroll:true});
});
Champions.ready.then(()=>{if(tab==='draft')render();}).catch(error=>message(error.message,true));
