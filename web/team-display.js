const TeamDisplay = (() => {
 const minLogoScale = 25;
 const maxLogoScale = 200;
 const defaultLogoScale = 100;
 const maxTagLength = 5;
 const rosterSize = 8;
 const roles = Object.freeze(['TOP','JG','MID','BOT','SUP']);
 const tournamentRosters = {
  'OECU': [
   {name:"シモン3", riotId:"シモン3#JP1"},
   {name:"karasu1208", riotId:"karasu1208#JP1"},
   {name:"hako0125", riotId:"hako0125#JP1"},
   {name:"A4san", riotId:"A4san#0923"},
   {name:"かいo", riotId:"かいo#NtNap"},
   {name:"kounado", riotId:"kounado#kou"},
   {name:"ナオサン", riotId:"ナオサン#3613"},
   {name:"chico6701", riotId:""},
  ],
  'KUTE': [
   {name:"NOLIMIT", riotId:"NOLIMIT#1075"},
   {name:"わらびもち", riotId:"わらびもち#0726"},
   {name:"RenNeo0", riotId:"RenNeo0#ラグファミ"},
   {name:"アクア", riotId:"此岸より彼岸へ愛を込めて#aqua"},
   {name:"nay2525", riotId:"dont tilt plz#nay"},
  ],
  'TTZ': [
   {name:"cosmos", riotId:"cosmos#3361"},
   {name:"EWoogi", riotId:"EWoogi#ehatt"},
   {name:"エシュ", riotId:"Jungle Slave#4444"},
   {name:"motimotti11", riotId:"motimotti11#8764"},
   {name:"Xenön", riotId:"Xenön#mint"},
   {name:"Udoya", riotId:"Udoya#JP1"},
   {name:"ぶるーまうんてん", riotId:"ぶるーまうんてん#CN1"},
  ],
  'ORS': [
   {name:"しゃけみーたん", riotId:"しゃけみーたん#Star"},
   {name:"Makise Chris", riotId:"Makise Chris#369"},
   {name:"Immanuel K", riotId:"Immanuel K"},
   {name:"PaToaK", riotId:"PaToaK#ptrk"},
   {name:"norinorinorinori", riotId:"norinorinorinori#nori"},
  ],
  'MeC': [
   {name:"sdsung.", riotId:"もういいや#4169"},
   {name:"ヒレカツ定食", riotId:"ヒレカツ定食#umai"},
   {name:"Stolas", riotId:"Stolas#GAP"},
   {name:"ロロノアソル", riotId:"ロロノアソル#233"},
   {name:"Kyamii", riotId:"Kyamii#YNWA"},
   {name:"かぷせるとい", riotId:"かぷせるとい#2816"},
   {name:"修行僧", riotId:"修行僧#emel"},
  ],
  'UTeS': [
   {name:"りんゴリラ", riotId:"りんゴリラ#ngng"},
   {name:"Hase", riotId:"Hase#9543"},
   {name:"お箸も使えるぜ", riotId:"お箸も使えるぜ#0110"},
   {name:"lulurui", riotId:"lulurui#jp1"},
   {name:"かざり", riotId:"飾る髪飾り#飾ってた"},
  ],
  'A2Z': [
   {name:"麻婆豆腐", riotId:"麻婆豆腐#パワー"},
   {name:"suirandoremi", riotId:"ジャックス三輪車#どれみ"},
   {name:"nekoesa", riotId:"nekoesa#1514"},
   {name:"Arasyo", riotId:"Arasyo#shima"},
   {name:"Cain Highwind", riotId:"Cain Highwind#FF4"},
  ],
  'WEC': [
   {name:"vel_82", riotId:"WEC Vel 境#moka"},
   {name:"aspire", riotId:"aspire#JINBU"},
   {name:"Amygdala", riotId:"Amygdala#0816"},
   {name:"JasonCHI", riotId:"JasonCHI#7414"},
   {name:"キャタピー", riotId:"キャタピー#UxU"},
   {name:"pinminmin", riotId:"pinminmin#pmm"},
  ],
 };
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
  players:Array.from({length:rosterSize},(_,index)=>tournamentRosters[team.tag][index]??{name:'',riotId:''}),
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
 return {roles,minLogoScale,maxLogoScale,defaultLogoScale,maxTagLength,rosterSize,validLogoScale,logoScale,tag,presets,findPreset,validTag,validSlots};
})();
