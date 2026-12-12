import React, { useEffect, useState } from 'react';
import { ArrowRight, Bell, Compass, MapPin, Search, SlidersHorizontal, UsersRound, Play, FileText } from 'lucide-react';
import { author, date, eventKey, formats, imageOf, initials, matchesFilter, postUrl, profileUrl, queryRoute, timeOf, topic, unique, videoOf } from '../../app/model.js';
import { request } from '../../api/reader.js';
import { Back, Empty, Follow, Row, Stream, Tabs, useReader } from '../../components/controls.jsx';
const cities = {
  'New Delhi': [28.61, 77.21],
  Mumbai: [19.08, 72.88],
  Bengaluru: [12.97, 77.59],
  Hyderabad: [17.39, 78.49],
  Pune: [18.52, 73.86]
};
export const cityNames = Object.keys(cities);
const readings = new Map();
function LocalContext() {
  const {
      user,
      open
    } = useReader(),
    city = user.settings.city,
    [reading, set] = useState(null);
  useEffect(() => {
    if (!user.settings.local || !cities[city]) return;
    const cached = readings.get(city);
    if (cached && Date.now() - cached.time < 900000) {
      set(cached);
      return;
    }
    const abort = new AbortController(),
      [lat, lon] = cities[city],
      q = '?latitude=' + lat + '&longitude=' + lon + '&current=';
    Promise.all([request('https://api.open-meteo.com/v1/forecast' + q + 'temperature_2m', {
      signal: abort.signal
    }), request('https://air-quality-api.open-meteo.com/v1/air-quality' + q + 'us_aqi', {
      signal: abort.signal
    })]).then(([w, a]) => {
      if (![w.current?.temperature_2m, a.current?.us_aqi].every(Number.isFinite)) throw Error();
      const r = {
        city,
        time: Date.now(),
        message: Math.round(w.current.temperature_2m) + '°C · US AQI ' + Math.round(a.current.us_aqi),
        observed: w.current.time + ' UTC',
        airTime: a.current.time + ' UTC'
      };
      readings.set(city, r);
      set(r);
    }).catch(() => {
      if (!abort.signal.aborted) set({
        city,
        message: 'Local data unavailable'
      });
    });
    return () => abort.abort();
  }, [city, user.settings.local]);
  if (!user.settings.local) return null;
  return <button className="local-context" onClick={() => open({
    type: 'local',
    reading: reading?.city === city ? reading : null
  })}><MapPin />{city} · {reading?.city === city ? reading.message : 'Loading local context…'}</button>;
}
export function Home() {
  const {
      route,
      posts,
      user,
      go,
      update
    } = useReader(),
    p = route.params;
  const opts = new URLSearchParams(p.size ? p : user.settings.feedQuery);
  const isLatest = opts.get('sort') === 'latest';
  if (['watch', 'read'].includes(route.page)) opts.set('format', route.page);
  const list = posts.filter(item => !user.hidden.includes(item.id) && matchesFilter(item, opts));
  if (isLatest) list.sort((a, b) => timeOf(b) - timeOf(a));else {
    const followed = new Set(user.journalists);
    const tracked = new Set(user.following);
    const priority = post => Number(tracked.has(post.id) || followed.has(author(post))) * 4 + Number(!post.item) + Number(Boolean(post.availability?.hasTimeline && post.availability?.hasPerspectives));
    list.sort((a, b) => priority(b) - priority(a) || timeOf(b) - timeOf(a));
  }
  const filtered = ['topic', 'format', 'timeline', 'perspectives'].some(k => opts.has(k));
  return <>
    <h1 className="sr">Home</h1>
    <header className="feed-controls">
      <Tabs label="Home feed" items={[['for-you', 'For you'], ['latest', 'Latest']]} value={isLatest ? 'latest' : 'for-you'} choose={v => {
        const hash = queryRoute('home', opts, {
          sort: v === 'latest' ? v : ''
        });
        update(s => ({
          ...s,
          settings: {
            ...s.settings,
            feedQuery: hash.split('?')[1] || ''
          }
        }));
        go(hash, {
          replace: true
        });
      }} />
      <a className="button" href={'#filters' + (opts.size ? '?' + opts : '')}><SlidersHorizontal />Filter{filtered ? ' •' : ''}</a>
    </header>
    <LocalContext />
    <Stream items={list} format={opts.get('format')} empty={<Empty title={filtered ? 'Nothing matches these filters.' : 'No posts available'} href="#filters" link="Adjust filters" />} />
  </>;
}
export function Filters() {
  const {
      route,
      posts,
      user,
      go,
      update
    } = useReader(),
    [p, set] = useState(() => new URLSearchParams(route.params.size ? route.params : user.settings.feedQuery));
  const choose = (k, v) => set(old => {
    const q = new URLSearchParams(old);
    if (v) q.set(k, v);else q.delete(k);
    return q;
  });
  const count = posts.filter(item => !user.hidden.includes(item.id) && matchesFilter(item, p)).length;
  return <section className="stack">
    <Back />
    <h1>Filter your feed</h1>
    <p>Choose what appears in For you and Latest.</p>
    <fieldset>
      <legend>Format</legend>
      <Tabs label="Format" items={[['', 'All formats'], ['watch', 'Watch'], ['read', 'Read']]} value={p.get('format') || ''} choose={v => choose('format', v)} />
    </fieldset>
    <fieldset>
      <legend>Topics</legend>
      <section className="chips">{unique(posts.map(topic)).sort().map(t => <button key={t} aria-pressed={p.get('topic') === t} onClick={() => choose('topic', p.get('topic') === t ? '' : t)}>{t}</button>)}</section>
    </fieldset>
    <fieldset>
      <legend>Story context</legend>
      {[['timeline', 'Has a Timeline'], ['perspectives', 'Has Perspectives']].map(([k, label]) => <label className="check-row" key={k}>
        <input type="checkbox" checked={p.has(k)} onChange={e => choose(k, e.target.checked ? '1' : '')} />
        {label}
      </label>)}
    </fieldset>
    <footer className="spread">
      <button onClick={() => set(new URLSearchParams(p.has('sort') ? {
        sort: p.get('sort')
      } : {}))}>Reset</button>
      <button className="primary" onClick={() => {
        update(s => ({
          ...s,
          settings: {
            ...s.settings,
            feedQuery: p.toString()
          }
        }));
        go('#home' + (p.size ? '?' + p : ''), {
          replace: true
        });
      }}>Show {count} posts</button>
    </footer>
    <Row href="#settings" icon={MapPin} title="Local context" detail={user.settings.local ? user.settings.city : 'Off'} />
  </section>;
}
function SearchField({
  value
}) {
  const { go, route } = useReader();
  const [q, set] = useState(value);
  useEffect(() => set(value), [value]);
  return <form className="search-field" onSubmit={e => {
    e.preventDefault();
    go(queryRoute('search', route.params, { q: q.trim() }), {
      replace: location.hash.startsWith('#search')
    });
  }}>
    <button aria-label="Search"><Search /></button>
    <input aria-label="Search stories, journalists and topics" type="search" placeholder="Stories, journalists, topics" value={q} onChange={e => set(e.target.value)} />
  </form>;
}
const resultTabs = [['all', 'All'], ['journalists', 'Journalists'], ['stories', 'Stories'], ['topics', 'Topics']];

