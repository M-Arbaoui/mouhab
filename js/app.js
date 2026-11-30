/* ═══════════════════════════════════════════════
   Watchy. — app.js v13
   Season/Episode dropdowns · 5 new sources ·
   Cinematic loader · Premium micro-interactions ·
   Modern card design · Full mobile polish
   ═══════════════════════════════════════════════ */
'use strict';

// The TMDB key is no longer in this file. Requests go to our own Vercel
// function (/api/tmdb), which adds the key server-side from the TMDB_KEY
// environment variable, so the key never reaches the browser.
const TMDB_API  = '/api/tmdb';
const TMDB_IMG  = 'https://image.tmdb.org/t/p';

// Home page genre chips jump straight to the matching genre rail further down
// the page (instead of quietly re-filtering an unrelated rail up top).
const HOME_GENRE_NAV=[
  {label:'All',target:null},
  {label:'Action & Adventure',target:'section-action'},
  {label:'Comedy',target:'section-comedy'},
  {label:'Horror',target:'section-horror'},
  {label:'Sci-Fi & Fantasy',target:'section-scifi'},
  {label:'Crime & Thrillers',target:'section-crime'},
  {label:'Animation',target:'section-animation'},
  {label:'Anime',target:'section-anime'},
  {label:'Documentary',target:'section-doc'},
];

/* ── State ── */
/* ── Safe localStorage (corrupted data or a storage failure should never
   break the app - worst case it just forgets, it doesn't crash) ── */
function lsGetRaw(key,fallback=null){
  try{const v=localStorage.getItem(key);return v===null?fallback:v;}
  catch(_){return fallback;}
}
function lsSetRaw(key,value){
  try{localStorage.setItem(key,value);return true;}catch(_){return false;}
}
function lsGetJSON(key,fallback){
  try{
    const raw=localStorage.getItem(key);
    if(raw===null)return fallback;
    return JSON.parse(raw);
  }catch(_){
    try{localStorage.removeItem(key);}catch(_){} // drop the corrupted entry so it doesn't keep failing
    return fallback;
  }
}
function lsSetJSON(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));return true;}catch(_){return false;}
}

const S={
  page:'home',lastPage:'home',
  scrollPositions:{},
  heroItems:[],heroIdx:0,heroTimer:null,
  favs:lsGetJSON('wt_favs',[]),
  hist:lsGetJSON('wt_hist',[]),
  prog:lsGetJSON('wt_prog',{}),
  playerItem:null,playerType:null,playerSeason:1,playerEp:1,
  playerEps:[],playerSeasons:0,playerSeasonData:{},
  searchOpen:false,searchFilter:'all',
  titleItem:null,titlePrevPage:'home',
  playerOpenTime:0,playerRuntime:0,
};
const RESTORABLE_PAGES=['home','movies','series','anime','mylist'];
(()=>{const p=lsGetRaw('wt_page');if(p&&RESTORABLE_PAGES.includes(p)){S.page=p;S.lastPage=p;}})();

/* ── Persist ── */
const save=()=>{
  lsSetJSON('wt_favs',S.favs);
  lsSetJSON('wt_hist',S.hist);
  lsSetJSON('wt_prog',S.prog);
};
const savePage=p=>{if(RESTORABLE_PAGES.includes(p)){lsSetRaw('wt_page',p);S.lastPage=p;}};
const progKey=(id,t,s,e)=>t==='movie'?`m_${id}`:`tv_${id}_${s}_${e}`;
const getProg=(id,t,s=1,e=1)=>S.prog[progKey(id,t,s,e)]||0;
function saveProg(id,type,season,ep,pct){
  S.prog[progKey(id,type,season,ep)]=Math.min(Math.round(pct),99);
  save();refreshContRow();
}
function getLastEp(id){
  const keys=Object.keys(S.prog).filter(k=>k.startsWith(`tv_${id}_`));
  if(!keys.length)return null;
  const best=keys.reduce((b,k)=>S.prog[k]>S.prog[b]?k:b,keys[0]);
  const p=best.split('_');return{season:parseInt(p[2]),episode:parseInt(p[3])};
}
// The progress that actually matters for an item: for a movie that's its
// own key, but for a TV show it's whichever episode was last watched, not
// blindly Season 1 Episode 1 (which is wrong for anyone past the pilot).
function itemProgress(id,type){
  if(type==='movie')return getProg(id,'movie');
  const last=getLastEp(id);
  return last?getProg(id,'tv',last.season,last.episode):0;
}
const isFav=id=>S.favs.some(f=>f.id===id);
function toggleFav(item){
  const i=S.favs.findIndex(f=>f.id===item.id);
  if(i>-1){S.favs.splice(i,1);showToast('Removed from My List');}
  else{S.favs.unshift({...item,_ts:Date.now()});showToast('Added to My List');}
  save();refreshFavPage();return isFav(item.id);
}
function addHist(item){
  const i=S.hist.findIndex(h=>h.id===item.id);
  if(i>-1)S.hist.splice(i,1);
  S.hist.unshift({...item,_ts:Date.now()});
  if(S.hist.length>40)S.hist.pop();save();
}

/* ── TMDB API ── */
async function api(path,params={}){
  const url=new URL(`${TMDB_API}${path}`,location.origin);
  url.searchParams.set('language','en-US');
  // Applied to every request. Harmless on endpoints that don't use this
  // param (details, person, trending) — TMDB just ignores it there.
  url.searchParams.set('include_adult','false');
  Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
  try{
    const r=await fetch(url);if(!r.ok)throw 0;
    const data=await r.json();
    // Backstop beyond the request param above: TMDB's own adult-flagging
    // is known to be inconsistent for some content (anime/hentai in
    // particular often isn't marked adult in their data at all), so strip
    // anything flagged adult:true from any results list we get back,
    // regardless of whether the request-level filter already caught it.
    if(data&&Array.isArray(data.results)){
      data.results=data.results.filter(item=>!item.adult);
    }
    return data;
  }
  catch(_){return null;}
}
const A={
  trending:()=>api('/trending/all/week').then(d=>d?.results||[]),
  movies:()=>api('/movie/popular').then(d=>d?.results||[]),
  tv:()=>api('/tv/popular').then(d=>d?.results||[]),
  topRated:()=>api('/movie/top_rated').then(d=>d?.results||[]),
  nowPlaying:()=>api('/movie/now_playing').then(d=>d?.results||[]),
  topTV:()=>api('/tv/top_rated').then(d=>d?.results||[]),
  details:(id,t)=>api(`/${t}/${id}`,{append_to_response:'credits,belongs_to_collection'}),
  season:(id,s)=>api(`/tv/${id}/season/${s}`),
  images:(id,t)=>api(`/${t}/${id}/images`,{include_image_language:'en,null'}),
  search:q=>api('/search/multi',{query:q}).then(d=>(d?.results||[]).filter(r=>r.media_type!=='person')),
  byGenre:g=>api('/discover/movie',{with_genres:g,sort_by:'popularity.desc'}).then(d=>d?.results||[]),
  byGenreType:(g,type)=>Promise.all([
    api(`/discover/${type}`,{with_genres:g,sort_by:'popularity.desc','vote_count.gte':300,page:1}),
    api(`/discover/${type}`,{with_genres:g,sort_by:'popularity.desc','vote_count.gte':300,page:2}),
  ]).then(([a,b])=>[...(a?.results||[]),...(b?.results||[])]),
  animeTV:()=>Promise.all([
    api('/discover/tv',{with_genres:'16',with_original_language:'ja',sort_by:'popularity.desc','vote_count.gte':80,page:1}),
    api('/discover/tv',{with_genres:'16',with_original_language:'ja',sort_by:'popularity.desc','vote_count.gte':80,page:2}),
  ]).then(([a,b])=>[...(a?.results||[]),...(b?.results||[])]),
  similar:(id,t)=>api(`/${t}/${id}/similar`).then(d=>d?.results||[]),
  recommended:(id,t)=>api(`/${t}/${id}/recommendations`).then(d=>d?.results||[]),
  collection:id=>api(`/collection/${id}`).then(d=>d?.parts||[]),
  person:(id)=>api(`/person/${id}`,{append_to_response:'combined_credits'}),
};

const ttl=i=>i.title||i.name||'Untitled';
const yr=i=>(i.release_date||i.first_air_date||'').slice(0,4);
const mtyp=i=>i.media_type||(i.first_air_date?'tv':'movie');
const imgP=p=>p?`${TMDB_IMG}/w342${p}`:null;
const imgB=p=>p?`${TMDB_IMG}/w1280${p}`:null;
const imgBHi=p=>p?`${TMDB_IMG}/original${p}`:null;
const imgBLq=p=>p?`${TMDB_IMG}/w300${p}`:null;

/* ══════════════════════════════════════════
   TITLE LOGOS
   A film's or series' own logo (TMDB's /images) stands where its name was
   written. The name stays: it is what shows while the logo is on its way,
   what shows if there is none or it will not load, and the image's alt text.
   ══════════════════════════════════════════ */
function pickLogo(logos){
  if(!Array.isArray(logos))return null;
  const usable=logos.filter(l=>l&&l.file_path);
  if(!usable.length)return null;
  const score=l=>(l.vote_average||0)*10+(l.vote_count||0)*.01+(l.width||0)/10000;
  const best=arr=>arr.sort((a,b)=>score(b)-score(a))[0];
  const en=usable.filter(l=>l.iso_639_1==='en'),none=usable.filter(l=>l.iso_639_1==null);
  return (best(en.length?en:none.length?none:usable)).file_path;
}
// Pure: true when what you can actually see of a logo is mostly dark.
function logoDarkness(d){
  let n=0,sum=0;
  for(let i=0;i<d.length;i+=4){
    const a=d[i+3];if(a<100)continue;
    n++;sum+=(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])*(a/255);
  }
  return n>20&&sum/n<70;
}
function logoIsDark(img){
  try{
    const w=48,h=Math.max(8,Math.round(w*(img.naturalHeight||1)/(img.naturalWidth||1)));
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    const cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(img,0,0,w,h);
    return logoDarkness(cx.getImageData(0,0,w,h).data);
  }catch(_){return false;} // cannot read it: leave it as it is
}
const _logoCache=new Map();
function getLogo(item){
  const type=mtyp(item),key=`${type}:${item.id}`;
  if(!_logoCache.has(key))_logoCache.set(key,A.images(item.id,type).then(d=>pickLogo(d?.logos)).catch(()=>null));
  return _logoCache.get(key);
}
function renderTitle(el,item){
  if(!el)return;
  const key=`${mtyp(item)}:${item.id}`;
  if(el.dataset.titleKey===key)return; // already showing this title (text or logo): leave it be
  el.dataset.titleKey=key;
  const text=ttl(item),token=(el._logoToken||0)+1;el._logoToken=token;
  el.classList.remove('has-logo');el.textContent=text;
  el.classList.add('title-wait'); // keep the name hidden for a moment so it does not flash before the logo
  const show=()=>el.classList.remove('title-wait');
  const timer=setTimeout(show,350);
  getLogo(item).then(path=>{
    if(el._logoToken!==token)return;
    if(!path){clearTimeout(timer);show();return;}
    const img=new Image();
    img.crossOrigin='anonymous'; // lets us look at its colours (a dark logo is lifted to white)
    img.className='title-logo';img.alt=text;img.decoding='async';
    img.onload=()=>{
      if(el._logoToken!==token)return;
      clearTimeout(timer);
      if(logoIsDark(img))img.classList.add('logo-dark');
      el.textContent='';el.appendChild(img);el.classList.add('has-logo');show();
    };
    img.onerror=()=>{if(el._logoToken===token){clearTimeout(timer);show();}}; // the name stays
    img.src=`${TMDB_IMG}/w500${path}`;
  });
}
// Which backdrop to show. w1280 is sharp up to about 1280 physical pixels across;
// a bigger or denser screen gets the original. The 1280 copy is always shown
// first and swapped for the original once it has arrived, so choosing the larger
// file never delays the first paint.
function backdropSizes(path){
  if(!path)return{lo:null,hi:null};
  const need=Math.ceil(window.innerWidth*(window.devicePixelRatio||1));
  return{lo:`${TMDB_IMG}/w1280${path}`,hi:need>1280?`${TMDB_IMG}/original${path}`:null};
}
const imgFace=p=>p?`${TMDB_IMG}/w185${p}`:null;
function fmtScore(v){
  if(!v)return'';
  const pct=Math.round(v*10);
  const cls=pct>=70?'score-fresh':pct>=50?'score-mixed':'score-rotten';
  return`<span class="score-pill ${cls}">${pct}%</span>`;
}
function fmtRuntime(mins){
  if(!mins)return'';
  const h=Math.floor(mins/60),m=mins%60;
  return h>0?`${h}h ${m}m`:`${m}m`;
}

/* ══════════════════════════════════════════
   CATALOG PAGES — Movies / Series / Anime
   One engine for all three: a featured spotlight, genre chips, a sort
   switch, the grid, and a "Load more" button (no endless scrolling).
   ══════════════════════════════════════════ */
// Origin countries offered on Movies and Series (TMDB's own two-letter codes).
// The filter is applied by TMDB itself (with_origin_country), not by trimming
// what was already loaded, so a chosen country still fills a whole batch.
const COUNTRIES=[['DZ','Algeria'],['AR','Argentina'],['AU','Australia'],['BE','Belgium'],['BR','Brazil'],['CA','Canada'],['CN','China'],['DK','Denmark'],['EG','Egypt'],['FR','France'],['DE','Germany'],['HK','Hong Kong'],['IN','India'],['IR','Iran'],['IT','Italy'],['JP','Japan'],['LB','Lebanon'],['MX','Mexico'],['MA','Morocco'],['NL','Netherlands'],['NG','Nigeria'],['NO','Norway'],['PL','Poland'],['RU','Russia'],['SA','Saudi Arabia'],['ZA','South Africa'],['KR','South Korea'],['ES','Spain'],['SE','Sweden'],['TH','Thailand'],['TN','Tunisia'],['TR','Turkey'],['AE','United Arab Emirates'],['GB','United Kingdom'],['US','United States']];
const CATALOG={
  movies:{type:'movie',countries:COUNTRIES,genres:[['Action',28],['Adventure',12],['Animation',16],['Comedy',35],['Crime',80],['Documentary',99],['Drama',18],['Family',10751],['Fantasy',14],['Horror',27],['Mystery',9648],['Romance',10749],['Sci-Fi',878],['Thriller',53]]},
  series:{type:'tv',countries:COUNTRIES,genres:[['Action & Adventure',10759],['Animation',16],['Comedy',35],['Crime',80],['Documentary',99],['Drama',18],['Family',10751],['Kids',10762],['Mystery',9648],['Reality',10764],['Sci-Fi & Fantasy',10765],['War & Politics',10768],['Western',37]]},
  // Anime is series and films together. TMDB numbers genres differently for
  // each, so every chip carries one id per kind; a chip with only one id
  // searches only that kind.
  anime:{type:'both',genres:[['Action',{tv:10759,movie:28}],['Comedy',{tv:35,movie:35}],['Drama',{tv:18,movie:18}],['Fantasy',{tv:10765,movie:14}],['Sci-Fi',{tv:10765,movie:878}],['Mystery',{tv:9648,movie:9648}],['Romance',{movie:10749}],['Horror',{movie:27}]]},
};
const GENRE_NAME=(()=>{
  const m=new Map(),add=(n,id)=>{if(id&&!m.has(id))m.set(id,n);};
  CATALOG.movies.genres.forEach(([n,id])=>add(n,id));
  CATALOG.series.genres.forEach(([n,id])=>add(n,id));
  CATALOG.anime.genres.forEach(([n,ids])=>{add(n,ids.movie);add(n,ids.tv);});
  return m;
})();
const CAT_SORTS=[['popular','Popular'],['top','Top rated'],['new','New']];
const CAT_SKELETONS='<div class="card-sk" style="height:228px"></div>'.repeat(12);
const catState={};

// Quality floors keep obscure entries out; adult titles are removed centrally in api().
// Quality floors keep obscure entries out; adult titles are removed centrally in api().
// Inside one country there are far fewer votes to go round, so the floors drop
// to about an eighth: otherwise "Top rated" in a small film industry would be empty.
function catParams(kind,sort,page,country){
  const tv=kind==='tv',k=country?.12:1,fl=n=>Math.max(1,Math.round(n*k));
  const p={page};
  if(sort==='top'){p.sort_by='vote_average.desc';p['vote_count.gte']=fl(tv?500:1000);}
  else if(sort==='new'){
    p.sort_by=tv?'first_air_date.desc':'primary_release_date.desc';
    p[tv?'first_air_date.lte':'primary_release_date.lte']=new Date().toISOString().slice(0,10);
    p['vote_count.gte']=fl(tv?15:25);
  }else{p.sort_by='popularity.desc';p['vote_count.gte']=fl(tv?80:100);}
  if(country)p.with_origin_country=country;
  return p;
}
const catDate=i=>i.release_date||i.first_air_date||'';
async function catalogFetch(name,{genre,sort,country},page){
  const cfg=CATALOG[name],gdef=cfg.genres.find(g=>g[0]===genre)?.[1];
  if(cfg.type!=='both'){
    const p=catParams(cfg.type,sort,page,country);
    if(gdef)p.with_genres=String(gdef);
    const d=await api(`/discover/${cfg.type}`,p);
    return{ok:!!d,totalPages:d?.total_pages||1,items:(d?.results||[]).map(i=>({...i,media_type:cfg.type}))};
  }
  const reqs=[];
  for(const kind of ['tv','movie']){
    let gid=null;
    if(genre){gid=gdef?.[kind];if(!gid)continue;}
    const p=catParams(kind,sort,page);
    p.with_genres=gid?`16,${gid}`:'16'; // comma = AND: animation AND this genre
    p.with_original_language='ja';
    reqs.push(api(`/discover/${kind}`,p).then(d=>({kind,d})));
  }
  const res=await Promise.all(reqs);
  const items=[];let totalPages=0,ok=false;
  res.forEach(({kind,d})=>{
    if(d){ok=true;totalPages=Math.max(totalPages,d.total_pages||1);}
    (d?.results||[]).forEach(i=>items.push({...i,media_type:kind}));
  });
  items.sort(sort==='top'?(a,b)=>(b.vote_average||0)-(a.vote_average||0)
            :sort==='new'?(a,b)=>catDate(b).localeCompare(catDate(a))
            :(a,b)=>(b.popularity||0)-(a.popularity||0));
  return{ok,totalPages:totalPages||1,items};
}

function catMore(btn,state){
  if(!btn)return;
  const label=btn.querySelector('.cat-more-label');
  btn.hidden=state==='hidden';
  btn.disabled=state==='loading';
  btn.classList.toggle('is-loading',state==='loading');
  if(label)label.textContent=state==='loading'?'Loading…':state==='retry'?'Try again':'Load more';
}
// Every press of "Load more" shows 100 more titles, then waits for the next
// press. TMDB hands out 20 per page, so a batch is five pages asked for at the
// same time; whatever a batch brings beyond 100 (Anime merges two lists, and a
// page can repeat titles) waits in a buffer for the next press instead of
// being thrown away.
const CAT_BATCH=100,CAT_PAGES_PER_ROUND=5;
const catSorter=sort=>sort==='top'?(a,b)=>(b.vote_average||0)-(a.vote_average||0)
  :sort==='new'?(a,b)=>catDate(b).localeCompare(catDate(a))
  :(a,b)=>(b.popularity||0)-(a.popularity||0);
