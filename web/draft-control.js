const draftRoles=TeamDisplay.roles;
let draftSearch='';

function resetDraftControls(){
 draftCursor=draftFirstSide=undefined;
 draftSearch='';
}

function draftTurnsComplete(state){
 return state.draftFlow?.enabled&&state.draftFlow.step===Champions.steps.length;
}

function draftControlState(){
 const guided=Boolean(draft.draftFlow?.enabled);
 const firstSide=guided?draft.draftFlow.firstSide:draftFirstSide??draft.draftFlow?.firstSide;
 const order=Champions.order({draftFlow:{firstSide}});
 const next=guided?draft.draftFlow.step:0;
 const index=draftCursor??next;
 return {guided,order,next,index,step:order[index],choices:draft};
}

function unpublishedDraftSlots(state){
 return state.draftFlow?.enabled?Champions.order(state).slice(state.draftFlow.step):[];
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
   if(value)confirmed.add(Champions.normalize(Champions.find(value)?.id||value));
  }
 }
 const selected=Champions.find(Champions.get(choices,step))?.id;
 return Champions.items.filter(c=>[c.id,c.name,c.nameEn].some(v=>Champions.normalize(v).includes(query))).map(c=>{
  const key=Champions.normalize(c.id), other=drafted.get(key);
  const locked=confirmed.has(key);
  const move=guided&&index===next&&other>next&&!locked;
  const disabled=locked||(other!==undefined&&!move);
  const status=locked?'確定済み':other===undefined?c.nameEn:
   `${other+1}手目で選択済み${move?' · 今の枠へ移す':''}`;
  return `<button type="button" data-draft-champion="${esc(c.id)}" aria-pressed="${c.id===selected}" ${move?`data-move-from="${other}"`:''} ${disabled?'disabled':''}>
   <img src="${esc(c.image)}" alt="" loading="lazy"><strong>${esc(c.name)}</strong><small>${esc(status)}</small>
  </button>`;
 }).join('')||(Champions.items.length?' <p>一致するチャンピオンがありません。</p>':' <p>チャンピオン一覧を読み込み中です。</p>');
}

function draftPicker(state,slot){
 const team=state.teams[state.sides[slot.side]];
 return {role:draftRoles[slot.slot],name:team.players[slot.slot].name||'選手名未入力'};
}

function draftSlotStatus({guided,next,choices},i,value){
 return guided&&i<next?'確定済み':guided&&i===next?'次の手':value?'下書き':'';
}

