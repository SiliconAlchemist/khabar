import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Bell, ChevronDown, CircleUserRound, Search, House, UsersRound } from 'lucide-react';
import { creatorPage } from '../features/creator/index.js';
import { mountAnalysis } from '../features/analysis/index.js';
import { wirePanel, playSource } from '../features/wire/index.js';
import { author, eventKey, postUrl, readReader, readerKey, routeFor, toggle, unique } from './model.js';
import { detail, edition, request } from '../api/reader.js';
import { Back, Empty, Reader, Row, useReader } from '../components/controls.jsx';
import { Companion, Discover, Filters, Following, Home } from '../features/feed/feeds.jsx';
import { Account, Activity, Profile, Saved, Settings, Sheet, Thread } from '../features/account/account.jsx';
import { Story } from '../features/story/story.jsx';
const destinations = [['home', 'Home', House], ['discover', 'Discover', Search], ['following', 'Following', UsersRound], ['activity', 'Activity', Bell]];
function Masthead() {
  return <a href="#home" aria-label="Khabar home" className="masthead">khabar<i aria-hidden="true" /></a>;
}
function Navigation() {
  const {
    route,
    origin,
    user,
    activity
  } = useReader();
  const page = ['story', 'article', 'comments', 'profile'].includes(route.page) ? routeFor(origin || '#home').page : route.page;
  const current = {
    search: 'discover',
    manage: 'following',
    read: 'home',
    front: 'home',
    watch: 'home',
    filters: 'home'
  }[page] || page;
  return <>
    <header className="mobile-head">
      <Masthead />
      <a className="icon" aria-label="Your account" href="#account"><CircleUserRound /></a>
    </header>
    <aside className="sidebar">
      <Masthead />
      <nav className="destinations" aria-label="Main navigation">{destinations.map(([key, name, Glyph]) => <a key={key} href={'#' + key} aria-current={current === key ? 'page' : undefined}>
          <Glyph />
          {name}
          {key === 'activity' && activity.some(a => !user.read.includes(a.key)) && <i className="dot" aria-label="Unread activity" />}
        </a>)}</nav>
      <a href="#account" className="account-link">
        <CircleUserRound />
        {user.name === 'Reader' ? 'Your account' : user.name}
        <ChevronDown />
      </a>
    </aside>
  </>;
}
function ToolsPage() {
  const {
      route,
      wire,
      posts
    } = useReader(),
    ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (route.page === 'creator') {
      creatorPage(root);
      return;
    }
    if (route.page === 'analyze') {
      mountAnalysis(root);
      return;
    }
    if (route.page !== 'wire') return;
    root.innerHTML = wirePanel(wire, route.id || 'read');
    const submit = async e => {
      e.preventDefault();
      const form = e.target,
        btn = form.querySelector('button'),
        url = form.querySelector('input').value.trim(),
        status = form.querySelector('[role=status]');
      if (form.dataset.url !== url) {
        form.dataset.url = url;
        form.dataset.key = crypto.getRandomValues(new Uint32Array(4)).join('-');
      }
      btn.disabled = true;
      try {
        const result = await request('/api/submissions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': form.dataset.key
          },
          body: JSON.stringify({
            url
          })
        });
        status.textContent = 'Submitted for review. Receipt ' + result.receipt;
        form.reset();
      } catch {
        status.textContent = 'Submission unavailable. Try again.';
      } finally {
        btn.disabled = false;
      }
    };
    const click = e => {
      const btn = e.target.closest('[data-source-play]');
      if (!btn) return;
      playSource(btn.dataset.sourcePlay, (title, html) => {
        const d = document.createElement('dialog');
        d.innerHTML = '<button aria-label="Close">Close</button>' + html;
        root.append(d);
        d.querySelector('button').onclick = () => d.close();
        d.onclose = () => d.remove();
        d.showModal();
      });
    };
    root.addEventListener('submit', submit);
    root.addEventListener('click', click);
    return () => {
      root.removeEventListener('submit', submit);
      root.removeEventListener('click', click);
    };
  }, [route.path, wire]);
  if (route.page === 'investigations') return <section>
    <h1>Investigations</h1>
    {posts.filter(p => p.availability?.hasTimeline || p.availability?.hasPerspectives).map(p => <Row key={p.id} title={p.title} href={postUrl(p.id, p.availability.hasTimeline ? 'timeline' : 'perspectives')} />)}
  </section>;
  return <section className="newsroom" ref={ref} />;
}
const screens = {
  home: Home,
  front: Home,
  read: Home,
  watch: Home,
  discover: Discover,
  search: Discover,
  filters: Filters,
  following: Following,
  manage: () => <Following manage />,
  account: Account,
  profile: Profile,
  activity: Activity,
  history: Saved,
  saved: Saved,
  settings: Settings,
  comments: Thread,
  story: Story,
  article: Story,
  wire: ToolsPage,
  creator: ToolsPage,
  analyze: ToolsPage,
  investigations: ToolsPage
};
const emptyEdition = {
  posts: [],
  lookup: new Map(),
  wire: []
};
history.scrollRestoration = 'manual';
function App() {
  const [route, setRoute] = useState(() => routeFor(location.hash)),
    [user, update] = useState(readReader);
  const [data, setData] = useState(null),
    [error, setError] = useState(false),
    [attempt, retry] = useState(0);
  const [sheet, open] = useState(null),
    [toast, setToast] = useState(null),
    [updates, setUpdates] = useState({});
  const url = useRef(route.hash),
    scroll = useRef(new Map()),
    restoreY = useRef(0),
    viewer = useRef(null),
    timer = useRef(),
    main = useRef(null);
  const origin = history.state?.khabarFrom;
  const {
    posts,
    lookup,
    wire
  } = data || emptyEdition;
  const notify = useCallback((message, undo) => {
    setToast({
      message,
      undo
    });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), undo ? 6500 : 3000);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(readerKey, JSON.stringify(user));
    } catch {
      notify('Browser storage unavailable. Changes last for this visit.');
    }
  }, [user]);
  useEffect(() => {
    const onStorage = e => {
      if (e.key === readerKey || e.key === null) update(readReader());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  useEffect(() => {
    if (!data) setError(false);
    let active = true;
    edition().then(d => {
      if (active) {
        setData(d);
        setError(false);
      }
    }).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [attempt]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') retry(n => n + 1);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);
  const change = useCallback((keep = false) => {
    const r = routeFor(location.hash);
    if (url.current === r.hash) return;
    scroll.current.set(url.current, window.scrollY);
    restoreY.current = keep ? window.scrollY : scroll.current.get(r.hash) || 0;
    url.current = r.hash;
    open(null);
    setRoute(r);
  }, []);
  const go = useCallback((hash, {
    replace = false,
    keep = false
  } = {}) => {
    if (!hash.startsWith('#') || routeFor(hash).hash === url.current) return;
    const state = {
      khabarFrom: replace ? history.state?.khabarFrom : url.current
    };
    history[replace ? 'replaceState' : 'pushState'](state, '', hash);
    change(keep);
  }, []);
  const back = fallback => {
    if (history.state?.khabarFrom) history.back();else go(fallback, {
      replace: true
    });
  };
  useEffect(() => {
    const pop = () => change(),
      onClick = e => {
        const a = e.target.closest?.('a[href^="#"]');
        if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 || a.target === '_blank') return;
        const hash = a.getAttribute('href');
        if (hash === '#main') {
          e.preventDefault();
          main.current?.focus();
          return;
        }
        e.preventDefault();
        go(hash);
      };
    const shortcut = e => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.target.closest?.('input,textarea,select,dialog')) {
        e.preventDefault();
        go('#search');
        requestAnimationFrame(() => document.querySelector('[type="search"]')?.focus());
      }
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('hashchange', pop);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('hashchange', pop);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', shortcut);
    };
  }, [go]);
  const restore = useCallback(() => window.scrollTo(0, restoreY.current), []);
  useLayoutEffect(() => {
    restore();
    main.current?.focus({
      preventScroll: true
    });
    document.title = (route.page === 'front' ? 'Home' : route.page.charAt(0).toUpperCase() + route.page.slice(1)) + ' · Khabar';
  }, [route.path, Boolean(data)]);
  useLayoutEffect(() => {
    restore();
  }, [route.hash]);
  useEffect(() => {
    if (!['home', 'following', 'activity', 'manage'].includes(route.page) || !user.following.length) return;
    let active = true;
    const abort = new AbortController();
    Promise.allSettled(user.following.map(async id => [id, (await detail(id, abort.signal)).timeline || []])).then(results => {
      if (active) setUpdates(Object.fromEntries(results.filter(r => r.status === 'fulfilled').map(r => r.value)));
    });
    return () => {
      active = false;
      abort.abort();
    };
  }, [user.following, route.page, data]);
  const followStory = p => update(s => {
    const removing = s.following.includes(p.id),
      keys = (p.timeline || updates[p.id] || []).map(eventKey);
    return {
      ...s,
      following: toggle(s.following, p.id),
      alerts: removing ? s.alerts.filter(id => id !== p.id) : s.alerts,
      baseline: {
        ...s.baseline,
        [p.id]: keys
      },
      seen: {
        ...s.seen,
        [p.id]: keys
      }
    };
  });
  const activity = useMemo(() => {
    const list = [];
    for (const [id, notes] of Object.entries(user.comments)) for (const n of notes) {
      if (n.parent && !user.settings.replies) continue;
      list.push({
        key: id + n.at,
        kind: 'replies',
        title: n.parent ? 'You replied to a comment' : 'You commented on ' + (lookup.get(id)?.shortTitle || lookup.get(id)?.title || 'a report'),
        at: n.at,
        text: n.text,
        href: '#comments/' + encodeURIComponent(id) + '?at=' + encodeURIComponent(n.at)
      });
    }
    for (const id of user.alerts) for (const e of updates[id] || []) {
      const key = eventKey(e);
      if (user.baseline[id]?.includes(key)) continue;
      list.push({
        key: id + key,
        kind: 'alerts',
        title: 'New in ' + (lookup.get(id)?.shortTitle || lookup.get(id)?.title || 'a followed story'),
        at: e.date,
        text: e.title,
        href: postUrl(id, 'timeline') + '?event=' + encodeURIComponent(key)
      });
    }
    return list.sort((a, b) => new Date(b.at) - new Date(a.at));
  }, [user.comments, user.alerts, user.baseline, user.settings.replies, updates, lookup]);
  const save = p => {
    const was = user.saved.includes(p.id);
    update(s => ({
      ...s,
      saved: toggle(s.saved, p.id)
    }));
    notify(was ? 'Removed from saved posts' : 'Post saved');
  };
  const share = async p => {
    const link = new URL(postUrl(p.id), location.href).href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: p.title,
          url: link
        });
        return;
      }
      await navigator.clipboard.writeText(link);
      notify('Post link copied');
    } catch (e) {
      if (e.name !== 'AbortError') open({
        type: 'share',
        url: link
      });
    }
  };
  const reset = () => {
    try {
      localStorage.removeItem(readerKey);
    } catch {/* Browser storage may be unavailable. */}
    update(readReader());
    setUpdates({});
    notify('Reader data cleared');
  };
  const Screen = Object.hasOwn(screens, route.page) && screens[route.page] || (() => <Empty title="Page unavailable" href="#home" link="Back to Home" />);
  const wide = route.page === 'story' && route.view !== 'post';
  const ctx = {
    route,
    origin,
    user,
    update,
    posts,
    lookup,
    wire,
    go,
    back,
    restore,
    open,
    notify,
    save,
    share,
    followStory,
    activity,
    updates,
    reset,
    setViewer: items => {
      viewer.current = {
        from: route.hash,
        ids: items.map(p => p.id)
      };
    },
    viewerIds: () => viewer.current?.from === origin ? viewer.current.ids : []
  };
  return <Reader.Provider value={ctx}>
    <a className="skip" href="#main">Skip to content</a>
    <Navigation />
    <main ref={main} tabIndex={-1} id="main" className={wide ? 'layout wide' : 'layout'}>
      <section className="main-column" key={route.page === 'story' ? 'story/' + route.id : route.path}>{!data ? error ? <Empty title="Couldn’t load the edition"><button onClick={() => retry(i => i + 1)}>Try again</button></Empty> : <section className="loading" role="status">Loading the edition…</section> : <Screen />}</section>
      {!wide && <aside className="companion"><Companion /></aside>}
    </main>
    {sheet && <Sheet sheet={sheet} close={() => open(null)} />}
    <output aria-live="polite" className={toast ? 'notice visible' : 'notice'}>
      {toast?.message}
      {toast?.undo && <button onClick={() => {
        toast.undo();
        setToast(null);
      }}>Undo</button>}
    </output>
  </Reader.Provider>;
}
createRoot(document.getElementById('app')).render(<App />);
