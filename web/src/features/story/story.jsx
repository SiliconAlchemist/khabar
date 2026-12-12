import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, BookOpen, Check, Plus } from 'lucide-react';
import { materialFigure } from './investigation/sources.js';
import { factChecks } from './investigation/fact-checks.js';
import { perspectiveGroups, timelineEvents, offersView } from '../../../../shared/investigation-content.js';
import { reviewedImage, imageCredit } from '../../../../shared/image-credits.js';
import { date, eventKey, postUrl, queryRoute, topic, videoOf } from '../../app/model.js';
import { detail, request } from '../../api/reader.js';
import { Actions, Back, Byline, ContextLinks, Empty, External, Media, Tabs, useReader } from '../../components/controls.jsx';
function FollowStory({
  post
}) {
  const {
      user,
      followStory
    } = useReader(),
    id = post.coverage?.id || post.id,
    active = user.following.includes(id);
  return <button className="button" aria-pressed={active} onClick={() => followStory({
    ...post,
    id
  })}>
    {active ? <Check /> : <Plus />}
    {active ? 'Following story' : 'Follow story'}
  </button>;
}
export function Evidence({
  post
}) {
  return <>
    <small className="eyebrow">Source material</small>
    <h2>Inspect the evidence.</h2>
    <p>Original records linked to the events and claims they support.</p>
    {(post.sources || []).filter(s => s.kind !== 'Reporting').slice(0, 4).map((s, i) => <section className="rail-section" key={i}>
      <h3>{s.title}</h3>
      <small>{[s.kind, s.publisher].filter(Boolean).join(' · ')}</small>
      <External href={s.url}>Open source</External>
    </section>)}
    <a href={postUrl(post.id, 'sources')}>All source material →</a>
    <a className="button" href={postUrl(post.id, 'fact-checks')}>View claim assessment</a>
  </>;
}
function Records({
  post
}) {
  const [kind, setKind] = useState('');
  const all = post.sources || [];
  const materials = all.filter(s => s.kind !== 'Reporting');
  const reports = all.filter(s => s.kind === 'Reporting');
  const kinds = [...new Set(materials.map(s => s.kind || 'Document'))];
  const entries = materials.filter(s => !kind || (s.kind || 'Document') === kind);
  return <section className="records stack">
    {kinds.length > 1 && <label>Material type <select value={kind} onChange={e => setKind(e.target.value)}>
        <option value="">All types</option>
        {kinds.map(k => <option key={k}>{k}</option>)}
      </select></label>}
    {entries.map((s, i) => {
      const events = (post.timeline || []).filter(e => [e.url, e.materialUrl].includes(s.url));
      return <article className="record" key={s.url + i}>
      <small className="eyebrow">{s.kind || 'Document'}</small>
      <h2>{s.title}</h2>
      <small>{s.publisher}</small>
      <p>{s.detail}</p>
      {(s.preview || s.file || ['Video', 'Footage'].includes(s.kind)) && <section dangerouslySetInnerHTML={{
          __html: materialFigure(s)
        }} />}
      {post.availability?.hasTimeline && events.map(e => <a key={eventKey(e)} href={postUrl(post.id, 'timeline') + '?event=' + encodeURIComponent(eventKey(e))}>Linked event · {e.title}</a>)}
      <External href={s.url}>Open original source</External>
    </article>;
    })}
    {!materials.length && <Empty title="No original material linked yet" />}
    {reports.length > 0 && <section>
      <h2>Related reporting</h2>
      {reports.map((s, i) => <p key={s.url + i}><External href={s.url}>{s.title}</External></p>)}
    </section>}
  </section>;
}
function reportEvent(post, events) {
  const linkedView = post.perspectives?.find(view => view.url === post.url && view.eventId);
  const cited = events.filter(event => event.url === postUrl(post.id) || post.url && event.url === post.url);
  return events.find(event => linkedView && event.id === linkedView.eventId) ||
    cited.find(event => event.date === String(post.date).slice(0, 10)) || cited.at(-1);
}

function relatesToEvent(entry, event) {
  if (!event) return false;
  return entry.eventId ? entry.eventId === event.id : Boolean(event.url && entry.url === event.url);
}