function catReset(st){st.buffer=[];st.nextPage=1;st.maxPage=500;st.exhausted=false;st.seen=new Set();st.shown=0;}
async function catLoad(name,append=false){
  const st=catState[name],grid=document.getElementById(`${name}-grid`),more=document.getElementById(`${name}-more`);
  if(!st||!grid)return;
  const token=++st.token; // a newer request makes this one's answer irrelevant
  st.retry=false;
  if(append)catMore(more,'loading');
  else{catReset(st);grid.innerHTML=CAT_SKELETONS;catMore(more,'hidden');}
  loadBar.start();
  let failed=false;
  try{
    // top the buffer up until it holds a full batch, or the list runs out
    while(st.buffer.length<CAT_BATCH&&!st.exhausted){
      const pages=[];
      while(pages.length<CAT_PAGES_PER_ROUND&&st.nextPage<=st.maxPage)pages.push(st.nextPage++);
      if(!pages.length){st.exhausted=true;break;}
      const rs=await Promise.all(pages.map(p=>
        catalogFetch(name,{genre:st.genre,sort:st.sort,country:st.country},p).catch(()=>({ok:false,items:[],totalPages:1}))));
      if(token!==st.token)return;
      const good=rs.filter(r=>r.ok);
      if(!good.length){failed=true;break;}
      st.maxPage=Math.min(500,Math.max(...good.map(r=>r.totalPages)));
      let chunk=good.flatMap(r=>r.items).filter(i=>{
        const k=`${mtyp(i)}:${i.id}`; // movie and TV ids can collide
        if(st.seen.has(k))return false;st.seen.add(k);return true;
      });
      if(CATALOG[name].type==='both')chunk.sort(catSorter(st.sort));
      st.buffer.push(...chunk);
      if(st.nextPage>st.maxPage||good.every(r=>!r.items.length))st.exhausted=true; // a page past the end comes back empty
    }
  }finally{loadBar.done();}
  if(token!==st.token)return;
  if(failed&&!st.buffer.length){
    st.retry=true;
    if(!append)grid.innerHTML=emptyHTML('Could not load.','Check your connection and try again.',EMPTY_ICON_SEARCH);
    catMore(more,'retry');
    if(!st.spotDone)document.getElementById(`${name}-spot`)?.setAttribute('class','cat-spot none');
    return;
  }
  const batch=st.buffer.splice(0,CAT_BATCH);
  if(!append)grid.innerHTML='';
  if(!append&&!batch.length){
    grid.innerHTML=emptyHTML('Nothing matches.',CATALOG[name].countries?'Try changing the genre, country or sort.':'Try another genre or sort.',EMPTY_ICON_SEARCH);
    catMore(more,'hidden');
    if(!st.spotDone)document.getElementById(`${name}-spot`)?.setAttribute('class','cat-spot none');
    return;
  }
  batch.forEach((item,i)=>{
    const card=makeCard(item);
    card.style.animationDelay=`${Math.min(i,8)*28}ms`;
    card.classList.add('card-enter');
    card.addEventListener('animationend',()=>card.classList.remove('card-enter'),{once:true});
    grid.appendChild(card);
  });
  st.shown+=batch.length;
  catMore(more,st.buffer.length||!st.exhausted?'idle':'hidden');
  // The spotlight is made once, from the unfiltered first batch.
  if(!append&&!st.spotDone&&!st.genre&&!st.country&&st.sort==='popular'){st.spotDone=true;catSpotlight(name,batch);}
}

function playItem(item){
  if(mtyp(item)==='tv'){const last=getLastEp(item.id);openPlayer(item,'tv',last?.season||1,last?.episode||1);}
  else openPlayer(item,'movie');
}
function catSpotlight(name,items){
  const el=document.getElementById(`${name}-spot`),st=catState[name];if(!el||!st)return;
  clearInterval(st.spotTimer);
  const picks=seededShuffle(items.filter(i=>i.backdrop_path).slice(0,18),heroSlot()+name.length).slice(0,6);
  if(!picks.length){el.className='cat-spot none';el.innerHTML='';return;}
  el.className='frame cat-spot ready';
  el.innerHTML=`
    <div class="cat-spot-bgs"><div class="cat-spot-bg"></div><div class="cat-spot-bg"></div></div>
    <div class="cat-spot-body">
      <div class="cat-spot-poster" hidden><img alt="" decoding="async"></div>
      <div class="cat-spot-text">
        <div class="cat-spot-eyebrow"><span class="hero-pulse"></span><span class="cat-spot-eyebrow-text"></span></div>
        <h2 class="cat-spot-title"></h2>
        <div class="cat-spot-meta"></div>
        <p class="cat-spot-ov"></p>
        <div class="cat-spot-actions">
          <button class="btn-primary cat-spot-play" type="button"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>Watch Now</button>
          <button class="btn-ghost cat-spot-info" type="button">More Info</button>
        </div>
        <div class="cat-spot-dots"></div>
      </div>
    </div>
`;
  const q=sel=>el.querySelector(sel),bgs=[...el.querySelectorAll('.cat-spot-bg')],dotsEl=q('.cat-spot-dots');
  let idx=-1,layer=0;
  const dots=picks.map((_,i)=>{
    const b=document.createElement('button');
    b.className='hero-dot';b.type='button';b.setAttribute('aria-label',`Show featured title ${i+1}`);
    b.innerHTML='<span class="hero-dot-fill"></span>';
    b.addEventListener('click',()=>show(i));
    dotsEl.appendChild(b);return b;
  });
  function show(i){
    const item=picks[i];idx=i;
    // Everything below goes in as text: titles and summaries come from an external API.
    q('.cat-spot-eyebrow-text').textContent=`Featured ${mtyp(item)==='tv'?'series':'film'}`;
    renderTitle(q('.cat-spot-title'),item);
    const meta=q('.cat-spot-meta');meta.innerHTML=fmtScore(item.vote_average)||'';
    const bits=[yr(item),(item.genre_ids||[]).map(id=>GENRE_NAME.get(id)).filter(n=>n&&n!=='Animation').slice(0,3).join(', ')].filter(Boolean);
    bits.forEach(t=>{const sep=document.createElement('span');sep.className='hero-sep';const sp=document.createElement('span');sp.textContent=t;meta.append(sep,sp);});
    q('.cat-spot-ov').textContent=item.overview||'';
    // The film's poster, whole, beside the text (w500: sharp at 190px even on dense screens).
    const pBox=q('.cat-spot-poster'),pImg=pBox.querySelector('img');
    pImg.classList.remove('loaded');
    if(item.poster_path){
      pBox.hidden=false;pImg.alt=`${ttl(item)} poster`;
      pImg.onload=()=>{if(idx===i)pImg.classList.add('loaded');};
      pImg.src=`${TMDB_IMG}/w500${item.poster_path}`;
    }else pBox.hidden=true;
    q('.cat-spot-play').onclick=()=>playItem(item);
    q('.cat-spot-info').onclick=()=>openTitlePage(item);
    dots.forEach((d,k)=>d.classList.toggle('active',k===i));
    // Preload, then crossfade, so the picture never flashes empty.
    const{lo,hi}=backdropSizes(item.backdrop_path);
    const img=new Image();
    img.onload=()=>{
      if(idx!==i)return;
      layer^=1;
      bgs[layer].style.backgroundImage=`url("${lo}")`;
      const shown=bgs[layer];
      if(hi)preloadImage(hi).then(ok=>{if(ok&&idx===i&&shown.classList.contains('visible'))shown.style.backgroundImage=`url("${hi}")`;});
      bgs.forEach((b,k)=>b.classList.toggle('visible',k===layer));
    };
    img.src=lo;
    extractPalette(imgBLq(item.backdrop_path)).then(p=>{if(idx===i)applyPalette(el,p);});
    clearInterval(st.spotTimer);
    st.spotTimer=setInterval(()=>{if(S.page===name&&!document.hidden)show((idx+1)%picks.length);},12000);
  }
  show(0);
}

function catOpen(name){
  if(catState[name])return; // already built: the page keeps its place and filters
  const st=catState[name]={genre:null,sort:'popular',country:null,token:0,retry:false,spotDone:false,spotTimer:0};
  catReset(st);
  const cfg=CATALOG[name];
  const chips=document.getElementById(`${name}-chips`),sort=document.getElementById(`${name}-sort`),more=document.getElementById(`${name}-more`);
  const press=(wrap,pred)=>wrap.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(pred(b))));
  const change=()=>{
    catLoad(name);
    // bring the first row back into view if the viewer was far down the page
    const grid=document.getElementById(`${name}-grid`);
    const top=grid.getBoundingClientRect().top+window.scrollY-130;
    if(window.scrollY>top)window.scrollTo({top:Math.max(0,top),behavior:'smooth'});
  };
  [['All',null],...cfg.genres.map(g=>[g[0],g[0]])].forEach(([label,val])=>{
    const b=document.createElement('button');
    b.className='cat-chip';b.type='button';b.textContent=label;b.dataset.genre=val??'';
    b.setAttribute('aria-pressed',String(val===null));
    b.addEventListener('click',()=>{if(st.genre===val)return;st.genre=val;press(chips,x=>x===b);change();});
    chips.appendChild(b);
  });
  CAT_SORTS.forEach(([val,label])=>{
    const b=document.createElement('button');
    b.className='cat-sort-btn';b.type='button';b.textContent=label;b.dataset.sort=val;
    b.setAttribute('aria-pressed',String(val===st.sort));
    b.addEventListener('click',()=>{if(st.sort===val)return;st.sort=val;press(sort,x=>x===b);change();});
    sort.appendChild(b);
  });
  const country=document.getElementById(`${name}-country`);
  if(country&&cfg.countries){
    [['','All countries'],...cfg.countries].forEach(([code,label])=>{
      const o=document.createElement('option');o.value=code;o.textContent=label;country.appendChild(o);
    });
    country.addEventListener('change',()=>{
      st.country=country.value||null;
      country.classList.toggle('on',!!st.country);
      change();
    });
  }
  more.addEventListener('click',()=>catLoad(name,st.shown>0));
  catLoad(name);
}

/* ── Hash routing ── */
function setHash(path){history.replaceState(null,'',window.location.pathname+'#'+path);}

/* ═══════════════════════════════════════════════
   STREAM SOURCES — 5 premium + 4 legacy
   ═══════════════════════════════════════════════ */
const SERVERS=[
  {
    id:'vidking', label:'Vidking', tag:'⭐ Best',
    movie:id=>`https://www.vidking.net/embed/movie/${id}?color=c9a96e`,
    tv:(id,s,e)=>`https://www.vidking.net/embed/tv/${id}/${s}/${e}?color=c9a96e`,
  },
  {
    id:'vidsrc_xyz', label:'VidSrc XYZ', tag:'Reliable',
    movie:id=>`https://vidsrc.xyz/embed/movie?tmdb=${id}`,
    tv:(id,s,e)=>`https://vidsrc.xyz/embed/tv?tmdb=${id}&season=${s}&episode=${e}`,
  },
  {
    id:'vidsrc_sbs', label:'VidSrc SBS', tag:'New',
    movie:id=>`https://vidsrc.sbs/embed/movie/${id}`,
    tv:(id,s,e)=>`https://vidsrc.sbs/embed/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidsrc_to', label:'VidSrc', tag:'Popular',
    movie:id=>`https://vidsrc.to/embed/movie/${id}`,
    tv:(id,s,e)=>`https://vidsrc.to/embed/tv/${id}/${s}/${e}`,
  },
  {
    id:'superembed', label:'SuperEmbed', tag:'HD',
    movie:id=>`https://multiembed.mov/directstream.php?video_id=${id}&tmdb=1`,
    tv:(id,s,e)=>`https://multiembed.mov/directstream.php?video_id=${id}&tmdb=1&s=${s}&e=${e}`,
  },
  {
    id:'autoembed', label:'AutoEmbed', tag:'',
    movie:id=>`https://player.autoembed.cc/embed/movie/${id}`,
    tv:(id,s,e)=>`https://player.autoembed.cc/embed/tv/${id}/${s}/${e}`,
  },
  {
    id:'embedsu', label:'Embed.su', tag:'',
    movie:id=>`https://embed.su/embed/movie/${id}`,
    tv:(id,s,e)=>`https://embed.su/embed/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidsrc2', label:'VidSrc 2', tag:'',
    movie:id=>`https://v2.vidsrc.me/embed/${id}/`,
    tv:(id,s,e)=>`https://v2.vidsrc.me/embed/${id}/${s}-${e}/`,
  },
  {
    id:'videasy', label:'Videasy', tag:'Updated', untested:true,
    movie:id=>`https://videasy.xyz/movie/${id}`,
    tv:(id,s,e)=>`https://videasy.xyz/tv/${id}/${s}/${e}`,
  },
  {
    id:'embed2', label:'2Embed', tag:'',
    movie:id=>`https://www.2embed.cc/embed/${id}`,
    tv:(id,s,e)=>`https://www.2embed.cc/embedtv/${id}&s=${s}&e=${e}`,
  },
  {
    id:'vidnest', label:'VidNest', tag:'',
    movie:id=>`https://vidnest.online/embed/movie/${id}`,
    tv:(id,s,e)=>`https://vidnest.online/embed/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidlink', label:'VidLink', tag:'',
    movie:id=>`https://vidlink.pro/movie/${id}`,
    tv:(id,s,e)=>`https://vidlink.pro/tv/${id}/${s}/${e}`,
  },
  {
    id:'moviesapi', label:'MoviesAPI', tag:'',
    movie:id=>`https://moviesapi.club/movie/${id}`,
    tv:(id,s,e)=>`https://moviesapi.club/tv/${id}-${s}-${e}`,
  },
  {
    id:'smashystream', label:'SmashyStream', tag:'Updated', untested:true,
    movie:id=>`https://smashystream.xyz/movie/${id}`,
    tv:(id,s,e)=>`https://smashystream.xyz/tv/${id}?s=${s}&e=${e}`,
  },
  {
    id:'vidjoy', label:'VidJoy', tag:'',
    movie:id=>`https://vidjoy.pro/embed/movie/${id}`,
    tv:(id,s,e)=>`https://vidjoy.pro/embed/tv/${id}/${s}/${e}`,
  },
  {
    id:'111movies', label:'111Movies', tag:'Updated', untested:true,
    movie:id=>`https://111movies.net/movie/${id}`,
    tv:(id,s,e)=>`https://111movies.net/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidrock', label:'VidRock', tag:'',
    movie:id=>`https://vidrock.net/movie/${id}`,
    tv:(id,s,e)=>`https://vidrock.net/tv/${id}/${s}/${e}`,
  },
  {
    id:'hexa', label:'Hexa', tag:'',
    movie:id=>`https://hexa.su/watch/movie/${id}`,
    tv:(id,s,e)=>`https://hexa.su/watch/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidora', label:'Vidora', tag:'',
    movie:id=>`https://vidora.su/movie/${id}`,
    tv:(id,s,e)=>`https://vidora.su/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidvault', label:'VidVault', tag:'',
    movie:id=>`https://vidvault.to/movie/${id}`,
    tv:(id,s,e)=>`https://vidvault.to/tv/${id}/${s}/${e}`,
  },
  {
    id:'vidapi', label:'VidAPI', tag:'',
    movie:id=>`https://vidapi.ru/embed/movie/${id}`,
    tv:(id,s,e)=>`https://vidapi.ru/embed/tv/${id}/${s}/${e}`,
  },
  // ── Newly integrated (see PROVIDER_CONFIG below for order and capabilities) ──
  {
    id:'vidrift', label:'VidRift', tag:'NEW',
    // Plain builders kept for parity with the other sources; resolve() below
    // is what actually loads, because it adds Watchy's branding parameters.
    movie:id=>`https://embed.vidrift.net/embed/movie/${id}`,
    tv:(id,s,e)=>`https://embed.vidrift.net/embed/tv/${id}/${s}/${e}`,
    resolve:ctx=>vidriftUrl(ctx),
  },
  // FrameXTV. Embed shapes as documented for the player domain framextv.xyz
  // (not framextv.cc, which is the marketing site):
  //   movie    /embed/{tmdbId}                       e.g. /embed/550?autoplay=1&muted=0
  //   episode  /embed/{tmdbId}/{season}/{episode}    e.g. /embed/1396/1/1
  // The query string is used exactly as in the supplied movie example. The
  // episode example has none, so none is added: no parameter is assumed.
  {
    id:'framextv', label:'FrameXTV', tag:'NEW',
    movie:id=>`https://framextv.xyz/embed/${id}?autoplay=1&muted=0`,
    tv:(id,s,e)=>`https://framextv.xyz/embed/${id}/${s}/${e}`,
  },
  // ── Added from the owner's list ─────────────────────────────────────────
  // None of these had embed documentation I could read (their sites are
  // script-rendered pages with no text), so each uses the most common shape,
  //   movie /movie/{tmdbId}      episode /tv/{tmdbId}/{season}/{episode}
  // and is marked untested, in the data and in the source list. Nothing about
  // them is assumed to work. If one shows an error page, its real embed
  // address replaces the pattern in this one place.
  ...[
    ['cinesrc','CineSrc','cinesrc.st'],['vidfast','VidFast','vidfast.vc'],
    ['embedmaster','EmbedMaster','embedmaster.com'],['vidqueen','VidQueen','vidqueen.st'],
    ['cinezo','Cinezo','cinezo.st'],['vidy','Vidy','www.vidy.st'],
    ['vidbolt','VidBolt','vidbolt.pro'],['atlantic','Atlantic','atlantic.bz'],
    ['aether','Aether','aether.ist'],
    ['vidmario','VidMario','player.vidmario.net'],['vidspark','VidSpark','vidspark.to'],
    ['vidly','Vidly','vidly.pro'],['peachify','Peachify','peachify.net'],
  ].map(([id,label,host])=>({
    id,label,tag:'New',untested:true,
    movie:tid=>`https://${host}/movie/${tid}`,
    tv:(tid,s,e)=>`https://${host}/tv/${tid}/${s}/${e}`,
  })),
  // Stellar and CinemaOS use the exact embed addresses supplied by the owner
  // (query strings kept as given). The episode shapes below are the same
  // pattern extended with /{season}/{episode}; the owner supplied movie
  // examples only, so the episode form is an assumption.
  {
    id:'stellar', label:'Stellar', tag:'New',
    movie:id=>`https://stellar.rip/en/watch/embed/movie/${id}?theme=9B8CFF&title=true&poster=true&autoPlay=false&startAt=0`,
    tv:(id,s,e)=>`https://stellar.rip/en/watch/embed/tv/${id}/${s}/${e}?theme=9B8CFF&title=true&poster=true&autoPlay=false&startAt=0`,
  },
  {
    id:'cinemaos', label:'CinemaOS', tag:'New',
    movie:id=>`https://cinemaos.tech/player/${id}?theme=9a733c`,
    tv:(id,s,e)=>`https://cinemaos.tech/player/${id}/${s}/${e}?theme=9a733c`,
  },
  // ani.pm is anime-only (kinds) and needs an AniList id, which TMDB doesn't
  // have — resolveAniPm() looks the title up first, so it returns a Promise.
  { id:'anipm',     label:'AniPM',     tag:'NEW', kinds:['anime'], lang:'sub', resolve:ctx=>resolveAniPm(ctx) },
  { id:'anipm_dub', label:'AniPM Dub', tag:'NEW', kinds:['anime'], lang:'dub', resolve:ctx=>resolveAniPm(ctx) },
];
/* ══════════════════════════════════════════
   PROVIDER REGISTRY
   Which sources exist, their order, and what each can do. The switcher UI
   reads from this and has no ordering of its own.
   - Reorder a kind of title:  edit PROVIDER_CONFIG.order[kind]
   - Hide a source everywhere: add its id to PROVIDER_CONFIG.hidden
   - A source missing from an order list is never lost: it is appended after
     the listed ones, so nothing becomes unreachable by omission.
   The order is a configured starting point, NOT a benchmark result.
   ══════════════════════════════════════════ */
