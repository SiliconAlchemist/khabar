import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, BookOpen, Check, FileText, Landmark, MessageCircle, Plus, UsersRound } from 'lucide-react';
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
function EventDetail({
  item,
  post
}) {
  const material = post.sources?.find(s => s.url === item.materialUrl);
  const photo = eventImage(item, post);
  const views = item.id ? (post.perspectives || []).filter(v => v.eventId === item.id) : [];
  return <>
    <p>{item.detail}</p>
    {photo && <small className="image-credit" dangerouslySetInnerHTML={{
      __html: imageCredit(photo)
    }} />}
    {views.length > 0 && <a href={postUrl(post.id, 'perspectives') + '?angle=' + encodeURIComponent(views[0].label)}>Compare reporting on this event →</a>}
    <External href={item.url}>{item.publisher || 'Supporting report'}</External>
    {material && <External href={material.url}>{material.title}</External>}
  </>;
}
function eventImage(event, post) {
  const source = post.sources?.find(s => s.url === (event.materialUrl || event.url));
  return reviewedImage(event.image) || reviewedImage(source?.preview);
}
function Timeline({
  post,
  previous
}) {
  const {
      route,
      go
    } = useReader(),
    events = timelineEvents(post.timeline),
    n = events.length;
  const requested = route.params.get('event');
  const index = Math.max(0, events.findIndex(e => eventKey(e) === requested || e.id === requested));
  const event = events[index],
    start = Math.floor(index / 3) * 3;
  const select = i => go(queryRoute(route.path, route.params, {
    event: eventKey(events[i])
  }), {
    replace: true,
    keep: true
  });
  const newAt = previous ? events.findIndex(e => !previous.includes(eventKey(e))) : -1;
  useEffect(() => {
    if (!requested || !matchMedia('(max-width: 54rem)').matches) return;
    document.querySelector('[data-current-event="true"]')?.scrollIntoView({
      block: 'nearest'
    });
  }, [requested]);
  if (!event) return <Empty title="No events available" />;
  return <section className="timeline">
    <header className="spread">
      <small className="eyebrow">{(post.coverage?.editorial || post.editorial)?.basis === 'headlines' ? 'Reports by publication date' : 'Chronological'} · {n} {(post.coverage?.editorial || post.editorial)?.basis === 'headlines' ? 'reports' : 'events'}</small>
      <button onClick={() => select(n - 1)}>Jump to latest <ArrowDown /></button>
    </header>
    <section className="event-map" aria-label="Chronological event map">
      <svg viewBox="0 0 600 230" preserveAspectRatio="none" aria-hidden="true"><path d="M 0 76 C 120 40 170 80 300 143 S 485 56 600 76" /></svg>
      {events.slice(start, start + 3).map((e, k) => {
        const photo = eventImage(e, post);
        return <button key={eventKey(e)} className={'event-node node-' + k} aria-pressed={start + k === index} onClick={() => select(start + k)}>
        <b>{photo ? <img src={photo.url} alt={photo.title} title={photo.credit} /> : <FileText />}</b>
        <small>{date(e.date)}</small>
        <strong>{e.title}</strong>
      </button>;
      })}
    </section>
    <article className="selected-event" key={eventKey(event)}>
      <small className="eyebrow">{date(event.date)} · Event {index + 1} of {n}</small>
      <h2>{event.title}</h2>
      <EventDetail item={event} post={post} />
    </article>
    <nav className="event-steps" aria-label="Browse events">
      <button disabled={index === 0} onClick={() => select(index - 1)}>Previous event</button>
      <button disabled={index === n - 1} onClick={() => select(index + 1)}>Next event <ArrowRight /></button>
    </nav>
    <ol className="event-list">{events.map((e, i) => <li key={eventKey(e)} data-current-event={i === index}>
        {i === newAt && <small className="eyebrow">New since your last visit</small>}
        <button aria-expanded={i === index} onClick={() => select(i)}>
          <small>{date(e.date)}</small>
          <strong>{e.title}</strong>
        </button>
        {i === index && <section className="event-expanded"><EventDetail item={e} post={post} /></section>}
      </li>)}</ol>
  </section>;
}
function Perspectives({
  post
}) {
  const {
      route,
      go
    } = useReader(),
    groups = perspectiveGroups(post.perspectives);
  const match = groups.findIndex(g => g.label === route.params.get('angle'));
  const selected = match < 0 ? null : match;
  const setSelected = i => go(queryRoute(route.path, route.params, {
    angle: i === null ? '' : groups[i].label
  }), {
    replace: true,
    keep: true
  });
  const icons = [UsersRound, Landmark, MessageCircle];
  const list = selected === null ? groups : groups.filter((_, i) => i === selected);
  const start = Math.floor((selected || 0) / 3) * 3,
    visible = groups.slice(start, start + 3);
  return <section className="angles">
    <p>Different interpretations of the same development.</p>
    <section className="constellation" aria-label="Map of reporting angles">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{visible.map((g, i) => <line key={g.label} x1="50" y1="49" x2={[16, 84, 50][i]} y2={[24, 24, 79][i]} />)}</svg>
      <button className="map-center" onClick={() => setSelected(null)}>{post.shortTitle || post.coverage?.title || 'The shared story'}</button>
      {visible.map((g, i) => {
        const Glyph = icons[i];
        return <button key={g.label} className={'angle-node angle-' + i} aria-pressed={selected === start + i} onClick={() => setSelected(selected === start + i ? null : start + i)}>
        <b><Glyph /></b>
        <small>{g.label}</small>
      </button>;
      })}
    </section>
    <nav className="chips" aria-label="Filter viewpoints">
      <button aria-pressed={selected === null} onClick={() => setSelected(null)}>All views</button>
      {groups.map((g, i) => <button key={g.label} aria-pressed={selected === i} onClick={() => setSelected(i)}>{g.label}</button>)}
    </nav>
    {list.map(g => <section key={g.label} className="angle-group">
      <small className="eyebrow">{g.label}</small>
      {g.entries.map((e, i) => <article key={i}>
        <h2>{e.headline || e.label}</h2>
        <small>{e.publisher}</small>
        <p>{e.detail}</p>
        <External href={e.url}>View supporting post</External>
      </article>)}
    </section>)}
  </section>;
}
function Report({
  post
}) {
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
    <Back />
    <Byline post={post} />
    <small className="eyebrow">{topic(post)} · {videoOf(post) ? 'Watch & read' : 'Reporting'}</small>
    <h1>{post.title}</h1>
    <Media key={post.id} post={post} watch={Boolean(videoOf(post))} reader />
    <External href={post.url}>Read the original reporting</External>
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
    <Actions post={post} />
    {(!post.item || post.coverage?.id) && <section className="wider">
      <small className="eyebrow">The wider story</small>
      <h2>{post.coverage?.title || post.shortTitle || post.title}</h2>
      <ContextLinks post={post} />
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
      keys = timelineEvents(post.timeline).map(eventKey);
    previous.current = user.seen[key] || null;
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
  if (page === 'article' || view === 'post' || !['timeline', 'perspectives', 'sources', 'fact-checks'].includes(view) || !offersView(post.availability, view)) return <Report post={post} />;
  const storyId = post.coverage?.id || id,
    storyTitle = post.coverage?.title || post.shortTitle || post.title;
  const nav = [['timeline', 'Timeline'], ['perspectives', 'Perspectives']].filter(([v]) => offersView(post.availability, v));
  const records = view === 'sources',
    checks = view === 'fact-checks';
  const claim = route.params.get('claim');
  const selectedCheck = claim !== null && /^\d+$/.test(claim) && post.assessments?.[Number(claim)];
  const assessment = selectedCheck ? {
    ...post,
    assessments: [selectedCheck]
  } : post;
  return <section className="story-workspace">
    <Back fallback={postUrl(id)} />
    <small className="eyebrow">{records || checks ? storyTitle : 'Developing story'}</small>
    <header className="spread">
      <h1>{records ? 'Source material' : checks ? 'Claim assessment' : storyTitle}</h1>
      {!records && !checks && <FollowStory post={post} />}
    </header>
    {!records && !checks && <>
      <p>{post.summary} {post.date && <small>Updated {date(post.date)}</small>}</p>
      <Tabs label="Story views" items={nav} value={view} choose={v => go(postUrl(id, v), {
        replace: true
      })} />
    </>}
    <section className="story-columns">
      <section>
        {records ? <Records post={post} /> : checks ? <section className="checks" dangerouslySetInnerHTML={{
          __html: factChecks(assessment)
        }} /> : view === 'timeline' ? <Timeline post={post} previous={previous.current} /> : <Perspectives post={post} />}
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