function EventDetail({ item, post, compare }) {
  const material = post.sources?.find(source => source.url === item.materialUrl);
  const photo = reviewedImage(item.image) || reviewedImage(material?.preview);
  return <section className="event-expanded">
    {item.detail && <p>{item.detail}</p>}
    {photo && <figure>
      <img loading="lazy" src={photo.url} alt={photo.title} />
      <figcaption dangerouslySetInnerHTML={{ __html: imageCredit(photo) }} />
    </figure>}
    <External href={item.url}>{item.publisher || 'Supporting report'}</External>
    {material && material.url !== item.url && <External href={material.url}>{material.title}</External>}
    {post.availability?.hasPerspectives && post.perspectives.some(entry => relatesToEvent(entry, item)) &&
      <button onClick={compare}>Compare reporting on this event <ArrowRight /></button>}
  </section>;
}

function Timeline({ post, events, active, previous, compare }) {
  const { route, go } = useReader();
  const selected = active || events[0];
  const list = useRef(null);
  const requested = route.params.get('event');
  const reveal = () => list.current?.querySelector('[data-current-event="true"] > button')?.scrollIntoView({ block: 'nearest' });
  const select = event => {
    const key = eventKey(event);
    if (key === requested) reveal();
    else go(queryRoute(route.path, route.params, { event: key }), { replace: true, keep: true });
  };
  useEffect(() => {
    if (active && (requested || active !== events[0])) {
      reveal();
    }
  }, [requested, active]);
  if (!selected) return <Empty title="No events available" />;
  const months = events.filter((event, index) => !index || event.date.slice(0, 7) !== events[index - 1].date.slice(0, 7));
  const firstNew = previous && events.find(event => !previous.includes(eventKey(event)));
  const publicationDates = (post.coverage?.editorial || post.editorial)?.basis === 'headlines';
  return <section className="timeline">
    <header className="spread">
      <small className="eyebrow">{events.length} {publicationDates ? 'reports by publication date' : 'events in chronological order'}</small>
      <button onClick={() => select(events[events.length - 1])}>Jump to latest <ArrowDown /></button>
    </header>
    {months.length > 1 && <nav className="chips month-rail" aria-label="Jump to month">{months.map(event =>
      <button key={event.date} aria-pressed={event.date.slice(0, 7) === selected.date.slice(0, 7)} onClick={() => select(event)}>
        {date(event.date).split(' ').slice(1).join(' ')}
      </button>)}</nav>}
    <ol className="event-list" ref={list}>{events.map(event => {
      const current = event === selected;
      return <li key={eventKey(event)} data-current-event={current}>
        {event === firstNew && <small className="eyebrow">New since your last visit</small>}
        <button aria-expanded={current} onClick={() => select(event)}>
          <small>{date(event.date)}</small>
          <strong>{event.title}</strong>
        </button>
        {current && <EventDetail item={event} post={post} compare={() => compare(event)} />}
      </li>;
    })}</ol>
  </section>;
}