const WATCHY_ACCENT='C9A96E'; // = --gold in style.css (hex without #, as the embeds expect)
const PROVIDER_ORDER_BASE=[
  // Tier 1 — the two with documentation (VidRift also supplies the suggested pick)
  'vidrift','framextv',
  // The owner's additions, in the order they were given. VidLink was already
  // here with the same address, so it is listed once, not twice.
  'cinesrc','smashystream','videasy','111movies','vidfast','embedmaster','vidqueen','cinezo',
  'vidy','vidbolt','atlantic','aether','stellar','vidmario','vidlink','vidspark','vidly',
  'peachify','cinemaos',
  // The rest, as before
  'vidking','vidsrc_xyz','vidsrc_sbs','vidsrc_to','superembed','autoembed',
  'embedsu','vidsrc2','embed2','vidnest','moviesapi','vidjoy','vidrock','hexa',
  'vidora','vidvault','vidapi',
];
const PROVIDER_CONFIG={
  order:{
    movie:PROVIDER_ORDER_BASE,
    tv:PROVIDER_ORDER_BASE,
    // Anime: the anime-specific source sits right after Tier 1 rather than
    // last, since it is the only one built for the job.
    anime:['vidrift','anipm','anipm_dub',...PROVIDER_ORDER_BASE.slice(1)],
  },
  hidden:[],
  // Capabilities are only recorded where they were verified from the
  // provider's own documentation. Anything absent is "unknown", never assumed.
  meta:{
    vidrift:{
      custom:'brand name, accent colour, font, loading poster, title',
      arabic:'subtitle menu inside the player; Arabic not confirmed per title',
      ads:true,
    },
    anipm:{
      custom:'accent colour, subtitle language, playback defaults',
      arabic:'Arabic is requested; English is shown if the episode has no Arabic track',
      arabicRequest:true,ads:true,
    },
    anipm_dub:{
      custom:'accent colour, subtitle language, playback defaults',
      arabic:'Arabic is requested; English is shown if the episode has no Arabic track',
      arabicRequest:true,ads:true,
    },
  },
};
const SUB_NOTE_DEFAULT='uses its own subtitle menu; Arabic not confirmed';
const providerMeta=srv=>PROVIDER_CONFIG.meta[srv.id]||{};

// Anime = Animation genre + Japanese original language. Works for list items
// (genre_ids) and for detail responses (genres).
function isAnimeItem(item){
  if(!item)return false;
  const ids=item.genre_ids||(item.genres||[]).map(g=>g.id);
  return ids.includes(16)&&item.original_language==='ja';
}
const providerKind=(item,type)=>isAnimeItem(item)?'anime':(type==='movie'?'movie':'tv');

function providersFor(kind){
  const order=PROVIDER_CONFIG.order[kind]||PROVIDER_CONFIG.order.movie;
  const seen=new Set(),out=[];
  const add=id=>{
    const srv=SERVERS.find(x=>x.id===id);
    if(!srv||seen.has(id)||PROVIDER_CONFIG.hidden.includes(id))return;
    seen.add(id);
    if(srv.kinds&&!srv.kinds.includes(kind))return; // compatibility gate
    out.push(srv);
  };
  order.forEach(add);
  SERVERS.forEach(srv=>add(srv.id));
  return out;
}
// Highest-priority eligible source. When Arabic subtitles are wanted, a
// source that can actually request Arabic is preferred over plain order.
function recommendedProvider(kind){
  const list=providersFor(kind);
  if(_subLang==='ar'){
    const ar=list.find(srv=>providerMeta(srv).arabicRequest);
    if(ar)return ar;
  }
  return list[0];
}

// The user's own picks. Only an explicit click ever sets these, so the
// recommendation can change freely without moving anyone's preferred source.
let _pickedGeneric=lsGetRaw('wt_provider');
let _pickedAnime=lsGetRaw('wt_provider_anime');
let _subLang=lsGetRaw('wt_sublang','auto'); // 'auto' | 'ar' | 'en'
if(!_pickedGeneric){ // one-time carry-over from the old index-based preference
  const oldIdx=lsGetRaw('wt_server');
  const old=oldIdx!==null?SERVERS[parseInt(oldIdx)]:null;
  if(old&&!old.kinds)_pickedGeneric=old.id;
}
function activeProvider(item,type){
  const kind=providerKind(item,type),list=providersFor(kind);
  const eligible=id=>id&&list.find(srv=>srv.id===id);
  return (kind==='anime'&&eligible(_pickedAnime))||eligible(_pickedGeneric)||recommendedProvider(kind);
}
function setServer(id){
  const srv=SERVERS.find(x=>x.id===id);if(!srv)return;
  if(srv.kinds){_pickedAnime=id;lsSetRaw('wt_provider_anime',id);}
  else{
    _pickedGeneric=id;lsSetRaw('wt_provider',id);
    _pickedAnime=null;try{localStorage.removeItem('wt_provider_anime');}catch(_){}
  }
  if(S.playerItem)loadVidSrcWithServer(S.playerItem.id,S.playerType,S.playerSeason,S.playerEp,id);
}
function setSubLang(v){
  _subLang=v;lsSetRaw('wt_sublang',v);
  buildServerSwitcher();
  // Only ani.pm takes the language as a URL parameter, so only it reloads.
  if(S.playerItem&&(S.activeSrc||'').startsWith('anipm')){
    loadVidSrcWithServer(S.playerItem.id,S.playerType,S.playerSeason,S.playerEp,S.activeSrc);
  }
}

/* ── VidRift (docs: vidrift.net) ──
   Same TMDB ids as everything else here. Branding parameters used: brand,
   brandColor, font, title, poster. brandLogo is not set: it needs a public
   https URL for the logo and Watchy has no final domain yet. */
function vidriftUrl({item,type,season,ep}){
  const path=type==='movie'?`movie/${item.id}`:`tv/${item.id}/${season}/${ep}`;
  const q=new URLSearchParams({brand:'Watchy',brandColor:WATCHY_ACCENT,font:'Outfit',title:ttl(item)});
  if(item.backdrop_path)q.set('poster',`${TMDB_IMG}/w1280${item.backdrop_path}`);
  return `https://embed.vidrift.net/embed/${path}?${q}`;
}
// Watchy has its own episode navigation and, by design, no auto-next. VidRift
// plays the next episode on its own unless the page says it owns "up next",
// so tell it there is nothing next. Posted a few times because the embed's
// script may not be listening yet at the moment the iframe's load fires.
function vidriftHandshake(iframe,ctx){
  const w=iframe.contentWindow;if(!w)return;
  const post=m=>{try{w.postMessage(m,'https://embed.vidrift.net');}catch(_){}};
  if(ctx.type==='tv')[0,1500,4000].forEach(ms=>setTimeout(()=>post({type:'vidrift:nextup-info',next:null}),ms));
  if(ctx.resumeAt>10)setTimeout(()=>post({type:'vidrift:resume',currentTime:ctx.resumeAt}),2500);
}

/* ── ani.pm (docs: ani.pm) ──
   Embeds take an AniList id, TMDB ids don't map to it, so the title is
   looked up through ani.pm's own REST API (open, CORS-enabled, no key). */
const ANIPM_API='https://ani.pm/api/partner/v1';
const _aniCache={};
const _normTitle=t=>(t||'').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
async function findAniListId(item,type,season){
  const base=item.name||item.title||'';
  const alts=[item.original_name,item.original_title].filter(Boolean);
  const target=_normTitle(base),altNorm=alts.map(_normTitle);
  const queries=[base,...alts];
  if(type==='tv'&&season>1)queries.unshift(`${base} season ${season}`,`${base} ${season}`);
  const seasonYear=type==='tv'&&season>1
    ?Number((S.playerSeasonData?.[item.id]?.[season]?.air_date||'').slice(0,4))||null
    :Number(yr(item))||null;
  let best=null,bestScore=0;
  for(const q of [...new Set(queries)].filter(x=>x&&x.length>=2)){
    const res=await fetch(`${ANIPM_API}/titles?q=${encodeURIComponent(q)}&limit=10&adult=0`).then(r=>r.ok?r.json():null).catch(()=>null);
    for(const r of res?.data||[]){
      const names=[r.title,r.nativeTitle].map(_normTitle);
      // A title must actually resemble the one we want. Type and year alone
      // can add up to a pass, which would play the wrong show.
      let nameScore=0;
      if(names.some(n=>n===target||altNorm.includes(n)))nameScore=6;
      else if(names.some(n=>n&&target&&(n.includes(target)||target.includes(n))))nameScore=3;
      if(!nameScore)continue;
      let score=nameScore;
      const isMovie=r.format==='MOVIE';
      if(type==='movie')score+=isMovie?2:-3; else score+=isMovie?-3:2;
      const yearHit=!!(seasonYear&&r.year&&r.year===seasonYear);
      if(seasonYear&&r.year){score+=yearHit?4:(Math.abs(r.year-seasonYear)>1?-3:0);}
      if(type==='tv'){
        // AniList lists each season as its own entry: "Show", "Show Season 2".
        // An unmarked name is season 1.
        const mk=names[0].match(/season (\d+)|(\d+)(?:st|nd|rd|th) season/);
        const cand=mk?Number(mk[1]||mk[2]):1;
        if(cand===season)score+=3; else if(!yearHit)score-=4;
      }
      if(score>bestScore){bestScore=score;best=r;}
    }
    if(bestScore>=10)break;
  }
  return bestScore>=6?best.anilistId:null;
}
async function resolveAniPm({item,type,season,ep,srv,resumeAt}){
  const key=`${item.id}:${type==='tv'?season:0}`;
  if(!(key in _aniCache))_aniCache[key]=await findAniListId(item,type,season).catch(()=>null);
  const id=_aniCache[key];
  if(!id)return null; // not on ani.pm — reported to the user, never guessed
  // autonext/autoskip off: Watchy has neither by design. adult=0 keeps 18+ titles out.
  const q=new URLSearchParams({autonext:'0',autoskip:'0',adult:'0',color:WATCHY_ACCENT});
  if(_subLang==='ar'||_subLang==='en')q.set('subtitles',_subLang);
  if(resumeAt>10)q.set('start',String(resumeAt));
  return `https://ani.pm/embed/ani/${id}/${type==='movie'?1:ep}/${srv.lang}?${q}`;
}

/* ── Live playback position ──
   VidRift and ani.pm both report the real position. Using it means Continue
   Watching stores actual progress rather than guessing from elapsed time,
   and lets a source switch resume where the viewer was. */
let _livePos={key:'',t:0,d:0,lastSave:0};
const livePosKey=()=>S.playerItem?`${S.playerItem.id}:${S.playerSeason}:${S.playerEp}`:'';
const resumePoint=(item,season,ep)=>(_livePos.key===`${item.id}:${season}:${ep}`&&_livePos.t>10)?Math.floor(_livePos.t):0;
window.addEventListener('message',e=>{
  const fromVidrift=e.origin==='https://embed.vidrift.net';
  if(!fromVidrift&&e.origin!=='https://ani.pm')return;
  const m=e.data,it=S.playerItem;
  if(!m||typeof m!=='object'||!it||S.page!=='player')return;
  let t=null,d=null;
  if(fromVidrift){
    if(m.type==='vidrift:episode'&&S.playerType==='tv'&&String(m.tmdbId||it.id)===String(it.id)){
      S.playerSeason=Number(m.season)||S.playerSeason;S.playerEp=Number(m.episode)||S.playerEp;
      setHash(`/watch/tv/${it.id}/${S.playerSeason}/${S.playerEp}`);updateEpCounter();return;
    }
    if(m.type!=='vidrift:progress'||String(m.tmdbId)!==String(it.id))return;
    t=m.currentTime;d=m.duration;
  }else if(m.channel==='megacloud'&&m.event==='time'){t=m.time;d=m.duration;}
  else if(m.type==='watching-log'){t=m.currentTime;d=m.duration;}
  if(!(t>=0)||!(d>0))return;
  _livePos.key=livePosKey();_livePos.t=t;_livePos.d=d;
  const now=Date.now();
  if(t>5&&now-_livePos.lastSave>15000){
    _livePos.lastSave=now;
    saveProg(it.id,S.playerType,S.playerSeason,S.playerEp,Math.round(t/d*100));
  }
});

/* ── Routing ── */
function goTo(name,skipSave=false,restoreScroll=false){
  if(S.page==='player'&&name!=='player')stopPlayer();
  clearToast();closeSearch();
  if(S.page&&S.page!=='player'&&S.page!=='title'){
    S.scrollPositions[S.page]=window.scrollY;
  }

  const applySwitch=()=>{
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    document.getElementById(`page-${name}`)?.classList.add('active');
    document.querySelectorAll('.nav-link[data-page]').forEach(l=>l.classList.toggle('active',l.dataset.page===name));
    moveNavUnderline();
    document.querySelectorAll('.bot-nav-item[data-page]').forEach(l=>l.classList.toggle('active',l.dataset.page===name));
    const nav=document.getElementById('nav'),bot=document.querySelector('.bot-nav');
    if(name==='player'){
      nav.classList.add('hidden');
      if(bot)bot.style.display='none';
    }else{
      nav.classList.remove('hidden');
      if(bot&&window.innerWidth<=800)bot.style.display='flex';
    }
    S.page=name;
    if(!skipSave)savePage(name);
    // The URL hash is only ever set by openTitlePage/openPlayer (for deep-
    // linking). Leaving it in place after navigating elsewhere means a
    // refresh on, say, Home would silently reopen whatever title or player
    // was last viewed — so clear it here for any other navigation.
    if(name!=='title'&&name!=='player'&&window.location.hash){
      history.replaceState(null,'',window.location.pathname+window.location.search);
    }
    if(restoreScroll&&S.scrollPositions[name]!==undefined){
      requestAnimationFrame(()=>window.scrollTo(0,S.scrollPositions[name]));
    }else{
      window.scrollTo(0,0);
    }
  };

  // The new page goes on screen at once. (It used to wait for the old one to
  // fade to black first, which left the screen empty for a moment.) The page
  // itself eases in from half opacity, so there is never a dark frame between.
  applySwitch();
}
/* ── Nav underline (single shared indicator that slides between links) ── */
function moveNavUnderline(){
  const wrap=document.querySelector('.nav-links');
  if(!wrap)return;
  let ind=wrap.querySelector('.nav-underline');
  if(!ind){
    ind=document.createElement('span');ind.className='nav-underline';
    wrap.appendChild(ind);
  }
  const active=wrap.querySelector('.nav-link.active');
  // No main-nav link active (title / player / person pages): fade out in
  // place rather than snapping away or sitting under the wrong link.
  if(!active||!active.offsetWidth){ind.classList.remove('visible');return;}
  const x=active.offsetLeft+(active.offsetWidth-16)/2;
  // Coming back from hidden (title/player/person pages): jump to the right
  // link first, THEN fade in — otherwise it reappears at its old position
  // and slides across, which reads as stuck under the wrong link.
  const wasHidden=!ind.classList.contains('visible');
  if(wasHidden)ind.classList.add('snap');
  ind.style.transform=`translateX(${x}px)`;
  if(wasHidden){void ind.offsetWidth;requestAnimationFrame(()=>ind.classList.remove('snap'));}
  ind.classList.add('visible');
  // Enable the slide transition only after the first placement, so the very
  // first paint snaps into position instead of sweeping in from the left.
  if(!ind.classList.contains('ready')){
    requestAnimationFrame(()=>requestAnimationFrame(()=>ind.classList.add('ready')));
  }
}

/* ── Logo cursor spotlight ── */
function initLogoSpotlight(){
  const logo=document.getElementById('nav-logo');
  if(!logo||!window.matchMedia('(hover:hover)').matches)return;
  const place=e=>{
    const r=logo.getBoundingClientRect();
    logo.style.setProperty('--mx',`${e.clientX-r.left}px`);
    logo.style.setProperty('--my',`${e.clientY-r.top}px`);
  };
  let raf=0;
  // Place the light under the cursor immediately on entry so it fades in
  // where you are, not from the middle of the word.
  logo.addEventListener('pointerenter',place);
  logo.addEventListener('pointermove',e=>{
    if(raf)return;
    raf=requestAnimationFrame(()=>{raf=0;place(e);});
  });
}

/* ── Toast ── */
let _tt;
const showToast=msg=>{
  const el=document.getElementById('toast');if(!el)return;
  el.textContent=msg;el.classList.add('show');
  clearTimeout(_tt);_tt=setTimeout(()=>el.classList.remove('show'),2500);
};
const clearToast=()=>{clearTimeout(_tt);document.getElementById('toast')?.classList.remove('show');};
const greeting=()=>{
  const h=new Date().getHours();
  if(h<5)return'Still up?';if(h<12)return'Good morning.';
  if(h<17)return'Good afternoon.';if(h<21)return'Good evening.';
  return'Good night.';
};

/* ══════════════════════════════════════════
   CINEMATIC LOADER
   ══════════════════════════════════════════ */
function showCinematicLoader(){
  let el=document.getElementById('cinematic-loader');
  if(!el){
    el=document.createElement('div');
    el.id='cinematic-loader';
    el.innerHTML=`
      <div class="cl-backdrop" id="cl-backdrop"></div>
      <div class="cl-content">
        <div class="cl-logo">Watchy<span class="cl-dot">.</span></div>
        <div class="cl-bar-wrap"><div class="cl-bar" id="cl-bar"></div></div>
        <div class="cl-label" id="cl-label">Loading…</div>
      </div>`;
    document.body.appendChild(el);
  }
  el.classList.add('visible');
  return el;
}
function updateCinematicLoader(pct,label,bgUrl){
  document.getElementById('cl-bar').style.width=pct+'%';
  document.getElementById('cl-label').textContent=label||'';
  if(bgUrl)document.getElementById('cl-backdrop').style.backgroundImage=`url(${bgUrl})`;
}
function hideCinematicLoader(){
  const el=document.getElementById('cinematic-loader');
  if(el){el.classList.remove('visible');el.classList.add('fading');setTimeout(()=>el.classList.remove('fading'),600);}
}

/* ── Search ── */
function openSearch(){
  S.searchOpen=true;
  document.getElementById('search-overlay').classList.add('open');
  setTimeout(()=>{
    document.getElementById('search-overlay-input')?.focus();
    renderSearchHist();
  },200);
}
function closeSearch(){
  if(!S.searchOpen)return;S.searchOpen=false;
  document.getElementById('search-overlay')?.classList.remove('open');
  const inp=document.getElementById('search-overlay-input');if(inp)inp.value='';
  const grid=document.getElementById('search-overlay-results');if(grid)grid.innerHTML='';
  const countEl=document.getElementById('search-result-count');if(countEl)countEl.textContent='';
}
function openTitleFromSearch(item){
  const q=(document.getElementById('search-overlay-input')?.value||'').trim();
  closeSearch();openTitlePage(item);S.searchReturn=q||null;
}
function clearSearchOnEmpty(q){if(!q.trim())renderSearchHist();}

