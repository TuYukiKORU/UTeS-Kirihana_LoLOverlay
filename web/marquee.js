// 枠に収まらない名前を「停止→スクロール→停止→フェードアウト→先頭へ戻ってフェードイン」で繰り返し表示する。
const Marquee = (() => {
 const selector=[
  '.camera-player','.hud-identity > span:not(.team-logo)','.objective-team > span:not(.team-logo)',
  '.player-nameplate > span','.draft-identity strong','.draft-identity > span:not(.logo)',
  '.draft-player > span','.draft-announcement > *','.result-name','.result-cell small','.result-cell span',
  '.result-event','.vs-match-labels > div',
 ].join(',');
 const hold=1400, fade=350, speed=45;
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
  if(!key||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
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
   // Descendant selectors can match the span created by a previous scan.
   if(!el.classList.contains('marquee-in'))fit(el);
  }
 }
 function queue(){
  if(queued)return;
  queued=true;
  requestAnimationFrame(scan);
 }
 function observe(target){
  observer?.disconnect();
  root=target;
  observer??=new MutationObserver(queue);
  observer.observe(root,{childList:true,subtree:true,characterData:true});
  queue();
 }
 document.fonts?.addEventListener('loadingdone',queue);
 return {observe,scan:queue};
})();
