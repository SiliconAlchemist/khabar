import {reviewedImage, imageCredit} from '../shared/image-credits.js';
import { renderInvestigation, factChecks } from './src/features/story/investigation/index.js';
import { mountAnalysis } from './src/features/analysis/index.js';
import { icon } from './shared/icons.js';
import { wirePanel, sourceArticle, playSource, sourceCard, investigatedSource, summarySection } from './src/features/wire/index.js';
import { creatorPage } from './src/features/creator/index.js';
import { offersView } from '../shared/investigation-content.js';

const main = document.getElementById('main');
const dialog = document.getElementById('reader-dialog');
let stories = [];
let wireItems = [], wireArticle;
const byId = new Map();
let navigation = 0;
let searchRequest = 0;
const storageKey = 'khabar.reader.v1';
const freshState = () => ({ saved: [], liked: [], comments: {}, history: [] });
function readState() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    return {
      saved: Array.isArray(stored?.saved) ? stored.saved : [],
      liked: Array.isArray(stored?.liked) ? stored.liked : [],
      comments: stored?.comments && typeof stored.comments === 'object' ? stored.comments : {},
      history: Array.isArray(stored?.history) ? stored.history : []
    };
  } catch { return freshState(); }
}
let state = readState();
const feedScroll = new Map();
const feedCounts = new Map();
let feedObserver;
const homeRoutes = new Set(['home','front','watch','read']);
const feedFilters = [['timeline','Has timeline'], ['perspectives','Has perspectives']];
history.scrollRestoration = 'manual';
let noticeTimer;
let currentRoute = '';
let currentFeedKey;
let restoreFilterFocus;
let returnFeed = 'home';
let articleReturn = 'home';
const failedPhotos = new Set();
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { announce('Browser storage is unavailable. Changes will last for this visit.'); return false; }
  return true;
}
function announce(message) {
  const notice = document.getElementById('notice');
  notice.textContent = message;
  notice.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 2400);
}
function esc(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
}
function storyLink(story, view = 'post') {
  return '#story/' + encodeURIComponent(story.id) + '/' + view;
}
function external(url) {
  try { const parsed = new URL(url); return ['http:', 'https:'].includes(parsed.protocol) ? esc(parsed.href) : ''; }
  catch { return ''; }
}
function formattedDate(value, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' }) : '';
}
function sectionLabel(story) {
  return esc(story.section || 'News');
}
function sectionLine(story) {
  return `<div class="story-meta"><span class="desk-name">${sectionLabel(story)}</span>${story.location ? `<span class="meta-sep"></span><span>${esc(story.location)}</span>` : ''}</div>`;
}
function selectedPhoto(story) {
  return (!failedPhotos.has(story.id) && reviewedImage(story.photo)) || reviewedImage(story.image);
}
function storyFigure(story, lazy = true, linked = false) {
  const image = selectedPhoto(story);
  if (!image) return '';
  const text = (image.url === story.photo?.url ? story.photo.caption : story.caption) || image.title;
  const tag = `<img src="${esc(image.url)}" alt="${esc(text)}" data-photo-id="${esc(story.id)}" ${lazy ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async">`;
  const visual = linked ? `<a class="card-photo" href="${storyLink(story)}" aria-label="${esc(story.title)}">${tag}</a>` : tag;
  return `<figure class="credited-image">${visual}<figcaption>${!linked && text !== image.title ? esc(text)+' · ' : ''}${imageCredit(image)}</figcaption></figure>`;
}
function navLink(href, label, selected, glyph = '') {
  return `<a href="#${href}" ${selected ? 'aria-current="page"' : ''}>${glyph ? icon(glyph) : ''}<span>${esc(label)}</span></a>`;
}
function renderHeader(route) {
  const home = homeRoutes.has(route) || route === 'story';
  document.getElementById('masthead').innerHTML = `<div class="header-inner">
    <a href="#home" class="wordmark" aria-label="Khabar home">khabar<span>.</span></a>
    <nav class="desktop-nav" aria-label="Main navigation">
      ${navLink('home', 'Home', home)}${navLink('wire/read', 'Sources', route === 'wire' || route === 'article')}${navLink('saved', 'Saved', route === 'saved')}${navLink('activity', 'Activity', route === 'activity')}
    </nav>
    <div class="header-tools"><a class="head-search" href="#search" aria-label="Search stories">${icon('search')}<span>Search</span><kbd>/</kbd></a>
    <button class="profile" type="button" data-act="profile" aria-label="Open reader menu">${icon('user')}</button></div></div>`;
  document.getElementById('mobile-nav').innerHTML = [
    navLink('home','Home',home,'home'), navLink('search','Search',route === 'search','search'),
    navLink('saved','Saved',route === 'saved','bookmark'), navLink('activity','Activity',route === 'activity','activity')
  ].join('');
}
function actionButton(action, glyph, label, id, pressed = null) {
  const text = {like:'Like',comment:'Comment',save:'Save',share:'Share'}[action];
  return `<button type="button" class="icon-btn" data-act="${action}" data-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}" ${pressed === null ? '' : `aria-pressed="${pressed}"`}>${icon(glyph)}<span>${text}</span></button>`;
}
function storyActions(story) {
  const saved = state.saved.includes(story.id), liked = state.liked.includes(story.id);
  return `<div class="story-actions" aria-label="Reader actions">
    ${actionButton('like','heart',liked ? 'Remove like' : 'Like story',story.id,liked)}
    ${actionButton('comment','comment','Open private comments',story.id)}
    ${actionButton('save','bookmark',saved ? 'Remove saved story' : 'Save story',story.id,saved)}
    ${actionButton('share','share','Share story link',story.id)}
  </div>`;
}
function investigationLinks(story) {
  const links = [
    ['timeline', 'Timeline', story.availability?.timelineEventCount, 'events'],
    ['perspectives', 'Perspectives', story.availability?.perspectiveAngleCount, 'angles']
  ].filter(([view]) => offersView(story.availability, view));
  return links.length ? `<nav class="investigation-links" aria-label="Available investigations">${links.map(([view,label,count,unit]) =>
    `<a href="${storyLink(story,view)}">${icon(view === 'timeline' ? 'clock' : view)}<span>${label} · ${count} ${unit}</span></a>`).join('')}</nav>` : '';
}
function postTools(story) {
  return `<div class="post-tools"><nav class="explore-links" aria-label="Story sources and checks">
    ${[['sources','Sources'],['fact-checks','Fact checks']].map(([view,label]) =>
      `<a href="${storyLink(story,view)}">${icon(view)}<span>${label}</span></a>`).join('')}</nav>${storyActions(story)}</div>`;
}
function byline(story) {
  return `<div class="byline"><span>Source · ${esc(story.publisher)}</span><i></i><time datetime="${esc(story.date)}">${formattedDate(story.date)}</time></div>`;
}
function videoPlayer(story) {
  if (!external(story.video?.url)) return null;
  const input = new URL(story.video.url);
  if (/\.(mp4|webm|ogv)$/i.test(input.pathname)) return { type: 'native', url: input.href };
  const host = input.hostname.replace(/^www\./,'');
  if (host === 'instagram.com' && /^\/reel\/[\w-]+\/?$/.test(input.pathname)) return {type:'instagram'};
  let id;
  if (host === 'youtu.be') id = input.pathname.slice(1);
  if (['youtube.com','m.youtube.com','youtube-nocookie.com'].includes(host)) {
    id = input.searchParams.get('v') || input.pathname.match(/^\/(?:embed|live|shorts)\/([^/]+)/)?.[1];
  }
  if (/^[\w-]{11}$/.test(id || '')) return {type:'youtube',url:'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1'};
  return null;
}
function watchLink(story) {
  const url = external(story.video?.url);
  if (!url) return '';
  const label = esc(story.video.label || 'Watch the report');
  return videoPlayer(story)
    ? `<button type="button" class="watch-link" data-act="video" data-id="${esc(story.id)}">${icon('play')}${label}</button>`
    : `<a class="watch-link" href="${url}" target="_blank" rel="noopener noreferrer">${icon('play')}${label}${icon('external')}</a>`;
}
async function openVideo(story) {
  const player = videoPlayer(story);
  if (!player) return;
  if (player.type === 'instagram') {
    try {
      const response = await fetch('/api/stories/' + encodeURIComponent(story.id) + '/instagram');
      if (!response.ok) throw new Error('Unavailable');
      player.url = (await response.json()).embedUrl;
    } catch {
      openDialog(story.title,'<p>This Reel is currently unavailable.</p><a class="text-link" target="_blank" rel="noopener noreferrer" href="'+external(story.video.url)+'">Open on Instagram</a>');
      return;
    }
  }
  const embed = player.type !== 'native'
    ? `<iframe class="video-player" title="${esc(story.video.label || story.title)}" src="${esc(player.url)}" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`
    : `<video class="video-player" src="${esc(player.url)}" controls autoplay playsinline></video>`;
  openDialog(story.video.label || 'Watch the report',embed + `<a class="text-link" href="${external(story.video.url)}" target="_blank" rel="noopener noreferrer">Open original video ${icon('external')}</a>`);
}
function storyCard(story, mode) {
  return `<article class="story-card">
    ${storyFigure(story,true,true)}
    <div class="card-copy">${sectionLine(story)}<h3><a href="${storyLink(story)}">${esc(story.title)}</a></h3>
    ${investigationLinks(story)}<p>${esc(story.summary)}</p>${byline(story)}
    ${mode === 'watch' ? watchLink(story) : ''}${postTools(story)}</div></article>`;
}
function emptyMessage(title, description, action = true) {
  return `<div class="empty-state"><h2>${esc(title)}</h2><p>${esc(description)}</p>${action ? '<a class="text-link" href="#home">Browse the feed</a>' : ''}</div>`;
}
function feedKey(mode, params) {
  const filters = feedFilters.filter(([view]) => params.get(view) === '1').map(([view]) => view + '=1');
  return (mode === 'front' ? 'home' : mode) + (filters.length ? '?' + filters.join('&') : '');
}
function renderFeed(mode, params) {
  feedObserver?.disconnect();
  const key = feedKey(mode, params);
  const selected = feedFilters.filter(([view]) => params.get(view) === '1');
  const reportsByUrl=new Map(wireItems.map(item=>[item.url,item]));
  const edition = stories.map(story => ({
    story, title:story.title, publisher:story.publisher, desk:story.section, url:story.url,
    textId:story.editorial?.automated && !story.editorial.basis && reportsByUrl.get(story.url)?.textId,
    format:mode !== 'read' && story.video?.url ? 'watch' : 'read', publishedAt:story.date,
    image:(mode !== 'read' && reviewedImage(story.video?.poster)) || selectedPhoto(story)
  }));
  const used = new Set();
  const groups = new Map();
  const eligible = edition.filter(item => mode === 'home' || item.format === mode);
  const editionUrls = new Set(eligible.map(item => item.url));
  const candidates = eligible.concat(wireItems.filter(item => !editionUrls.has(item.url) &&
    item.format !== 'material' && (mode === 'home' || item.format === mode)));
  const timestamp = item => Date.parse(item.publishedAt) || item.discoveredAt || 0;
  candidates.sort((a,b) => timestamp(b) - timestamp(a));
  for (const item of candidates) {
    if (!selected.every(([view]) => offersView((item.story ?? item).availability, view))) continue;
    if (used.has(item.url)) continue;
    used.add(item.url);
    const bucket = groups.get(item.publisher) ?? [];
    bucket.push(item);
    groups.set(item.publisher,bucket);
  }
  // Mix publishers across the stream, keeping the newest report first within each publisher.
  const items = [];
  while (groups.size) {
    for (const [publisher, bucket] of groups) {
      items.push(bucket.shift());
      if (!bucket.length) groups.delete(publisher);
    }
  }
  main.innerHTML = `<section class="home-stream" aria-label="Home feed">
    <header class="feed-nav"><h1>Home</h1><nav aria-label="Feed format">
      ${navLink(feedKey('home',params),'All',mode==='home')}${navLink(feedKey('watch',params),'Watch',mode==='watch')}${navLink(feedKey('read',params),'Read',mode==='read')}${navLink('investigations','Investigations',false)}
    </nav><div class="feed-filters" role="group" aria-label="Filter by investigation">
      ${feedFilters.map(([view,label]) => `<button type="button" data-act="filter-feed" data-view="${view}" aria-pressed="${params.get(view) === '1'}">${label}</button>`).join('')}
    </div></header>
    ${items.length ? '<button class="feed-more text-link" type="button">Load more stories</button>' :
      selected.length ? `<div class="empty-state"><h2>No matching reports</h2><p>Try changing the investigation filters.</p><a class="text-link" href="#${mode}">Clear filters</a></div>`
        : emptyMessage('No reports yet','New reports will appear here.',false)}</section>`;
  const more = main.querySelector('.feed-more');
  if (!more) return;
  let shown = 0;
  function append(count) {
    const end = Math.min(shown + count, items.length);
    more.insertAdjacentHTML('beforebegin', items.slice(shown,end).map((item,i) => feedPost(item,shown+i)).join(''));
    shown = end;
    feedCounts.set(key, shown);
    if (shown === items.length) {
      feedObserver?.disconnect();
      more.remove();
    }
  }
  append(feedCounts.get(key) || 16);
  if (!more.isConnected) return;
  more.addEventListener('click', () => append(16));
  if ('IntersectionObserver' in window) {
    feedObserver = new IntersectionObserver(entries => {
      if (more.isConnected && entries.some(entry => entry.isIntersecting)) append(16);
    }, {rootMargin:'500px'});
    feedObserver.observe(more);
  }
}

