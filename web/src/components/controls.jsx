import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, CirclePlay, Ellipsis, Network, Heart, MessageCircle, GitCommitHorizontal } from 'lucide-react';
import { imageCredit } from '../../../shared/image-credits.js';
import { author, date, imageOf, initials, mediaPlayer, postUrl, profileUrl, safeLink, toggle, topic, videoOf } from '../app/model.js';
export const Reader = createContext(null);
export const useReader = () => useContext(Reader);
export function Back({
  fallback = '#home',
  label
}) {
  const {
    back,
    origin
  } = useReader();
  const section = (origin || fallback).slice(1).split(/[/?]/)[0];
  const names = {
    story: 'post',
    profile: 'profile',
    home: 'Home',
    discover: 'Discover',
    following: 'Following',
    activity: 'Activity',
    account: 'account',
    search: 'results',
    saved: 'saved posts',
    settings: 'settings',
    comments: 'conversation'
  };
  return <a className="back" href={origin || fallback} onClick={e => {
    if (!e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      back(fallback);
    }
  }}>
    <ArrowLeft />
    {label || 'Back to ' + (names[section] || section)}
  </a>;
}
export function External({
  href,
  children = 'Original reporting',
  className = ''
}) {
  const url = safeLink(href);
  return url ? <a className={'out ' + className} href={url} target={url.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">
    {children}
    <ArrowUpRight />
  </a> : null;
}
export function Tabs({
  items,
  value,
  choose,
  label
}) {
  return <nav className="tabs" aria-label={label}>{items.map(([key, text]) => <button type="button" key={key} aria-current={key === value ? 'page' : undefined} onClick={() => choose(key)}>{text}</button>)}</nav>;
}
export function Row({
  href,
  title,
  detail,
  icon: Icon
}) {
  return <a className="list-row" href={href}>
    {Icon && <Icon />}
    <section>
      <strong>{title}</strong>
      {detail && <small>{detail}</small>}
    </section>
    <ChevronRight />
  </a>;
}
export function Empty({
  title,
  children,
  href,
  link
}) {
  return <section className="empty">
    <h2>{title}</h2>
    {children && <p>{children}</p>}
    {href && <a className="button" href={href}>{link}</a>}
  </section>;
}
export function Follow({
  name
}) {
  const {
      user,
      update
    } = useReader(),
    active = user.journalists.includes(name);
  return <button className="text-button follow" aria-pressed={active} aria-label={(active ? 'Unfollow ' : 'Follow ') + name} onClick={() => update(s => ({
    ...s,
    journalists: toggle(s.journalists, name)
  }))}>
    {active ? 'Following' : 'Follow'}
    {active && <Check />}
  </button>;
}
export function Byline({
  post,
  menu = true
}) {
  const {
      open
    } = useReader(),
    name = author(post);
  return <header className="byline">
    <a href={profileUrl(name)} className="avatar" aria-label={'View ' + name}>{initials(name)}</a>
    <a className="byline-name" href={profileUrl(name)}>
      <strong>{name}</strong>
      <small>{[post.publisher !== name ? post.publisher : topic(post), date(post.date)].filter(Boolean).join(' · ')}</small>
    </a>
    <Follow name={name} />
    {menu && <button className="icon" aria-label="Post options" onClick={() => open({
      type: 'options',
      post
    })}><Ellipsis /></button>}
  </header>;
}
export function ContextLinks({
  post
}) {
  const a = post.availability || {};
  return a.hasTimeline || a.hasPerspectives ? <nav className="context-links" aria-label="The wider story">
    {a.hasTimeline && <a href={postUrl(post.id, 'timeline')}>
      <GitCommitHorizontal />
      <strong>Timeline</strong>
      <small>{a.timelineEventCount} events</small>
    </a>}
    {a.hasPerspectives && <a href={postUrl(post.id, 'perspectives')}>
      <Network />
      <strong>Perspectives</strong>
      <small>{a.perspectiveAngleCount} views</small>
    </a>}
  </nav> : null;
}
export function Actions({ post }) {
  const {
      user,
      update
    } = useReader(),
    id = post.id,
    liked = user.liked.includes(id);
  return <footer className="social">
    <button aria-label="Like post" aria-pressed={liked} onClick={() => update(s => ({
      ...s,
      liked: toggle(s.liked, id)
    }))}>
      <Heart />
      {Number(liked)}
    </button>
    <a aria-label="Open comments" href={'#comments/' + encodeURIComponent(id)}>
      <MessageCircle />
      {user.comments[id]?.length || 0}
    </a>
  </footer>;
}
export function Media({
  post,
  watch = false,
  reader = false
}) {
  const {
    user
  } = useReader();
  const [playing, play] = useState(false),
    [failed, fail] = useState(false);
  const holder = useRef(null),
    photo = imageOf(post),
    url = videoOf(post),
    player = reader && watch && url && mediaPlayer(url, user.settings);
  useEffect(() => {
    if (!player || !holder.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.1) play(false);else if (entry.intersectionRatio >= 0.8 && user.settings.autoplay) play(true);
    }, {
      threshold: [0.1, 0.8]
    });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, [player?.src, user.settings.autoplay]);
  const image = photo && !failed && <img src={photo.url} alt={photo.title} loading="lazy" referrerPolicy="no-referrer" onError={() => fail(true)} />;
  if (!image && !(watch && url)) return null;
  return <figure className={'media ' + (watch ? 'video' : '')} ref={holder}>
    {!reader ? <section className={watch && url ? 'cover play' : 'cover'}>{image}{watch && url && <CirclePlay aria-hidden="true" />}</section> : playing && player ? player.native ? <video src={player.src} autoPlay playsInline muted={user.settings.muted} controls /> : <iframe title={post.video?.label || post.title} src={player.src} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> : watch && url ? player ? <button className="cover play" onClick={() => play(true)} aria-label={'Play ' + post.title}>
      {image}
      <CirclePlay />
    </button> : <a className="cover play" href={safeLink(url)} target="_blank" rel="noreferrer">{image}<CirclePlay />Watch original</a> : <section className="cover">{image}</section>}
    {image && !playing && <figcaption className={reader ? undefined : 'credit-overlay'}>
      {reader ? <>
        {photo.url === post.photo?.url && post.photo.caption && <>{post.photo.caption} · </>}
        <small className="credit-links" dangerouslySetInnerHTML={{ __html: imageCredit(photo) }} />
      </> : <details>
        <summary aria-label={'Image credit and source: ' + photo.credit}>{photo.credit}</summary>
        <small className="credit-links" dangerouslySetInnerHTML={{ __html: imageCredit(photo) }} />
      </details>}
    </figcaption>}
  </figure>;
}
export function Card({
  post,
  format
}) {
  const watch = format === 'watch' || format !== 'read' && (post.item?.format === 'watch' || post.formats?.[0] === 'watch');
  const availability = post.availability;
  const context = [
    availability?.hasTimeline && availability.timelineEventCount + ' events',
    availability?.hasPerspectives && availability.perspectiveAngleCount + ' perspectives'
  ].filter(Boolean).join(' · ');
  return <article className="feed-post">
    <Byline post={post} />
    <section className="post-preview">
      <h2><a className="post-open" href={postUrl(post.id)}>{post.title}</a></h2>
      {context && <small className="context-counts">{context}</small>}
      <Media post={post} watch={watch} />
      {!imageOf(post) && !(watch && videoOf(post)) && post.summary && <p>{post.summary}</p>}
    </section>
    <Actions post={post} />
  </article>;
}
const visibleCounts = new Map();
export function Stream({
  items,
  format,
  empty
}) {
  const {
      route
    } = useReader(),
    key = route.hash;
  const [count, setCount] = useState(visibleCounts.get(key) || 12);
  const more = useRef(null);
  useEffect(() => {
    setCount(visibleCounts.get(key) || 12);
  }, [key]);
  useEffect(() => {
    if (!more.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) advance();
    }, {
      rootMargin: '250px'
    });
    observer.observe(more.current);
    return () => observer.disconnect();
    function advance() {
      const n = Math.min(items.length, count + 12);
      visibleCounts.set(key, n);
      setCount(n);
    }
  }, [count, items.length, key]);
  return <>
    {items.slice(0, count).map(p => <Card key={p.id} post={p} format={format} />)}
    {count < items.length && <button ref={more} onClick={() => {
      visibleCounts.set(key, count + 12);
      setCount(count + 12);
    }}>Load more posts</button>}
    {!items.length && empty}
  </>;
}
