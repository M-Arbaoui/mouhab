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
  var guard=function(){try{history.pushState({wg:1},'',location.href);}catch(_){}};
  guard();
  window.addEventListener('popstate',function(){
    if(handleBack())guard();
  });
})();
