import {reviewedImage, imageCredit} from '../../../../shared/image-credits.js';
const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={watch:'Watch',read:'Read',material:'Source material'};

export function sourceCard(item) {
  return {id:'source:'+item.url, title:item.title, publisher:item.publisher, section:item.desk,
    date:item.publishedAt, url:item.url, image:item.image?.url, caption:item.image?.alt,
    availability:item.availability, item};
}

export function investigatedSource({item,article,brief,coverage,review,editorialStatus}) {
  const checked = coverage?.assessments?.length ? coverage : review;
  return {...sourceCard(item),article,brief,coverage,editorialStatus,editorial:checked?.editorial ?? (review && {model:review.model}),
    timeline:coverage?.timeline ?? [], perspectives:coverage?.perspectives ?? [],
    sources:coverage?.sources || [],assessments:checked?.assessments ?? [],citations:checked?.citations ?? []};
}

export function wirePanel(items, view, compact=false, investigationLinks = () => '') {
  const filtered=items.filter(i=>!view || i.format===view);
  const list=compact ? filtered.slice(0,4) : filtered;
  const links=Object.entries(labels).map(([key,name])=>'<a href="#wire/'+key+'" '+(key===view?'aria-current="page"':'')+'>'+name+'</a>').join('');
  return '<section class="source-wire"><div class="section-title"><h2>From the sources</h2><span class="desk-rule"></span>'+
    (compact?'<a href="#wire/'+view+'">Browse all</a>':'')+'</div>'+
    (compact?'':'<nav aria-label="Source formats">'+links+'</nav>')+
    '<div class="wire-list">'+list.map(i=>{
      const url=new URL(i.url);
      const material=i.format==='material';
      const target=material ? escape(url.href) : '#story/'+escape(encodeURIComponent(sourceCard(i).id))+'/post';
      const outbound=material?' target="_blank" rel="noopener noreferrer"':'';
      const platform=['instagram','reel'].includes(i.kind)?'Instagram':i.kind==='youtube'?'YouTube':i.desk;
      const button=['watch'].includes(i.format) ? '<button type="button" class="text-link" data-source-play="'+escape(i.url)+'">Play</button>' : '';
      return '<article><small>'+escape(i.publisher)+' · '+escape(platform)+'</small><h3><a href="'+target+'"'+outbound+'>'+escape(i.title)+'</a></h3>'+investigationLinks(sourceCard(i))+button+'</article>';
    }).join('')+'</div>'+(!list.length?'<p>No items in this section yet.</p>':'')+
    (compact?'':'<form id="source-submit"><label for="source-link">Submit an English-language source</label> <input type="url" id="source-link" required maxlength="4000" placeholder="https://"> <button class="primary-btn">Submit for review</button><p role="status"></p></form>')+'</section>';
}

export function summarySection(brief) {
  return brief?.text ? '<section class="reader-brief"><h2>Article summary</h2><p>'+escape(brief.text)+
    '</p><small>Summarized from the full article'+(brief.model?' · '+escape(brief.model):'')+'</small></section>' : '';
}

export function sourceArticle(item, back='read', tools='', investigationLinks='') {
  const photo = reviewedImage(item.image);
  const credit = imageCredit(photo);
  const format = back.split('?')[0];
  return '<article class="article-body"><a class="back-link" href="#'+escape(back)+'">Back to '+(format==='home'?'Home':format==='watch'?'Watch':'Read')+'</a><h1>'+escape(item.title)+'</h1>'+investigationLinks+'<p>'+escape(item.attribution || item.author || item.publisher)+'</p>'+
    (photo?.url ? '<figure class="source-photo"><img referrerpolicy="no-referrer" src="'+escape(photo.url)+'" alt="'+escape(photo.title)+'">'+(credit?'<figcaption>'+credit+'</figcaption>':'')+'</figure>' : '')+
    tools+summarySection(item.brief)+'<h2>Full article</h2>'+item.text.split(/\n+/).filter(Boolean).map(p=>'<p>'+escape(p)+'</p>').join('')+
    '<p><a href="'+escape(item.url)+'" target="_blank" rel="noopener noreferrer">Original publication</a> · <a href="'+escape(item.licenseUrl)+'" target="_blank" rel="noopener noreferrer">'+escape(item.licenseName)+'</a></p></article>';
}

export function playSource(link,openDialog) {
  const u=new URL(link);
  let src;
  if (u.hostname==='www.youtube.com' && /^[\w-]{11}$/.test(u.searchParams.get('v') ?? '')) src='https://www.youtube-nocookie.com/embed/'+u.searchParams.get('v');
  if (u.hostname==='www.instagram.com' && /^\/(reel|p)\/[\w-]+\/$/.test(u.pathname)) src=u.origin+u.pathname+'embed/';
  openDialog('Original post',(src?'<iframe class="video-player" title="Publisher post" src="'+escape(src)+'" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>':'')+
    '<a class="text-link" href="'+escape(u.href)+'" target="_blank" rel="noopener noreferrer">Open original post</a>');
}