/* ── Search history ── */
const SEARCH_HIST_KEY='wt_srch';
const getSearchHist=()=>lsGetJSON(SEARCH_HIST_KEY,[]);
function addSearchHist(q){
  if(!q||q.length<2)return;
  let hist=getSearchHist().filter(h=>h!==q);
  hist.unshift(q);
  if(hist.length>10)hist=hist.slice(0,10);
  lsSetJSON(SEARCH_HIST_KEY,hist);
}
function clearSearchHist(){try{localStorage.removeItem(SEARCH_HIST_KEY);}catch(_){}renderSearchHist();}

/* ── Trending searches (derived from trending titles, fetched once per session) ── */
let _trendingSearchCache=null;
async function getTrendingSearches(){
  if(_trendingSearchCache)return _trendingSearchCache;
  const items=await A.trending();
  _trendingSearchCache=(items||[]).slice(0,8).map(i=>ttl(i)).filter(Boolean);
  return _trendingSearchCache;
}

async function renderSearchHist(){
  const grid=document.getElementById('search-overlay-results');
  const cnt=document.getElementById('search-result-count');
  const inp=document.getElementById('search-overlay-input');
  if(!grid||inp?.value?.trim())return;
  const hist=getSearchHist();
  const trending=await getTrendingSearches();
  if(inp?.value?.trim())return; // input changed while trending was loading
  if(!hist.length&&!trending.length){grid.innerHTML='';if(cnt)cnt.textContent='';return;}
  if(cnt)cnt.textContent='';
  grid.innerHTML=`
    ${hist.length?`
    <div class="search-hist-header">
      <span class="search-hist-label">Recent searches</span>
      <button class="search-hist-clear" id="search-hist-clear-btn">Clear all</button>
    </div>
    <div class="search-hist-pills">${
      hist.map(h=>`<button class="search-hist-pill" data-q="${h.replace(/"/g,'&quot;')}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        ${h}</button>`).join('')
    }</div>`:''}
    ${trending.length?`
    <div class="search-hist-header" style="margin-top:${hist.length?'18px':'0'}">
      <span class="search-hist-label">Trending now</span>
    </div>
    <div class="search-hist-pills">${
      trending.map(h=>`<button class="search-hist-pill search-trend-pill" data-q="${h.replace(/"/g,'&quot;')}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
        ${h}</button>`).join('')
    }</div>`:''}`;
  document.getElementById('search-hist-clear-btn')?.addEventListener('click',e=>{e.stopPropagation();clearSearchHist();});
  grid.querySelectorAll('.search-hist-pill').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.getElementById('search-overlay-input').value=btn.dataset.q;
      handleSearchInput(btn.dataset.q);
    });
  });
}
let _sd;
function handleSearchInput(q){
  clearTimeout(_sd);
  const grid=document.getElementById('search-overlay-results');
  const countEl=document.getElementById('search-result-count');
  if(!q.trim()){if(grid)grid.innerHTML='';if(countEl)countEl.textContent='';return;}
  _sd=setTimeout(async()=>{
    if(grid){grid.innerHTML='';skels(6).forEach(s=>grid.appendChild(s));}
    if(countEl)countEl.textContent='';
    const results=await A.search(q);
    if(!grid)return;grid.innerHTML='';
    let filtered=results;
    if(S.searchFilter==='movie')filtered=results.filter(r=>mtyp(r)==='movie');
    if(S.searchFilter==='tv')filtered=results.filter(r=>mtyp(r)==='tv');
    if(!filtered.length){
      const safeQ=q.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      grid.innerHTML=emptyHTML('No matches.',`We couldn't find anything for "${safeQ}". Try a different title or spelling.`,EMPTY_ICON_SEARCH);return;
    }
    if(countEl)countEl.textContent=`${filtered.length} result${filtered.length!==1?'s':''}`;
    addSearchHist(q);
    filtered.slice(0,20).forEach(item=>grid.appendChild(makeCard(item)));
  },380);
}
function setSearchFilter(f){
  S.searchFilter=f;
  document.querySelectorAll('.search-filter-btn').forEach(b=>b.classList.toggle('active',b.dataset.f===f));
  document.getElementById('search-result-count').textContent='';
  const q=document.getElementById('search-overlay-input')?.value;
  if(q?.trim())handleSearchInput(q);
}

/* ══════════════════════════════════════════
   CARDS — modern design with micro-interactions
   ══════════════════════════════════════════ */
