const Cameras = (() => {
 const roleIcons=Object.freeze({TOP:'top',JG:'jungle',MID:'mid',BOT:'bot',SUP:'support'});
 const count=10;
 const origin='https://vdo.ninja';
 function viewerUrl(value){
  try{
   const input=new URL(value);
   const view=input.searchParams.get('view');
   if(input.origin!==origin||input.pathname!=='/'||input.username||input.password||
      input.searchParams.getAll('view').length!==1||!/^[A-Za-z0-9_-]+$/.test(view??''))return '';
   const viewer=new URL('/',origin);
   viewer.searchParams.set('view',view);
   if(input.searchParams.has('password'))viewer.searchParams.set('password',input.searchParams.get('password'));
   for(const flag of ['cleanoutput','noaudio','autoplay','cover','transparent'])viewer.searchParams.set(flag,'');
   return viewer.href;
  }catch{return '';}
 }
 function number(player,index,side){
  return player.camera??index+1+(side==='red'?5:0);
 }
 function update(panel,state,role,side){
  const team=state.teams[state.sides[side]];
  const urlAt=index=>viewerUrl(state.cameras?.[number(team.players[index],index,side)-1]);
  const count=TeamDisplay.roles.length;
  const active=urlAt(role);
  // 現在・次・そのさらに次の3つを読み込んだまま保持する。次のロールは切り替え前に読み終えておく。
  const wanted=new Set([active,urlAt((role+1)%count),urlAt((role+2)%count)].filter(Boolean));
  const videos=panel.querySelector('.camera-videos');
  for(const frame of [...videos.children]){
   if(!wanted.has(frame.src))frame.remove();
  }
  for(const url of wanted){
   if([...videos.children].some(frame=>frame.src===url))continue;
   const frame=document.createElement('iframe');
   frame.loading='eager';
   frame.allow='autoplay';
   frame.referrerPolicy='no-referrer';
   frame.title='選手カメラ';
   frame.src=url;
   videos.append(frame);
  }
  for(const frame of videos.children)frame.classList.toggle('camera-active',frame.src===active);
  const player=team.players[role];
  const roleName=TeamDisplay.roles[role];
  const icon=panel.querySelector('.camera-role-icon');
  const iconSrc=`/role-icons/${roleIcons[roleName]}.png`;
  if(icon.getAttribute('src')!==iconSrc)icon.src=iconSrc;
  panel.querySelector('.camera-role').textContent=roleName;
  const nameBox=panel.querySelector('.camera-player');
  const name=player.name===`Player ${role+1}`?'':player.name;
  if(nameBox.dataset.name!==name){
   nameBox.dataset.name=name;
   nameBox.textContent=name;
  }
 }
 return {count,viewerUrl,number,update};
})();
