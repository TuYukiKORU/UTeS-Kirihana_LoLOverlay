function createBgmPlayer() {
 const audio = new Audio();
 audio.loop = true;
 let current = '';

 function select(file = '') {
  if(file === current)return;
  current = file;
  audio.pause();
  if(file)audio.src = '/bgm/' + encodeURIComponent(file);
  else {
   audio.removeAttribute('src');
   audio.load();
  }
 }

 return {
  select,
  play:() => current && audio.paused ? audio.play() : Promise.resolve(),
  stop:() => select(),
 };
}