function makeCard(item,opts={}){
  const type=mtyp(item),t=ttl(item),y=yr(item);
  const src=imgP(item.poster_path),fav=isFav(item.id);
  const pct=opts.showProgress?itemProgress(item.id,type):0;
  const score=item.vote_average?Math.round(item.vote_average*10):0;
  const releaseDate=item.release_date||item.first_air_date;
  const isNew=releaseDate&&!opts.hideNewBadge&&(Date.now()-new Date(releaseDate).getTime())<1000*60*60*24*21&&new Date(releaseDate).getTime()<=Date.now();

  const wrap=document.createElement('div');
  wrap.className='card';wrap.dataset.id=item.id;
  wrap.tabIndex=0;wrap.setAttribute('role','button');wrap.setAttribute('aria-label',`${t}${y?`, ${y}`:''}`);

  const imgW=document.createElement('div');imgW.className='card-img-w';
  if(src){
    const img=document.createElement('img');
    img.className='card-img';img.src=src;img.alt=t;img.loading='lazy';img.decoding='async';
    img.onload=()=>imgW.classList.add('loaded');
    imgW.appendChild(img);
  }else{
    const ph=document.createElement('div');ph.className='card-ph';
    ph.innerHTML=`<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><rect x="2" y="2" width="20" height="20" rx="3"/><path d="m7 8 4 3-4 3V8z"/></svg>`;
    imgW.appendChild(ph);
  }

  // Score badge
  if(score>0&&!opts.hideScore){
    const sb=document.createElement('div');
    sb.className=`card-score ${score>=70?'fresh':score>=50?'mixed':'rotten'}`;
    sb.textContent=`${score}%`;
    imgW.appendChild(sb);
  }

  // Rank badge
  if(opts.rank){
    const rb=document.createElement('div');
    rb.className=`rank-badge${opts.rank<=3?' rank-top':''}`;
    rb.textContent=`#${opts.rank}`;
    imgW.appendChild(rb);
  }

  // New badge — recently released, bottom-right corner (only free spot)
  if(isNew){
    const nb=document.createElement('div');nb.className='card-new-badge';nb.textContent='NEW';
    imgW.appendChild(nb);
  }

  // Progress bar at bottom of image
  if(opts.showProgress&&pct>0){
    const scrim=document.createElement('div');scrim.className='card-prog-scrim';
    imgW.appendChild(scrim);
    const pb=document.createElement('div');pb.className='card-prog-bar';
    pb.innerHTML=`<div class="card-prog-fill" style="width:${pct}%"></div>`;
    imgW.appendChild(pb);
  }

  // Hover overlay — dark scrim always; centered play button only where a
  // one-click "jump straight to playing" shortcut actually makes sense
  // (Continue Watching). Everywhere else, hovering just previews the card —
  // clicking takes you to the title page to see what it actually is first.
  const ov=document.createElement('div');ov.className='card-ov';
  if(opts.showPlayIcon){
    ov.innerHTML=`
      <button class="card-play-icon" aria-label="Watch ${t}">
        <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M8 5v14l11-7z"/></svg>
      </button>`;
    imgW.appendChild(ov);
    ov.querySelector('.card-play-icon').addEventListener('click',e=>{
      e.stopPropagation();
      if(type==='tv'){const last=getLastEp(item.id);openPlayer(item,'tv',last?.season||1,last?.episode||1);}
      else openPlayer(item,'movie');
    });
  }else{
    imgW.appendChild(ov);
  }

  // Persistent type pill (independent of hover so it stays visible on touch)
  if(type==='tv'){
    const pill=document.createElement('span');pill.className='card-type-pill';pill.textContent='Series';
    imgW.appendChild(pill);
  }

  // Fav button
  const favBtn=document.createElement('button');
  favBtn.className=`card-fav${fav?' active':''}`;
  favBtn.setAttribute('aria-label',fav?'Remove from My List':'Add to My List');
  favBtn.innerHTML=`<svg width="13" height="13" viewBox="0 0 24 24" fill="${fav?'currentColor':'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l8.84 8.84 8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
  imgW.appendChild(favBtn);

  wrap.appendChild(imgW);

  const info=document.createElement('div');info.className='card-info';
  info.innerHTML=`
    <div class="card-title">${t}</div>
    <div class="card-meta">${y}</div>`;
  wrap.appendChild(info);

  wrap.addEventListener('click',e=>{if(e.target.closest('.card-fav'))return;openTitleFromSearch(item);});
  wrap.addEventListener('keydown',e=>{
    if(e.target.closest('.card-fav')||e.target.closest('.card-play-icon'))return;
    if(e.key==='Enter'||e.key===' '){e.preventDefault();openTitleFromSearch(item);}
  });
  favBtn.addEventListener('click',e=>{
    e.stopPropagation();
    const now=toggleFav(item);
    favBtn.classList.toggle('active',now);
    favBtn.setAttribute('aria-label',now?'Remove from My List':'Add to My List');
    favBtn.querySelector('svg').setAttribute('fill',now?'currentColor':'none');
    // Micro-interaction: flip
    favBtn.animate?.(
      [{transform:'rotateY(0)'},{transform:'rotateY(180deg)'},{transform:'rotateY(360deg)'}],
      {duration:420,easing:'cubic-bezier(.34,1.56,.64,1)'}
    );
  });
  return wrap;
}
const skels=(n=8)=>Array.from({length:n},(_,i)=>{
  const d=document.createElement('div');d.className='card-sk-wrap';
  d.style.animationDelay=`${i*70}ms`;
  d.innerHTML=`<div class="card-sk"></div><div class="card-sk-line card-sk-line-a"></div><div class="card-sk-line card-sk-line-b"></div>`;
  return d;
});
async function fillRail(el,fn,opts={}){
  el.innerHTML='';skels(8).forEach(s=>el.appendChild(s));
  let items=[];
  try{items=await fn()||[];}catch(_){items=[];}
  el.innerHTML='';
  if(!items.length){
    el.innerHTML=`<div class="rail-error">
      <span>Couldn't load this row.</span>
      <button class="rail-retry-btn">Retry</button>
    </div>`;
    el.querySelector('.rail-retry-btn')?.addEventListener('click',()=>fillRail(el,fn,opts));
    return;
  }
  let list=items;
  // Quality floor: keep only titles with enough votes to be "known", unless that would gut the row
  if(opts.minVotes){
    const q=list.filter(i=>(i.vote_count||0)>=opts.minVotes);
    if(q.length>=6)list=q;
  }
  // Cross-rail de-duplication so the same title doesn't repeat across every genre row on the page
  if(opts.dedupe){
    const fresh=list.filter(i=>!opts.dedupe.has(i.id));
    if(fresh.length>=6)list=fresh;
    list.forEach(i=>opts.dedupe.add(i.id));
  }
  list.forEach((item,i)=>{
    const card=makeCard(item,{...opts,rank:opts.ranked?i+1:undefined});
    card.style.animationDelay=`${Math.min(i,8)*28}ms`;
    card.classList.add('card-enter');
    card.addEventListener('animationend',()=>card.classList.remove('card-enter'),{once:true});
    el.appendChild(card);
  });
}
const emptyHTML=(h,p,icon)=>`<div class="empty"><div class="empty-icon">${icon||'<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 8 8 5 8-5"/></svg>'}</div><div class="empty-h">${h}</div><div class="empty-p">${p}</div></div>`;
const EMPTY_ICON_SEARCH='<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/></svg>';
const EMPTY_ICON_LIST='<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M19 21 12 16l-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';

function preloadImage(url){
  return new Promise(resolve=>{
    if(!url)return resolve(false);
    const img=new Image();
    img.onload=()=>resolve(true);
    img.onerror=()=>resolve(false);
    img.src=url;
  });
}

/* ══════════════════════════════════════════
   PALETTE — the picture's own colours
   Used by every framed stage (Home hero, catalog spotlights, title page).
   paletteFromPixels is plain maths on pixel data, so it can be tested without
   a browser; extractPalette is the small part that touches a canvas.
   ══════════════════════════════════════════ */
const PALETTE_DEFAULT={tint:[16,13,11],accent:[201,169,110]}; // Watchy's own dark and gold
function rgbToHsl(r,g,b){
  r/=255;g/=255;b/=255;
  const mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,d=mx-mn;
  let h=0,s=0;
  if(d){
    s=l>.5?d/(2-mx-mn):d/(mx+mn);
    h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;
    h/=6;
  }
  return[h,s,l];
}
function hslToRgb(h,s,l){
  if(!s){const v=Math.round(l*255);return[v,v,v];}
  const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;
  const f=t=>{t=(t+1)%1;return t<1/6?p+(q-p)*6*t:t<1/2?q:t<2/3?p+(q-p)*(2/3-t)*6:p;};
  return[f(h+1/3),f(h),f(h-1/3)].map(v=>Math.round(v*255));
}
function paletteFromPixels(d){ // d: RGBA bytes
  let r=0,g=0,b=0,n=0,best=null,bestScore=0;
  for(let i=0;i<d.length;i+=4){
    if(d[i+3]<200)continue;
    const R=d[i],G=d[i+1],B=d[i+2];
    r+=R;g+=G;b+=B;n++;
    const[,s,l]=rgbToHsl(R,G,B);
    const score=s*(1-Math.min(1,Math.abs(l-.52)*1.8)); // vivid, and neither near-black nor near-white
    if(score>bestScore){bestScore=score;best=[R,G,B];}
  }
  if(!n)return PALETTE_DEFAULT;
  const[h,s]=rgbToHsl(r/n,g/n,b/n);
  // Hardly any colour in the picture (greyscale, almost black): keep Watchy's own palette.
  if(s<.07&&bestScore<.12)return PALETTE_DEFAULT;
  // The dark tone keeps the picture's hue but its lightness is fixed low, so
  // white text on it always has strong contrast whatever the picture is.
  const tint=hslToRgb(h,Math.min(.55,Math.max(.14,s*.9)),.085);
  let accent=PALETTE_DEFAULT.accent;
  if(best){const[ah,as]=rgbToHsl(...best);accent=hslToRgb(ah,Math.min(.85,Math.max(.45,as)),.56);}
  return{tint,accent};
}
const _palCache=new Map();
function extractPalette(url){
  if(!url)return Promise.resolve(PALETTE_DEFAULT);
  if(_palCache.has(url))return _palCache.get(url);
  const p=new Promise(resolve=>{
    const img=new Image();img.crossOrigin='anonymous';
    img.onload=()=>{
      try{
        const W=24,H=14,cv=document.createElement('canvas');cv.width=W;cv.height=H;
        const cx=cv.getContext('2d',{willReadFrequently:true});
        cx.drawImage(img,0,0,W,H);
        resolve(paletteFromPixels(cx.getImageData(0,0,W,H).data));
      }catch(_){resolve(PALETTE_DEFAULT);} // e.g. the canvas was tainted: no harm, default look
    };
    img.onerror=()=>resolve(PALETTE_DEFAULT);
    img.src=url;
  });
  _palCache.set(url,p);
  return p;
}
function applyPalette(el,p=PALETTE_DEFAULT){
  if(!el)return;
  const[tr,tg,tb]=p.tint,[ar,ag,ab]=p.accent;
  el.style.setProperty('--tr',tr);el.style.setProperty('--tg',tg);el.style.setProperty('--tb',tb);
  el.style.setProperty('--ar',ar);el.style.setProperty('--ag',ag);el.style.setProperty('--ab',ab);
}

let _heroBgToggle=false;
function renderHeroMeta(item){
  const row=document.getElementById('hero-meta');if(!row)return;
  row.innerHTML=fmtScore(item.vote_average)||'';
  const genres=(item.genre_ids||[]).map(id=>GENRE_NAME.get(id))
    .filter(n=>n&&(n!=='Animation'||item.original_language!=='ja')).slice(0,3).join(', ');
  [yr(item),genres].filter(Boolean).forEach(t=>{
    if(row.childNodes.length){const sep=document.createElement('span');sep.className='hero-sep';row.appendChild(sep);}
    const sp=document.createElement('span');sp.textContent=t;row.appendChild(sp);
  });
}
async function renderHero(item){
  const{lo:bg,hi:bgHi}=backdropSizes(item.backdrop_path);
  // Preload before swapping so the crossfade never reveals a blank/partial frame
  if(bg)await preloadImage(bg);
  if(S.heroItems[S.heroIdx]?.id!==item.id)return; // stale response, hero moved on
  const layerA=document.getElementById('hero-bg');
  const layerB=document.getElementById('hero-bg-2');
  const showing=_heroBgToggle?layerB:layerA;
  const hiding=_heroBgToggle?layerA:layerB;
  showing.style.backgroundImage=bg?`url(${bg})`:'linear-gradient(135deg,#141416,#09090b)';
  showing.classList.add('visible');
  hiding.classList.remove('visible');
  _heroBgToggle=!_heroBgToggle;
  // Sharper copy for big screens: swapped in only if it loads, and only while this slide is still on show.
  if(bgHi)preloadImage(bgHi).then(ok=>{
    if(ok&&S.heroItems[S.heroIdx]?.id===item.id&&showing.classList.contains('visible'))showing.style.backgroundImage=`url(${bgHi})`;
  });
  document.getElementById('hero-greeting').textContent=greeting();
  renderTitle(document.getElementById('hero-title'),item);
  document.getElementById('hero-type').textContent=mtyp(item)==='tv'?'Series':'Film';
  renderHeroMeta(item);
  document.getElementById('hero-overview').textContent=item.overview||''; // the stylesheet clamps it at a line end, never mid-word
  document.querySelectorAll('.hero-dot').forEach((d,i)=>d.classList.toggle('active',i===S.heroIdx));
  // The card takes on the picture's colours (a small copy is read, not the full-size one).
  const heroEl=document.getElementById('hero');
  if(bg)extractPalette(imgBLq(item.backdrop_path)).then(p=>{if(S.heroItems[S.heroIdx]?.id===item.id)applyPalette(heroEl,p);});
  else applyPalette(heroEl);

  // Watch Now → Resume, mirroring the title page's logic
  const type=mtyp(item);
  const prog=itemProgress(item.id,type);
  const playBtn=document.getElementById('hero-play-btn');
  if(playBtn){
    playBtn.innerHTML=prog>5
      ?`<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>Resume (${prog}%)`
      :`<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>Watch Now`;
  }
}
function setupHero(items){
  S.heroItems=items.slice(0,7);S.heroIdx=0;renderHero(S.heroItems[0]);
  const dw=document.getElementById('hero-dots');dw.innerHTML='';
  S.heroItems.forEach((_,i)=>{
    const d=document.createElement('button');d.className=`hero-dot${i===0?' active':''}`;
    d.innerHTML='<span class="hero-dot-fill"></span>';
    d.addEventListener('click',()=>{S.heroIdx=i;renderHero(S.heroItems[i]);startHeroTimer();});
    dw.appendChild(d);
  });
  startHeroTimer();
}
function startHeroTimer(){
  clearInterval(S.heroTimer);
  S.heroTimer=setInterval(()=>{
    S.heroIdx=(S.heroIdx+1)%S.heroItems.length;
    renderHero(S.heroItems[S.heroIdx]);
  },12000);
}
function setupGenres(){
  const bar=document.getElementById('mood-bar');if(!bar)return;
  bar.innerHTML='<span class="mood-label">Genre</span>';
  HOME_GENRE_NAV.forEach(g=>{
    const btn=document.createElement('button');
    btn.className='mood-chip';btn.textContent=g.label;
    btn.addEventListener('click',()=>{
      if(g.target)document.getElementById(g.target)?.scrollIntoView({behavior:'smooth',block:'start'});
      else window.scrollTo({top:0,behavior:'smooth'});
    });
    bar.appendChild(btn);
  });
}
async function loadBecauseYouWatched(seen){
  const sec=document.getElementById('because-sec');
  const candidate=S.hist[0]||S.favs[0];
  if(!candidate){sec.style.display='none';return;}
  const type=mtyp(candidate);
  let items=await A.recommended(candidate.id,type);
  if(!items.length)items=await A.similar(candidate.id,type);
  items=items.filter(i=>!seen.has(i.id));
  if(!items.length){sec.style.display='none';return;}
  sec.style.display='';
  document.getElementById('because-title').textContent=ttl(candidate);
  await fillRail(document.getElementById('rail-because'),()=>Promise.resolve(items),{dedupe:seen});
}

/* ── Hero mix: changes every 2 hours ── */
const heroSlot=()=>Math.floor(Date.now()/(2*3600*1000));
function seededShuffle(arr,seed){
  const a=[...arr];let x=(seed*9301+49297)%233280||1;
  const rnd=()=>{x=(x*9301+49297)%233280;return x/233280;};
  for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
async function heroMix(){
  const slot=heroSlot();
  try{
    const lists=await Promise.all([A.trending(),A.movies(),A.tv(),A.topRated(),A.topTV(),A.animeTV(),A.nowPlaying()].map(p=>p.catch(()=>[])));
    const seen=new Set(),out=[];
    const pools=lists.map((l,i)=>seededShuffle(l.filter(x=>x.backdrop_path),slot+i*7));
    for(const it of pools[0].slice(0,3)){seen.add(it.id);out.push(it);}
    for(let r=0;out.length<7&&r<5;r++){
      const order=seededShuffle(pools.map((_,i)=>i).slice(1),slot+r);
      for(const i of order){
        const it=pools[i][r];if(!it||seen.has(it.id))continue;
        seen.add(it.id);out.push(it);if(out.length>=7)break;
      }
    }
    S._heroSlot=slot;
    return seededShuffle(out,slot);
  }catch(_){return [];}
}

async function loadHome(){
  loadBar.start();
  const trending=await A.trending();
  const hm=await heroMix();
  if(hm.length)setupHero(hm);else if(trending.length)setupHero(trending);
  refreshContRow();
  const seen=new Set();
  // Broad rails stay sequential — they draw from overlapping pools (trending,
  // popular, and top-rated all surface similar well-known titles), so claim
  // order matters here for de-duplication to behave predictably.
  await loadBecauseYouWatched(seen);
  await fillRail(document.getElementById('rail-trending'),A.trending,{ranked:true,minVotes:30,dedupe:seen});
  await fillRail(document.getElementById('rail-movies'),A.movies,{minVotes:80,dedupe:seen});
  await fillRail(document.getElementById('rail-tv'),A.tv,{minVotes:80,dedupe:seen});
  await fillRail(document.getElementById('rail-toprated'),A.topRated,{minVotes:50,dedupe:seen});
  await fillRail(document.getElementById('rail-new'),A.nowPlaying,{dedupe:seen});
  await fillRail(document.getElementById('rail-toptv'),A.topTV,{minVotes:50,dedupe:seen});
  loadBar.done(); // the rows you see first are in; the genre rows below load quietly
  // Genre-specific rails load concurrently — cross-genre overlap is naturally
  // low, so the small extra duplicate risk is worth cutting several seconds
  // of tail latency off the lower half of the page. The shared dedupe set is
  // still safe here: JS runs each fillRail's post-fetch logic to completion
  // before yielding, so there's no real race, just less strict ordering.
  await Promise.all([
    fillRail(document.getElementById('rail-action'),()=>A.byGenreType('28|12','movie'),{dedupe:seen}),
    fillRail(document.getElementById('rail-comedy'),()=>A.byGenreType('35','movie'),{dedupe:seen}),
    fillRail(document.getElementById('rail-horror'),()=>A.byGenreType('27','movie'),{dedupe:seen}),
    fillRail(document.getElementById('rail-scifi'),()=>A.byGenreType('878|14','movie'),{dedupe:seen}),
    fillRail(document.getElementById('rail-crime'),()=>A.byGenreType('80|53','movie'),{dedupe:seen}),
    fillRail(document.getElementById('rail-animation'),()=>A.byGenreType('16','movie'),{dedupe:seen}),
    fillRail(document.getElementById('rail-anime'),A.animeTV,{dedupe:seen}),
    fillRail(document.getElementById('rail-doc'),()=>A.byGenreType('99','movie'),{dedupe:seen}),
  ]);
}
function refreshContRow(){
  const sec=document.getElementById('continue-sec'),rail=document.getElementById('rail-continue');
  if(!sec||!rail)return;
  // Only items with real, unfinished progress belong here — something you
  // never actually pressed play on (0%) has nothing to "continue", and
  // something you've basically finished (92%+) doesn't either.
  const inProgress=S.hist.filter(item=>{
    const type=item.media_type||mtyp(item);
    const pct=itemProgress(item.id,type);
    return pct>=3&&pct<92;
  });
  if(!inProgress.length){sec.style.display='none';return;}
  sec.style.display='block';rail.innerHTML='';
  inProgress.slice(0,12).forEach(item=>{
    const wrap=document.createElement('div');wrap.className='cont-item';
    wrap.style.cssText='position:relative;flex:0 0 152px';
    const card=makeCard(item,{showProgress:true,hideScore:true,showPlayIcon:true});wrap.appendChild(card);
    const xBtn=document.createElement('button');xBtn.className='cont-remove-btn';
    xBtn.innerHTML='✕';
    xBtn.addEventListener('click',e=>{
      e.stopPropagation();
      wrap.classList.add('cont-item-vanish');
      showToast('Removed from Continue Watching');
      const finish=()=>{
        const idx=S.hist.findIndex(h=>h.id===item.id);if(idx>-1)S.hist.splice(idx,1);
        const type=item.media_type||(item.first_air_date?'tv':'movie');
        Object.keys(S.prog).filter(k=>k.startsWith(type==='movie'?`m_${item.id}`:`tv_${item.id}_`)).forEach(k=>delete S.prog[k]);
        save();
        wrap.remove();
        if(!rail.children.length)sec.style.display='none';
      };
      wrap.addEventListener('animationend',finish,{once:true});
      setTimeout(finish,500); // safety net in case animationend never fires
    });
    wrap.appendChild(xBtn);rail.appendChild(wrap);
  });
}
function refreshFavPage(){
  const grid=document.getElementById('fav-grid');if(!grid)return;
  if(!S.favs.length){grid.innerHTML=emptyHTML('Your list is empty.','Save something worth returning to.',EMPTY_ICON_LIST);return;}
  grid.innerHTML='';S.favs.forEach(item=>grid.appendChild(makeCard(item)));
}

/* ══════════════════════════════════════════
   TITLE PAGE
   ══════════════════════════════════════════ */
/* ── Top loading line (gold). Counts overlapping loads, so two things loading
   at once keep one line running until the last one is done. ── */
const loadBar=(()=>{
  let el=null,depth=0,timer=0;
  const bar=()=>el||(el=document.getElementById('load-bar'));
  return{
    start(){
      const b=bar();if(!b)return;
      if(++depth>1)return;
      clearTimeout(timer);
      b.style.transition='none';b.style.opacity='1';b.style.width='0%';
      void b.offsetWidth;
      b.style.transition='width 8s cubic-bezier(.1,.6,.2,1)';b.style.width='82%';
    },
    done(){
      const b=bar();if(!b||depth===0)return;
      if(--depth>0)return;
      b.style.transition='width .25s ease';b.style.width='100%';
      timer=setTimeout(()=>{b.style.transition='opacity .35s ease';b.style.opacity='0';},260);
    }
  };
})();

/* ── Title page helpers ── */
function renderTitleMeta(parts,rowId='tp-meta'){
  const row=document.getElementById(rowId);if(!row)return;
  row.innerHTML='';
  parts.filter(Boolean).forEach((p,i)=>{
    if(i){const sep=document.createElement('span');sep.className='hero-sep';row.appendChild(sep);}
    const sp=document.createElement('span');sp.textContent=p;row.appendChild(sp);
  });
}
function fmtLongDate(d){
  const t=new Date(`${d}T00:00:00`);
  return isNaN(t)?'':t.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
}
function langName(code){
  if(!code)return'';
  try{return new Intl.DisplayNames(['en'],{type:'language'}).of(code)||code;}catch(_){return code;}
}
function renderTitleFacts(details,type){
  const el=document.getElementById('tp-facts');if(!el)return;
  const items=[];
  if(type==='movie'){
    const dirs=(details.credits?.crew||[]).filter(c=>c.job==='Director').map(c=>c.name);
    if(dirs.length)items.push([dirs.length>1?'Directors':'Director',dirs.slice(0,2).join(', ')]);
  }else{
    const by=(details.created_by||[]).map(c=>c.name);
    if(by.length)items.push(['Created by',by.slice(0,2).join(', ')]);
  }
  const date=fmtLongDate(details.release_date||details.first_air_date);
  if(date)items.push([type==='movie'?'Released':'First aired',date]);
  const lang=langName(details.original_language);
  if(lang)items.push(['Language',lang]);
  if(details.status)items.push(['Status',details.status]);
  el.innerHTML='';
  items.forEach(([k,v])=>{ // textContent only: names come from an external API
    const cell=document.createElement('div');cell.className='tp-fact';
    const kk=document.createElement('span');kk.className='tp-fact-k';kk.textContent=k;
    const vv=document.createElement('span');vv.className='tp-fact-v';vv.textContent=v;
    cell.append(kk,vv);el.appendChild(cell);
  });
}
// "More" appears only when the overview is actually cut off.
function bindOverviewToggle(ovId,btnId){
  const ov=document.getElementById(ovId),btn=document.getElementById(btnId);
  if(!ov||!btn)return;
  const sync=()=>{if(!ov.classList.contains('expanded'))btn.hidden=!(ov.scrollHeight>ov.clientHeight+2);};
  btn.addEventListener('click',()=>{
    const open=ov.classList.toggle('expanded');
    btn.textContent=open?'Less':'More';btn.setAttribute('aria-expanded',String(open));
  });
  if(window.ResizeObserver)new ResizeObserver(sync).observe(ov); // also fires when the page becomes visible
}
function resetOverviewToggle(ovId='tp-overview',btnId='tp-more'){
  const ov=document.getElementById(ovId),btn=document.getElementById(btnId);
  if(ov)ov.classList.remove('expanded');
  if(btn){btn.textContent='More';btn.setAttribute('aria-expanded','false');btn.hidden=true;}
}

async function openTitlePage(item){
  if(S.page!=='title')S.searchReturn=null;
  S.titleItem=item;
  S.titlePrevPage=S.lastPage||'home';
  const type=mtyp(item);
  setHash(`/title/${type}/${item.id}`);
  goTo('title');
  { // replay the calm entrance, even when jumping title → title (same page)
    const body=document.querySelector('.tp-body');
    if(body){body.classList.remove('tp-in');void body.offsetWidth;body.classList.add('tp-in');}
  }

  // Stage colours: start from Watchy's own, then take on the backdrop's.
  const stageEl=document.querySelector('.tp-stage');
  applyPalette(stageEl);
  if(item.backdrop_path)extractPalette(imgBLq(item.backdrop_path)).then(p=>{if(S.titleItem===item)applyPalette(stageEl,p);});

  // Backdrop — blurred low-res placeholder appears instantly, full-res crossfades in on top
  const tp=document.getElementById('tp-backdrop');
  const tpLq=document.getElementById('tp-backdrop-lq');
  tp.classList.remove('loaded');tp.style.backgroundImage='';tp.style.animation='none';
  if(tpLq){tpLq.classList.remove('loaded');tpLq.style.backgroundImage='';}
  const lqUrl=imgBLq(item.backdrop_path);
  const bgUrl=imgBHi(item.backdrop_path)||imgB(item.backdrop_path);
  if(lqUrl&&tpLq){
    tpLq.style.backgroundImage=`url(${lqUrl})`;
    requestAnimationFrame(()=>tpLq.classList.add('loaded'));
  }
  if(bgUrl){
    const img=new Image();
    img.onload=()=>{
      tp.style.backgroundImage=`url(${bgUrl})`;
      requestAnimationFrame(()=>{tp.style.animation='';tp.classList.add('loaded');});
    };
    img.src=bgUrl;
  }

  // Poster
  const posterImg=document.getElementById('tp-poster-img');
  const posterPh=document.getElementById('tp-poster-ph');
  if(posterImg&&item.poster_path){
    posterImg.style.display='block';posterImg.classList.remove('loaded');
    if(posterPh)posterPh.style.display='flex';
    posterImg.onload=()=>{posterImg.classList.add('loaded');if(posterPh)posterPh.style.display='none';};
    posterImg.src=`${TMDB_IMG}/w342${item.poster_path}`;
  }

  // Immediate text
  renderTitle(document.getElementById('tp-title'),item);
  renderTitleMeta([yr(item)]);
  document.getElementById('tp-overview').textContent=item.overview||'';
  resetOverviewToggle();
  document.getElementById('tp-score').innerHTML=fmtScore(item.vote_average);
  document.getElementById('tp-type-badge').textContent=type==='tv'?'Series':'Movie';

  // Reset
  ['tp-genres','tp-cast-rail','tp-ep-list','tp-collection-rail','tp-similar-rail'].forEach(id=>{const el=document.getElementById(id);if(el)el.innerHTML='';});
  ['tp-eps-section','tp-collection-sec','tp-similar-sec'].forEach(id=>document.getElementById(id).style.display='none');
  {
    const tag=document.getElementById('tp-tagline');
    if(tag){tag.classList.remove('has');tag.textContent='';}
    // Shimmer placeholders where the details will land, so nothing pops in.
    document.getElementById('tp-genres').innerHTML=Array.from({length:3},()=>'<span class="tp-genre-pill tp-sk-pill"></span>').join('');
    document.getElementById('tp-facts').innerHTML=Array.from({length:4},()=>'<div class="tp-fact-sk"></div>').join('');
  }

  // Skeleton cast
  document.getElementById('tp-cast-rail').innerHTML=Array.from({length:6},()=>`<div class="cast-skel"><div class="cast-skel-face"></div><div class="cast-skel-line"></div></div>`).join('');

  // Watch/fav
  const watchBtn=document.getElementById('tp-watch-btn');
  const prog=itemProgress(item.id,type);
  watchBtn.innerHTML=prog>5
    ?`<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Resume (${prog}%)`
    :`<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Watch Now`;
  watchBtn.onclick=()=>{
    if(type==='tv'){const last=getLastEp(item.id);openPlayer(item,'tv',last?.season||1,last?.episode||1);}
    else openPlayer(item,'movie');
  };
  const favBtn=document.getElementById('tp-fav-btn');
  const upFav=a=>{
    favBtn.classList.toggle('active',a);
    favBtn.querySelector('span').textContent=a?'In My List':'My List';
    favBtn.querySelector('svg').setAttribute('fill',a?'currentColor':'none');
    favBtn.title=a?'Remove from My List':'Add to My List';
  };
  upFav(isFav(item.id));
  favBtn.onclick=()=>{
    const now=toggleFav(item);upFav(now);
    favBtn.animate?.([{transform:'scale(1)'},{transform:'scale(.94)'},{transform:'scale(1)'}],{duration:280,easing:'cubic-bezier(.34,1.56,.64,1)'});
  };

  // Fetch details
  loadBar.start();
  let details=null;
  try{details=await A.details(item.id,type);}finally{loadBar.done();}
  if(!details){
    document.getElementById('tp-genres').innerHTML='';
    document.getElementById('tp-facts').innerHTML='';
    document.getElementById('tp-cast-rail').innerHTML='<p style="color:var(--text3);font-size:13px">Could not load details.</p>';
    return;
  }
  if(S.titleItem!==item)return; // the user already moved on to another title

  const rt=details.runtime||details.episode_run_time?.[0];
  renderTitleMeta([
    yr(item),
    rt?fmtRuntime(rt):'',
    details.number_of_seasons?`${details.number_of_seasons} Season${details.number_of_seasons!==1?'s':''}`:'',
  ]);
  const tagEl=document.getElementById('tp-tagline');
  if(tagEl&&details.tagline){tagEl.textContent=details.tagline;requestAnimationFrame(()=>tagEl.classList.add('has'));}
  renderTitleFacts(details,type);

  // Genres — plain labels
  const gEl=document.getElementById('tp-genres');gEl.innerHTML='';
  (details.genres||[]).forEach(g=>{
    const pill=document.createElement('span');
    pill.className='tp-genre-pill';pill.textContent=g.name;
    gEl.appendChild(pill);
  });

  // Cast
  const cast=(details.credits?.cast||[]).slice(0,14);
  const castRail=document.getElementById('tp-cast-rail');castRail.innerHTML='';
  cast.forEach(person=>{
    const card=document.createElement('div');card.className='cast-card';
    card.tabIndex=0;card.setAttribute('role','button');card.setAttribute('aria-label',`${person.name}${person.character?`, as ${person.character}`:''}`);
    const imgW=document.createElement('div');imgW.className='cast-img-w';
    if(person.profile_path){
      const img=document.createElement('img');
      img.alt=person.name;img.loading='lazy';img.decoding='async';
      img.onerror=()=>{imgW.innerHTML=castPH();};
      img.src=`${TMDB_IMG}/w185${person.profile_path}`;
      imgW.appendChild(img);
    }else imgW.innerHTML=castPH();
    const name=document.createElement('div');name.className='cast-name';name.textContent=person.name;
    const role=document.createElement('div');role.className='cast-role';role.textContent=person.character||'';
    card.appendChild(imgW);card.appendChild(name);card.appendChild(role);
    card.addEventListener('click',()=>openPersonPage(person.id));
    card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openPersonPage(person.id);}});
    castRail.appendChild(card);
  });

  // TV: season/episode dropdowns + tabs
  if(type==='tv'&&details.number_of_seasons){
    S.playerSeasons=details.number_of_seasons;
    document.getElementById('tp-eps-section').style.display='block';
    buildTitlePageSeasons(item,details);
  }

  // Collection
  if(type==='movie'&&details.belongs_to_collection?.id){
    const parts=await A.collection(details.belongs_to_collection.id);
    const others=parts.filter(p=>p.id!==item.id).sort((a,b)=>(a.release_date||'').localeCompare(b.release_date||''));
    if(others.length){
      document.getElementById('tp-collection-title').textContent=details.belongs_to_collection.name||'Other Parts';
      const rail=document.getElementById('tp-collection-rail');
      rail.innerHTML='';others.forEach(p=>{p.media_type='movie';rail.appendChild(makeCard(p));});
      document.getElementById('tp-collection-sec').style.display='block';
    }
  }

  // Similar
  const [sim,rec]=await Promise.all([A.similar(item.id,type),A.recommended(item.id,type)]);
  const combined=[...rec,...sim].filter((v,i,a)=>a.findIndex(x=>x.id===v.id)===i&&v.id!==item.id).slice(0,16);
  const simRail=document.getElementById('tp-similar-rail');
  if(simRail&&combined.length){combined.forEach(p=>{p.media_type=type;simRail.appendChild(makeCard(p));});}
  document.getElementById('tp-similar-sec').style.display=combined.length?'block':'none';
}

const castPH=()=>`<div class="cast-ph"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" width="24" height="24"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg></div>`;

/* ══════════════════════════════════════════
   SEASON / EPISODE DROPDOWNS
   ══════════════════════════════════════════ */
/* One episode row, shared by the title page and the watch page. Built with
   textContent: names and summaries come from an external API. */
function makeEpisodeRow(item,sNum,ep,{current=false,tag='Continue'}={}){
  const name=ep.name||`Episode ${ep.episode_number}`;
  const pct=getProg(item.id,'tv',sNum,ep.episode_number);
  const row=document.createElement('div');
  row.className=`ep-item${current?' ep-item-current':''}`;
  row.tabIndex=0;row.setAttribute('role','button');
  row.setAttribute('aria-label',`Episode ${ep.episode_number}, ${name}${current?', playing now':''}`);
  const still=document.createElement('div');still.className='ep-still-wrap';
  if(ep.still_path){
    const img=document.createElement('img');img.className='ep-still';
    img.src=`${TMDB_IMG}/w300${ep.still_path}`;img.alt='';img.loading='lazy';img.decoding='async';
    still.appendChild(img);
  }else{
    const ph=document.createElement('div');ph.className='ep-still ep-still-ph';
    ph.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1"><path d="m7 8 4 3-4 3V8z"/></svg>';
    still.appendChild(ph);
  }
  const play=document.createElement('div');play.className='ep-still-play';
  play.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M8 5v14l11-7z"/></svg>';
  still.appendChild(play);
  if(pct>0){
    const bar=document.createElement('div');bar.className='ep-prog-bar';
    const fill=document.createElement('div');fill.className='ep-prog-fill';fill.style.width=`${pct}%`;
    bar.appendChild(fill);still.appendChild(bar);
  }
  const info=document.createElement('div');info.className='ep-info';
  const top=document.createElement('div');top.className='ep-info-top';
  const add=(cls,text)=>{const sp=document.createElement('span');sp.className=cls;sp.textContent=text;top.appendChild(sp);};
  add('ep-num',`E${ep.episode_number}`);
  add('ep-name',name);
  if(ep.runtime)add('ep-dur',`${ep.runtime}m`);
  if(current)add('ep-current-tag',tag);
  info.appendChild(top);
  if(ep.overview){
    const ov=document.createElement('div');ov.className='ep-overview';
    ov.textContent=ep.overview.length>120?ep.overview.slice(0,120)+'…':ep.overview;
    info.appendChild(ov);
  }
  row.append(still,info);
  const go=()=>openPlayer(item,'tv',sNum,ep.episode_number,ep.name);
  row.addEventListener('click',go);
  row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}});
  return row;
}

