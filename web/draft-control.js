function draftIndex(){
 return draftCursor??draft.draftFlow?.step??0;
}
function currentDraftTurn(){
 return draft.draftFlow?.enabled?Champions.order(draft)[draftIndex()]:null;
}
function championSlot(side,kind,slot,value,label){
 const c=Champions.find(value),active=currentDraftTurn();
 const selected=active&&active.side===side&&active.kind===kind&&active.slot===slot;
 return `<div class="champion-slot ${selected?'current-slot':''}"><button data-champion-slot="${side},${kind},${slot}" class="slot-select">${c?`<img src="${c.image}" alt="">`:'<span class="empty-portrait">＋</span>'}<span><small>${esc(label)}</small><strong>${esc(c?.name||value||'チャンピオンを選択')}</strong></span></button><button data-clear-slot="${side},${kind},${slot}" aria-label="${esc(label)}を解除">×</button></div>`;
}
function renderDraftControls(){
 const flow=draft.draftFlow||{enabled:false,step:0},step=currentDraftTurn();
 const index=draftIndex();
 const firstSide=draftFirstSide??flow.firstSide??'blue';
 const confirmed=live?.matchId===draft.matchId ? live.draftFlow?.step??0 : 0;
 return `<article class="panel draft-progress">
  <h2>BAN / PICK 進行</h2>
  <p>チーム設定を反映してからドラフトを開始します。「確定して次へ」で現在の1手を配信に反映します。</p>
  <label>先攻<select id="draft-first-side">
   ${['blue','red'].map(side=>`<option value="${side}" ${side===firstSide?'selected':''}>${side==='blue'?'青側':'赤側'} · ${esc(draft.teams[draft.sides[side]].name)}</option>`).join('')}
  </select></label>
  <div class="button-row"><button data-draft-command="start">空のドラフトを配信で開始</button><button data-draft-command="toggle">${flow.enabled?'進行表示を隠す':'進行表示を出す'}</button></div>
  <div class="draft-step-label ${step?.side||''}">${flow.enabled?(step?Champions.label(step)+' · '+esc(draft.teams[draft.sides[step.side]].name):'DRAFT COMPLETE / 全選択完了'):'進行表示OFF · 各枠を自由に編集できます'}</div>
  <div class="button-row">
   <button data-draft-command="back" ${!flow.enabled||index===0?'disabled':''}>一手戻る</button>
   <button data-draft-command="choose" ${!step?'disabled':''}>現在の枠を選択</button>
   <button data-draft-command="next" ${!step?'disabled':''}>確定して次へ</button>
  </div>
  <label>手順へ移動（既存の選択は保持）<select id="draft-step">
   ${Champions.order(draft).map((v,i)=>`<option value="${i}" ${index===i?'selected':''} ${i>confirmed?'disabled':''}>${i+1}. ${Champions.label(v)}</option>`).join('')}
   <option value="20" ${index===20?'selected':''} ${confirmed<20?'disabled':''}>完了</option>
  </select></label>
 </article><div class="two-col">${['blue','red'].map(side=>{
  const t=draft.teams[draft.sides[side]];
  return `<article class="panel ${side}"><h2>${esc(t.name)}</h2>
   ${t.players.map((p,i)=>championSlot(side,'pick',i,p.champion,`PICK ${i+1} · ${p.name}`)).join('')}
   <h3>BAN</h3>${t.bans.map((v,i)=>championSlot(side,'ban',i,v,`BAN ${i+1}`)).join('')}
  </article>`;
 }).join('')}</div>`;
}
async function openChampionPicker(step){
 try{await Champions.ready;}catch(e){message(e.message,true);return;}
 const modal=document.createElement('dialog');modal.className='champion-picker';
 modal.innerHTML=`<div class="panel-heading"><h2>${Champions.label(step)} · チャンピオン選択</h2><button id="close-picker">閉じる</button></div><label>日本語・英語名で検索<input id="champion-search" type="search" placeholder="アーリ / Ahri" autocomplete="off"></label><p class="hint">${Champions.items.length}体 · 他のBAN / PICKで使用中のチャンピオンは選択できません。</p><div class="champion-grid"></div>`;
 const close=()=>{modal.close();modal.remove();};modal.querySelector('#close-picker').onclick=close;modal.addEventListener('cancel',e=>{e.preventDefault();close();});
 function draw(){const query=Champions.normalize(modal.querySelector('input').value);modal.querySelector('.champion-grid').innerHTML=Champions.items.filter(c=>[c.id,c.name,c.nameEn].some(v=>Champions.normalize(v).includes(query))).map(c=>{const used=Champions.used(draft,c.id,step);return `<button data-champion="${c.id}" ${used?'disabled':''} title="${esc(c.nameEn)}${used?' / 使用中':''}"><img src="${c.image}" alt="" loading="lazy"><strong>${esc(c.name)}</strong><small>${esc(c.nameEn)}${used?' · 使用中':''}</small></button>`;}).join('')||'<p>一致するチャンピオンがありません。</p>';}
 modal.querySelector('input').addEventListener('input',draw);
 modal.querySelector('.champion-grid').addEventListener('click',e=>{const b=e.target.closest('[data-champion]');if(!b||b.disabled)return;Champions.set(draft,step,b.dataset.champion);changed();render();close();});
 document.body.append(modal);draw();modal.showModal();modal.querySelector('input').focus();
}
function setDraftCursor(index){
 draft.draftFlow.enabled=true;
 draftCursor=index;
}

