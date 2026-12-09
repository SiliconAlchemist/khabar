import React, { useEffect, useRef, useState } from 'react';
import { Bell, Bookmark, Check, ChevronRight, Clock, Ellipsis, EyeOff, Flag, GitBranch, Heart, MessageCircle, Settings as Gear, Share2, UsersRound, X } from 'lucide-react';
import { VStack } from '@astryxdesign/core/Layout';
import { author, date, eventKey, formats, initials, postUrl, profileUrl, queryRoute, timeOf, toggle, unique } from '../../app/model.js';
import { Back, Empty, External, Follow, Row, Stream, Tabs, useReader } from '../../components/controls.jsx';
import { cityNames } from '../feed/feeds.jsx';
export function Account() {
  const {
    user,
    open
  } = useReader();
  return <section className="stack">
    <Back />
    <h1>Your account</h1>
    <section className="identity">
      <b className="avatar large">{initials(user.name)}</b>
      <h2>{user.name}</h2>
      <small>Reader · This device</small>
      <button onClick={() => open({
        type: 'profile'
      })}>Edit profile</button>
    </section>
    <section>
      <Row href="#saved" icon={Bookmark} title="Saved posts" detail={user.saved.length + ' posts'} />
      <Row href="#manage" icon={UsersRound} title="Followed journalists" detail={user.journalists.length + ' journalists'} />
      <Row href="#following/stories" icon={GitBranch} title="Followed stories" detail={user.following.length + ' stories'} />
      <Row href="#activity/replies" icon={MessageCircle} title="Your comments" detail={Object.values(user.comments).flat().length + ' contributions'} />
      <Row href="#history" icon={Clock} title="Reading history" />
      <Row href="#settings" icon={Gear} title="Settings" detail="Feed, playback and account" />
    </section>
    <small>Your profile and reading preferences are stored in this browser.</small>
  </section>;
}
export function Settings() {
  const {
    user,
    update,
    open
  } = useReader();
  const set = (key, val) => update(s => ({
    ...s,
    settings: {
      ...s.settings,
      [key]: val
    }
  }));
  const check = (key, name) => <label className="setting" key={key}>
    {name}
    <input type="checkbox" role="switch" checked={Boolean(user.settings[key])} onChange={e => set(key, e.target.checked)} />
  </label>;
  return <VStack as="section" gap={5}>
    <Back fallback="#account" />
    <h1>Settings</h1>
    <fieldset>
      <legend>Feed & local context</legend>
      <Row href="#filters" title="Feed preferences" detail="Topics and formats" />
      <label className="setting">Selected city<select value={user.settings.city} onChange={e => set('city', e.target.value)}>{cityNames.map(c => <option key={c}>{c}</option>)}</select></label>
      {check('local', 'Show local context')}
    </fieldset>
    <fieldset>
      <legend>Notifications</legend>
      {check('replies', 'Replies in Activity')}
      <Row href="#manage" title="Story alerts" detail="Choose followed stories" />
    </fieldset>
    <fieldset>
      <legend>Reading & playback</legend>
      {check('captions', 'Prefer captions when available')}
      {check('autoplay', 'Autoplay visible videos')}
      {check('muted', 'Start videos muted')}
    </fieldset>
    <fieldset>
      <legend>Account</legend>
      <button className="setting" onClick={() => open({
        type: 'profile'
      })}>Edit reader profile<ChevronRight /></button>
      <button className="setting danger" onClick={() => open({
        type: 'clear'
      })}>Clear data on this device<ChevronRight /></button>
    </fieldset>
    <fieldset>
      <legend>Newsroom tools</legend>
      <Row href="#wire/read" title="Browse and submit sources" />
      <Row href="#creator" title="Creator desk" />
      <Row href="#analyze" title="Analyze a source" />
    </fieldset>
  </VStack>;
}
export function Profile() {
  const {
      route,
      posts,
      go
    } = useReader(),
    name = route.id,
    items = posts.filter(p => author(p) === name),
    stories = route.params.get('tab') === 'stories';
  return <section className="stack">
    <Back />
    <section className="identity">
      <b className="avatar large">{initials(name)}</b>
      <h1>{name}</h1>
      <small>{unique(items.map(p => p.section).filter(Boolean)).join(' · ') || 'Reporting'}</small>
      <Follow name={name} />
      <small>{items.length} posts in this edition</small>
    </section>
    <Tabs label="Profile sections" items={[['posts', 'Recent posts'], ['stories', 'Stories covered']]} value={stories ? 'stories' : 'posts'} choose={v => go(queryRoute(route.path, route.params, {
      tab: v
    }), {
      replace: true
    })} />
    <Stream items={(stories ? items.filter(p => p.availability?.hasTimeline || p.availability?.hasPerspectives) : items).sort((a, b) => timeOf(b) - timeOf(a))} empty={<Empty title="No reporting here yet" />} />
  </section>;
}
export function Saved() {
  const {
      user,
      lookup,
      route,
      go
    } = useReader(),
    history = route.page === 'history',
    f = route.params.get('format') || '';
  const items = (history ? user.history.map(h => h.id) : user.saved).map(id => lookup.get(id)).filter(p => p && (!f || formats(p).includes(f)));
  return <section className="stack">
    <Back fallback="#account" />
    <h1>{history ? 'Reading history' : 'Saved posts'}</h1>
    {!history && <Tabs label="Saved formats" value={f} items={[['', 'All'], ['watch', 'Watch'], ['read', 'Read']]} choose={v => go(queryRoute('saved', route.params, {
      format: v
    }), {
      replace: true
    })} />}
    <small>{items.length} posts · Only visible to you</small>
    {items.map(p => <Row key={p.id} href={postUrl(p.id)} title={p.title} detail={author(p)} />)}
    {!items.length && <Empty title={history ? 'Your reading history is empty' : 'No saved posts here yet'} href="#home" link="Browse Home" />}
  </section>;
}
export function Activity() {
  const {
      route,
      go,
      activity,
      user,
      update
    } = useReader(),
    f = route.id || 'all';
  const items = activity.filter(a => f === 'all' || a.kind === f);
  return <section className="stack">
    <header className="spread">
      <h1>Activity</h1>
      <button className="text-button" disabled={!items.some(a => !user.read.includes(a.key))} onClick={() => update(s => ({
        ...s,
        read: unique([...s.read, ...items.map(a => a.key)])
      }))}>Mark all read</button>
    </header>
    <Tabs label="Activity type" value={f} items={[['all', 'All'], ['replies', 'Replies'], ['alerts', 'Story alerts']]} choose={v => go('#activity/' + v, {
      replace: true
    })} />
    {items.map(a => <a key={a.key} href={a.href} className={'activity-item ' + (user.read.includes(a.key) ? '' : 'unread')} onClick={() => update(s => ({
      ...s,
      read: unique([...s.read, a.key])
    }))}>
      {a.kind === 'alerts' ? <Bell /> : <MessageCircle />}
      <section>
        <strong>{a.title}</strong>
        <p>{a.text}</p>
        <small>{date(a.at)}</small>
      </section>
    </a>)}
    {!items.length && <Empty title={f === 'alerts' ? 'No story alerts yet' : f === 'replies' ? 'No replies yet' : 'You’re all caught up.'} href={f === 'alerts' ? '#manage' : '#home'} link={f === 'alerts' ? 'Manage story alerts' : 'Browse the feed'}>Your comments and updates from stories with alerts enabled appear here.</Empty>}
  </section>;
}
export function Thread() {
  const {
      route,
      lookup,
      user,
      update
    } = useReader(),
    p = lookup.get(route.id),
    notes = user.comments[route.id] || [],
    [message, setMessage] = useState(''),
    [parent, setParent] = useState(null);
  const field = useRef(null),
    target = route.params.get('at');
  useEffect(() => {
    if (target) document.getElementById('comment-' + target)?.scrollIntoView({
      block: 'center'
    });
  }, [target]);
  if (!p) return <Empty title="Post unavailable" />;
  return <section className="stack">
    <Back fallback={postUrl(p.id)} />
    <h1>Conversation</h1>
    <a href={postUrl(p.id)}>On: {p.title}</a>
    {notes.map((note, i) => <article className={'comment ' + (target === note.at ? 'selected' : '')} id={'comment-' + note.at} key={note.at + i}>
      {note.parent && <blockquote>{notes.find(n => n.at === note.parent)?.text}</blockquote>}
      <small>{user.name} · {date(note.at)}</small>
      <p>{note.text}</p>
      <button className="text-button" onClick={() => {
        setParent(note.at);
        field.current?.focus();
      }}>Reply</button>
    </article>)}
    {!notes.length && <p>Start a conversation about this report.</p>}
    <form className="stack" onSubmit={e => {
      e.preventDefault();
      if (!message.trim()) return;
      const entry = {
        text: message.trim(),
        at: new Date().toISOString(),
        parent
      };
      update(s => ({
        ...s,
        comments: {
          ...s.comments,
          [p.id]: [...(s.comments[p.id] || []), entry]
        }
      }));
      setMessage('');
      setParent(null);
    }}>
      <label>
        {parent ? 'Reply to comment' : 'Your comment'}
        <textarea ref={field} required maxLength={2000} value={message} onChange={e => setMessage(e.target.value)} />
      </label>
      {parent && <button type="button" onClick={() => setParent(null)}>Cancel reply</button>}
      <button className="primary" disabled={!message.trim()}>{parent ? 'Post reply' : 'Add comment'}</button>
      <small>Comments are private to this browser.</small>
    </form>
  </section>;
}
export function Sheet({
  sheet,
  close
}) {
  const {
      user,
      update,
      go,
      open,
      save,
      share,
      notify,
      reset
    } = useReader(),
    ref = useRef(null),
    p = sheet?.post;
  useEffect(() => {
    if (!sheet) return;
    const d = ref.current,
      prev = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      prev?.focus?.({
        preventScroll: true
      });
    };
  }, [sheet?.type]);
  if (!sheet) return null;
  const titles = {
    options: 'Post options',
    report: 'Report this post',
    profile: 'Edit reader profile',
    share: 'Share post',
    clear: 'Clear reader data?',
    local: 'Local context'
  };
  const option = (Icon, label, hint, action) => <button className="list-row" onClick={action}>
    <Icon />
    <section>
      <strong>{label}</strong>
      <small>{hint}</small>
    </section>
    <ChevronRight />
  </button>;
  return <dialog ref={ref} aria-labelledby="sheet-title" onCancel={close} onClick={e => {
    if (e.target === ref.current) close();
  }}><section className="sheet-content">
      <header className="spread">
        <h2 id="sheet-title">{titles[sheet.type]}</h2>
        <button className="icon" onClick={close} aria-label="Close"><X /></button>
      </header>
      {sheet.type === 'options' && <>
        {option(Bookmark, user.saved.includes(p.id) ? 'Unsave' : 'Save', 'Keep this post for later', () => {
          save(p);
          close();
        })}
        {option(Share2, 'Share', 'Copy or send a link', () => {
          close();
          share(p);
        })}
        {option(EyeOff, 'Hide', 'Remove this post from your feed', () => {
          update(s => ({
            ...s,
            hidden: unique([...s.hidden, p.id])
          }));
          close();
          notify('Post hidden', () => update(s => ({
            ...s,
            hidden: s.hidden.filter(id => id !== p.id)
          })));
        })}
        {option(Flag, 'Report', 'Record a concern about this post', () => open({
          type: 'report',
          post: p
        }))}
      </>}
      {sheet.type === 'report' && <form className="stack" onSubmit={e => {
        e.preventDefault();
        const reason = new FormData(e.target).get('reason').trim();
        if (!reason) return;
        update(s => ({
          ...s,
          reports: [...s.reports, {
            id: p.id,
            reason,
            at: new Date().toISOString()
          }]
        }));
        close();
        notify('Report saved on this device');
      }}>
        <p>{p.title}</p>
        <label>Reason<textarea required maxLength={2000} name="reason" /></label>
        <small>Reports are stored on this device. Delivery to a moderation team is unavailable.</small>
        <button>Save local report</button>
      </form>}
      {sheet.type === 'profile' && <form className="stack" onSubmit={e => {
        e.preventDefault();
        const name = new FormData(e.target).get('name').trim();
        if (!name) return;
        update(s => ({
          ...s,
          name
        }));
        close();
      }}>
        <label>Display name<input name="name" defaultValue={user.name} maxLength={60} required /></label>
        <button className="primary">Save profile</button>
      </form>}
      {sheet.type === 'share' && <label>Post link<input readOnly value={sheet.url} onFocus={e => e.target.select()} /></label>}
      {sheet.type === 'clear' && <>
        <p>This removes your saved posts, follows, comments, reports and preferences from this browser.</p>
        <footer className="chips">
          <button onClick={close}>Cancel</button>
          <button className="danger" onClick={() => {
            reset();
            close();
            go('#home');
          }}>Clear reader data</button>
        </footer>
      </>}
      {sheet.type === 'local' && <>
        <h3>{user.settings.city}</h3>
        <p>{sheet.reading?.message || 'Waiting for local data.'}</p>
        {sheet.reading?.observed && <small>Weather {sheet.reading.observed} · Air quality {sheet.reading.airTime}</small>}
        <External href="https://open-meteo.com/">Weather · Open-Meteo</External>
        <External href="https://open-meteo.com/en/docs/air-quality-api">US AQI · Open-Meteo / CAMS</External>
        <a href="#settings">Change local context →</a>
      </>}
    </section></dialog>;
}