function buildTitlePageSeasons(item,details){
  const seasons=(details.seasons||[]).filter(s=>s.season_number>0);
  const pillsWrap=document.getElementById('tp-season-tabs');
  const list=document.getElementById('tp-ep-list');
  pillsWrap.innerHTML='';

  const lastEp=getLastEp(item.id);
  let activeSeason=lastEp?.season&&seasons.some(s=>s.season_number===lastEp.season)?lastEp.season:seasons[0]?.season_number||1;

  const pills=seasons.map(s=>{
    const pill=document.createElement('button');
    pill.className=`tp-season-pill${s.season_number===activeSeason?' active':''}`;
    pill.textContent=`Season ${s.season_number}`;
    pill.addEventListener('click',()=>{
      if(pill.classList.contains('active'))return;
      pills.forEach(p=>p.classList.remove('active'));
      pill.classList.add('active');
      loadSeasonEps(s.season_number);
    });
    pillsWrap.appendChild(pill);
    return pill;
  });

  async function loadSeasonEps(sNum){
    list.innerHTML=`<div class="ep-loading">Loading episodes…</div>`;
    if(!S.playerSeasonData[item.id])S.playerSeasonData[item.id]={};
    if(!S.playerSeasonData[item.id][sNum]){
      S.playerSeasonData[item.id][sNum]=await A.season(item.id,sNum);
    }
    const eps=S.playerSeasonData[item.id][sNum]?.episodes||[];
    list.innerHTML='';
    eps.forEach(ep=>{
      const isLast=lastEp&&lastEp.season===sNum&&lastEp.episode===ep.episode_number;
      list.appendChild(makeEpisodeRow(item,sNum,ep,{current:!!isLast,tag:'Continue'}));
    });
  }

  loadSeasonEps(activeSeason);
}

/* ── Person page ── */
async function openPersonPage(id){
  goTo('person');
  document.getElementById('person-name').textContent='Loading…';
  document.getElementById('person-bio').textContent='';
  document.getElementById('person-credits-rail').innerHTML='';
  const data=await A.person(id);if(!data)return;
  const face=imgFace(data.profile_path);
  const img=document.getElementById('person-img');
  if(face&&img){img.src=face;img.style.display='block';}
  document.getElementById('person-name').textContent=data.name||'';
  document.getElementById('person-known').textContent=data.known_for_department||'';
  document.getElementById('person-bio').textContent=(data.biography||'').slice(0,400)+((data.biography?.length||0)>400?'…':'');
  const credits=[...(data.combined_credits?.cast||[]),...(data.combined_credits?.crew||[])]
    .filter((v,i,a)=>a.findIndex(x=>x.id===v.id)===i&&v.poster_path)
    .sort((a,b)=>(b.vote_count||0)-(a.vote_count||0)).slice(0,20);
  const rail=document.getElementById('person-credits-rail');
  credits.forEach(item=>{item.media_type=item.media_type||'movie';rail.appendChild(makeCard(item));});
}

/* ══════════════════════════════════════════
   PLAYER
   ══════════════════════════════════════════ */
/* ── Watch page: header, info block, episodes, cinematic mode ── */
function setWatchHeader(item,type,season,ep,epName){
  const t=document.getElementById('pt-now-title'),sub=document.getElementById('pt-now-sub');
  if(t)t.textContent=ttl(item);
  if(sub)sub.textContent=type==='tv'?`S${season} · E${ep}${epName?' — '+epName:''}`:yr(item);
  // The title's own artwork: the glow behind the player and the loading screen.
  const pg=document.getElementById('page-player');
  const art=imgBLq(item.backdrop_path)||imgBLq(item.poster_path);
  if(pg)pg.style.setProperty('--amb',art?`url("${art}")`:'none');
}
function renderWatchInfo(item,type,details){
  document.getElementById('watch-type').textContent=type==='tv'?'Series':'Movie';
  document.getElementById('watch-score').innerHTML=fmtScore(item.vote_average);
  renderTitle(document.getElementById('below-title'),item);
  const rt=details?.runtime||details?.episode_run_time?.[0];
  renderTitleMeta([
    yr(item),
    rt?fmtRuntime(rt):'',
    details?.number_of_seasons?`${details.number_of_seasons} Season${details.number_of_seasons!==1?'s':''}`:'',
  ],'below-meta');
  const g=document.getElementById('watch-genres');g.innerHTML='';
  (details?.genres||[]).forEach(x=>{
    const pill=document.createElement('span');pill.className='tp-genre-pill';pill.textContent=x.name;g.appendChild(pill);
  });
  document.getElementById('watch-overview').textContent=details?.overview||item.overview||'';
  resetOverviewToggle('watch-overview','watch-more');
}
async function showBrowseSeason(sNum){
  const item=S.playerItem;if(!item)return;
  S.browseSeason=sNum;
  document.querySelectorAll('#watch-season-tabs .tp-season-pill').forEach(b=>b.classList.toggle('active',Number(b.dataset.season)===sNum));
  const list=document.getElementById('watch-ep-list');
  if(!S.playerSeasonData[item.id])S.playerSeasonData[item.id]={};
  if(!S.playerSeasonData[item.id][sNum]){
    list.innerHTML='<div class="ep-loading">Loading episodes…</div>';
    const data=await A.season(item.id,sNum);
    S.playerSeasonData[item.id][sNum]=data||{episodes:[]};
  }
  if(S.browseSeason!==sNum||S.playerItem?.id!==item.id)return; // the viewer moved on while it loaded
  renderWatchEpisodes();
}
// Browsing another season never changes what is playing: "playing now" is
// only ever the season and episode that are actually loaded in the player.
function renderWatchEpisodes(){
  const item=S.playerItem,list=document.getElementById('watch-ep-list');if(!item||!list)return;
  const eps=S.playerSeasonData[item.id]?.[S.browseSeason]?.episodes||[];
  list.innerHTML='';
  eps.forEach(ep=>list.appendChild(makeEpisodeRow(item,S.browseSeason,ep,{
    current:S.browseSeason===S.playerSeason&&ep.episode_number===S.playerEp,tag:'Playing',
  })));
}
function buildWatchEpisodes(){
  const sec=document.getElementById('watch-eps'),pills=document.getElementById('watch-season-tabs');
  if(!sec||!pills)return;
  sec.style.display='block';
  pills.innerHTML='';
  if(S.playerSeasons>1){
    for(let n=1;n<=S.playerSeasons;n++){
      const b=document.createElement('button');
      b.className=`tp-season-pill${n===S.browseSeason?' active':''}`;
      b.dataset.season=String(n);b.textContent=`Season ${n}`;
      b.addEventListener('click',()=>{if(n!==S.browseSeason)showBrowseSeason(n);});
      pills.appendChild(b);
    }
  }
  showBrowseSeason(S.browseSeason);
}

let _cinema=lsGetRaw('wt_cinema')==='1',_cinemaBarTimer=0;
function showCinemaBar(ms=3000){
  const pg=document.getElementById('page-player');if(!pg||!_cinema)return;
  pg.classList.add('show-bar');clearTimeout(_cinemaBarTimer);
  if(ms)_cinemaBarTimer=setTimeout(()=>pg.classList.remove('show-bar'),ms);
}
function applyCinema(){
  const pg=document.getElementById('page-player');if(!pg)return;
  pg.classList.toggle('cinema',_cinema);
  const b=document.getElementById('player-cine-btn');
  if(b){b.setAttribute('aria-pressed',String(_cinema));b.title=_cinema?'Exit cinematic mode (T)':'Cinematic mode (T)';}
  if(_cinema)showCinemaBar(3000);
  else{clearTimeout(_cinemaBarTimer);pg.classList.remove('show-bar');}
}
function toggleCinema(){
  _cinema=!_cinema;lsSetRaw('wt_cinema',_cinema?'1':'0');
  applyCinema();
  window.scrollTo({top:0,behavior:'smooth'}); // bring the player fully into view
}
function initCinema(){
  document.getElementById('player-cine-btn')?.addEventListener('click',toggleCinema);
  // The bar is hidden in cinematic mode. It comes back when the pointer reaches
  // the top edge, when it is moved over the page around the video (a framed
  // video swallows pointer events), or when a key is pressed.
  document.querySelector('.cine-hot')?.addEventListener('pointerenter',()=>showCinemaBar(3000));
  const bar=document.getElementById('player-topbar');
  bar?.addEventListener('pointerenter',()=>showCinemaBar(0));    // stay while you are using it
  bar?.addEventListener('pointerleave',()=>showCinemaBar(1200));
  document.addEventListener('mousemove',()=>{if(_cinema&&S.page==='player')showCinemaBar(2500);},{passive:true});
  document.addEventListener('keydown',()=>{if(_cinema&&S.page==='player')showCinemaBar(2500);});
}

async function openPlayer(item,type,season=1,ep=1,epName=''){
  // Show cinematic loader with title backdrop
  showCinematicLoader();
  const bg=imgB(item.backdrop_path);
  updateCinematicLoader(20,`Loading ${ttl(item)}…`,bg);

  S.playerItem=item;S.playerType=type;S.playerSeason=season;S.playerEp=ep;
  S.browseSeason=season;
  if(_livePos.key!==livePosKey())_livePos={key:'',t:0,d:0,lastSave:0};
  addHist({...item,media_type:type});
  setHash(type==='tv'?`/watch/tv/${item.id}/${season}/${ep}`:`/watch/movie/${item.id}`);
  goTo('player');
  applyCinema();

  setWatchHeader(item,type,season,ep,epName);
  renderWatchInfo(item,type,null); // from the list item right away; details fill in below

  S.playerOpenTime=Date.now();
  updateCinematicLoader(50,'Fetching details…',bg);
  const details=await A.details(item.id,type);
  S.playerRuntime=(details?.runtime||details?.episode_run_time?.[0]||45)*60*1000;
  if(S.playerItem!==item)return; // another title was opened while this one loaded
  renderWatchInfo(item,type,details);

  updateCinematicLoader(80,'Starting stream…',bg);
  loadVidSrcWithServer(item.id,type,season,ep);

  const nav=document.getElementById('player-ep-nav');
  if(nav)nav.style.display=type==='tv'?'flex':'none';

  if(type==='tv'){
    S.playerSeasons=details?.number_of_seasons||S.playerSeasons||1;
    const data=await A.season(item.id,season);
    if(S.playerItem!==item)return;
    S.playerEps=data?.episodes||[];
    if(!S.playerSeasonData[item.id])S.playerSeasonData[item.id]={};
    if(data)S.playerSeasonData[item.id][season]=data;
    buildWatchEpisodes();updateEpCounter();
    loadBelowContent(item,type,null);
  }else{
    S.playerEps=[];S.playerSeasons=0;
    const sec=document.getElementById('watch-eps');if(sec)sec.style.display='none';
    loadBelowContent(item,type,details);
  }

  updateCinematicLoader(100,'Ready',bg);
  setTimeout(()=>hideCinematicLoader(),400);
}


let _srcHintTimer=null,_loadToken=0,_loaderMaxTimer=0,_loaderSlowTimer=0;
// The loading screen must never outlive a hung embed: an iframe's load event
// waits for everything the embed pulls in (ad scripts, trackers), so on a slow
// or blocked one it may never fire, and the loader would sit on top of a
// player that is actually working. These two limits end it regardless.
const LOADER_SLOW_MS=5000,LOADER_MAX_MS=7000;
const clearLoaderTimers=()=>{clearTimeout(_loaderMaxTimer);clearTimeout(_loaderSlowTimer);};
const SRC_HINT_DEFAULT='Nothing playing? This source may be down.';
// Opened straight from a file, the page has no real origin, and many embeds
// refuse to play for such a parent. Say so, instead of leaving it a mystery.
const srcHintDefault=()=>location.protocol==='file:'
  ?"Nothing playing? Some sources won't play when Watchy is opened as a local file. Try another source, or open it through a local server."
  :SRC_HINT_DEFAULT;
function loadVidSrcWithServer(id,type,season,ep,forceId){
  const wrap=document.getElementById('player-embed-wrap');if(!wrap)return;
  const old=document.getElementById('vidsrc-iframe');
  if(old){old.src='about:blank';old.remove();}
  const loader=document.getElementById('player-loader');
  if(loader)loader.classList.add('on');
  hideSourceHint();
  clearLoaderTimers();
  const item=S.playerItem;
  const kind=providerKind(item,type);
  const srv=(forceId&&SERVERS.find(x=>x.id===forceId))||activeProvider(item,type);
  S.activeSrc=srv.id;
  const lab=document.getElementById('player-loader-label');
  if(lab)lab.textContent=`Loading from ${srv.label}…`;
  buildServerSwitcher();
  const token=++_loadToken;
  const ctx={item,type,season,ep,kind,srv,resumeAt:resumePoint(item,season,ep)};

  const mount=url=>{
    const iframe=document.createElement('iframe');
    iframe.id='vidsrc-iframe';
    iframe.setAttribute('allowfullscreen','');
    iframe.setAttribute('allow','autoplay; fullscreen; picture-in-picture; encrypted-media; screen-wake-lock');
    iframe.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:none;z-index:2;background:#000;display:block;';
    iframe.src=url;
    // The iframe's own onload fires when the outer document loads — not when
    // the embed's internal player UI has actually initialized. Removing the
    // loader at that exact moment causes the "click play multiple times" bug,
    // since the underlying player isn't interactive yet. Enforce a minimum
    // visible duration so the embed has time to finish setting up.
    const loadStart=Date.now();
    const MIN_LOADER_MS=1800;
    iframe.onload=()=>{
      const elapsed=Date.now()-loadStart;
      const remaining=Math.max(0,MIN_LOADER_MS-elapsed);
      setTimeout(()=>{if(loader)loader.classList.remove('on');},remaining);
      if(srv.id==='vidrift')vidriftHandshake(iframe,ctx);
    };
    wrap.appendChild(iframe);
    _loaderSlowTimer=setTimeout(()=>{
      const l=document.getElementById('player-loader-label');
      if(l&&loader?.classList.contains('on'))l.textContent=`Still connecting to ${srv.label}…`;
    },LOADER_SLOW_MS);
    _loaderMaxTimer=setTimeout(()=>{if(token===_loadToken&&loader)loader.classList.remove('on');},LOADER_MAX_MS);
    // Some sources silently fail (dead host, blocked embed) without ever
    // erroring — the iframe just sits there. An iframe gives no reliable
    // failure signal, so this only SUGGESTS switching; it never switches or
    // cycles sources by itself.
    clearTimeout(_srcHintTimer);
    _srcHintTimer=setTimeout(()=>showSourceHint(),9000);
  };
  const fail=msg=>{
    if(token!==_loadToken)return;
    clearLoaderTimers();
    if(loader)loader.classList.remove('on');
    showSourceHint(msg);
  };

  // Plain sources build their URL synchronously; branded or look-up based
  // ones (VidRift, ani.pm) go through resolve(), which may be async.
  Promise.resolve(srv.resolve?srv.resolve(ctx):(type==='movie'?srv.movie(id):srv.tv(id,season,ep)))
    .then(url=>{
      if(token!==_loadToken)return; // a newer selection replaced this one
      if(!url)return fail(`${srv.label} doesn't have this title. Try another source.`);
      mount(url);
    })
    .catch(()=>fail(`Couldn't reach ${srv.label}. Try another source.`));
}
function showSourceHint(msg){
  const el=document.getElementById('player-source-hint');if(!el)return;
  const span=el.querySelector('span');if(span)span.textContent=msg||srcHintDefault();
  el.classList.add('show');
}
function hideSourceHint(){
  clearTimeout(_srcHintTimer);
  document.getElementById('player-source-hint')?.classList.remove('show');
}

/* ── Fullscreen ──
   Requested on the wrapper from Watchy's own click, so it does not depend on
   the embedded player's fullscreen button working inside a cross-origin
   iframe. Prefixed forms are for older Safari; iPhone Safari supports
   fullscreen only for <video>, so there the button stays hidden. */
