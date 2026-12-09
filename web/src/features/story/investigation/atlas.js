import {animate} from 'motion/mini';

const seen = new Set();
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const keyInURL = () => new URLSearchParams(location.hash.split('?')[1]).get('report');

const selectedEvents = new Map();
export function mount(section, previousVisit) {
  const base = location.hash.split('?')[0];
  const sky = section.querySelector('.sky');
  const branches = [...section.querySelectorAll('.branch')];
  const stars = [...section.querySelectorAll('.star-report')];
  const dialog = document.createElement('dialog');
  dialog.className = 'atlas-reader';
  dialog.setAttribute('aria-label','Report');
  section.append(dialog);
  const abort = new AbortController();
  const options = {signal:abort.signal};
  let origin, transition, frame;
  const openedAt = performance.now();
  const entrance = sky && !seen.has(base) && !reduced();
  if (sky) seen.add(base);

  function draw(now) {
    const progress = entrance ? Math.min(1,(now-openedAt)/550) : 1;
    for (const branch of branches) {
      const rect = branch.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight || sky.classList.contains('as-list')) continue;
      const canvas = branch.querySelector('canvas');
      const height = Math.min(rect.height,innerHeight);
      const top = Math.max(0,Math.min(-rect.top,rect.height-height));
      canvas.style.top = top+'px';
      canvas.style.height = height+'px';
      const ratio = Math.min(devicePixelRatio,2);
      const width = Math.round(rect.width*ratio), pixels = Math.round(height*ratio);
      if (canvas.width!==width || canvas.height!==pixels) {canvas.width=width; canvas.height=pixels;}
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,rect.width,height);
      ctx.fillStyle = getComputedStyle(branch).color;
      ctx.globalAlpha = .38;
      for(let i=1;i<65;i++){
        const y=(i*83.591 % 541)/541*rect.height-top;
        ctx.fillRect((i*123.137 % 397)/397*rect.width,y,i%5===0?1.6:1,1.3);
      }
      const label = branch.querySelector('h2').getBoundingClientRect();
      const x0=label.left-rect.left+8, y0=label.bottom-rect.top;
      const lines=[];
      for(const orb of branch.querySelectorAll('.orb')){
        const r=orb.getBoundingClientRect();
        if(!r.width) continue;
        const x=r.left+r.width/2-rect.left, y=r.top+r.height/2-rect.top;
        lines.push(`M${x0} ${y0} L${x} ${y}`);
        if(progress<1){
          ctx.globalAlpha=.9;
          ctx.beginPath();ctx.arc(x+(1-progress)*48,y-top-(1-progress)*56,2,0,2*Math.PI);ctx.fill();
        }
      }
      const svg=branch.querySelector('svg');
      let path=svg.firstElementChild;
      if(!path){path=document.createElementNS('http://www.w3.org/2000/svg','path');svg.append(path);}
      path.setAttribute('d',lines.join(' '));
    }
    frame=progress<1 && !document.hidden ? requestAnimationFrame(draw) : 0;
  }
  function schedule(){if(!frame && !document.hidden) frame=requestAnimationFrame(draw);}
  const resize=new ResizeObserver(schedule);
  branches.forEach(branch=>resize.observe(branch));
  window.addEventListener('scroll',schedule,{...options,passive:true});
  document.addEventListener('visibilitychange',schedule,options);
  schedule();

  function pin(star){
    star.closest('.branch')?.querySelectorAll('[data-pinned]').forEach(item=>item.removeAttribute('data-pinned'));
    star.setAttribute('data-pinned','');
    if(star.dataset.event)selectedEvents.set(base.slice(0,base.lastIndexOf('/')),star.dataset.event);
  }
  let readerFetch;
  function sync(){
    readerFetch?.abort();
    const key=keyInURL();
    transition?.stop();
    if(!key){
      if(dialog.open){dialog.close();origin?.querySelector('button')?.focus({preventScroll:true});}
      return;
    }
    const star=origin?.dataset.key===key ? origin : stars.find(item=>item.dataset.key===key);
    if(!star){history.replaceState(null,'',base);return;}
    origin=star;
    if(star.offsetParent===null) star.closest('.branch')?.classList.add('expanded');
    const details=star.closest('details'); if(details) details.open=true;
    pin(star);
    const close=document.createElement('button');close.textContent='Close';close.className='atlas-close';
    close.onclick=dismiss;
    const media=star.querySelector('.orb').cloneNode(true);
    dialog.replaceChildren(close,media,star.querySelector('template').content.cloneNode(true));
    if(/^https?:/.test(key)){
      readerFetch=new AbortController();
      fetch('/api/report?url='+encodeURIComponent(key),{signal:readerFetch.signal}).then(r=>r.ok?r.json():null).then(result=>{
        const text=result?.article?.text;
        if(!text || !dialog.open || keyInURL()!==key)return;
        const heading=document.createElement('h3');heading.textContent='Full article';dialog.append(heading);
        for(const line of text.split(/\n+/).filter(Boolean)){const p=document.createElement('p');p.textContent=line;dialog.append(p);}
      }).catch(()=>{});
    }
    if(!dialog.open) dialog.showModal();
    close.focus({preventScroll:true});
    const from=star.querySelector('.orb').getBoundingClientRect(), to=media.getBoundingClientRect();
    if(!reduced() && from.width && to.width){
      transition=animate(media,{transform:[`translate(${from.left-to.left}px,${from.top-to.top}px) scale(${from.width/to.width})`,'none'],opacity:[.5,1]},{duration:.25});
    }
  }
  function dismiss(){if(history.state?.atlas===base)history.back();else {history.replaceState(null,'',base);sync();}}
  dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();},options);
  section.addEventListener('click',e=>{
    if(e.target.closest('[data-switch]')){
      const list=sky.classList.toggle('as-list');
      section.querySelector('[data-switch]').setAttribute('aria-pressed',String(list));schedule();return;
    }
    const more=e.target.closest('.more-stars');
    if(more){more.closest('.branch').classList.add('expanded');schedule();return;}
    const star=e.target.closest('.star-report');if(!star)return;
    if(e.detail && e.target.closest('.star-hit') && !star.hasAttribute('data-pinned') && !sky?.classList.contains('as-list')){pin(star);return;}
    origin=star;pin(star);
    history.pushState({atlas:base},'',base+'?'+new URLSearchParams({report:star.dataset.key}));
    sync();
  },options);
  for(const img of section.querySelectorAll('.orb img')) {
    img.addEventListener('error',()=>img.hidden=true,options);
    if(img.complete && !img.naturalWidth)img.hidden=true;
  }
  const storyPath=base.slice(0,base.lastIndexOf('/'));
  const currentEvent=selectedEvents.get(storyPath);
  if(!sky && currentEvent && !keyInURL()){
    const event=[...section.querySelectorAll('[data-event-id]')].find(item=>item.dataset.eventId===currentEvent);
    if(event){event.querySelector('details').open=true;event.scrollIntoView({block:'center'});}
  }
  for(const star of stars){
    if(Date.parse(star.dataset.published)>Date.parse(previousVisit)){
      const mark=document.createElement('small');mark.textContent='Since your last visit';star.querySelector('.star-caption').append(mark);
    }
  }
  sync();
  return {base,sync,dispose(){readerFetch?.abort();abort.abort();resize.disconnect();cancelAnimationFrame(frame);transition?.stop();dialog.remove();}};
}
