/* PWA helpers: install button, shortcut routing, update flow */
(function(){
  const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  if(standalone)document.documentElement.classList.add('is-standalone');
  /* shortcuts: ./?go=movies|series|mylist */
  const go=new URLSearchParams(location.search).get('go');
  if(go&&/^(movies|series|mylist|anime|home)$/.test(go)){
    let n=0;const t=setInterval(()=>{const b=document.querySelector('.nav-link[data-page="'+go+'"]')||document.querySelector('.bot-nav-item[data-page="'+go+'"]');
      if(b||++n>40){clearInterval(t);if(b)b.click();history.replaceState(null,'',location.pathname+location.hash)}},250);
  }
  /* install button */
  let deferred=null;
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent)&&!standalone;
  function btn(){
    if(document.getElementById('pwa-install')||standalone)return;
    const host=document.querySelector('.footer-brand')?.parentElement||document.querySelector('footer');
    if(!host)return;
    const b=document.createElement('button');b.id='pwa-install';b.type='button';
    b.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 20h14"/></svg><span>Install app</span>';
    b.onclick=async()=>{
      if(deferred){deferred.prompt();await deferred.userChoice.catch(()=>{});deferred=null;b.remove()}
      else alert('To install: tap Share in Safari, then "Add to Home Screen".');
    };
    host.appendChild(b);
  }
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;btn()});
  addEventListener('appinstalled',()=>document.getElementById('pwa-install')?.remove());
  if(ios)addEventListener('load',btn);
  /* update flow: new service worker takes over on next load */
  if('serviceWorker' in navigator){
    navigator.serviceWorker.getRegistration().then(r=>{r&&r.update().catch(()=>{})}).catch(()=>{});
  }
})();
/* cleanup: remove leftovers of an old removed feature, and reload once when a new service worker takes over */
(function(){
  document.querySelectorAll('.pv-modal,#pv-overlay').forEach(e=>e.remove());
  if('serviceWorker' in navigator){
    const had=!!navigator.serviceWorker.controller;let done=false;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had&&!done){done=true;location.reload()}});
  }
})();

/* G13: block zoom gestures, copy and context menu outside form fields */
(function(){
  const field=e=>e.target&&e.target.closest&&e.target.closest('input,textarea,select,[contenteditable="true"]');
  ['copy','cut','contextmenu','selectstart','dragstart'].forEach(t=>document.addEventListener(t,e=>{if(!field(e))e.preventDefault()},true));
  ['gesturestart','gesturechange','gestureend'].forEach(t=>document.addEventListener(t,e=>e.preventDefault(),{passive:false}));
  document.addEventListener('touchmove',e=>{if(e.touches&&e.touches.length>1)e.preventDefault()},{passive:false});
  document.addEventListener('wheel',e=>{if(e.ctrlKey)e.preventDefault()},{passive:false});
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&['+','-','=','0'].includes(e.key))e.preventDefault()});
})();

/* G13: light deterrents only (right-click, F12, view-source, devtools shortcuts, image drag) */
(function(){
  try{
    document.addEventListener('keydown',function(e){
      const k=(e.key||'').toLowerCase(),c=e.ctrlKey||e.metaKey;
      if(e.key==='F12'||(c&&e.shiftKey&&['i','j','c'].includes(k))||(c&&k==='u')||(c&&k==='s'))e.preventDefault();
    },true);
    const noImg=()=>document.querySelectorAll('img:not([draggable])').forEach(i=>i.setAttribute('draggable','false'));
    noImg();new MutationObserver(noImg).observe(document.documentElement,{childList:true,subtree:true});
  }catch(_){}
})();
