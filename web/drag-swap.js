// Pointer drag-and-drop for swapping cards inside the editor.
// Draggable: [data-drag-group]. Drop target: [data-drop-group] with the same value.
// Keyboard / click fallback: press a [data-drag-handle] button, then another handle in the same group.
const DragSwap = (()=>{
 const handlers=new Map();
 let root, drag, picked, suppressClick=false;
 const groupOf=el=>el?.dataset.dragGroup;
 const handlerFor=group=>[...handlers].find(([prefix])=>group?.startsWith(prefix))?.[1];
 const reduceMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

 function dropTargetAt(x,y,group,source){
  const zone=document.elementFromPoint(x,y)?.closest('[data-drop-group]');
  return zone&&zone.dataset.dropGroup===group&&!zone.contains(source)?zone:null;
 }
 function clearPicked(){
  picked?.classList.remove('drag-picked');
  picked?.querySelector('[data-drag-handle]')?.setAttribute('aria-pressed','false');
  picked=undefined;
 }
 function drop(source,target){
  const handler=handlerFor(groupOf(source));
  if(!handler||!source.isConnected||!target?.isConnected)return;
  handler(source,target);
 }
 function finish(event){
  const current=drag;
  if(!current||current.id!==event.pointerId)return;
  drag=undefined;
  if(!current.ghost)return;
  current.ghost.remove();
  current.card.classList.remove('drag-source');
  current.target?.classList.remove('drag-target');
  suppressClick=true;
  setTimeout(()=>{suppressClick=false;});
  if(event.type==='pointerup'&&current.target)drop(current.card,current.target);
 }

 function init(element){
  root=element;
  root.addEventListener('pointerdown',event=>{
   if(drag||!event.isPrimary||event.button!==0)return;
   const card=event.target.closest('[data-drag-group]');
   if(!card||!root.contains(card)||event.target.closest('select,input,textarea,label'))return;
   drag={id:event.pointerId,x:event.clientX,y:event.clientY,card};
  });
  root.addEventListener('pointermove',event=>{
   const current=drag;
   if(!current||current.id!==event.pointerId)return;
   const dx=event.clientX-current.x, dy=event.clientY-current.y;
   if(!current.ghost){
    if(Math.hypot(dx,dy)<6)return;
    clearPicked();
    const {left,top,width,height}=current.card.getBoundingClientRect();
    const ghost=current.card.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.inert=true;
    ghost.setAttribute('aria-hidden','true');
    Object.assign(ghost.style,{left:`${left}px`,top:`${top}px`,width:`${width}px`,height:`${height}px`});
    document.body.append(ghost);
    current.ghost=ghost;
    current.card.classList.add('drag-source');
    current.card.setPointerCapture(event.pointerId);
   }
   event.preventDefault();
   current.ghost.style.transform=`translate(${dx}px,${dy}px)`;
   const target=dropTargetAt(event.clientX,event.clientY,groupOf(current.card),current.card);
   if(target===current.target)return;
   current.target?.classList.remove('drag-target');
   current.target=target;
   target?.classList.add('drag-target');
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(type,finish);
  root.addEventListener('click',event=>{
   if(suppressClick){
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick=false;
    return;
   }
   const handle=event.target.closest('[data-drag-handle]');
   if(!handle)return;
   event.stopImmediatePropagation();
   const card=handle.closest('[data-drag-group],[data-drop-group]');
   const source=picked;
   clearPicked();
   if(!card||card===source)return;
   const group=groupOf(source);
   const target=source?.isConnected&&card.closest(`[data-drop-group="${group}"]`);
   if(target&&!target.contains(source)){
    drop(source,target);
    return;
   }
   if(!card.dataset.dragGroup)return;
   picked=card;
   card.classList.add('drag-picked');
   handle.setAttribute('aria-pressed','true');
  },true);
  root.addEventListener('keydown',event=>{
   if(event.key!=='Escape')return;
   clearPicked();
   if(drag)finish({type:'cancel',pointerId:drag.id});
  });
 }

 // Slide moved cards from their old position for a short FLIP animation.
 function animateFrom(element,oldRect){
  if(!element||!oldRect||reduceMotion())return;
  const rect=element.getBoundingClientRect();
  element.animate([{transform:`translate(${oldRect.left-rect.left}px,${oldRect.top-rect.top}px)`},{transform:'none'}],
   {duration:220,easing:'cubic-bezier(.2,.75,.25,1)'});
 }
 return {init,on:(prefix,handler)=>handlers.set(prefix,handler),animateFrom,get busy(){return Boolean(drag?.ghost);}};
})();
