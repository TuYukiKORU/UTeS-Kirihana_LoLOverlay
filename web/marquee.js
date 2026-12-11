// 枠に収まらない名前を「停止→スクロール→停止→フェードアウト→先頭へ戻ってフェードイン」で繰り返し表示する。
const Marquee = (() => {
 const selector=[
  '.camera-player','.hud-identity > span:not(.team-logo)','.objective-team > span:not(.team-logo)',
  '.player-nameplate > span','.draft-identity strong','.draft-identity > span:not(.logo)',
  '.draft-player > span','.draft-announcement > *','.result-name','.result-cell > small','.result-cell > span',
  '.result-event','.vs-match-labels > div',
 ].join(',');
 const hold=1400, fade=350, speed=45;
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 let root=null, observer=null, queued=false;
 function inner(el){
  let box=el.firstElementChild;
  if(el.childNodes.length===1&&box?.classList.contains('marquee-in'))return box;
  if(el.querySelector('*'))return null; // 子要素付きの複雑な表示は対象外
  box=document.createElement('span');
  box.className='marquee-in';
  box.textContent=el.textContent;
  el.replaceChildren(box);
  el.classList.add('marquee');
  return box;
 }
 function fit(el){
  const box=inner(el);
  if(!box)return;
  const distance=Math.ceil(box.offsetWidth-el.clientWidth);
  const key=distance>1?`${distance}|${box.textContent}`:'';
  if(box._key===key)return;
  box._key=key;
  box.getAnimations().forEach(a=>a.cancel());
  if(!key||reducedMotion.matches)return;
  const move=distance/speed*1000, total=hold+move+hold+fade*2;
  const at=ms=>ms/total, x=px=>`translateX(${px}px)`;
  box.animate([
   {transform:x(0),opacity:1,offset:0},
   {transform:x(0),opacity:1,offset:at(hold)},
   {transform:x(-distance),opacity:1,offset:at(hold+move)},
   {transform:x(-distance),opacity:1,offset:at(hold+move+hold)},
   {transform:x(-distance),opacity:0,offset:at(hold+move+hold+fade)},
   {transform:x(0),opacity:0,offset:at(hold+move+hold+fade)+.0001},
   {transform:x(0),opacity:1,offset:1},
  ],{duration:total,iterations:Infinity,easing:'linear'});
 }
 function scan(){
  queued=false;
  if(!root)return;
  for(const el of root.querySelectorAll(selector)){
   // ラッパー自身や、そのラッパー内の要素は対象外（入れ子の無限生成を防ぐ）。
   if(el.closest('.marquee-in'))continue;
   fit(el);
  }
 }
 function queue(){
  if(queued)return;
  queued=true;
  requestAnimationFrame(scan);
 }
 // 対象の名前に関わる変更だけで再計測する。カウントアップや時計など、
 // 対象外の文字が毎フレーム書き換わっても幅の測り直しは走らせない。
 function relevant(record){
  const target=record.target.nodeType===Node.ELEMENT_NODE?record.target:record.target.parentElement;
  if(record.type==='characterData')return Boolean(target?.closest(selector));
  for(const node of record.addedNodes){
   if(node.nodeType!==Node.ELEMENT_NODE){
    if(target?.closest(selector))return true;
    continue;
   }
   if(node.classList.contains('marquee-in'))continue; // fit() 自身が差し込んだラッパー
   if(node.matches(selector)||node.querySelector(selector))return true;
  }
  return false;
 }
 function changed(records){
  if(records.some(relevant))queue();
 }
 function observe(target){
  observer?.disconnect();
  root=target;
  observer??=new MutationObserver(changed);
  observer.observe(root,{childList:true,subtree:true,characterData:true});
  queue();
 }
 document.fonts?.addEventListener('loadingdone',queue);
 return {observe,scan:queue};
})();
