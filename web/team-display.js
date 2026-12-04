const TeamDisplay = (() => {
 const minLogoScale = 25;
 const maxLogoScale = 200;
 const defaultLogoScale = 100;
 const maxTagLength = 5;
 const presets = [
  {tag:'OECU', name:'大阪電気通信大学 OECU eSports', nickname:'OECU eSports'},
  {tag:'KUTE', name:'工学院大学eスポーツサークル'},
  {tag:'TTZ', name:'TitanZz', university:'慶應義塾大学'},
  {tag:'ORS', name:'東洋大学eSportsサークル Orients', nickname:'Orients'},
  {tag:'MeC', name:'明治大学Meiji eSports Club', nickname:'Meiji eSports Club'},
  {tag:'UTeS', name:'東京大学eSportsサークル'},
  {tag:'A2Z', name:'東京工科大学eSportsサークル A2Z'},
  {tag:'WEC', name:'早稲田大学WEC'},
 ].map(team=>({
  ...team,
  logo:'/team-presets/'+team.tag+'.png',
  players:Array.from({length:5},(_,index)=>team.tag+' 選手'+(index+1)),
 }));
 function findPreset(value){
  const key=String(value??'').trim().toLowerCase();
  return key&&presets.find(team=>
   [team.tag,team.name,team.nickname,team.university].some(label=>label?.toLowerCase()===key));
 }
 const validLogoScale = value => Number.isInteger(value) &&
  value >= minLogoScale && value <= maxLogoScale;
 const logoScale = value => validLogoScale(value) ? value : defaultLogoScale;
 const tag = value => [...String(value??'').trimStart().replace(/^#+/,'')]
  .slice(0,maxTagLength).join('');
 return {minLogoScale,maxLogoScale,defaultLogoScale,maxTagLength,validLogoScale,logoScale,tag,presets,findPreset};
})();
