const stage = document.querySelector('#stage');
const sceneTemplate = document.querySelector('#scene-template');
let sceneLayer, sceneContent, sponsorBanner, sponsorSlides, effectSlot;
const query = new URLSearchParams(location.search);
const resultCapture = query.get('resultCapture');
const previewMode = query.has('preview');
const artEnabled = previewMode && query.has('art');
const artSurfaces = {draft:'.champion-draft',game:'.game-hud',result:'.result',cover:'.cover'};
let artImages = {}, artRequest = 0;
const objectives = {
 dragon:{title:'ドラゴン獲得',description:'種類に応じたバフをチームに付与'},
 baron:{title:'バロンナッシャー獲得',description:'近くの味方ミニオンを強化'},
 herald:{title:'リフトヘラルド獲得',description:'召喚すると敵タワーに突撃'},
 grubs:{title:'ヴォイドグラブ獲得',description:'敵の建造物に追加ダメージ'}
};
const objectiveMotion={enter:420,exit:320,offset:'translateY(24px)'};
const sceneTransition={duration:500,frameTimeout:1500};
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const obsOutput=!previewMode&&parent===window&&Boolean(window.obsstudio);
function reduceSceneMotion(){return Boolean(resultCapture)||!obsOutput&&reducedMotion.matches;}
function updateSceneMotion(){document.body.classList.toggle('scene-motion-reduced',reduceSceneMotion());}
reducedMotion.addEventListener('change',updateSceneMotion);
updateSceneMotion();
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val = value => value == null ? '—' : Number(value).toLocaleString('ja-JP');
let current, effectKey, resultShownAt, vsShownAt;
let sponsorImages=[], sponsorIndex=0, sponsorTimer;
mountScene();
Champions.ready.then(()=>{if(current)render(current);}).catch(()=>{});
function championImage(value){const c=Champions.find(value);return c?`<img class="champion-portrait" src="${c.image}" alt="${esc(c.name)}">`:'<span class="champion-portrait unknown-portrait">?</span>';}
function teamTag(team){
 return TeamDisplay.tag(team.tag?.trim()||team.name).trimEnd();
}
function draftArt(value,cropped){
 const champion=Champions.find(value);
 if(!champion)return '';
 const path=cropped?'cropped-650x150/':'';
 const ext=cropped?'png':'jpg';
 return `<img src="/champions/splash/${path}${encodeURIComponent(champion.id)}_0.${ext}" alt="">`;
}
function visibleDraftChampion(state,turns,side,kind,slot){
 return turns.some(turn=>turn.side===side&&turn.kind===kind&&turn.slot===slot)
  ? Champions.get(state,{side,kind,slot}) : '';
}
function confirmedDraftTurns(state){
 const order=Champions.order(state);
 return state.draftFlow?.enabled?order.slice(0,state.draftFlow.step):order;
}
function lastDraftTurn(state){
 const flow=state?.draftFlow;
 return flow?.enabled?Champions.order(state)[flow.last??flow.step-1]:null;
}
// True when the newest confirmed BAN/PICK differs from the previous render (a new selection to announce).
function draftTurnRevealed(state,previous){
 const last=lastDraftTurn(state);
 const champion=last?Champions.get(state,last):'';
 const previousLast=lastDraftTurn(previous);
 return Boolean(previous&&champion&&(previousLast!==last||Champions.get(previous,previousLast)!==champion));
}
function renderChampionDraft(state,previous){
 const flow=state.draftFlow;
 const order=Champions.order(state);
 const next=Champions.active(state);
 const last=lastDraftTurn(state);
 const focus=last??(flow?.enabled?order[0]:null);
 const team=focus&&state.teams[state.sides[focus.side]];
 const champion=last?Champions.get(state,last):'';
 const revealCenter=draftTurnRevealed(state,previous);
 const complete=flow?.enabled&&flow.step===order.length;
 const finishDelay=complete&&Number.isFinite(flow.completedAt)
  ? Math.max(-3000,flow.completedAt+3000-Date.now()) : -3000;
 const confirmed=confirmedDraftTurns(state);
 const previousTurns=previous?confirmedDraftTurns(previous):[];
 const slotValue=(side,kind,slot)=>visibleDraftChampion(state,confirmed,side,kind,slot);
 const revealAttr=(side,kind,slot,value)=>
  previous&&value&&value!==visibleDraftChampion(previous,previousTurns,side,kind,slot)
   ? ' data-reveal="pending"' : '';
 const currentStepAttr=(side,kind,slot)=>
  next?.side===side&&next.kind===kind&&next.slot===slot?' aria-current="step"':'';
 const sides=['blue','red'];
 const header=side=>{
  const entry=state.teams[state.sides[side]];
  const tag=teamTag(entry);
  return `<div class="draft-identity ${side}">
   <strong class="draft-tag"><span>${tag?'#'+esc(tag):''}</span></strong><span>${esc(entry.name)}</span>
   ${entry.logo?logo(entry):''}
  </div>`;
 };
 const players=side=>`<div class="draft-players ${side}">${state.teams[state.sides[side]].players.map((p,i)=>{
  const value=slotValue(side,'pick',i);
  return `<div class="draft-player" data-champion="${esc(value)}"${currentStepAttr(side,'pick',i)}${revealAttr(side,'pick',i,value)} aria-label="${esc([p.name,Champions.find(value)?.name||value].filter(Boolean).join(' · '))}">${draftArt(value,true)}<span>${esc(p.name)}</span></div>`;
 }).join('')}</div>`;
 const pickNames=side=>`<div class="draft-pick-names ${side}">${state.teams[state.sides[side]].players.map((_,i)=>{
  const value=slotValue(side,'pick',i);
  const delay=(i*2+(side==='red'?1:0))*100;
  return `<span style="--draft-pick-name-delay:${delay}ms">${esc(Champions.find(value)?.name||value)}</span>`;
 }).join('')}</div>`;
 const bans=side=>`<div class="draft-ban-slots ${side}">${Array.from({length:5},(_,i)=>{
  const value=slotValue(side,'ban',i);
  return `<span class="draft-ban-slot" data-champion="${esc(value)}"${currentStepAttr(side,'ban',i)}${revealAttr(side,'ban',i,value)}>${value?championImage(value):''}</span>`;
 }).join('')}</div>`;
 return `<div class="champion-draft figma-draft">
  <header class="draft-header">${header('blue')}<h1><small>CHAMPION</small>BAN/PICK</h1>${header('red')}</header>
  <div class="draft-body"${complete?` data-complete style="--draft-finish-delay:${finishDelay}ms"`:''}>
   ${complete?'<div class="draft-complete"><strong>選択完了</strong></div>':''}
   <div class="draft-spotlight"${revealCenter?' data-reveal="pending"':''}>${draftArt(champion,false)}</div>
   ${sides.map(players).join('')}
   ${complete?sides.map(pickNames).join(''):''}
   ${team?`<div class="draft-announcement"${revealCenter?' data-info-reveal':''}><span>${esc(teamTag(team))} ${focus.kind.toUpperCase()}</span><strong>${esc(last?(Champions.find(champion)?.name||champion):'選択中')}</strong></div>`:''}
  </div>
  <footer class="draft-footer">${bans('blue')}<div class="draft-ban-phase">${state.tournamentLogo?`<img src="${esc(state.tournamentLogo)}" alt="大会ロゴ">`:''}</div>${bans('red')}</footer>
 </div>`;
}
function fit() { stage.style.transform = `scale(${Math.min(innerWidth/1920,innerHeight/1080)})`; }
addEventListener('resize',fit); fit();
function logo(team) {
 if(!team.logo)return `<span class="logo placeholder">${esc(team.name.slice(0,2))}</span>`;
 const scale=TeamDisplay.logoScale(team.logoScale)/100;
 return `<span class="logo team-logo"><img src="${esc(team.logo)}" alt="" style="--logo-scale:${scale}"></span>`;
}
function renderVersus(state,blue,red,elapsed){
 const teamPanel=(team,side)=>{
  const tag=teamTag(team);
  return `<section class="vs-team ${side}">
   <div class="vs-diamond" aria-hidden="true"></div>
   <div class="vs-team-logo">${logo(team)}</div>
   <div class="vs-identity">
    <strong class="vs-tag">${esc(tag)}</strong>
    <span class="vs-name">${esc(team.name)}</span>
   </div>
  </section>`;
 };
 const entering=elapsed<2200;
 const matchLabels=[state.dayName,state.matchName].map(value=>value?.trim()).filter(Boolean);
 return `<div class="vs-scene${entering?' vs-entering':''}"${entering?` style="--vs-elapsed:${elapsed}ms"`:''} aria-label="対戦カード">
  ${state.tournamentLogo||state.tournamentName?`<header class="vs-tournament">
   ${state.tournamentLogo?`<img src="${esc(state.tournamentLogo)}" alt="${esc(state.tournamentName||'大会ロゴ')}">`:esc(state.tournamentName)}
  </header>`:''}
  <div class="vs-badge" role="img" aria-label="VS">
   <img class="vs-mark-stroke" src="/vs-mark-stroke.svg" alt="">
   <img class="vs-mark-fill" src="/vs-mark.svg" alt="">
  </div>
  ${teamPanel(blue,'blue')}${teamPanel(red,'red')}
  ${matchLabels.length?`<div class="vs-match-labels">${matchLabels.map(value=>`<div>${esc(value)}</div>`).join('')}</div>`:''}
 </div>`;
}
function fitDraftTags(){
 for(const box of sceneContent.querySelectorAll('.draft-tag')){
  const label=box.firstElementChild;
  label.style.scale=Math.min(1,box.clientWidth/Math.max(1,label.offsetWidth));
 }
}
async function playDraftReveal(slot){
 const image=slot.querySelector('img');
 const finish=()=>{delete slot.dataset.reveal;};
 if(!image||reduceSceneMotion()){
  finish();
  return;
 }
 try{
  await image.decode();
  if(!slot.isConnected)return;
  image.addEventListener('animationend',finish,{once:true});
  image.addEventListener('animationcancel',finish,{once:true});
  slot.dataset.reveal='playing';
 }catch{
  finish();
 }
}
document.fonts.addEventListener('loadingdone',fitDraftTags);
function gameIdentity(team){
 const image=team.logo?logo(team):'<i aria-hidden="true"></i>';
 return `${image}<span>${esc(team.name)}</span>`;
}
function playerNameplates(team, side) {
 const plates = team.players.map((player, index) => {
  const name = player.name.trim();
  // The initial team uses numbered placeholders before names are entered.
  const showName = name && name !== `Player ${index + 1}`;
  const backplate = index === 4 ? `nameplate-${side}-last.svg` : 'nameplate.svg';
  return `<div class="player-nameplate" data-role="${TeamDisplay.roles[index]}" style="--player-slot:${index}">${showName ? `
   <img src="/game-figma/${backplate}" alt="">
   <span>${esc(name)}</span>
  ` : ''}</div>`;
 });
 return `<div class="player-nameplates ${side}">${plates.join('')}</div>`;
}
let cameraMarkupId=0, cameraStartedAt=0, cameraRole=-1;
function renderGame(blue,red,coverVisible){
 const id='camera-panels-'+(++cameraMarkupId);
 const sides=[
  // 横幅は左右で異なるのが仕様。上辺 y=848・下辺 y=1078 で高さを揃え、内側の切り欠きの半径は 15px。
  {side:'blue',x:308,width:291,path:'M310 848 H582 C583.2 855.8 589.2 861.8 597 863 V1078 H310 Z',
   inner:'M315 853 H577 C578.2 860.8 584.2 866.8 592 868 V1073 H315 Z'},
  {side:'red',x:1335,width:307,path:'M1352 848 H1640 V1078 H1337 V863 C1344.8 861.8 1350.8 855.8 1352 848 Z',
   inner:'M1635 853 H1357 C1355.8 860.8 1349.8 866.8 1342 868 V1073 H1635 Z'},
 ];
 return `<div class="game-hud">
  <svg class="game-hud-panels" width="1920" height="1080" viewBox="0 0 1920 1080" aria-hidden="true">
   <defs>
    <linearGradient id="${id}-fill" x1="0" y1="0" x2="0" y2="1">
     <stop stop-color="#0A1313"/>
     <stop offset=".22" stop-color="#070E10"/>
     <stop offset=".64" stop-color="#101719"/>
     <stop offset=".85" stop-color="#0B1718"/>
     <stop offset="1" stop-color="#102323"/>
    </linearGradient>
    <linearGradient id="${id}-gold" x1="0" y1="848" x2="0" y2="1080" gradientUnits="userSpaceOnUse">
     <stop stop-color="#A8925F"/>
     <stop offset=".12" stop-color="#6E6139"/>
     <stop offset=".5" stop-color="#584F37"/>
     <stop offset="1" stop-color="#3A3423"/>
    </linearGradient>
    ${sides.map(({side,path})=>`<path id="${id}-${side}" d="${path}"/>
     <clipPath id="${id}-${side}-clip"><use href="#${id}-${side}"/></clipPath>`).join('')}
   </defs>
   ${sides.map(({side,x,width,inner})=>`
    <use href="#${id}-${side}" fill="url(#${id}-fill)"/>
    <foreignObject x="${x}" y="846" width="${width}" height="234" clip-path="url(#${id}-${side}-clip)">
     <div xmlns="http://www.w3.org/1999/xhtml" class="camera-panel" data-camera-side="${side}">
      <div class="camera-videos"></div>
      <div class="camera-caption"><img class="camera-role-icon" alt=""><span class="camera-role"></span><span class="camera-player"></span></div>
     </div>
    </foreignObject>
    <use href="#${id}-${side}" fill="none" stroke="url(#${id}-gold)" stroke-width="4"/>
    <path d="${inner}" fill="none" stroke="#584F37" stroke-opacity=".7" stroke-width="1.5"/>
   `).join('')}
  </svg>
  <img class="hud-backplate left" src="/game-figma/hud-left.svg" alt="">
  <img class="hud-backplate right" src="/game-figma/hud-right.svg" alt="">
  <div class="hud-identity left">${gameIdentity(blue)}</div>
  <div class="hud-identity right">${gameIdentity(red)}</div>
  ${coverVisible ? '' : `<div class="player-name-overlay">
   ${playerNameplates(blue, 'left')}
   ${playerNameplates(red, 'right')}
  </div>`}
 </div>`;
}
function updateGame(state,blue,red,previous){
 const keepCameras=visibleScene(state)==='game'&&previous&&visibleScene(previous)==='game'&&
  state.matchId===previous.matchId&&sceneContent.querySelector('.game-hud');
 const markup=renderGame(blue,red,state.cover.visible);
 if(keepCameras){
  const fresh=document.createElement('template');
  fresh.innerHTML=markup.trim();
  for(const child of [...keepCameras.children]){
   if(!child.matches('.game-hud-panels'))child.remove();
  }
  for(const child of [...fresh.content.firstElementChild.children]){
   if(!child.matches('.game-hud-panels'))keepCameras.append(child);
  }
 }else{
  sceneContent.innerHTML=markup;
  cameraStartedAt=performance.now();
 }
 cameraRole=-1;
}
function updateSponsors(state){
 sponsorBanner.hidden=state.scene!=='game'||state.cover.visible;
 const images=sponsorBanner.hidden?[]:state.sponsors??[];
 if(images.length===sponsorImages.length&&images.every((src,i)=>src===sponsorImages[i]))return;
 clearInterval(sponsorTimer);
 sponsorIndex=0;
 sponsorImages=images.slice();
 const slides=images.map((src,i)=>{
  const image=new Image();
  image.alt='';
  image.src=src;
  if(i===0)image.className='visible';
  return image;
 });
 sponsorSlides.replaceChildren(...slides);
 if(slides.length>1)sponsorTimer=setInterval(()=>{
  slides[sponsorIndex].classList.remove('visible');
  sponsorIndex=(sponsorIndex+1)%slides.length;
  slides[sponsorIndex].classList.add('visible');
 },10000);
}
const resultTiming={
 rosterStart:1320, rowInterval:320, rowFade:320, damageWave:2100, countDuration:760
};

