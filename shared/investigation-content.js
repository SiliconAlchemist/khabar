const normalize = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function timelineEvents(entries) {
  const events = new Map();
  for (const event of entries ?? []) {
    const time = Date.parse(event.date);
    if (!Number.isFinite(time) || !normalize(event.title) ||
        /^(report published|report added to khabar)$/.test(normalize(event.title))) continue;
    const day = new Date(time).toISOString().slice(0, 10);
    const key = event.id ? 'id:' + event.id : [day, normalize(event.title), normalize(event.status)].join('\0');
    if (!events.has(key)) events.set(key, {...event, date: day});
  }
  return [...events.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function perspectiveGroups(entries = []) {
  const sides = new Map([['for','For'], ['against','Against'], ['conditional','Conditional'], ['unstated','Background']]);
  const targets = new Map();
  for (const view of entries) {
    const target = normalize(view.target);
    if (!target || !sides.has(view.stance)) continue;
    if (!targets.has(target)) targets.set(target, []);
    targets.get(target).push(view);
  }
  const comparisons = new Set([...targets].filter(([, views]) =>
    views.some(view => view.stance === 'for') && views.some(view => view.stance === 'against')).map(([key]) => key));
  const groups = new Map();
  for (const view of entries) {
    if (normalize(view.label) === 'original reporting' && /only report currently linked/i.test(view.detail)) continue;
    const label = comparisons.has(normalize(view.target)) && sides.has(view.stance)
      ? sides.get(view.stance) + ' · ' + view.target.trim().replace(/\s+/g, ' ')
      : view.label?.trim().replace(/\s+/g, ' ') || 'Reporting';
    const key = normalize(label);
    if (!groups.has(key)) groups.set(key, {label, entries: []});
    groups.get(key).entries.push(view);
  }
  return [...groups.values()];
}

export function offersView(availability, view) {
  if (view === 'timeline') return availability?.hasTimeline === true;
  if (view === 'perspectives') return availability?.hasPerspectives === true;
  return true;
}