const fsElement=()=>document.fullscreenElement||document.webkitFullscreenElement||null;
function exitFs(){
  try{const f=document.exitFullscreen||document.webkitExitFullscreen;if(f)Promise.resolve(f.call(document)).catch(()=>{});}catch(_){}
}
function toggleFullscreen(){
  const wrap=document.getElementById('player-embed-wrap');if(!wrap)return;
  if(fsElement()){exitFs();return;}
  const req=wrap.requestFullscreen||wrap.webkitRequestFullscreen;
  if(!req){showToast('Fullscreen is not supported in this browser');return;}
  try{Promise.resolve(req.call(wrap)).catch(()=>showToast("Couldn't enter fullscreen"));}
  catch(_){showToast("Couldn't enter fullscreen");}
}
function syncFullscreenUi(){
  const btn=document.getElementById('player-fs-btn');if(!btn)return;
  const on=!!fsElement();
  btn.setAttribute('aria-pressed',String(on));
  btn.title=on?'Exit fullscreen (F)':'Fullscreen (F)';
  btn.setAttribute('aria-label',on?'Exit fullscreen':'Fullscreen');
}
function initPlayerFullscreen(){
  const btn=document.getElementById('player-fs-btn');if(!btn)return;
  btn.hidden=!(document.fullscreenEnabled||document.webkitFullscreenEnabled);
  btn.addEventListener('click',toggleFullscreen);
  document.addEventListener('fullscreenchange',syncFullscreenUi);
  document.addEventListener('webkitfullscreenchange',syncFullscreenUi);
}

function stopPlayer(){
  if(fsElement())exitFs(); // leaving the player must never leave the screen fullscreen
  if(S.playerItem){
    let pct=0;
    if(_livePos.key===livePosKey()&&_livePos.d>0)pct=Math.round((_livePos.t/_livePos.d)*100); // real position
    else if(S.playerOpenTime&&S.playerRuntime)pct=Math.min(Math.round(((Date.now()-S.playerOpenTime)/S.playerRuntime)*100),99); // fallback guess
    if(pct>2)saveProg(S.playerItem.id,S.playerType,S.playerSeason,S.playerEp,pct);
  }
  const iframe=document.getElementById('vidsrc-iframe');
  if(iframe){iframe.src='about:blank';iframe.remove();}
  clearTimeout(_cinemaBarTimer);document.getElementById('page-player')?.classList.remove('show-bar');
  clearLoaderTimers();
  hideSourceHint();
  S.playerSeasons=0;S.playerOpenTime=0;
}

async function loadBelowContent(item,type,details){
  const collSec=document.getElementById('collection-sec');
  const simSec=document.getElementById('similar-sec');
  if(collSec)collSec.style.display='none';
  if(simSec)simSec.style.display='none';
  let hasParts=false;
  if(type==='movie'&&details?.belongs_to_collection?.id){
    const parts=await A.collection(details.belongs_to_collection.id);
    const others=parts.filter(p=>p.id!==item.id).sort((a,b)=>(a.release_date||'').localeCompare(b.release_date||''));
    if(others.length&&collSec){
      document.getElementById('collection-title').textContent=details.belongs_to_collection.name||'Other Parts';
      const rail=document.getElementById('collection-rail');
      rail.innerHTML='';others.forEach(p=>{p.media_type='movie';rail.appendChild(makeCard(p));});
      collSec.style.display='block';hasParts=true;
    }
  }
  const [sim,rec]=await Promise.all([A.similar(item.id,type),A.recommended(item.id,type)]);
  const combined=[...rec,...sim].filter((v,i,a)=>a.findIndex(x=>x.id===v.id)===i&&v.id!==item.id).slice(0,20);
  if(combined.length&&simSec){
    document.getElementById('similar-title').textContent=type==='tv'?'More Like This':hasParts?'You May Also Like':'Similar Movies';
    const rail=document.getElementById('similar-rail');
    rail.innerHTML='';combined.forEach(p=>{p.media_type=type;rail.appendChild(makeCard(p));});
    simSec.style.display='block';
  }
}

/* ══════════════════════════════════════════
   SOURCE SWITCHER — tabs UI
   ══════════════════════════════════════════ */
function buildServerSwitcher(){
  const container=document.getElementById('server-switcher');if(!container)return;
  const item=S.playerItem,type=S.playerType||'movie';
  const kind=providerKind(item,type),list=providersFor(kind);
  const rec=recommendedProvider(kind);
  const activeId=S.activeSrc||activeProvider(item,type).id;
  container.innerHTML='';
  list.forEach(srv=>{
    const isActive=srv.id===activeId,isRec=!!rec&&srv.id===rec.id,meta=providerMeta(srv);
    const btn=document.createElement('button');
    btn.className=`server-opt${isActive?' active':''}`;
    btn.type='button';
    btn.setAttribute('role','tab');
    btn.setAttribute('aria-selected',isActive?'true':'false');
    btn.dataset.id=srv.id;
    btn.title=[
      isRec&&"Suggested: first in Watchy's configured order for this kind of title. Not a measured result.",
      srv.untested&&"Untested: added from its public address, using the common embed shape. If it shows an error page, try another source.",
      meta.custom&&`Branding: ${meta.custom}`,
      `Arabic subtitles: ${meta.arabic||SUB_NOTE_DEFAULT}`,
      meta.ads&&'Shows an ad',
    ].filter(Boolean).join('\n');
    const name=document.createElement('span');name.className='srv-name';name.textContent=srv.label;
    const tags=document.createElement('span');tags.className='srv-tags';
    const add=(cls,text)=>{const t=document.createElement('span');t.className=cls;t.textContent=text;tags.appendChild(t);};
    if(isRec)add('srv-rec','Suggested');
    if(srv.tag)add('srv-tag',srv.tag);
    if(srv.untested)add('srv-untested','untested');
    btn.append(name,tags);
    btn.addEventListener('click',()=>setServer(srv.id)); // the dock stays as it is: quick switching
    container.appendChild(btn);
  });
  const count=document.getElementById('src-count'),now=document.getElementById('src-now');
  if(count)count.textContent=String(list.length);
  if(now)now.textContent=(list.find(x=>x.id===activeId)||{}).label||'';
  buildSubLangRow();
}
function buildSubLangRow(){
  const row=document.getElementById('src-sub');if(!row)return;
  const opts=row.querySelector('.src-sub-opts'),note=document.getElementById('src-sub-note');
  if(!opts||!note)return;
  opts.innerHTML='';
  [['auto','Auto',''],['ar','العربية','ar'],['en','English','en']].forEach(([v,label,lang])=>{
    const b=document.createElement('button');
    b.className=`src-sub-btn${_subLang===v?' active':''}`;
    b.textContent=label;if(lang)b.lang=lang;if(v==='ar')b.dir='rtl';
    b.setAttribute('aria-pressed',_subLang===v?'true':'false');
    b.addEventListener('click',()=>setSubLang(v));
    opts.appendChild(b);
  });
  // Honest by construction: say what is actually requested, never promise a track.
  const onAni=(S.activeSrc||'').startsWith('anipm');
  note.textContent=
    _subLang==='auto'?'Each source uses its own subtitle menu.':
    onAni&&_subLang==='ar'?'Arabic is requested from AniPM. If this episode has no Arabic track, English is shown.':
    onAni?'English is requested from AniPM.':
    _subLang==='ar'?"This source uses its own subtitle menu, so Arabic can't be confirmed. For anime, AniPM requests Arabic directly.":
    'This source uses its own subtitle menu.';
}
/* The sources sit in a dock under the player (not a panel over it): two rows
   showing, the rest one press away, and nothing is ever covered. */
const srcDockOpen=()=>document.getElementById('src-dock')?.classList.contains('collapsed')===false;
function setSrcDock(open){
  const dock=document.getElementById('src-dock');if(!dock)return;
  dock.classList.toggle('collapsed',!open);
  const t=document.getElementById('src-expand');
  if(t){t.textContent=open?'Show fewer':'Show all';t.setAttribute('aria-expanded',String(open));}
  document.getElementById('server-panel-toggle')?.setAttribute('aria-expanded',String(open));
}
function openSrcPanel(){
  const dock=document.getElementById('src-dock');if(!dock)return;
  setSrcDock(true);
  dock.scrollIntoView({block:'nearest',behavior:'smooth'});
  setTimeout(()=>(dock.querySelector('.server-opt.active')||dock.querySelector('.server-opt'))?.focus({preventScroll:true}),60);
}
function closeSrcPanel(){setSrcDock(false);}
function toggleSrcPanel(){srcDockOpen()?closeSrcPanel():openSrcPanel();}

/* ══════════════════════════════════════════
   EPISODE PANEL IN PLAYER
   ══════════════════════════════════════════ */
// Previous / next episode. Running off the end of a season carries on into
// the neighbouring season instead of stopping.
let _stepping=false;
async function stepEpisode(dir){
  if(S.playerType!=='tv'||_stepping||!S.playerItem)return;
  const cur=S.playerEps.findIndex(e=>e.episode_number===S.playerEp);
  const inSeason=cur===-1?null:S.playerEps[cur+dir];
  if(inSeason){openPlayer(S.playerItem,'tv',S.playerSeason,inSeason.episode_number,inSeason.name);return;}
  const target=S.playerSeason+dir;
  if(target<1||target>S.playerSeasons){showToast(dir>0?'That was the last episode':'This is the first episode');return;}
  _stepping=true;
  try{
    const data=await A.season(S.playerItem.id,target);
    const eps=data?.episodes||[];
    const pick=dir>0?eps[0]:eps[eps.length-1];
    if(!pick){showToast('No episodes found');return;}
    openPlayer(S.playerItem,'tv',target,pick.episode_number,pick.name);
  }finally{_stepping=false;}
}
function nextEpisode(){return stepEpisode(1);}
function prevEpisode(){return stepEpisode(-1);}
function updateEpCounter(){
  const el=document.getElementById('player-ep-counter');if(!el||!S.playerEps.length)return;
  const cur=S.playerEps.findIndex(e=>e.episode_number===S.playerEp);
  const ep=S.playerEps[cur];
  el.textContent=ep?`S${S.playerSeason} · E${ep.episode_number}${ep.name?' — '+ep.name.slice(0,40):''}`:`S${S.playerSeason} · E${S.playerEp}`;
  const sub=document.getElementById('pt-now-sub');
  if(sub&&S.playerType==='tv')sub.textContent=el.textContent; // the real episode name once it is known
  const first=cur<=0&&S.playerSeason<=1,last=cur>=S.playerEps.length-1&&S.playerSeason>=S.playerSeasons;
  const p=document.getElementById('player-prev-btn'),n=document.getElementById('player-next-btn');
  if(p)p.disabled=first;
  if(n)n.disabled=last;
}

/* ── Keyboard ── */
/* ── Rail scroll arrows ── */
function initRailArrows(){
  document.querySelectorAll('.rail,.cast-rail').forEach(rail=>{
    if(rail.dataset.arrowsInit)return;
    rail.dataset.arrowsInit='1';

    const wrap=document.createElement('div');
    wrap.className='rail-arrow-wrap';
    rail.parentNode.insertBefore(wrap,rail);
    wrap.appendChild(rail);

    const mkBtn=(dir,d)=>{
      const b=document.createElement('button');
      b.className=`rail-arrow rail-arrow-${dir}`;
      b.setAttribute('aria-label',dir==='prev'?'Scroll left':'Scroll right');
      b.innerHTML=`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${d}"/></svg>`;
      return b;
    };
    const prevBtn=mkBtn('prev','m15 18-6-6 6-6');
    const nextBtn=mkBtn('next','m9 18 6-6-6-6');
    wrap.appendChild(prevBtn);wrap.appendChild(nextBtn);

    const amount=()=>rail.clientWidth*0.8;
    prevBtn.addEventListener('click',()=>rail.scrollBy({left:-amount(),behavior:'smooth'}));
    nextBtn.addEventListener('click',()=>rail.scrollBy({left:amount(),behavior:'smooth'}));

    const update=()=>{
      const canScroll=rail.scrollWidth>rail.clientWidth+10;
      wrap.classList.toggle('has-overflow',canScroll);
      prevBtn.classList.toggle('show',canScroll&&rail.scrollLeft>10);
      nextBtn.classList.toggle('show',canScroll&&rail.scrollLeft<rail.scrollWidth-rail.clientWidth-10);
    };
    rail.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',update);
    new MutationObserver(update).observe(rail,{childList:true});
    update();
  });
}

/* ── Ripple micro-interaction (event-delegated, covers dynamic buttons too) ── */
function initRipple(){
  const RIPPLE_SELECTOR='.btn-primary,.btn-ghost,.tp-icon-btn,.nav-search-btn,.mood-chip,.rail-arrow,.tp-season-pill';
  document.addEventListener('click',e=>{
    const btn=e.target.closest(RIPPLE_SELECTOR);
    if(!btn||btn.disabled)return;
    const rect=btn.getBoundingClientRect();
    const size=Math.max(rect.width,rect.height)*1.6;
    const ripple=document.createElement('span');
    ripple.className='ripple-el';
    ripple.style.width=ripple.style.height=`${size}px`;
    ripple.style.left=`${(e.clientX??rect.left+rect.width/2)-rect.left-size/2}px`;
    ripple.style.top=`${(e.clientY??rect.top+rect.height/2)-rect.top-size/2}px`;
    btn.appendChild(ripple);
    ripple.addEventListener('animationend',()=>ripple.remove());
  });
}

function initKeyboard(){
  document.addEventListener('keydown',e=>{
    if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName))return;
    if(e.key==='/'&&!S.searchOpen){e.preventDefault();openSearch();return;}
    if(S.page==='player'){
      if(e.code==='KeyN'){e.preventDefault();nextEpisode();}
      if(e.code==='KeyP'){e.preventDefault();prevEpisode();}
      if(e.code==='KeyF'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();toggleFullscreen();}
      if(e.code==='KeyT'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();toggleCinema();}
      if(e.code==='Escape'){
        // Esc closes the innermost thing first: the expanded sources, then cinematic
        // mode. (In real fullscreen the browser handles Esc itself.)
        if(srcDockOpen())closeSrcPanel();
        else if(_cinema&&!fsElement())toggleCinema();
      }
    }
    if(e.key==='Escape'&&S.searchOpen)closeSearch();
  });
}

// Nav scroll state. Two thresholds (on past 24px, off below 8px) so sitting
// right at the edge can't make the nav flicker between its two looks.
(()=>{
  let on=false;
  const update=()=>{
    const y=window.scrollY,next=on?y>8:y>24;
    if(next===on)return;
    on=next;document.getElementById('nav')?.classList.toggle('scrolled',on);
  };
  window.addEventListener('scroll',update,{passive:true});
  update(); // a page restored part-way down starts in the right state
})();
(()=>{
  const btn=document.getElementById('to-top');if(!btn)return;
  const update=()=>btn.classList.toggle('show',window.scrollY>900&&['movies','series','anime'].includes(S.page));
  window.addEventListener('scroll',update,{passive:true});
  btn.addEventListener('click',()=>window.scrollTo({top:0,behavior:'smooth'}));
})();

/* ── PWA ── */
let _installPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();_installPrompt=e;});
function showInstallBanner(){
  if(lsGetRaw('wt_install_dismissed'))return;
  if(window.matchMedia('(display-mode: standalone)').matches)return;
  const banner=document.getElementById('install-banner');if(!banner)return;
  banner.classList.add('show');setTimeout(()=>banner.classList.remove('show'),5000);
}

/* ── Home auto-refresh ── */
setInterval(async()=>{
  if(S.page!=='home')return;
  const trending=await A.trending();
  if(!trending.length)return;
  const idx=Math.floor(Math.random()*Math.min(trending.length,10));
  const shuffled=[...trending.slice(idx),...trending.slice(0,idx)];
  if(S._heroSlot!==heroSlot()){const hm=await heroMix();if(hm.length)setupHero(hm);}
  const rail=document.getElementById('rail-trending');
  if(rail)fillRail(rail,A.trending,{ranked:true});
},5*60*1000);

/* ── Hash routing ── */
async function routeFromHash(hashOverride){
  let hash=(hashOverride??window.location.hash).slice(1);
  if(!hash||hash==='#')return;
  if(hash.startsWith('/'))hash=hash.slice(1);
  const parts=hash.split('/').filter(Boolean);
  const [section,typeOrId,id]=parts;
  if(!section)return;
  if(section==='title'&&typeOrId&&id){
    try{const data=await api(`/${typeOrId}/${id}`);if(data){data.media_type=typeOrId;setTimeout(()=>openTitlePage(data),400);}}catch(_){}
    return;
  }
  if(section==='watch'&&typeOrId&&id){
    const season=parts[3]?parseInt(parts[3]):1,ep=parts[4]?parseInt(parts[4]):1;
    try{
      const data=await api(`/${typeOrId}/${id}`);
      if(data){data.media_type=typeOrId;setTimeout(()=>openPlayer(data,typeOrId,season,ep),400);}
    }catch(_){}
    return;
  }
  if((section==='movie'||section==='tv')&&typeOrId&&!isNaN(typeOrId)){
    try{const data=await api(`/${section}/${typeOrId}`);if(data){data.media_type=section;setTimeout(()=>openTitlePage(data),400);}}catch(_){}
    return;
  }
  if(['anime','mylist','movies','series'].includes(section)){
    setTimeout(()=>document.querySelector(`[data-page="${section}"]`)?.click(),300);
  }
}