function renderResult(state) {
 const sides=['blue','red'];
 const stats=['kills','deaths','assists'];
 const team=side=>state.teams[state.sides[side]];
 const winner=sides.find(side=>state.sides[side]===state.winner);
 const maxDamage=Math.max(0,...sides.flatMap(side=>team(side).players.map(player=>player.damage??0)));
 const elapsed=performance.now()-resultShownAt;
 const rowStart=index=>resultTiming.rosterStart+index*resultTiming.rowInterval;
 const header=side=>{
  const t=team(side), tag=teamTag(t);
  return `<div class="result-team ${side}"><span class="result-tag">${tag?'#'+esc(tag):''}</span><span class="result-name">${esc(t.name)}</span><span class="result-logo">${t.logo?logo(t):''}</span></div>`;
 };
 const total=(side,key)=>{
  const values=team(side).players.map(p=>p[key]);
  return values.some(value=>value==null)?null:values.reduce((sum,value)=>sum+value,0);
 };
 const summary=side=>{
  const totals=stats.map(key=>total(side,key));
  const label=totals.map(val).join('/');
  return `<span class="result-total"><span class="result-total-final">${label}</span><span class="result-total-count" aria-hidden="true" data-totals="${totals.join('/')}"></span></span>`;
 };
 const cell=(label,value)=>`<div class="result-cell"><small>${esc(label)}</small><span>${esc(value)}</span></div>`;
 const roster=side=>`<div class="result-roster ${side}">${team(side).players.map((p,index)=>{
  const champion=Champions.find(p.champion);
  const damageWidth=p.damage>0?100*p.damage/maxDamage:0;
  const rowDelay=rowStart(index)-elapsed;
  const damageBar=damageWidth>0
   ? `<div class="result-damage-fill" aria-hidden="true" style="--damage-width:${damageWidth}%"><span></span></div>`
   : '';
  return `<div class="result-row" style="--row-delay:${rowDelay}ms"><div class="result-face">${champion?championImage(p.champion):''}</div>
   <div class="result-stats">${cell(champion?.name||p.champion,p.name)}${cell('K/D/A',stats.map(k=>val(p[k])).join('/'))}${cell('DAMAGE',val(p.damage))}${damageBar}</div></div>`;
 }).join('')}</div>`;
 const playerEndTimes=sides.flatMap(side=>team(side).players.map((player,index)=>
  rowStart(index)+resultTiming.rowFade+(player.damage>0?resultTiming.damageWave:0)));
 const countStart=Math.max(...playerEndTimes);
 const divider=team('blue').players.map((_,index)=>
  `<span style="--row-delay:${rowStart(index)-elapsed}ms"></span>`).join('');
 return `<div class="result figma-result" data-count-start="${countStart}" style="--result-elapsed:${elapsed}ms;--row-fade:${resultTiming.rowFade}ms;--damage-wave-duration:${resultTiming.damageWave}ms;--count-delay:${countStart-elapsed}ms">
  <div class="result-header"></div>${winner?`<div class="result-highlight ${winner}"></div>`:''}
  ${sides.map(header).join('')}${winner?`<div class="result-win ${winner}">WIN</div>`:''}
  <div class="result-clock"><span>GAME TIME</span><strong>${esc(state.gameTime)}</strong></div>
  <div class="result-summary">${sides.map(summary).join('')}</div>
  <div class="result-heading"><img src="/result-figma/HeadingDividerLeft.svg" alt="">TEAM K/D/A<img src="/result-figma/HeadingDividerLeft.svg" alt=""></div>
  ${sides.map(roster).join('')}<div class="result-center-line" aria-hidden="true">${divider}</div>
  <div class="result-event">${esc(state.tournamentName??'Komaba CUP')}</div></div>`;
}
function animateResultTotals(result) {
 if(reduceSceneMotion())return;
 const start=resultShownAt+Number(result.dataset.countStart);
 if(performance.now()>=start+resultTiming.countDuration)return;
 const counters=[...result.querySelectorAll('.result-total-count')].map(element=>({
  element, values:element.dataset.totals.split('/').map(value=>value===''?null:Number(value))
 }));
 result.classList.add('counting-result');
 const frame=now=>{
  if(!result.isConnected)return;
  const progress=Math.max(0,(now-start)/resultTiming.countDuration);
  if(progress>=1){
   result.classList.remove('counting-result');
   return;
  }
  const fraction=1-(1-progress)**3;
  for(const {element,values} of counters){
   element.textContent=values.map(value=>value===null?val(null):val(Math.floor(value*fraction))).join('/');
  }
  requestAnimationFrame(frame);
 };
 frame(performance.now());
}
function mountScene(opacity='') {
 sceneLayer=sceneTemplate.content.firstElementChild.cloneNode(true);
 sceneLayer.style.opacity=opacity;
 sceneContent=sceneLayer.querySelector('.scene-content');
 sponsorBanner=sceneLayer.querySelector('.sponsor-banner');
 sponsorSlides=sceneLayer.querySelector('.sponsor-slides');
 effectSlot=sceneLayer.querySelector('.effect-slot');
 // オブジェクティブ通知（.effect-slot）の名前も対象にするため、レイヤー全体を監視する。
 Marquee.observe(sceneLayer);
 clearInterval(sponsorTimer);
 sponsorImages=[];
 effectKey=null;
 stage.append(sceneLayer);
}
function visibleScene(state){return state.cover.visible?'cover':state.scene;}
function waitForSceneFrame(frame){
 return new Promise(resolve=>{
  const finish=()=>{
   clearTimeout(timeout);
   frame.removeEventListener('load',finish);
   resolve();
  };
  const timeout=setTimeout(finish,sceneTransition.frameTimeout);
  frame.addEventListener('load',finish);
 });
}
async function renderPublished(state){
 const outgoing=current&&visibleScene(current)!==visibleScene(state)?sceneLayer:null;
 if(outgoing)mountScene('0');
 render(state);
 if(outgoing){
  // Full-screen slides can start their entrance animation before the iframe load event.
  // Fade in during navigation so that animation is visible as soon as it starts.
  if(visibleScene(state)==='waiting'){
   const frame=sceneContent.querySelector('iframe');
   if(frame)await waitForSceneFrame(frame);
  }
  outgoing.inert=true;
  outgoing.animate([{opacity:1},{opacity:0}],{duration:sceneTransition.duration,fill:'forwards'});
  const fadeIn=sceneLayer.animate([{opacity:0},{opacity:1}],sceneTransition.duration);
  sceneLayer.style.opacity='';
  syncOutputBgm(state);
  await fadeIn.finished;
  outgoing.remove();
 }else syncOutputBgm(state);
}
function render(s) {
 const previous=current;
 if(s.scene==='result'&&(previous?.scene!=='result'||previous.matchId!==s.matchId||(previous.cover.visible&&!s.cover.visible))) {
  resultShownAt=performance.now();
 }
 current=s; applyLayout(s.layout); const blue=s.teams[s.sides.blue],red=s.teams[s.sides.red];
 if(!s.cover.visible&&['slide','movie','waiting'].includes(s.scene))Intermission.render(sceneContent,s);
 else if(visibleScene(s)==='vs'){
  const now=performance.now();
  if(!previous||visibleScene(previous)!=='vs')vsShownAt=now;
  sceneContent.innerHTML=renderVersus(s,blue,red,now-vsShownAt);
 }
 else if(s.scene==='game')updateGame(s,blue,red,previous);
 else if(s.scene==='draft'){
  const sameDraft=previous?.scene==='draft'&&previous.matchId===s.matchId&&previous.sides.blue===s.sides.blue;
  sceneContent.innerHTML=renderChampionDraft(s,sameDraft?previous:null);
  if(sameDraft&&draftTurnRevealed(s,previous))playDraftSfx(lastDraftTurn(s).kind,s.draftSound!==false);
  fitDraftTags();
  for(const slot of sceneContent.querySelectorAll('[data-reveal="pending"]'))playDraftReveal(slot);
 }
 else if(s.scene==='result'){
  sceneContent.innerHTML=renderResult(s);
  if(!s.cover.visible&&!resultCapture)animateResultTotals(sceneContent.firstElementChild);
 }
 else sceneContent.replaceChildren();
 updateSponsors(s);
 tick();
 if(s.cover.visible) sceneContent.insertAdjacentHTML('beforeend',`<div class="cover"><div class="cover-mark">Ⅱ</div><small>BROADCAST INTERMISSION</small><h1>${esc(s.cover.title)}</h1><p>${esc(s.cover.subtitle)}</p><div>${logo(blue)}<span>VS</span>${logo(red)}</div></div>`);
 if(s.demo&&visibleScene(s)!=='off'&&!sceneContent.querySelector('.demo-stamp'))sceneContent.insertAdjacentHTML('beforeend','<div class="demo-stamp">EXHIBITION / 架空の試験データ</div>');
 if(artEnabled)applySceneArt();
}
function applySceneArt(){
 const scene=current?.cover.visible?'cover':current?.scene;
 const surface=sceneContent.querySelector(artSurfaces[scene]||'.has-art');
 if(!surface)return;
 surface.querySelector('.scene-art')?.remove();
 const image=artImages[scene];
 surface.classList.toggle('has-art',Boolean(image));
 if(image)surface.prepend(image);
}
async function refreshArt(){
 const request=++artRequest;
 const entries=await Promise.all(Object.keys(artSurfaces).map(loadSceneArt));
 if(request!==artRequest)return;
 artImages=Object.fromEntries(entries.map(([scene,,image])=>[scene,image]));
 applySceneArt();
 parent.postMessage({type:'art-status',statuses:Object.fromEntries(entries.map(([scene,status])=>[scene,status]))},location.origin);
}
async function loadSceneArt(scene){
 const image=new Image();
 image.alt='';
 image.className='scene-art';
 image.src=`/demo/art/${scene}.png?v=${Date.now()}`;
 try{await image.decode();}catch{return [scene,'missing'];}
 if(image.naturalWidth!==1920||image.naturalHeight!==1080)return [scene,'size'];
 return [scene,'loaded',image];
}
function tick(){
 if(current&&visibleScene(current)==='game'){
  const role=Math.floor((performance.now()-cameraStartedAt)/10000)%TeamDisplay.roles.length;
  if(role!==cameraRole){
   cameraRole=role;
   for(const panel of sceneContent.querySelectorAll('[data-camera-side]')){
    Cameras.update(panel,current,role,panel.dataset.cameraSide);
   }
  }
 }
 if(current?.scene==='waiting'&&!current.cover.visible)Intermission.tick(sceneContent,current);
 if(current?.scene!=='game'||current.cover.visible){
  if(effectKey!==null)effectSlot.replaceChildren();
  effectKey=null;
  return;
 }
 const effect=current?.effect;
 const remaining=effect?effect.until-Date.now():0;
 const exitDuration=reducedMotion.matches?0:objectiveMotion.exit;
 if(effect&&effect.id!==effectKey&&remaining>0){
  effectKey=effect.id;
  const enterDuration=Math.min(objectiveMotion.enter,Math.max(0,remaining-exitDuration));
  showObjective(effect,reducedMotion.matches?0:enterDuration);
 }
 const card=effectSlot.firstElementChild;
 if(!card||card.hasAttribute('data-exiting'))return;
 const sameEffect=effect?.id===effectKey;
 if(sameEffect&&remaining>exitDuration)return;
 const duration=sameEffect?remaining:exitDuration;
 if(duration<=0){
  card.remove();
  return;
 }
 card.setAttribute('data-exiting','');
 const {opacity,transform}=getComputedStyle(card);
 for(const animation of card.getAnimations())animation.cancel();
 card.animate([{opacity,transform},{opacity:0,transform:objectiveMotion.offset}],
  {duration,easing:'ease-in',fill:'forwards'}).onfinish=()=>card.remove();
}
function showObjective(effect,duration){
 const objective=objectives[effect.kind];
 const team=current.teams[effect.team];
 effectSlot.innerHTML=`<div class="objective-notice">
  <img class="objective-frame outer" src="/game-figma/objective-outer.svg" alt="">
  <img class="objective-frame inner" src="/game-figma/objective-inner.svg" alt="">
  <div class="objective-content">
   <div class="objective-team">${gameIdentity(team)}</div>
   <p class="objective-title">${objective.title}</p>
   <p class="objective-description">${objective.description}</p>
  </div>
 </div>`;
 if(duration>0)effectSlot.firstElementChild.animate(
  [{opacity:0,transform:objectiveMotion.offset},{opacity:1,transform:'translateY(0)'}],
  {duration,easing:'ease-out'});
}
const outputBgm=!resultCapture&&!previewMode&&parent===window?createBgmPlayer():null;
function playOutputBgm(){outputBgm?.play().catch(()=>{});}
function syncOutputBgm(state){
 if(!outputBgm)return;
 outputBgm.select(state.bgm?.[visibleScene(state)]?.file);
 playOutputBgm();
}
if(outputBgm)addEventListener('pointerdown',playOutputBgm);
// BAN / PICK selection sound effects. Played only on the live output, never in the draft preview.
const draftSfx=!resultCapture&&!previewMode&&parent===window?{ban:new Audio('/sfx/draft-ban.mp3'),pick:new Audio('/sfx/draft-pick.mp3')}:null;
function playDraftSfx(kind,enabled){
 const sound=draftSfx?.[kind];
 if(!sound||!enabled)return;
 sound.currentTime=0;
 sound.play().catch(()=>{});
}
if(!resultCapture)setInterval(tick,100);
if(previewMode) addEventListener('message',event=>{
 if(event.origin!==location.origin||event.source!==parent)return;
 if(event.data?.type==='preview')render(event.data.state);
 if(artEnabled&&event.data?.type==='reload-art')refreshArt();
});
else if(resultCapture)renderResultCapture().catch(()=>{});
else {
 const stateEndpoint=query.get('demo')==='1'?'/demo/state':'/state';
 let revision=-1;
 async function poll(){
  try{
   const response=await fetch(stateEndpoint);
   if(!response.ok)throw Error();
   const data=await response.json();
   if(data.revision!==revision){
    await renderPublished(data.state);
    revision=data.revision;
   }
  }catch{/* Keep the last known display when the local host is unavailable. */}
  setTimeout(poll,300);
 }
 poll();
}