function renderDraftSlot(context,i,label){
 const {order,guided,next,index,choices}=context;
 const slot=order[i];
 const value=Champions.get(choices,slot), champion=Champions.find(value);
 const status=draftSlotStatus(context,i,value);
 const picker=slot.kind==='pick'?draftPicker(choices,slot):null;
 return `<li><button type="button" data-draft-step="${i}" data-side="${slot.side}" aria-pressed="${i===index}" ${guided&&i===next?'aria-current="step"':''}>
  <span class="draft-timeline-label">${esc(label)}${picker?`<strong>${esc(picker.role)} · ${esc(picker.name)}</strong>`:''}</span>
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

// One card per role (= pick slot). The role and its champion stay; dragging the player chip swaps players.
function renderDraftPickOrder(context){
 const {order,guided,next,index,choices}=context;
 return `<article class="panel draft-pick-order">
  <h2>ロール・選手・PICK</h2>
  <p class="hint">PICK順はロール順（TOP→SUP）で固定です。選手カード（⠿）をドラッグすると選手だけが入れ替わり、チャンピオンはロールに残ります。チャンピオンを押すと上の一覧で選び直せます。</p>
  <div class="draft-phases">${['blue','red'].map(side=>{
   const teamId=choices.sides[side], team=choices.teams[teamId];
   const sideLabel=side==='blue'?'青側':'赤側';
   return `<section><h3>${sideLabel} · ${esc(team.name)}</h3><ol>${Array.from({length:5},(_,slot)=>{
    const i=order.findIndex(turn=>turn.side===side&&turn.kind==='pick'&&turn.slot===slot);
    const turn=order[i], value=Champions.get(choices,turn), champion=Champions.find(value);
    const picker=draftPicker(choices,turn), status=draftSlotStatus(context,i,value);
    const group=`pick-${side}`;
    return `<li class="pick-card" data-side="${side}" data-drop-group="${group}" data-pick-slot="${slot}" ${guided&&i===next?'data-current':''}>
     <span class="pick-card-turn">PICK ${slot+1} · ${draftRoles[slot]}<small>${i+1}手目</small></span>
     <button type="button" class="pick-card-player" data-drag-group="${group}" data-drag-handle aria-pressed="false"
      title="ドラッグで入れ替え（クリックして入れ替え先をクリックでも可）" aria-label="${esc(picker.role)}の選手 ${esc(picker.name)}を移動">
      <span class="drag-grip" aria-hidden="true">⠿</span><strong>${esc(picker.name)}</strong>
     </button>
     <button type="button" class="pick-card-champion" data-draft-step="${i}" aria-pressed="${i===index}">
      ${champion?`<img src="${esc(champion.image)}" alt="" loading="lazy" draggable="false">`:'<span class="pick-card-empty" aria-hidden="true">?</span>'}
      <strong>${esc(draftChoiceName(value)||'未選択')}</strong>${status?`<small>${status}</small>`:''}
     </button>
    </li>`;
   }).join('')}</ol></section>`;
  }).join('')}</div>
 </article>`;
}

DragSwap.on('pick-',(source,target)=>{
 if(busy||!draft)return;
 const from=source.closest('[data-drop-group]'), side=from?.dataset.side;
 if(!from||side!==target.dataset.side)return;
 const a=Number(from.dataset.pickSlot), b=Number(target.dataset.pickSlot);
 if(a===b)return;
 const rects=[a,b].map(slot=>$(`.pick-card[data-side="${side}"][data-pick-slot="${slot}"] .pick-card-player`).getBoundingClientRect());
 swapLineup(draft.sides[side],a,b);
 changed();
 render();
 const chip=slot=>$(`.pick-card[data-side="${side}"][data-pick-slot="${slot}"] .pick-card-player`);
 DragSwap.animateFrom(chip(a),rects[1]);
 DragSwap.animateFrom(chip(b),rects[0]);
 chip(b)?.focus({preventScroll:true});
});

function renderDraftControls(){
 const context=draftControlState();
 const {guided,order,next,index,step,choices}=context;
 const correcting=guided&&index<next;
 const takingTurn=guided&&index===next&&Boolean(step);
 const selected=step?Champions.get(choices,step):'';
 const picker=step?.kind==='pick'?draftPicker(choices,step):null;
 const selectionLabel=step&&[choices.teams[choices.sides[step.side]].name,picker&&`${picker.role} · ${picker.name}`].filter(Boolean).join(' / ');
 const firstSide=draftFirstSide??draft.draftFlow?.firstSide??'blue';
 const progress=guided?(order[next]?`${next+1} / ${order.length} · ${draftStepLabel(order[next])}`:'20 / 20 · 完了'):'開始前';
 const editing=step?`${index+1}手目 · ${draftStepLabel(order[index])}`:'全20手を確定しました';
 const actionButton=takingTurn?`<button type="button" class="primary" data-draft-command="confirm" ${selected?'':'disabled'}>確定して次へ(本番反映)</button>`:'';
 const setup=`<label>先攻<select id="draft-first-side">${['blue','red'].map(side=>`
  <option value="${side}" ${side===firstSide?'selected':''}>${side==='blue'?'青側':'赤側'} · ${esc(draft.teams[draft.sides[side]].name)}</option>`).join('')}</select></label>
  <div class="button-row"><button type="button" data-draft-command="start">${guided?'下書きの進行を最初からやり直す':'下書きでドラフトを開始'}</button></div>`;
 const soundOn=draft.draftSound!==false;
 return `<article class="panel draft-desk">
  <div class="button-row draft-sound-toggle"><button type="button" data-draft-command="sound" aria-pressed="${soundOn}">BAN / PICK効果音: ${soundOn?'ON':'OFF'}</button><span class="hint">ONの間、本番画面でBAN・PICKが確定するたびに効果音を鳴らします（反映が必要）。</span></div>
  <div class="panel-heading"><h2>BAN / PICK</h2><button type="button" class="danger" data-draft-command="reset">BAN / PICKをリセット</button></div>
  ${guided?'':`<section class="draft-setup">${setup}</section>`}
  <div class="draft-status">
   <div><span>下書きの次の手</span><strong>${progress}</strong></div>
   <div><span>${correcting?'修正中':guided&&index>next&&step?'下書き中':'選択枠'}</span><strong>${editing}</strong></div>
   ${guided&&index!==next?'<button type="button" data-draft-command="current">下書きの次の手に戻る</button>':''}
  </div>
  ${step?`<div class="draft-selection">
   <div><span class="hint">${esc(selectionLabel)}</span><strong>${esc(draftChoiceName(selected)||'チャンピオン未選択')}</strong></div>
   <div class="button-row">${selected?'<button type="button" data-draft-command="clear">選択を解除</button>':''}${actionButton}</div>
  </div>
  <label for="draft-champion-search">チャンピオンを検索</label>
  <input id="draft-champion-search" type="search" value="${esc(draftSearch)}" placeholder="アーリ / Ahri" autocomplete="off">
  <div id="draft-champion-grid" class="draft-champion-grid">${renderDraftChoices(context)}</div>`:''}
  ${guided?`<details class="draft-setup"><summary>ドラフトの開始設定</summary>${setup}</details>`:''}
 </article>${renderDraftPickOrder(context)}${renderDraftTimeline(context)}`;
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

async function confirmDraftTurn(step,index){
 const flow=live.draftFlow;
 if(live.scene!=='draft'||live.matchId!==draft.matchId||live.sides.blue!==draft.sides.blue||
    !flow?.enabled||flow.step!==index||(flow.firstSide??'blue')!==(draft.draftFlow.firstSide??'blue')){
  message('先に「本番へ反映」で現在のドラフト進行を反映してください。',true);
  return;
 }
 const value=Champions.get(draft,step);
 if(Champions.used(live,value,step)){
  message('本番のBAN / PICKと重複しています。修正を反映するか、別のチャンピオンを選んでください。',true);
  return;
 }
 const state=structuredClone(live);
 Champions.set(state,step,value);
 state.draftFlow.step=index+1;
 state.draftFlow.last=index;
 if(state.draftFlow.step===Champions.steps.length)state.draftFlow.completedAt=Date.now();

 busy=true;
 $('#publish').disabled=true;
 $('#editor').inert=true;
 try{
  await publishState(state);
  draft.draftFlow=structuredClone(live.draftFlow);
  dirty=hasUnpublishedDraft();
  preview();
  selectDraftStep(live.draftFlow.step);
  message('確定した1手を本番に反映しました。');
 }catch(error){
  message(error.message||'確定した1手を本番に反映できませんでした。',true);
 }finally{
  busy=false;
  $('#publish').disabled=false;
  $('#editor').inert=false;
  showBroadcastStatus();
 }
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
  const firstSide=draftFirstSide??draft.draftFlow?.firstSide??'blue';
  if(draft.draftFlow?.enabled&&!await confirmAction('下書きの進行を第1手に戻しますか？選択済みの候補は残ります。'))return;
  draft.draftFlow={enabled:true,firstSide,step:0};
  draft.scene='draft';
  draft.cover.visible=false;
  resetDraftControls();
  changed();
  render();
  break;
 }
 case 'reset': {
  if(!await confirmAction('下書きのBAN / PICKをすべて消去しますか？'))return;
  for(const slot of order)Champions.set(draft,slot,'');
  if(draft.draftFlow?.enabled){
   draft.draftFlow={enabled:true,firstSide:draft.draftFlow.firstSide??'blue',step:0};
  }
  resetDraftControls();
  changed();
  render();
  break;
 }
 case 'sound':
  draft.draftSound=draft.draftSound===false;
  changed();
  render();
  break;
 case 'current': selectDraftStep(next); break;
 case 'confirm':
  if(!draft.draftFlow?.enabled||index!==next||!step||!Champions.get(choices,step))return;
  await confirmDraftTurn(step,index);
  break;
 case 'clear':
  if(!step)return;
  Champions.set(choices,step,'');
  changed();
  render();
  focusDraftSearch();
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
 if(draft.draftFlow?.enabled)return;
 draftCursor=undefined;
 draftSearch='';
 render();
 $('#draft-first-side')?.focus({preventScroll:true});
});
Champions.ready.then(()=>{if(tab==='draft')render();}).catch(error=>message(error.message,true));