/* ── Share card ── */
/* ── Share card effects (genre / story) ── */
function shareRand(seed){let s=(Number(seed)||1)*9301+49297;return()=>{s=(s*9301+49297)%233280;return s/233280;};}
function shareFxKind(item){
  const ids=item.genre_ids||(item.genres||[]).map(g=>g.id)||[];
  const has=(...a)=>a.some(x=>ids.includes(x));
  const ov=((item.overview||'')+' '+(item.title||item.name||'')).toLowerCase();
  if(has(27)||/vampire|zombie|haunt|demon|nightmare/.test(ov))return'horror';
  if(has(10752)||/\bwar\b|soldier|army|battle/.test(ov))return'war';
  if(has(878,10765)||/space|galaxy|planet|alien|future/.test(ov))return'scifi';
  if(has(14)||has(16)&&!has(28,10759))return'magic';
  if(has(28,10759)||has(12))return'action';
  if(has(80,53,9648))return'noir';
  if(has(10749))return'romance';
  if(has(35))return'comedy';
  if(has(18))return'drama';
  return'none';
}
function shareFx(ctx,kind,col,rnd,W,H,layer){
  if(kind==='none')return;
  ctx.save();ctx.globalAlpha=0.5;
  const R=(a,b)=>a+rnd()*(b-a);
  const spark=(x,y,r,c)=>{ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r*.25,y-r*.25);ctx.lineTo(x+r,y);ctx.lineTo(x+r*.25,y+r*.25);ctx.lineTo(x,y+r);ctx.lineTo(x-r*.25,y+r*.25);ctx.lineTo(x-r,y);ctx.lineTo(x-r*.25,y-r*.25);ctx.closePath();ctx.fill();};
  if(kind==='horror'){
    if(layer==='bg'){
      const v=ctx.createRadialGradient(W/2,H/2,H*.3,W/2,H/2,H*.75);v.addColorStop(0,'rgba(120,0,8,0)');v.addColorStop(1,'rgba(120,0,8,.4)');ctx.fillStyle=v;ctx.fillRect(0,0,W,H);
    }else{
      const xs=[160,520,900];
      xs.forEach(x=>{const w=R(8,12),ln=R(120,300);ctx.fillStyle='rgba(150,8,16,.92)';
        roundRect(ctx,x,-10,w,ln+10,w/2);ctx.fill();ctx.beginPath();ctx.ellipse(x+w/2,ln+w*.3,w*.8,w*1.1,0,0,7);ctx.fill();
        ctx.fillStyle='rgba(225,70,76,.5)';ctx.fillRect(x+w*.2,-10,w*.18,ln);});
      ctx.fillStyle='rgba(150,8,16,.92)';ctx.fillRect(0,-10,W,16);
    }
  }else if(kind==='scifi'){
    if(layer==='bg')for(let i=0;i<27;i++){const r=R(1,3);ctx.fillStyle=`rgba(205,230,255,${R(.35,.9)})`;ctx.beginPath();ctx.arc(R(0,W),R(0,H),r,0,7);ctx.fill();}
  }else if(kind==='noir'){
    if(layer==='bg'){
      ctx.strokeStyle='rgba(210,220,230,.18)';ctx.lineWidth=1.2;
      for(let i=0;i<40;i++){const x=R(-50,W),y=R(0,H),l=R(40,100);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-l*.22,y+l);ctx.stroke();}
      const g=ctx.createLinearGradient(W/2-60,0,W/2+60,H);ctx.fillStyle='rgba(255,245,200,.05)';
      ctx.beginPath();ctx.moveTo(W/2-60,0);ctx.lineTo(W/2+60,0);ctx.lineTo(W/2+520,H);ctx.lineTo(W/2-520,H);ctx.fill();
    }
  }else if(kind==='action'||kind==='war'){
    if(layer==='bg'){
      for(let i=0;i<35;i++){const x=R(0,W),y=R(120,H),r=R(1,3);ctx.fillStyle=`rgba(255,${Math.round(R(110,190))},40,${R(.55,1)})`;ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fill();
        ctx.strokeStyle='rgba(255,110,20,.25)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+R(-2,2),y+R(8,22));ctx.stroke();}
      if(kind==='war'){ctx.fillStyle='rgba(120,120,120,.07)';for(let i=0;i<6;i++){ctx.beginPath();ctx.ellipse(R(0,W),R(400,H),R(60,130),R(30,70),0,0,7);ctx.fill();}}
    }
  }else if(kind==='magic'){
    if(layer==='bg'){
      for(let i=0;i<6;i++){const x=R(60,W-60),y=R(100,H-250),r=R(16,34);const g=ctx.createRadialGradient(x,y,0,x,y,r*2);g.addColorStop(0,'rgba(255,175,95,.45)');g.addColorStop(1,'rgba(255,175,95,0)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,r*2,0,7);ctx.fill();}
      for(let i=0;i<13;i++)spark(R(0,W),R(0,H),R(5,11),`rgba(255,238,195,${R(.6,.95)})`);
    }
  }else if(kind==='romance'){
    if(layer==='bg')for(let i=0;i<10;i++){const x=R(0,W),y=R(80,H-200),r=R(6,14);ctx.fillStyle=`rgba(255,150,170,${R(.25,.55)})`;
      ctx.beginPath();ctx.moveTo(x,y+r*.35);ctx.bezierCurveTo(x-r,y-r*.6,x-r*1.2,y+r*.6,x,y+r*1.2);ctx.bezierCurveTo(x+r*1.2,y+r*.6,x+r,y-r*.6,x,y+r*.35);ctx.fill();}
  }else if(kind==='comedy'){
    if(layer==='bg')for(let i=0;i<15;i++){ctx.fillStyle=`hsla(${Math.round(R(0,360))},80%,65%,.5)`;ctx.save();ctx.translate(R(0,W),R(0,H-250));ctx.rotate(R(0,3));ctx.fillRect(0,0,R(8,16),R(4,8));ctx.restore();}
  }else if(kind==='drama'){
    if(layer==='bg'){ctx.strokeStyle='rgba(190,215,230,.14)';ctx.lineWidth=1;for(let i=0;i<25;i++){const x=R(0,W),y=R(0,H-300),l=R(24,50);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-l*.12,y+l);ctx.stroke();}}
  }
  ctx.restore();
}

/* ── Share card ── */
async function shareCard(item){
  showToast('Generating card…');
  const type=mtyp(item),title=ttl(item),year=yr(item);
  const score=item.vote_average?`${Math.round(item.vote_average*10)}%`:'';
  const ovRaw=(item.overview||'').trim();
  let overview=ovRaw;
  if(ovRaw.length>130){overview=ovRaw.slice(0,130).replace(/\s+\S*$/,'').replace(/[\s,.;:–-]+$/,'')+'…';}
  const posterURL=item.poster_path?`${TMDB_IMG}/w780${item.poster_path}`:null;
  const W=1080,H=1350;
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');
  if(!ctx){showToast('Could not create the card');return;}
  let gold='#C9A96E';let redHit=0,dta2=[];
  const fxKind=shareFxKind(item);const rnd=shareRand(item.id||1);
  ctx.fillStyle='#09090B';ctx.fillRect(0,0,W,H);
  const ph=790,pw=Math.round(ph*(2/3)),px=(W-pw)/2,py=118;
  if(posterURL){
    try{
      const img=await new Promise((res,rej)=>{const i=new Image();i.crossOrigin='anonymous';i.onload=()=>res(i);i.onerror=rej;i.src=posterURL;});
      const sm=document.createElement('canvas');sm.width=54;sm.height=68;const smc=sm.getContext('2d');smc.drawImage(img,0,0,54,68);
      try{
        const dta=smc.getImageData(0,0,54,68).data;let best=null,bs=0;dta2=dta;for(let i=0;i<dta.length;i+=4){if(dta[i]>90&&dta[i]>dta[i+1]*1.8&&dta[i]>dta[i+2]*1.8)redHit++;}
        for(let i=0;i<dta.length;i+=4){
          const r=dta[i]/255,g=dta[i+1]/255,b=dta[i+2]/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2;
          const sat=mx===mn?0:(mx-mn)/(1-Math.abs(2*l-1));
          const sc=sat*(1-Math.abs(l-0.6));
          if(l>0.35&&sc>bs){bs=sc;best=[r,g,b];}
        }
        if(best&&bs>0.25){
          const [r,g,b]=best,mx=Math.max(r,g,b),mn=Math.min(r,g,b);let h=0;const d=mx-mn;
          if(d){h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;h=(h*60+360)%360;}
          gold=`hsl(${Math.round(h)},55%,64%)`;
        }
      }catch(_){}
      if(fxKind==='horror'&&redHit/(dta2.length/4)>0.008)gold='hsl(355,82%,45%)';
      ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(sm,0,0,W,H);ctx.restore();
      ctx.fillStyle='rgba(9,9,11,0.5)';ctx.fillRect(0,0,W,H);
      const vg=ctx.createLinearGradient(0,760,0,H);vg.addColorStop(0,'rgba(8,8,10,0)');vg.addColorStop(1,'rgba(8,8,10,.92)');
      ctx.fillStyle=vg;ctx.fillRect(0,760,W,H-760);
      try{shareFx(ctx,fxKind,gold,rnd,W,H,'bg');}catch(_){}
      ctx.save();ctx.shadowColor='rgba(0,0,0,.8)';ctx.shadowBlur=50;ctx.shadowOffsetY=24;
      ctx.fillStyle='#000';roundRect(ctx,px,py,pw,ph,26);ctx.fill();ctx.restore();
      ctx.save();roundRect(ctx,px,py,pw,ph,26);ctx.clip();ctx.drawImage(img,px,py,pw,ph);ctx.restore();
      ctx.strokeStyle=gold;ctx.lineWidth=3;roundRect(ctx,px-9,py-9,pw+18,ph+18,32);ctx.stroke();
      try{shareFx(ctx,fxKind,gold,rnd,W,H,'top');}catch(_){}
    }catch(_){}
  }
  const grd=ctx.createLinearGradient(0,0,W,0);
  grd.addColorStop(0,'rgba(0,0,0,0)');grd.addColorStop(.2,gold);grd.addColorStop(.8,gold);grd.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=grd;ctx.fillRect(0,0,W,6);
  ctx.textAlign='center';ctx.font='400 40px Georgia,serif';ctx.fillStyle='#F2F1EC';
  const wm='Watchy',wmW=ctx.measureText(wm).width;
  ctx.textAlign='left';ctx.fillText(wm,(W-wmW-14)/2,78);ctx.fillStyle=gold;ctx.fillText('.',(W-wmW-14)/2+wmW+2,78);
  // badges
  const pills=[type==='tv'?'SERIES':'FILM',year,score].filter(Boolean);
  ctx.font='500 24px Outfit,system-ui,sans-serif';
  const ws=pills.map(t=>ctx.measureText(t).width+36);
  let cx=(W-(ws.reduce((a,b)=>a+b,0)+14*(pills.length-1)))/2;const by=py+ph+34;
  pills.forEach((t,i)=>{
    ctx.fillStyle='rgba(18,18,20,.88)';roundRect(ctx,cx,by,ws[i],42,21);ctx.fill();
    ctx.strokeStyle=gold;ctx.lineWidth=2;roundRect(ctx,cx,by,ws[i],42,21);ctx.stroke();
    ctx.fillStyle=i===0?gold:'#F2F1EC';ctx.textAlign='center';ctx.fillText(t,cx+ws[i]/2,by+29);cx+=ws[i]+14;
  });
  let gy=by+42;
  // title
  ctx.font='600 84px Georgia,serif';ctx.fillStyle='#F2F1EC';ctx.textAlign='center';
  const tl=wrapText(ctx,title,W-140).slice(0,2);
  let ty=gy+84;
  const lines=tl.length;
  if(lines>1){ctx.font='600 64px Georgia,serif';}
  tl.forEach(l=>{ctx.fillText(l,W/2,ty);ty+=lines>1?70:0;});
  if(lines===1)ty+=0;
  ty+=22;
  // divider
  ctx.strokeStyle=gold;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(W/2-90,ty);ctx.lineTo(W/2-14,ty);ctx.moveTo(W/2+14,ty);ctx.lineTo(W/2+90,ty);ctx.stroke();
  ctx.fillStyle=gold;ctx.beginPath();ctx.moveTo(W/2,ty-7);ctx.lineTo(W/2+7,ty);ctx.lineTo(W/2,ty+7);ctx.lineTo(W/2-7,ty);ctx.closePath();ctx.fill();
  ty+=44;
  ctx.font='400 27px Outfit,system-ui,sans-serif';ctx.fillStyle='rgba(222,222,228,.95)';
  wrapText(ctx,overview,W-220).slice(0,2).forEach(l=>{ctx.fillText(l,W/2,ty);ty+=39;});
  // footer
  ctx.fillStyle='rgba(255,255,255,.14)';ctx.fillRect(56,H-92,W-112,1);
  ctx.font='400 24px Outfit,system-ui,sans-serif';ctx.fillStyle='rgba(185,185,192,.95)';
  ctx.textAlign='left';ctx.fillText(window.location.hostname,56,H-44);
  ctx.textAlign='right';ctx.fillText('@arbw_13',W-56,H-44);
  ctx.fillStyle=gold;ctx.fillRect(0,H-6,W,6);
  canvas.toBlob(async blob=>{
    if(!blob){showToast('Could not create the card');return;}
    const file=new File([blob],`watchy-${title.replace(/\s+/g,'-').toLowerCase()}.png`,{type:'image/png'});
    const movieUrl=`${window.location.origin}${window.location.pathname}#/title/${type}/${item.id}`;
    if(navigator.canShare?.({files:[file]})){
      try{await navigator.share({files:[file],title:`${title} on Watchy.`,text:`🎬 ${title}${year?` (${year})`:''}\n${movieUrl}`});return;}catch(e){if(e&&e.name==='AbortError')return;}
    }
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=file.name;a.click();
    if(navigator.clipboard)navigator.clipboard.writeText(movieUrl).catch(()=>{});
    showToast('Image saved · Link copied');
  },'image/png');
}

function roundRect(ctx,x,y,w,h,r){
  ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);
  ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);
  ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);ctx.lineTo(x+r,y+h);
  ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);
  ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
}
function wrapText(ctx,text,maxW){
  const words=text.split(' '),lines=[];let cur='';
  for(const w of words){const test=cur?cur+' '+w:w;if(ctx.measureText(test).width>maxW&&cur){lines.push(cur);cur=w;}else cur=test;}
  if(cur)lines.push(cur);return lines;
}
function copyTitleLink(){
  const url=window.location.href;
  if(navigator.clipboard)navigator.clipboard.writeText(url).then(()=>showToast('Link copied'));
  else{const el=document.createElement('input');el.value=url;document.body.appendChild(el);el.select();document.execCommand('copy');document.body.removeChild(el);showToast('Link copied');}
}

/* ══════════════════════════════════════════
   BOOT
   ══════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded',()=>{
  const startPage=RESTORABLE_PAGES.includes(S.lastPage)?S.lastPage:'home';

  async function navTo(p){
    goTo(p);
    if(CATALOG[p])catOpen(p);
    if(p==='mylist')refreshFavPage();
  }

  // Nav
  document.querySelectorAll('.nav-link[data-page]').forEach(l=>l.addEventListener('click',()=>navTo(l.dataset.page)));
  document.querySelectorAll('.bot-nav-item[data-page]').forEach(l=>l.addEventListener('click',()=>navTo(l.dataset.page)));
  document.getElementById('nav-logo').addEventListener('click',()=>goTo('home'));
  document.querySelectorAll('[data-goto]').forEach(el=>el.addEventListener('click',()=>navTo(el.dataset.goto)));
  // Hero
  document.getElementById('hero-play-btn').addEventListener('click',()=>{
    const item=S.heroItems[S.heroIdx];if(!item)return;
    const type=mtyp(item);
    if(type==='tv'){const last=getLastEp(item.id);openPlayer(item,'tv',last?.season||1,last?.episode||1);}
    else openPlayer(item,'movie');
  });
  document.getElementById('hero-info-btn').addEventListener('click',()=>{const item=S.heroItems[S.heroIdx];if(item)openTitlePage(item);});
  // Continue watching
  document.getElementById('continue-clear-btn')?.addEventListener('click',()=>{S.hist=[];S.prog={};save();refreshContRow();showToast('Cleared');});
  // Player
  document.getElementById('player-back-btn').addEventListener('click',()=>{stopPlayer();goTo(S.lastPage||'home',false,true);});
  document.getElementById('player-logo-btn')?.addEventListener('click',()=>{stopPlayer();goTo('home');});
  document.getElementById('player-ep-toggle')?.addEventListener('click',()=>document.getElementById('watch-eps')?.scrollIntoView({behavior:'smooth',block:'start'}));
  document.getElementById('player-prev-btn')?.addEventListener('click',prevEpisode);
  document.getElementById('player-next-btn')?.addEventListener('click',nextEpisode);
  document.getElementById('player-source-hint-btn')?.addEventListener('click',()=>{hideSourceHint();openSrcPanel();});
  document.getElementById('player-source-hint-close')?.addEventListener('click',hideSourceHint);
  // Title page
  document.getElementById('tp-back-btn')?.addEventListener('click',()=>{
    const q=S.searchReturn;S.searchReturn=null;
    goTo(S.titlePrevPage||'home',false,true);
    if(q){openSearch();const inp=document.getElementById('search-overlay-input');if(inp){inp.value=q;handleSearchInput(q);}}
  });
  document.getElementById('tp-share-btn')?.addEventListener('click',()=>{if(S.titleItem)shareCard(S.titleItem);});
  document.getElementById('tp-copy-link-btn')?.addEventListener('click',copyTitleLink);
  // Person
  document.getElementById('person-back-btn')?.addEventListener('click',()=>{if(S.titleItem)openTitlePage(S.titleItem);else goTo(S.lastPage||'home',false,true);});
  // Search
  document.getElementById('search-icon-btn').addEventListener('click',openSearch);
  document.getElementById('search-overlay-close')?.addEventListener('click',closeSearch);
  document.getElementById('search-overlay-backdrop')?.addEventListener('click',closeSearch);
  // Escape closes the search even while typing in it (the global key handler ignores keys typed into fields).
  document.getElementById('search-overlay-input')?.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeSearch();}});
  document.getElementById('search-overlay-input')?.addEventListener('input',e=>{handleSearchInput(e.target.value);clearSearchOnEmpty(e.target.value);});
  document.querySelectorAll('.search-filter-btn').forEach(b=>b.addEventListener('click',()=>setSearchFilter(b.dataset.f)));
  // Server panel
  buildServerSwitcher();
  document.getElementById('server-panel-toggle')?.addEventListener('click',toggleSrcPanel);
  document.getElementById('src-expand')?.addEventListener('click',()=>setSrcDock(!srcDockOpen()));
  document.getElementById('src-dock')?.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&srcDockOpen()){closeSrcPanel();return;}
    const items=[...document.querySelectorAll('#src-dock .server-opt')];
    const idx=items.indexOf(document.activeElement);if(idx<0)return;
    const move=d=>{e.preventDefault();items[(idx+d+items.length)%items.length]?.focus();};
    if(e.key==='ArrowRight'||e.key==='ArrowDown')move(1);
    if(e.key==='ArrowLeft'||e.key==='ArrowUp')move(-1);
  });
  // Setup
  setupGenres();initKeyboard();bindOverviewToggle('tp-overview','tp-more');bindOverviewToggle('watch-overview','watch-more');initRipple();initRailArrows();initLogoSpotlight();initPlayerFullscreen();initCinema();
  document.fonts?.ready.then(moveNavUnderline);
  window.addEventListener('resize',moveNavUnderline);
  // The links are centered, so they shift sideways whenever the page
  // scrollbar appears or disappears (rails loading in, switching between a
  // long and a short page). The window 'resize' event doesn't fire for that,
  // which left the underline stranded off-center. Watching the links'
  // container catches every such shift.
  if(window.ResizeObserver){
    const navLinksEl=document.querySelector('.nav-links');
    if(navLinksEl)new ResizeObserver(()=>moveNavUnderline()).observe(navLinksEl);
  }
  // Boot
  const bootHash=window.location.hash; // captured before goTo can clear it below
  goTo(startPage,true);
  if(startPage==='movies')navTo('movies');
  else if(startPage==='series')navTo('series');
  else if(startPage==='mylist')navTo('mylist');
  else if(startPage==='anime')navTo('anime');
  else loadHome();
  if(startPage!=='home')loadHome();
  if(bootHash)routeFromHash(bootHash);
  // PWA
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
  setTimeout(showInstallBanner,2000);
  document.getElementById('install-btn')?.addEventListener('click',async()=>{
    document.getElementById('install-banner')?.classList.remove('show');
    if(_installPrompt){_installPrompt.prompt();await _installPrompt.userChoice;_installPrompt=null;}
    else showToast('On Chrome: Menu → "Add to Home Screen"');
    lsSetRaw('wt_install_dismissed','1');
  });
  document.getElementById('install-dismiss')?.addEventListener('click',()=>{
    document.getElementById('install-banner')?.classList.remove('show');
    lsSetRaw('wt_install_dismissed','1');
  });
});
