/* Phone Back button: step back inside the app instead of leaving it. Phone-width screens only. */
(function(){
  if(typeof S==='undefined'||typeof goTo!=='function'||!window.matchMedia('(max-width:800px)').matches)return;
  var click=function(id){var b=document.getElementById(id);if(b){b.click();return true;}return false;};
  function handleBack(){
    if(S.searchOpen){closeSearch();return true;}
    if(S.page==='player')return click('player-back-btn');
    if(S.page==='person')return click('person-back-btn');
    if(S.page==='title')return click('tp-back-btn');
    if(S.page&&S.page!=='home'){goTo('home');return true;}
    return false;
  }
  /* Chrome ignores history entries added without a tap, so a guard entry is added on taps. */
  var armed=false;
  var guard=function(){try{history.pushState({wg:1},'',location.href);armed=true;}catch(_){}};
  var arm=function(){if(!armed)guard();};
  document.addEventListener('click',arm,true);
  document.addEventListener('touchend',arm,true);
  window.addEventListener('popstate',function(){
    armed=false;
    if(handleBack())guard();
  });
})();
