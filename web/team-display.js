const TeamDisplay = (() => {
 const minLogoScale = 25;
 const maxLogoScale = 200;
 const defaultLogoScale = 100;
 const maxTagLength = 5;
 const validLogoScale = value => Number.isInteger(value) &&
  value >= minLogoScale && value <= maxLogoScale;
 const logoScale = value => validLogoScale(value) ? value : defaultLogoScale;
 const tag = value => [...String(value??'').trimStart().replace(/^#+/,'')]
  .slice(0,maxTagLength).join('');
 return {minLogoScale,maxLogoScale,defaultLogoScale,maxTagLength,validLogoScale,logoScale,tag};
})();