async function publishDraftTurn(startSide){
 if(busy)return;
 const flow=draft.draftFlow;
 const liveFlow=live.draftFlow;
 const firstSide=flow.firstSide??'blue';
 if(live.matchId!==draft.matchId||live.sides.blue!==draft.sides.blue){
  message('試合やサイドの設定が未反映です。先に上部の反映ボタンで設定を反映してください。',true);
  return;
 }
 const state=structuredClone(live);
 const index=draftIndex();
 if(startSide){
  state.draftFlow={enabled:true,firstSide:startSide,step:0};
  state.scene='draft';
  state.cover.visible=false;
  for(const slot of Champions.steps)Champions.set(state,slot,'');
 }else{
  const step=currentDraftTurn();
  if(!step)return;
  if(!liveFlow?.enabled||firstSide!==(liveFlow.firstSide??'blue')||index>liveFlow.step){
   message('配信中の手順を選ぶか、指定した先攻でドラフトを開始してください。',true);
   return;
  }
  const value=Champions.get(draft,step);
  if(!value){
   message('現在の枠のチャンピオンを選んでください。',true);
   return;
  }
  if(Champions.used(state,value,step)){
   message('配信済みのBAN / PICKと重複しています。選び直してください。',true);
   return;
  }
  Champions.set(state,step,value);
  state.draftFlow={enabled:true,firstSide,step:Math.max(liveFlow.step,index+1),last:index};
  if(state.draftFlow.step===Champions.steps.length){
   state.draftFlow.completedAt=liveFlow.step===state.draftFlow.step&&Champions.get(live,step)===value
    ? liveFlow.completedAt??Date.now() : Date.now();
  }
 }
 busy=true;
 $('#publish').disabled=true;
 $('#editor').inert=true;
 try{
  await publishState(state);
  draft.draftFlow=structuredClone(live.draftFlow);
  if(startSide){
   for(const slot of Champions.steps)Champions.set(draft,slot,'');
   draft.scene=live.scene;
   draft.cover.visible=live.cover.visible;
   draftFirstSide=undefined;
  }
  draftCursor=startSide||index+1===live.draftFlow.step?undefined:index+1;
  dirty=JSON.stringify(draft)!==JSON.stringify({...live,effect:null});
  showScenePicker();
  preview();
  render();
  message(startSide?'ドラフトを配信で開始しました。':'確定した1手を配信に反映しました。');
 }catch(error){
  message(error.message||'配信に反映できませんでした。',true);
 }finally{
  busy=false;
  $('#editor').inert=false;
  $('#publish').disabled=false;
  showBroadcastStatus();
 }
}

$('#editor').addEventListener('click',async e=>{
 if(busy||!draft)return;
 const slot=e.target.closest('[data-champion-slot],[data-clear-slot]');
 if(slot){const [side,kind,index]=(slot.dataset.championSlot||slot.dataset.clearSlot).split(',');const step={side,kind,slot:Number(index)};if(slot.dataset.clearSlot){Champions.set(draft,step,'');changed();render();}else openChampionPicker(step);return;}
 const button=e.target.closest('[data-draft-command]');if(!button)return;
 const command=button.dataset.draftCommand;
 draft.draftFlow??={enabled:false,step:0};const flow=draft.draftFlow;
 if(command==='start'){
  const firstSide=draftFirstSide??flow.firstSide??'blue';
  const side=firstSide==='red'?'赤側':'青側';
  if(await confirmAction(`BAN・PICKを空にして、${side}先攻で配信を開始しますか？`)){
   await publishDraftTurn(firstSide);
  }
  return;
 }
 if(command==='toggle')flow.enabled=!flow.enabled;
 if(command==='back')setDraftCursor(Math.max(0,draftIndex()-1));
 if(command==='choose'){const step=currentDraftTurn();if(step)openChampionPicker(step);return;}
 if(command==='next')return publishDraftTurn();
 changed();render();
});
$('#editor').addEventListener('change',e=>{
 if(!['draft-step','draft-first-side'].includes(e.target.id))return;
 draft.draftFlow??={enabled:false,step:0};
 if(e.target.id==='draft-step')setDraftCursor(Number(e.target.value));
 else draftFirstSide=e.target.value;
 render();
});
Champions.ready.then(()=>{if(tab==='draft')render();}).catch(e=>message(e.message,true));