function instagramFrame(url,title) {
  return `<div class="ig-frame"><iframe loading="lazy" src="${external(url)}embed/" title="${esc(title)}" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`;
}

function feedPost(item,index,detail=false) {
  const {story,publisher,title} = item;
  const image = reviewedImage(item.image);
  const card = story || sourceCard(item);
  const watch = item.format === 'watch';
  const link = detail ? external(item.url) : storyLink(card);
  const attrs = link.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"';
  const play = story ? 'data-act="video" data-id="'+esc(story.id)+'"' : 'data-source-play="'+esc(item.url)+'"';
  const playable = watch && (!story || videoPlayer(story));
  const frameLink = story && watch ? external(story.video.url) : link;
  const frame = playable ? '<button class="post-frame" type="button" '+play+' aria-label="Play '+esc(title)+'">' :
    '<a class="post-frame" href="'+frameLink+'"'+(frameLink.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"')+' aria-label="'+esc(title)+'">';
  const initials = (publisher || 'Khabar').split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('');
  const palette = Array.from(publisher || '').reduce((sum,char) => sum + char.codePointAt(0),0) % 4;
  const cover = `<span class="publisher-cover cover-${palette}" aria-hidden="true"><span>${esc(initials)}</span><strong>${esc(publisher)}</strong><small>Publisher cover</small></span>`;
  const photo = image?.url ? `<img class="post-image" src="${esc(image.url)}" alt="${esc(image.title)}" ${index===0?'fetchpriority="high"':'loading="lazy"'} decoding="async" referrerpolicy="no-referrer">` : '';
  const instagram = ['reel','instagram'].includes(item.kind);
  const visual = instagram && !photo
    ? instagramFrame(item.url,title)
    : frame + cover + photo + (watch ? '<span class="play-stamp">'+icon('play')+'</span>' : '') + (playable ? '</button>' : '</a>');
  const mediaCredit = image ? `<figcaption>${imageCredit(image)}</figcaption>` : '';
  const source = ['instagram','reel'].includes(item.kind) ? 'Instagram' : item.kind==='youtube' ? 'YouTube' : '';
  return `<article class="feed-post"><header><span class="post-publisher">${esc(publisher)}</span>
    <small>${esc([item.desk,source,formattedDate(item.publishedAt)].filter(Boolean).join(' · '))}</small></header>
    <figure ${instagram ? 'data-instagram="'+esc(item.url)+'"' : ''}>${visual}${mediaCredit}</figure>
    <h2><a href="${link}"${attrs}>${esc(title)}</a></h2>
    ${investigationLinks(card)}
    ${story ? '<p>'+esc(story.summary)+'</p>' : ''}
    ${!detail && (item.textId || item.hasSummary) ? '<a class="text-link" href="'+storyLink(card)+'">'+(item.textId?'Read full article':'Read summary')+'</a>' : ''}
    ${detail && item.brief ? summarySection(item.brief) : ''}
    ${postTools(card)}
    ${!story ? '<a class="text-link original-report" href="'+external(item.url)+'" target="_blank" rel="noopener noreferrer">Open original report '+icon('external')+'</a>' : ''}
    </article>`;
}
function storyPage(story) {
  return `<article class="story-page">
    <a class="back-link" href="#${returnFeed}">${icon('back')}${returnFeed.split('?')[0] === 'watch' ? 'Watch' : returnFeed.split('?')[0] === 'read' ? 'Read' : 'Home'}</a>
    <header>${sectionLine(story)}<h1>${esc(story.title)}</h1>${investigationLinks(story)}<p class="story-summary">${esc(story.summary)}</p>${byline(story)}</header>
    ${storyFigure(story,false)}
    ${postTools(story)}
    <div class="article-body">${(story.body || []).map(line => `<p>${esc(line)}</p>`).join('')}
      ${story.assessments?.length ? '<h2>Fact checks</h2>'+factChecks(story) : ''}
    ${story.primaryArticle ? '<a class="text-link" href="'+storyLink({id:'source:'+story.url})+'">Read full article from '+esc(story.publisher)+'</a>' : ''}
    ${story.editorial?.basis==='headlines' && story.memberReports?.length ? '<h2>Read the reporting</h2><ul>'+story.sources.filter(s=>story.memberReports.includes(s.url)).map(s=>
      '<li><a href="'+storyLink({id:'source:'+s.url})+'">'+esc(s.title)+'</a> · '+esc(s.publisher)+'</li>').join('')+'</ul>' : ''}
    <div class="reading-links">${watchLink(story)}${external(story.url) ? `<a class="text-link" href="${external(story.url)}" rel="noopener noreferrer" target="_blank">Open original reporting ${icon('external')}</a>` : ''}</div></div>
    </article>`;
}
function renderCollection(title, items, description, emptyTitle, emptyDescription) {
  main.innerHTML = `<section class="collection"><header class="collection-head">${currentRoute === 'investigations' ? '<a class="back-link" href="#home">Back to feed</a>' : ''}<h1>${title}<span class="title-period">.</span></h1><p>${esc(description)}</p></header>${items.length ? `<div class="card-grid">${items.map(story => storyCard(story,'read')).join('')}</div>` : emptyMessage(emptyTitle,emptyDescription)}</section>`;
}
function renderActivity() {
  const latest = state.history.map(item => ({ ...item, story: byId.get(item.id) })).filter(item => item.story);
  main.innerHTML = `<section class="collection"><header class="collection-head"><h1>Activity<span class="title-period">.</span></h1><p>Your reading history on this device.</p></header>${latest.length ? `<div class="activity-list">${latest.map(({story,at}) => `<article><span class="activity-icon">${icon('clock')}</span><div>${sectionLine(story)}<h2><a href="${storyLink(story)}">${esc(story.title)}</a></h2><small>Opened ${esc(formattedDate(at))}</small></div>${storyFigure(story,true,true)}</article>`).join('')}</div>` : emptyMessage('Your reading history starts here','Open a report to find it here again.')}</section>`;
}
function renderSearch(query) {
  main.innerHTML = `<section class="collection"><header class="collection-head"><h1>Search<span class="title-period">.</span></h1></header><div class="search-field">${icon('search')}<input id="story-search" type="search" aria-label="Search the newsroom" placeholder="Search stories, sources or topics" value="${esc(query)}"></div><div id="search-results"></div></section>`;
  showResults(query);
}
async function showResults(query) {
  const target = document.getElementById('search-results');
  const ticket = ++searchRequest;
  try {
    const term = query.trim().toLowerCase();
    const matching = term ? (await fetchEdition('/api/feed?q=' + encodeURIComponent(query))).stories : [...stories];
    if (ticket !== searchRequest || !target.isConnected) return;
    if (term) {
      const urls = new Set(matching.map(story=>story.url));
      for (const item of wireItems) {
        if (item.format !== 'material' && !urls.has(item.url) &&
            [item.title,item.publisher,item.desk].some(value=>value?.toLowerCase().includes(term)))
          matching.push(sourceCard(item));
      }
    }
    for (const card of matching) byId.set(card.id, card);
    target.innerHTML = `<p class="search-count" role="status">${matching.length} ${matching.length === 1 ? 'story' : 'stories'}</p>${matching.length ? `<div class="card-grid">${matching.map(story => storyCard(story,'read')).join('')}</div>` : emptyMessage('No matching stories','Try another topic, place or publisher.',false)}`;
  } catch {
    if (ticket === searchRequest && target.isConnected) target.innerHTML = retryMessage();
  }
}
const previousVisits = new Map();
function recordOpen(story) {
  if (!previousVisits.has(story.id)) previousVisits.set(story.id,state.history.find(item=>item.id===story.id)?.at);
  if (state.history[0]?.id === story.id) return;
  state.history = [{id: story.id,at: new Date().toISOString()}, ...state.history.filter(item => item.id !== story.id)].slice(0,100);
  persist();
}
function footer() {
  return '<footer class="edition-footer"><a class="footer-brand" href="#home">khabar<span>.</span></a><a href="#analyze">Analyze a source</a></footer>';
}
async function fetchEdition(path) {
  const response = await fetch(path);
  if (!response.ok) throw Object.assign(new Error('Edition request failed'), { status: response.status });
  return response.json();
}
function retryMessage() {
  return '<div class="empty-state" role="status"><h2>Couldn’t load the edition</h2><button type="button" class="text-link" data-act="retry">Try again</button></div>';
}
let atlas;
async function navigate(moveFocus = false) {
  atlas?.dispose(); atlas = undefined;
  feedObserver?.disconnect();
  const ticket = ++navigation;
  const [route, slug] = location.hash.slice(1).split('?')[0].split('/');
  if (currentFeedKey) {
    feedScroll.set(currentFeedKey,window.scrollY);
    returnFeed = currentFeedKey;
    currentFeedKey = undefined;
  }
  if (route === 'article') articleReturn = currentRoute === 'wire' ? 'wire/read' : returnFeed;
  if (dialog.open) dialog.close();
  renderHeader(route || 'home');
  main.setAttribute('aria-busy', 'true');
  main.innerHTML = '<p role="status">Loading…</p>';
  try {
    if (route === 'article' && slug) {
      const result = await fetchEdition('/api/wire/'+encodeURIComponent(slug));
      if (ticket !== navigation) return;
      wireArticle = result;
      const card = sourceCard(result);
      byId.set(card.id,card);
      recordOpen(card);
    } else if (route === 'wire') {
      const result = await fetchEdition('/api/wire');
      if (ticket !== navigation) return;
      wireItems = result.items;
    } else if (route === 'story' && slug) {
      const id = decodeURIComponent(slug);
      const story = id.startsWith('source:')
        ? investigatedSource(await fetchEdition('/api/report?url='+encodeURIComponent(id.slice(7))))
        : await fetchEdition('/api/stories/' + slug);
      if (!id.startsWith('source:') && story.editorial?.automated && !story.editorial.basis && story.url) {
        const report=await fetchEdition('/api/report?url='+encodeURIComponent(story.url))
          .catch(error=>{ if (error.status===404) return null; throw error; });
        if (report?.article && story.sources?.length===1) story.article=report.article;
        else if (report?.article) story.primaryArticle=report.article;
      }
      if (ticket !== navigation) return;
      byId.set(story.id, story);
    } else if (route === 'investigations') {
      const edition = await fetchEdition('/api/investigations');
      if (ticket !== navigation) return;
      stories = [...edition.stories,...edition.reports.map(sourceCard)];
      for (const card of stories) byId.set(card.id, card);
    } else if (['', 'home', 'front', 'read','watch', 'search', 'saved', 'activity'].includes(route)) {
      const [edition,wire] = await Promise.all([fetchEdition('/api/feed'),fetchEdition('/api/wire')]);
      if (ticket !== navigation) return;
      stories = edition.stories;
      wireItems = wire.items;
      byId.clear();
      for (const item of wireItems) {
        const card = sourceCard(item);
        byId.set(card.id,card);
      }
      for (const card of stories) byId.set(card.id, card);
    }
    if (ticket === navigation) render(moveFocus);
  } catch (error) {
    if (ticket !== navigation) return;
    main.innerHTML = error.status === 404 && route === 'story'
      ? emptyMessage('Story unavailable','Browse the current edition to find a report.') : retryMessage();
    document.title = 'Khabar';
  } finally {
    if (ticket === navigation) main.removeAttribute('aria-busy');
  }
}
function render(moveFocus = false) {
  if (dialog.open) dialog.close();
  const hash = location.hash.slice(1);
  const [path, search = ''] = hash.split('?');
  const [route, id, view = 'post'] = (path || 'home').split('/');
  const params = new URLSearchParams(search);
  currentRoute = route;
  currentFeedKey = homeRoutes.has(route) ? feedKey(route, params) : undefined;
  renderHeader(route);
  let title;
  switch (route) {
    case 'front': case 'home': case 'read': case 'watch':
      renderFeed(route === 'front' ? 'home' : route, params);
      title = route === 'watch' ? 'Watch' : route === 'read' ? 'Read' : 'Home'; break;
    case 'wire': main.innerHTML = wirePanel(wireItems,id || 'read',false,investigationLinks); title='From the sources'; break;
    case 'article': {
      const card = sourceCard(wireArticle);
      main.innerHTML = sourceArticle(wireArticle,articleReturn,postTools(card),investigationLinks(card));
      title = wireArticle.title; break;
    }
    case 'creator': main.innerHTML='<div id="creator-desk"></div>'; creatorPage(main.firstElementChild); title='Creator desk'; break;
    case 'saved':
      renderCollection('Saved', state.saved.map(id => byId.get(id)).filter(Boolean),'Your reading list on this device.','Your reading list is empty','Use the bookmark on a story to save it here.'); title = 'Saved'; break;
    case 'investigations':
      renderCollection('Investigations', stories, 'Follow the timeline, compare perspectives and inspect the sources behind each story.', 'No published investigations yet', 'Published stories will appear here.');
      title = 'Investigations'; break;
    case 'activity': renderActivity(); title = 'Activity'; break;
    case 'search': renderSearch(new URLSearchParams(search).get('q') || ''); title = 'Search'; break;
    case 'analyze': main.innerHTML = ''; mountAnalysis(main); title = 'Analyze a source'; break;
    case 'story': {
      let story;
      try { story = byId.get(decodeURIComponent(id)); } catch { /* malformed link */ }
      if (!story || !['post','timeline','perspectives','sources','fact-checks'].includes(view)) {
        main.innerHTML = emptyMessage('Story unavailable','Browse the current edition to find a report.'); title = 'Story unavailable'; break;
      }
      recordOpen(story);
      const available = offersView(story.availability, view);
      if (!available) history.replaceState(history.state,'',storyLink(story));
      if (view !== 'post' && available) main.innerHTML = renderInvestigation(story,view);
      else if (story.article) main.innerHTML = sourceArticle(story.article,returnFeed,postTools(story),investigationLinks(story));
      else if (story.item) main.innerHTML = `<section class="home-stream"><a class="back-link" href="#${returnFeed}">${icon('back')}Back to feed</a>${feedPost({...story.item,brief:story.brief},0,true)}</section>`;
      else main.innerHTML = storyPage(story);
      title = story.shortTitle || story.title; break;
    }
    default: main.innerHTML = emptyMessage('Page unavailable','Browse the current edition to continue.'); title = 'Page unavailable';
  }
  main.insertAdjacentHTML('beforeend', footer());
  const section = main.querySelector('.ix');
  if (section?.querySelector('.sky,.ix-timeline')) {
    import('./ui/atlas.js').then(({mount}) => {
      if (section.isConnected) {atlas?.dispose(); atlas = mount(section, previousVisits.get(decodeURIComponent(location.hash.split('/')[1])));}
    }).catch(() => section.classList.add('atlas-unavailable'));
  }
  document.title = title + ' · Khabar';
  if (moveFocus) {
    window.scrollTo(0,currentFeedKey ? feedScroll.get(currentFeedKey) ?? 0 : 0);
    const filter = currentFeedKey && restoreFilterFocus ?
      main.querySelector(`.feed-filters [data-view="${restoreFilterFocus}"]`) : null;
    restoreFilterFocus = undefined;
    if (filter) filter.focus({preventScroll:true});
    else if (route === 'search') document.getElementById('story-search')?.focus({preventScroll:true});
    else main.focus({preventScroll:true});
  }
}
function openDialog(title, contents) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-btn" type="button" data-act="close" aria-label="Close dialog">${icon('close')}</button></div>${contents}`;
  if (!dialog.open) dialog.showModal();
}
function openNotes(story) {
  const notes = Array.isArray(state.comments[story.id]) ? state.comments[story.id] : [];
  openDialog('Comments', `<p class="dialog-story">${esc(story.shortTitle || story.title)}</p><div class="notes-list">${notes.map(note => `<article><p>${esc(note.text)}</p><small>${esc(formattedDate(note.at))}</small></article>`).join('')}</div><form id="note-form" data-id="${esc(story.id)}"><label for="new-note">Add a private comment</label><textarea id="new-note" name="note" rows="3" maxlength="2000" required></textarea><p class="storage-hint">Saved on this device.</p><button class="primary-btn">Save comment</button></form>`);
}
function toggleStory(action, story) {
  const key = action === 'save' ? 'saved' : 'liked';
  const adding = !state[key].includes(story.id);
  state[key] = adding ? [story.id, ...state[key]] : state[key].filter(id => id !== story.id);
  const stored = persist();
  if (currentRoute === 'saved' && action === 'save') render();
  else {
    for (const button of document.querySelectorAll(`button[data-act="${action}"]`)) {
      if (button.dataset.id !== story.id) continue;
      const label = action === 'save' ? (adding ? 'Remove saved story' : 'Save story') : (adding ? 'Remove like' : 'Like story');
      button.setAttribute('aria-pressed', String(adding)); button.setAttribute('aria-label',label); button.title = label;
    }
  }
  if (stored) announce(action === 'save' ? (adding ? 'Story saved' : 'Story removed from saved') : (adding ? 'Story liked' : 'Like removed'));
}
async function shareStory(story) {
  const url = new URL(storyLink(story), location.href).href;
  try {
    if (navigator.share) { await navigator.share({title: story.title,url}); return; }
    await navigator.clipboard.writeText(url);
    announce('Story link copied');
  } catch (error) {
    if (error.name === 'AbortError') return;
    openDialog('Share story', `<label for="share-url">Story link</label><input id="share-url" readonly value="${esc(url)}">`);
    dialog.querySelector('input')?.select();
  }
}
document.addEventListener('click', event => {
  const player = event.target.closest('[data-source-play]');
  if (player) { playSource(player.dataset.sourcePlay,openDialog); return; }
  const skip = event.target.closest('.skip-link');
  if (skip) { event.preventDefault(); main.focus(); return; }
  const button = event.target.closest('button[data-act]');
  if (!button) { if (event.target === dialog) dialog.close(); return; }
  const story = byId.get(button.dataset.id);
  switch (button.dataset.act) {
    case 'filter-feed': {
      const mode = currentRoute;
      const view = button.dataset.view;
      const params = new URLSearchParams(location.hash.split('?')[1]);
      if (params.get(view) === '1') params.delete(view);
      else params.set(view, '1');
      restoreFilterFocus = view;
      location.hash = feedKey(mode, params);
      break;
    }
    case 'retry': navigate(true); break;
    case 'profile': openDialog('Reader menu', `<p>English-language reporting for readers aged 18 to 29.</p><div class="reader-menu">${navLink('saved','Saved stories',false,'bookmark')}${navLink('activity','Reading history',false,'activity')}${navLink('wire/read','Browse sources',false,'sources')}${navLink('creator','Creator desk',false,'user')}${navLink('analyze','Analyze a source',false,'sources')}</div>`); break;
    case 'close': dialog.close(); break;
    case 'comment': if (story) openNotes(story); break;
    case 'video': if (story) openVideo(story); break;
    case 'like': case 'save': if (story) toggleStory(button.dataset.act,story); break;
    case 'share': if (story) shareStory(story); break;
  }
});
document.addEventListener('error', event => {
  const image = event.target;
  if (image.matches?.('.source-photo img')) {
    image.closest('figure').remove();
    return;
  }
  if (image.matches?.('.post-image')) {
    const figure = image.closest('figure');
    if (figure?.dataset.instagram) {
      figure.innerHTML = instagramFrame(figure.dataset.instagram,figure.closest('article').querySelector('h2').textContent);
      return;
    }
    figure?.querySelector('figcaption')?.remove();
    image.remove();
    return;
  }
  if (!image.matches?.('img[data-photo-id]')) return;
  const figure = image.closest('figure');
  const story = byId.get(image.dataset.photoId);
  if (story && image.getAttribute('src') === story.photo?.url && story.image !== story.photo.url && reviewedImage(story.image)) {
    failedPhotos.add(story.id);
    figure.outerHTML = storyFigure(story, image.loading === 'lazy', Boolean(image.closest('.card-photo')));
  } else {
    figure?.remove();
  }
},true);
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren();
});
dialog.addEventListener('click', event => { if (event.target.closest('a[href^="#"]')) dialog.close(); });
document.addEventListener('submit', async event => {
  if (event.target.id === 'source-submit') {
    event.preventDefault();
    const form=event.target, status=form.querySelector('[role="status"]'), button=form.querySelector('button');
    const url=form.querySelector('input').value.trim();
    if (form.dataset.lastUrl!==url) {
      form.dataset.lastUrl=url;
      form.dataset.key=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    }
    button.disabled=true;
    try {
      const response=await fetch('/api/submissions',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':form.dataset.key},body:JSON.stringify({url})});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error || 'Submission failed');
      status.textContent='Submitted for review. Receipt '+data.receipt;
      form.reset();
    } catch(error) { status.textContent=error.message; }
    finally {button.disabled=false;}
    return;
  }
  if (event.target.id !== 'note-form') return;
  event.preventDefault();
  const story = byId.get(event.target.dataset.id);
  const input = event.target.elements.note;
  const text = input.value.trim();
  if (!story || !text) { input.focus(); return; }
  state.comments[story.id] = [...(state.comments[story.id] || []), {text,at:new Date().toISOString()}];
  const stored = persist(); openNotes(story);
  if (stored) announce('Comment saved');
  dialog.querySelector('textarea')?.focus();
});
document.addEventListener('input', event => {
  if (event.target.id !== 'story-search') return;
  const query = event.target.value;
  history.replaceState(null,'','#search' + (query ? '?q=' + encodeURIComponent(query) : ''));
  showResults(query);
});
document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, textarea, [contenteditable="true"]') || dialog.open) return;
  event.preventDefault();
  if (currentRoute === 'search') document.getElementById('story-search')?.focus();
  else location.hash = 'search';
});
window.addEventListener('hashchange', () => {
  if (atlas?.base === location.hash.split('?')[0]) atlas.sync();
  else navigate(true);
});
window.addEventListener('storage', event => { if (event.key === storageKey) { state = readState(); if (!dialog.open) navigate(); } });
navigate();
