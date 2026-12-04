const TeamDisplay = (() => {
 const minLogoScale = 25;
 const maxLogoScale = 200;
 const defaultLogoScale = 100;
 const maxTagLength = 5;
 const rosterSize = 8;
 const presets = [
  {tag:'OECU', name:'大阪電気通信大学', aliases:['大阪電気通信大学 OECU eSports','OECU eSports']},
  {tag:'KUTE', name:'工学院大学', aliases:['工学院大学eスポーツサークル']},
  {tag:'TTZ', name:'慶應義塾大学', aliases:['TitanZz']},
  {tag:'ORS', name:'東洋大学', aliases:['東洋大学eSportsサークル Orients','Orients']},
  {tag:'MeC', name:'明治大学', aliases:['明治大学Meiji eSports Club','Meiji eSports Club']},
  {tag:'UTeS', name:'東京大学', aliases:['東京大学eSportsサークル']},
  {tag:'A2Z', name:'東京工科大学', aliases:['東京工科大学eSportsサークル A2Z']},
  {tag:'WEC', name:'早稲田大学', aliases:['早稲田大学WEC']},
 ].map(team=>({
  ...team,
  logo:'/team-presets/'+team.tag+'.png',
  players:Array.from({length:rosterSize},(_,index)=>team.tag+' 選手'+(index+1)),
 }));
 function findPreset(value){
  const key=String(value??'').trim().toLowerCase();
  return key&&presets.find(team=>
   [team.tag,team.name,...team.aliases].some(label=>label.toLowerCase()===key));
 }
 const validLogoScale = value => Number.isInteger(value) &&
  value >= minLogoScale && value <= maxLogoScale;
 const logoScale = value => validLogoScale(value) ? value : defaultLogoScale;
 const tag = value => [...String(value??'').trimStart().replace(/^#+/,'')]
  .slice(0,maxTagLength).join('');
 const validTag = value => presets.some(team=>team.tag===value);
 const validSlots = slots => Array.isArray(slots)&&slots.length===5&&
  slots.every(slot=>slot===null||(Number.isInteger(slot)&&slot>=0&&slot<rosterSize))&&
  new Set(slots.filter(slot=>slot!==null)).size===slots.filter(slot=>slot!==null).length;
 return {minLogoScale,maxLogoScale,defaultLogoScale,maxTagLength,rosterSize,validLogoScale,logoScale,tag,presets,findPreset,validTag,validSlots};
})();
