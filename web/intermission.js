const Intermission = (() => {
 const statuses = {upcoming:'UPCOMING', 'in-progress':'IN PROGRESS', finished:'FINISHED'};
 const profilePattern = /^[a-zA-Z0-9_-]{0,100}$/;
 const defaults = () => ({
  slideProfile:'komaba-day1', movieUrl:'', waitingProfile:'komaba-day1-waiting', interval:10,
  duration:0, endsAt:0, hashtag:'#駒場杯2026', message:'でポストお願いします！',
  matches:Array.from({length:4}, () => ({enabled:false,left:'',right:'',time:'',score:'',details:'',status:'upcoming'}))
 });

 function valid(settings) {
  const string = value => typeof value==='string'&&value.length<=100;
  return settings && (settings.movieUrl===undefined||validMovieUrl(settings.movieUrl)) &&
   ['slideProfile','waitingProfile'].every(key=>string(settings[key])&&profilePattern.test(settings[key])) &&
   ['hashtag','message'].every(key=>string(settings[key])) &&
   Object.entries({interval:3600,duration:5999,endsAt:1e15}).every(([key,limit])=>
    Number.isInteger(settings[key])&&settings[key]>=0&&settings[key]<=limit) &&
   Array.isArray(settings.matches)&&settings.matches.length===4&&settings.matches.every(row=>
    row&&typeof row.enabled==='boolean'&&Object.hasOwn(statuses,row.status)&&
    ['left','right','time','score','details'].every(key=>string(row[key])));
 }

 function numberField(label,key,value,max) {
  return '<label>'+label+'<input type="number" data-path="intermission.'+key+'" min="0" max="'+max+'" step="1" value="'+value+'"></label>';
 }

 function waitingTeamField(label,path,value){
  return '<label>'+label+'<input data-path="'+path+'" list="waiting-team-presets" maxlength="100" value="'+
   esc(value)+'" placeholder="登録チームを選択、または入力"></label>';
 }

 function editor(scene, settings) {
  const path = 'intermission.';
  if(scene==='movie')return '<article class="panel"><h2>ムービー</h2>'+
   '<label>ACCUP Slides の視聴URL<input type="url" id="movie-url" maxlength="2048" value="'+
   esc(settings.movieUrl??'')+'" placeholder="https://accup-slides.kirihana.com/view?profile=…"></label>'+
   '<p class="hint">登録したページを全画面で表示します。</p></article>';
  if(scene==='slide')return '<article class="panel"><h2>スライド</h2>'+
   field('ACCUP Slides のプロファイル名',path+'slideProfile',settings.slideProfile)+
   '<p class="hint">プレビューの「スライド」で全画面表示を確認できます。空欄にするとスライドを表示しません。</p></article>';
  const rows = settings.matches.map((row,index)=>{
   const prefix = path+'matches.'+index+'.';
   return '<fieldset><legend>試合 '+(index+1)+'</legend>'+
    '<label class="check"><input type="checkbox" data-path="'+prefix+'enabled" '+(row.enabled?'checked':'')+'>表示する</label>'+
    '<div class="two-col">'+waitingTeamField('左チーム',prefix+'left',row.left)+waitingTeamField('右チーム',prefix+'right',row.right)+
    field('開始時刻（予定）',prefix+'time',row.time)+select('状況',prefix+'status',row.status,
     {upcoming:'予定','in-progress':'進行中',finished:'終了'})+
    field('シリーズスコア',prefix+'score',row.score)+field('ゲーム別スコア・補足',prefix+'details',row.details)+
    '</div></fieldset>';
  }).join('');
  return '<article class="panel"><h2>待機画面</h2><div class="two-col">'+
   field('待機スライドのプロファイル名',path+'waitingProfile',settings.waitingProfile)+
   numberField('スライド切り替え間隔（秒、0で既定値）','interval',settings.interval,3600)+
   field('ハッシュタグ',path+'hashtag',settings.hashtag)+field('補足',path+'message',settings.message)+
   numberField('カウントダウン（秒）','duration',settings.duration,5999)+'</div>'+
   '<div class="button-row"><button data-action="start-wait-clock">カウントダウンを開始（下書き）</button>'+
   '<button data-action="stop-wait-clock">カウントダウンを停止（下書き）</button></div>'+
   '<p class="hint">プレビューで開始したカウントダウンは、本番へ反映すると同じ終了時刻で表示します。'+
   '大会ロゴとチーム名が一致するチームのロゴは既存設定から使用します。</p></article>'+
   '<article class="panel"><h2>対戦スケジュール</h2><datalist id="waiting-team-presets">'+
   TeamDisplay.presets.map(team=>'<option value="'+esc(team.tag)+'" label="'+
    esc(team.name)+'"></option>').join('')+
   '</datalist><div class="two-col">'+rows+'</div></article>';
 }

 function slideUrl(profile, interval) {
  if(!profile||!profilePattern.test(profile))return '';
  const url=new URL('https://accup-slides.kirihana.com/view');
  url.searchParams.set('profile',profile);
  if(interval>0)url.searchParams.set('interval',interval);
  return url.href;
 }
 function validMovieUrl(value){
  if(value==='')return true;
  if(typeof value!=='string'||value.length>2048)return false;
  try{
   const url=new URL(value);
   return url.origin==='https://accup-slides.kirihana.com'&&!url.username&&!url.password;
  }catch{return false;}
 }

 function team(name, teams) {
  const preset=TeamDisplay.findPreset(name);
  const matched=Object.values(teams).find(entry=>name&&
   (entry.name===name||entry.tag===name||(preset&&entry.tag===preset.tag)));
  const profile=matched?.logo?matched:preset;
  return '<div class="waiting-team">'+(profile?.logo?logo(profile):'')+
   '<span>'+esc(preset?.tag||name||'TBD')+'</span></div>';
 }

 function renderSlide(container, url, title) {
  const previous=container.querySelector(':scope > iframe');
  if(previous?.getAttribute('src')===url)return;
  container.replaceChildren();
  if(!url)return;
  const iframe=document.createElement('iframe');
  iframe.title=title;
  iframe.allow='autoplay';
  iframe.src=url;
  container.append(iframe);
 }

 function render(surface, state) {
  const settings=state.intermission??defaults();
  if(state.scene==='slide'||state.scene==='movie'){
   let slide=surface.querySelector('.slide-scene');
   if(!slide){
    slide=document.createElement('div');
    slide.className='slide-scene';
    surface.replaceChildren(slide);
   }
   const movie=state.scene==='movie';
   const url=movie?(validMovieUrl(settings.movieUrl)?settings.movieUrl:''):slideUrl(settings.slideProfile);
   renderSlide(slide,url,movie?'ムービー':'スライド');
   return;
  }
  let root=surface.querySelector('.intermission-scene');
  if(!root){
   surface.innerHTML='<div class="intermission-scene" data-scene="waiting">'+
    '<img class="waiting-background" src="/wait-assets/background.png" alt="">'+
    '<section class="waiting-schedule"></section><section class="intermission-media">'+
    '<div class="waiting-brand"></div><div class="intermission-frame"></div><div class="waiting-post"></div></section></div>';
   root=surface.firstElementChild;
  }
  const frame=root.querySelector('.intermission-frame');
  renderSlide(frame,slideUrl(settings.waitingProfile,settings.interval),'待機スライド');
  const matches=settings.matches.filter(row=>row.enabled);
  const activeMatch=matches.findIndex(row=>row.status==='in-progress');
  root.querySelector('.waiting-schedule').innerHTML='<div class="waiting-clock"></div>'+
   '<h1>MATCH UP SCHEDULE <img src="/wait-assets/chevrons.svg" alt=""></h1>'+
   '<div class="waiting-matches '+(matches.length===4?'compact':'')+'">'+matches.map((row,index)=>
    '<section class="waiting-match">'+team(row.left,state.teams)+'<div class="waiting-time">'+
    '<strong>vs</strong>'+esc(row.time)+(row.time&&row.status==='upcoming'?'<small>(planned)</small>':'')+'</div>'+
    team(row.right,state.teams)+'<div class="waiting-details"><span class="waiting-badge '+row.status+
    (row.status==='upcoming'&&matches[index-1]?.status==='finished'&&(activeMatch===-1||activeMatch>index)?' next-up':'')+'">'+statuses[row.status]+
    '</span><strong>'+esc(row.score)+'</strong><small>'+esc(row.details)+'</small></div></section>').join('')+'</div>';
  root.querySelector('.waiting-brand').innerHTML=state.tournamentLogo?
   '<img alt="'+esc(state.tournamentName)+'" src="'+esc(state.tournamentLogo)+'">':
   '<img class="waiting-symbol" alt="" src="/wait-assets/symbol.svg">'+
   '<img alt="駒場杯" src="/wait-assets/wordmark.svg">';
  root.querySelector('.waiting-post').innerHTML='<strong>'+esc(settings.hashtag)+'</strong><span>'+esc(settings.message)+'</span>';
  tick(surface,state);
 }

 function tick(surface,state) {
  const clock=surface.querySelector('.waiting-clock');
  if(!clock)return;
  const seconds=Math.max(0,Math.ceil(((state.intermission?.endsAt??0)-Date.now())/1000));
  const label=[Math.floor(seconds/60),seconds%60].map(value=>String(value).padStart(2,'0')).join(':');
  if(clock.textContent!==label)clock.textContent=label;
 }
 return {defaults,valid,validMovieUrl,editor,render,tick};
})();