function SearchResults({ stories, journalists, publishers, topics, query, selected }) {
  const { route, go, setViewer } = useReader();
  const active = resultTabs.some(([key]) => key === selected) ? selected : 'all';
  const term = query.trim().toLowerCase();
  const groups = {
    stories: stories.map(post => ({ type: 'stories', key: post.id, title: post.title, post })),
    journalists: journalists.map(name => ({ type: 'journalists', key: name, title: name })),
    topics: topics.map(name => ({ type: 'topics', key: name, title: name }))
  };
  // Prefer direct name or headline matches, then alternate types at the same rank.
  const score = title => {
    const value = title.toLowerCase();
    if (!term) return 0;
    if (value === term) return 3;
    if (value.startsWith(term)) return 2;
    return Number(value.includes(term));
  };
  const results = active === 'all'
    ? Object.values(groups).flatMap(items => items.map((item, index) => ({ ...item, index, score: score(item.title) })))
        .sort((a, b) => b.score - a.score || a.index - b.index)
    : groups[active];
  return <>
    <Tabs label="Search result types" items={resultTabs} value={active}
      choose={type => go(queryRoute('search', route.params, { type: type === 'all' ? '' : type }), { replace: true, keep: true })} />
    <small role="status">{results.length} {results.length === 1 ? 'result' : 'results'}</small>
    <section className="search-results" aria-label="Matching results">
      {results.map(({ type, key, title, post }) => {
        if (type === 'journalists') return <section className="person-row" key={'author:' + key}>
          <a className="avatar" href={profileUrl(title)} aria-label={'View ' + title}>{initials(title)}</a>
          <a href={profileUrl(title)}><strong>{title}</strong><small>{publishers.has(title) ? 'Publication' : 'Journalist'}</small></a>
          <Follow name={title} />
        </section>;
        if (type === 'topics') return <Row key={'topic:' + key} href={'#discover?topic=' + encodeURIComponent(title)} title={title} detail="Topic" />;
        return <article className="result" key={'post:' + key}>
          <small>{post.item ? 'Report' : 'Story'} · {author(post)}</small>
          <h3><a href={postUrl(post.id)} onClick={() => setViewer(stories)}>{title}</a></h3>
          {post.summary && <p>{post.summary}</p>}
        </article>;
      })}
    </section>
    {!results.length && <Empty title={active === 'all' ? 'No matches' : 'No matching ' + active} href="#discover" link="Explore stories">Try a different journalist, topic or headline.</Empty>}
  </>;
}
export function Discover() {
  const {
      posts,
      user,
      route,
      go,
      setViewer
    } = useReader(),
    search = route.page === 'search',
    q = route.params.get('q') || '',
    t = route.params.get('topic') || '',
    kind = route.params.get('type') || '';
  const visible = posts.filter(p => !user.hidden.includes(p.id)),
    topics = unique(visible.map(topic)),
    names = unique(visible.map(author));
  const textMatches = s => String(s || '').toLowerCase().includes(q.toLowerCase());
  const matches = visible.filter(p => [p.title, p.summary, p.location, author(p), topic(p)].some(textMatches) && (!t || topic(p) === t));
  const [deep, setDeep] = useState(null);
  useEffect(() => {
    if (!search || !q.trim()) return;
    const abort = new AbortController();
    request('/api/feed?q=' + encodeURIComponent(q), {
      signal: abort.signal
    }).then(data => setDeep({
      q,
      ids: new Set(data.stories.map(p => p.id))
    })).catch(() => {});
    return () => abort.abort();
  }, [search, q]);
  const textHits = new Set(matches.map(p => p.id));
  const results = search && deep?.q === q
    ? visible.filter(p => (!t || topic(p) === t) && (textHits.has(p.id) || deep.ids.has(p.id)))
    : matches;
  const matchingAuthors = new Set(results.map(author));
  const journalist = names.filter(n => matchingAuthors.has(n) || (!t && textMatches(n)));
  const media = matches.filter(p => imageOf(p) || videoOf(p));
  const sections = unique([...(t ? [t] : []), ...topics]).slice(0, 4);
  return <section className="stack">
    {search && <Back fallback="#discover" />}
    <h1>{search ? 'Search results' : 'Discover'}</h1>
    <SearchField value={q} />
    {!search ? <>
      <Tabs label="Explore by topic" items={[['', 'Explore'], ...sections.map(s => [s, s])]} value={t} choose={v => go(queryRoute('discover', route.params, {
        topic: v
      }), {
        replace: true
      })} />
      <h2>Follow your curiosity.</h2>
      <section className="media-grid">{media.map(p => <a key={p.id} href={postUrl(p.id)} onClick={() => setViewer(media)}>
          <figure>
            {imageOf(p) ? <img loading="lazy" src={imageOf(p).url} alt={imageOf(p).title} /> : <Play />}
            {videoOf(p) && <small><Play /> Watch</small>}
          </figure>
          <strong>{p.title}</strong>
          <small>{author(p)}</small>
          {imageOf(p) && <small className="tile-credit">Photo · {imageOf(p).credit}</small>}
        </a>)}</section>
      {!media.length && <Empty title="No media in this topic" href={'#search?topic=' + encodeURIComponent(t)} link="Browse all reporting" />}
    </> : <SearchResults stories={results} journalists={journalist} publishers={new Set(visible.map(p => p.publisher))}
      topics={topics.filter(name => (!t || name === t) && textMatches(name))} query={q} selected={kind} />}
  </section>;
}
export function Following({
  manage = false
}) {
  const {
      user,
      posts,
      lookup,
      route,
      go,
      updates,
      update,
      followStory
    } = useReader(),
    stories = route.id === 'stories',
    managed = user.following.map(id => lookup.get(id)).filter(Boolean);
  const following = posts.filter(p => user.journalists.includes(author(p)) && !user.hidden.includes(p.id)).sort((a, b) => timeOf(b) - timeOf(a));
  const latest = p => Math.max(timeOf(p), ...(updates[p.id] || []).map(e => Date.parse(e.date) || 0));
  return <section className="stack">
    {manage && <Back fallback="#following" />}
    <h1>{manage ? 'Manage following' : 'Following'}</h1>
    {!manage && <Tabs label="Following" items={[['journalists', 'Journalists'], ['stories', 'Stories']]} value={stories ? 'stories' : 'journalists'} choose={v => go('#following/' + v, {
      replace: true
    })} />}
    {manage ? <>
      <h2>Your journalists</h2>
      {user.journalists.map(n => <section className="person-row" key={n}>
        <a href={profileUrl(n)}>{n}</a>
        <Follow name={n} />
      </section>)}
      <a href="#search?type=journalists">Find more journalists →</a>
      <h2>Followed stories</h2>
    </> : !stories ? <header className="spread">
      <strong>Latest from your journalists</strong>
      <a href="#manage">Manage</a>
    </header> : <p>Ordered by the latest development.</p>}
    {!manage && !stories ? <Stream items={following} empty={<Empty title="Build your own newsroom." href="#search?type=journalists" link="Find journalists">Follow journalists whose reporting you value. Their latest posts will appear here.</Empty>} /> : managed.length ? managed.sort((a, b) => latest(b) - latest(a)).map(p => {
      const events = updates[p.id] || [],
        seen = user.seen[p.id] || user.baseline[p.id] || [],
        fresh = events.filter(e => !seen.includes(eventKey(e)));
      return <article className="result" key={p.id}>
      <small className="eyebrow">{date(latest(p))}</small>
      <h2><a href={postUrl(p.id)}>{p.shortTitle || p.title}</a></h2>
      <p>{p.summary}</p>
      <a className="button" href={postUrl(p.id, p.availability?.hasTimeline ? 'timeline' : 'post') + (fresh.length ? '?event=' + encodeURIComponent(eventKey(fresh[0])) : '')}>{fresh.length ? fresh.length + ' new events' : 'Open story'} <ArrowRight /></a>
      {manage && <section className="chips">
        <label className="check-row"><input type="checkbox" checked={user.alerts.includes(p.id)} onChange={e => {
              const enabled = e.target.checked;
              update(s => ({
                ...s,
                alerts: enabled ? [...s.alerts, p.id] : s.alerts.filter(id => id !== p.id),
                baseline: {
                  ...s.baseline,
                  [p.id]: events.map(eventKey)
                }
              }));
            }} disabled={!updates[p.id]} />Story alerts</label>
        <button onClick={() => followStory(p)}>Unfollow story</button>
      </section>}
    </article>;
    }) : <Empty title="Stay with the story." href="#discover" link="Explore stories">Follow a developing story to see new events here.</Empty>}
  </section>;
}
export function Companion() {
  const {
      route,
      posts,
      user,
      lookup
    } = useReader(),
    page = route.page;
  if (page === 'discover' || page === 'search') return <>
    <small className="eyebrow">Explore by topic</small>
    <nav className="rail-topics">{unique(posts.map(topic)).slice(0, 7).map(t => <a href={'#discover?topic=' + encodeURIComponent(t)} key={t}>
        {t}
        <ArrowRight />
      </a>)}</nav>
    <section className="rail-section">
      <UsersRound />
      <h2>Meet the reporters</h2>
      <p>Find journalists covering the subjects you care about.</p>
      <a className="button" href="#search?type=journalists">Find journalists</a>
    </section>
  </>;
  if (page === 'following' || page === 'manage') return <>
    <small className="eyebrow">Following</small>
    <h2>Your newsroom</h2>
    <p>{user.journalists.length} journalists<br />{user.following.length} developing stories</p>
    <a className="button" href="#following/stories">Open followed stories</a>
    <a href="#manage">Manage journalists →</a>
  </>;
  if (page === 'activity') return <>
    <small className="eyebrow">Notifications</small>
    <h2>Stay in the conversation.</h2>
    <p>Open a comment to return to its discussion.</p>
    <section className="rail-section">
      <Bell />
      <h3>Story alerts</h3>
      <p>Choose which followed stories can notify you about new developments.</p>
      <a className="button" href="#manage">Manage notifications</a>
    </section>
  </>;
  const p = lookup.get(user.following[0]);
  return <>
    <small className="eyebrow">Your reading</small>
    <h2>Go beyond the post.</h2>
    <p>Connect today’s reporting to the events and evidence behind it.</p>
    <section className="rail-section">
      <h3>Stories you follow</h3>
      <p>{p ? p.shortTitle || p.title : 'Follow a developing story to keep up with new events.'}</p>
      <a className="button" href={p ? postUrl(p.id, p.availability?.hasTimeline ? 'timeline' : 'post') : '#discover'}>
        {p ? 'Open latest events' : 'Explore stories'}
        <ArrowRight />
      </a>
    </section>
    <section className="rail-section">
      <h3>Your saved posts</h3>
      <p>{user.saved.length ? user.saved.length + ' saved for later.' : 'Keep reporting you want to return to.'}</p>
      <a href="#saved">View saved posts →</a>
    </section>
  </>;
}