function Perspectives({ post, active }) {
  const { route, go } = useReader();
  const groups = perspectiveGroups(post.perspectives);
  const requested = route.params.get('angle');
  const angle = groups.find(group => group.label === requested || group.entries.some(entry => entry.label === requested));
  const related = groups.flatMap(group => {
    const entries = group.entries.filter(entry => relatesToEvent(entry, active) || entry.url === post.url && !active);
    return entries.length ? [{ ...group, entries }] : [];
  });
  const focused = !angle && related.length > 0 && route.params.get('scope') !== 'all';
  const visible = angle ? [angle] : focused ? related : groups;
  const setScope = scope => go(queryRoute(route.path, route.params, { angle: '', scope }), { replace: true, keep: true });
  return <section className="angles">
    {related.length > 0 && <nav className="chips" aria-label="Reporting scope">
      <button aria-pressed={focused} onClick={() => setScope('')}>{active ? 'This event' : 'This post'}</button>
      <button aria-pressed={!focused && !angle} onClick={() => setScope('all')}>Whole story</button>
    </nav>}
    {focused && active && <h2>{active.title}</h2>}
    {angle && <button className="back" onClick={() => setScope('all')}>Show all perspectives</button>}
    <section className="angle-comparison" aria-label="Reporting perspectives">{visible.map(group => <section key={group.label} className="angle-group">
      <h2>{group.label}</h2>
      {group.entries.map((entry, index) => <article key={index}>
        <small>{[entry.publisher, date(entry.date)].filter(Boolean).join(' · ')}</small>
        {entry.headline && entry.headline !== group.label && <h3>{entry.headline}</h3>}
        {entry.detail && <p>{entry.detail}</p>}
        <External href={entry.url}>Read supporting report</External>
      </article>)}
    </section>)}</section>
  </section>;
}
function Report({ post, children }) {
  const {
      origin,
      viewerIds,
      go
    } = useReader(),
    article = post.article,
    ids = viewerIds(),
    i = ids.indexOf(post.id);
  const touch = useRef(null);
  const advance = delta => {
    if (ids[i + delta]) go(postUrl(ids[i + delta]), {
      replace: true
    });
  };
  return <article className="post-reader" onTouchStart={e => {
    touch.current = [e.touches[0].clientX, e.touches[0].clientY];
  }} onTouchEnd={e => {
    if (!touch.current || i < 0) return;
    const dx = e.changedTouches[0].clientX - touch.current[0],
      dy = e.changedTouches[0].clientY - touch.current[1];
    if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) advance(dx < 0 ? 1 : -1);
    touch.current = null;
  }}>
    {children}
    <Media key={post.id} post={post} watch={Boolean(videoOf(post))} reader />
    {post.summary && <p className="lead">{post.summary}</p>}
    {(article?.brief || post.brief)?.text && <section>
      <h2>Article summary</h2>
      <p>{(article?.brief || post.brief).text}</p>
    </section>}
    <section className="prose">{(article?.text?.split(/\n+/) || post.body || []).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</section>
    {article && <p>
      <small>{article.attribution || article.author || article.publisher} · </small>
      <External href={article.licenseUrl}>{article.licenseName}</External>
    </p>}
    {post.primaryArticle && <a href={postUrl('source:' + post.url)}>Read the full article →</a>}
    {post.editorial?.basis === 'headlines' && post.memberReports?.length > 0 && <section>
      <h2>Read the reporting</h2>
      {post.sources?.filter(s => post.memberReports.includes(s.url)).map(s => <a className="list-row" key={s.url} href={postUrl('source:' + s.url)}>
        {s.title}
        <ArrowRight />
      </a>)}
    </section>}
    {post.assessments?.length > 0 && <section className="stack">
      <h2>Claims in this report</h2>
      {post.assessments.map((assessment, i) => <a key={i} href={postUrl(post.id, 'fact-checks') + '?claim=' + i}>{assessment.claim} →</a>)}
    </section>}
    <External href={post.url}>Read original reporting</External>
    <Actions post={post} />
    {(!post.item || post.coverage?.id) && <section className="wider">
      <small className="eyebrow">The wider story</small>
      <h2>{post.coverage?.title || post.shortTitle || post.title}</h2>
      <FollowStory post={post} />
    </section>}
    <nav className="chips">
      <a className="button" href={postUrl(post.id, 'sources')}>Source material</a>
      <a className="button" href={postUrl(post.id, 'fact-checks')}>Claim assessment</a>
    </nav>
    {i >= 0 && origin && <nav className="spread">
      <button disabled={i === 0} onClick={() => advance(-1)}>Previous post</button>
      <small>{i + 1} of {ids.length}</small>
      <button disabled={i === ids.length - 1} onClick={() => advance(1)}>Next post →</button>
    </nav>}
  </article>;
}
export function Story() {
  const {
      route,
      go,
      user,
      update,
      restore
    } = useReader(),
    {
      id,
      view,
      page
    } = route;
  const [result, setResult] = useState(null),
    [tries, retry] = useState(0);
  const previous = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    const task = page === 'article' ? request('/api/wire/' + encodeURIComponent(id), {
      signal: controller.signal
    }).then(article => ({
      ...article,
      id: 'source:' + article.url,
      article
    })) : detail(id, controller.signal);
    task.then(post => {
      if (!controller.signal.aborted) setResult({
        id,
        page,
        post
      });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({
        id,
        page,
        error
      });
    });
    return () => controller.abort();
  }, [id, page, tries]);
  const post = result?.id === id && result?.page === page && result.post;
  const events = useMemo(() => timelineEvents(post?.timeline), [post]);
  const requested = route.params.get('event');
  const active = post && (events.find(event => eventKey(event) === requested) || reportEvent(post, events));
  useEffect(() => {
    if (!post) return;
    update(s => ({
      ...s,
      history: [{
        id: post.id,
        at: new Date().toISOString()
      }, ...s.history.filter(h => h.id !== post.id)].slice(0, 100)
    }));
  }, [post]);
  useEffect(() => {
    if (!post || view !== 'timeline' || !offersView(post.availability, 'timeline')) return;
    const key = post.coverage?.id || id,
      keys = events.map(eventKey);
    if (previous.current?.key === key) return;
    previous.current = { key, seen: user.seen[key] || null };
    update(s => ({
      ...s,
      seen: {
        ...s.seen,
        [key]: keys
      }
    }));
  }, [post, view]);
  useLayoutEffect(() => {
    if (post) {
      document.title = (post.shortTitle || post.title) + ' · Khabar';
      restore();
    }
  }, [post, route.path]);
  if (result?.id === id && result?.error) return <Empty title={result.error.status === 404 ? 'Post unavailable' : 'Couldn’t load this post'}><button onClick={() => retry(n => n + 1)}>Try again</button></Empty>;
  if (!post) return <p role="status">Loading report…</p>;
  const storyId = post.coverage?.id || id;
  const storyTitle = post.coverage?.title || post.shortTitle || post.title;
  const nav = [['post', 'Story'], ['timeline', 'Timeline'], ['perspectives', 'Perspectives']]
    .filter(([key]) => offersView(post.availability, key));
  const records = view === 'sources', checks = view === 'fact-checks';
  const current = nav.some(([key]) => key === view) ? view : 'post';
  const choose = (next, event = active) => {
    if (next === current) return;
    const params = new URLSearchParams();
    if (event) params.set('event', eventKey(event));
    go(postUrl(id, next) + (params.size ? '?' + params : ''), { replace: true });
  };
  const header = <>
    <Back fallback={current === 'post' ? '#home' : postUrl(id)} />
    <Byline post={post} />
    <small className="eyebrow">{topic(post)} · {videoOf(post) ? 'Watch & read' : 'Reporting'}</small>
    <h1>{post.title}</h1>
    {page === 'story' && nav.length > 1 &&
      <Tabs label="Story views" items={nav} value={current} choose={choose} />}
  </>;
  if (page === 'article' || (!records && !checks && current === 'post')) return <Report post={post}>{header}</Report>;
  const claim = route.params.get('claim');
  const selectedCheck = claim !== null && /^\d+$/.test(claim) && post.assessments?.[Number(claim)];
  const assessment = selectedCheck ? {
    ...post,
    assessments: [selectedCheck]
  } : post;
  return <section className="story-workspace">
    {records || checks ? <>
      <Back fallback={postUrl(id)} />
      <small className="eyebrow">{storyTitle}</small>
      <h1>{records ? 'Source material' : 'Claim assessment'}</h1>
    </> : header}
    <section className="story-columns">
      <section>
        {records ? <Records post={post} /> : checks ? <section className="checks" dangerouslySetInnerHTML={{
          __html: factChecks(assessment)
        }} /> : view === 'timeline' ? <Timeline post={post} events={events} active={active} previous={previous.current?.seen} compare={event => choose('perspectives', event)} /> : <Perspectives post={post} active={active} />}
        {!records && !checks && <a className="button source-shortcut" href={postUrl(id, 'sources')}><BookOpen />Source material · {(post.sources || []).filter(s => s.kind !== 'Reporting').length} items</a>}
      </section>
      <aside className="companion">{records || checks ? <>
          <small className="eyebrow">The wider story</small>
          <h2>{storyTitle}</h2>
          <ContextLinks post={post} />
          <a href={postUrl(storyId)}>Read reporting →</a>
        </> : <Evidence post={post} />}</aside>
    </section>
  </section>;
}