async function renderResultCapture(){
 if(!/^[a-f0-9]{32}$/.test(resultCapture))return;
 const [response]=await Promise.all([fetch(`/result-share/snapshot/${resultCapture}`),Champions.ready]);
 if(!response.ok)return;
 const state=await response.json();
 render(state);
 if(state.demo){
  const [,,image]=await loadSceneArt('result');
  artImages.result=image;
  applySceneArt();
 }
 const images=[...sceneContent.querySelectorAll('img')];
 for(const selector of ['.result-header','.result-clock','.result-win','.result-stats']){
  const element=sceneContent.querySelector(selector);
  const url=element&&getComputedStyle(element).backgroundImage.match(/^url\("(.*)"\)$/)?.[1];
  if(url){
   const image=new Image();
   image.src=url;
   images.push(image);
  }
 }
 await new Promise(requestAnimationFrame);
 await Promise.all([document.fonts.ready,...images.map(image=>image.decode())]);
 await new Promise(requestAnimationFrame);
 document.documentElement.dataset.resultCapture='ready';
}

function applyLayout(layout) {
 const l={preset:'worlds',scoreX:390,scoreY:0,scoreWidth:1140,effectX:710,effectY:124,draftRailWidth:386,draftTopHeight:200,draftBottomHeight:228,...layout};
 sceneLayer.classList.toggle('layout-worlds',l.preset==='worlds');
 sceneLayer.classList.toggle('layout-classic',l.preset!=='worlds');
 for(const key of ['scoreX','scoreY','scoreWidth','effectX','effectY','draftRailWidth','draftTopHeight','draftBottomHeight'])
  sceneLayer.style.setProperty('--'+key,Number(l[key])+'px');
}
