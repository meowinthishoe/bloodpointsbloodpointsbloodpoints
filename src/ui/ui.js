'use strict';
/* global Stats, tracker */
const $ = (id) => document.getElementById(id);
const PAGE = 50;
const PERIODS = {
  day: { count: 30, title: 'per day, last 30 days', head: 'Day' },
  week: { count: 16, title: 'per week, last 16 weeks', head: 'Week' },
  month: { count: 12, title: 'per month, last 12 months', head: 'Month' },
};
const ROLES = { survivor: 'Survivor', killer: 'Killer', unknown: 'Unknown role' };
const MAXED = 10000; // the most one score category can give

/** Remembers a choice for the next time the window opens. */
const saved = (key, allowed) => (allowed.includes(localStorage[key]) ? localStorage[key] : allowed[0]);

let state = null;
let view = saved('view', ['day', 'match', 'week', 'month', 'all']);
let metric = saved('metric', ['bloodpoints', 'games']); // what the day, week and month charts show
let filter = null; // { name, test }: only the games that pass in Game view
let page = 0;
const open = new Map(); // id -> the whole game, for the games that are opened
let totals = {}; // what the totals were last drawn for
let drawn = ''; // the chart that is showing

/* ---------- formatting ---------- */
// Formatters are slow to make, so each is made once.
const formats = new Map();
const format = (t, o) => {
  const key = JSON.stringify(o);
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(undefined, o));
  return formats.get(key).format(t);
};
const whole = new Intl.NumberFormat();
const full = (n) => (n === null ? '–' : whole.format(Math.round(n)));
const bp = (n) => (n === null ? 'Unknown' : `${full(n)} BP`);
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const date = format;
const games = (n) => `${whole.format(n)} ${n === 1 ? 'game' : 'games'}`;
const when = (t) => format(t, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const duration = (s) => (s === null ? '–' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

const time = (t) => format(t, { hour: 'numeric', minute: '2-digit' });
const perGame = (s) => (s.average === null ? '' : `${full(s.average)} per game`);
/** The site writes results in capitals. */
const result = (p) => (p.status?.name ? p.status.name.charAt(0).toUpperCase() + p.status.name.slice(1).toLowerCase() : '');
const nameOf = (m) => m.me.character?.name || ROLES[m.me.role] || 'Game';

/** "Today", "Yesterday" or the date, for the headings in the game list. */
function dayName(t) {
  const key = Stats.periodKey(t, 'day');
  if (key === Stats.periodKey(Date.now(), 'day')) return 'Today';
  if (key === Stats.periodKey(Stats.periodStart(Date.now(), 'day', -1), 'day')) return 'Yesterday';
  const sameYear = new Date(t).getFullYear() === new Date().getFullYear();
  return date(t, { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

function periodName(start, period) {
  if (period === 'month') return date(start, { month: 'long', year: 'numeric' });
  if (period === 'week') return `Week of ${date(start, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  return date(start, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

/** Element builder. Text from the site only ever goes in as text. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const NS = 'http://www.w3.org/2000/svg';
/** One of the line icons at the top of index.html. */
function glyph(name) {
  const svg = document.createElementNS(NS, 'svg');
  const use = document.createElementNS(NS, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/* ---------- pictures ---------- */
/** A picture from the stats site. It disappears quietly when it can't load. */
function picture(path, alt = '') {
  const img = el('img', { alt, loading: 'lazy', onerror: () => img.remove() });
  if (path) img.src = path.startsWith('https') ? path : `https://assets.live.bhvraccount.com/${path}`;
  return path ? img : null;
}
const icon = (kind) => (it) => el('span', { className: `icon ${kind}`, title: it.name || '' }, picture(it.image, it.name || ''));
const portrait = (character, role, title = '') => el('span', { className: `portrait ${role || ''}`, title }, picture(character?.image));

/** Four small meters, one per score category. */
function meters(scores) {
  if (!scores.length) return null;
  return el('span', { className: 'meters' }, ...scores.map((s) => el('span', { title: `${s.name ? `${s.name}: ` : ''}${full(s.value)}` }, meter(s.value))));
}
function meter(value) {
  const fill = el('i', { className: value >= MAXED ? 'full' : '' });
  fill.style.width = `${Math.min(100, ((value || 0) / MAXED) * 100)}%`;
  return fill;
}

/** Bloodpoints or games split into one coloured part per role. */
function parts(split, value) {
  return split.filter((r) => value(r)).map((r) => {
    const part = el('i', { className: r.role });
    part.style.flexGrow = value(r);
    return part;
  });
}

/* ---------- totals ---------- */
function tile(label, from, matches, points) {
  const s = Stats.summarise(matches);
  const max = Math.max(1, ...points.map((p) => p.total || 0));
  const current = Stats.periodKey(Date.now(), 'day');
  return el('div', { className: 'tile' },
    el('span', { className: 'label' }, el('strong', {}, label), from),
    el('span', { className: 'value' }, full(s.total)),
    el('span', { className: 'sub' }, s.matches ? [games(s.matches), perGame(s)].filter(Boolean).join(', ') : 'No games saved'),
    el('span', { className: 'spark', 'aria-hidden': 'true' }, ...points.map((p, i) => {
      const next = points[i + 1];
      const bar = el('i', { className: p.key <= current && (!next || next.key > current) ? 'now' : '' });
      bar.style.height = `${((p.total || 0) / max) * 100}%`;
      return bar;
    })));
}

function renderHero(now) {
  const inside = Stats.inPeriod(now, 'day');
  const s = Stats.summarise(state.matches.filter((m) => inside(m.time)));
  $('today').replaceChildren(
    el('span', { className: 'label' }, 'Today'),
    el('strong', { className: `value ${s.matches ? '' : 'none'}` }, s.matches ? full(s.total) : 'No games yet'),
    el('span', { className: 'sub' }, s.matches ? el('strong', {}, games(s.matches)) : 'Your next game shows up here.', s.average === null ? null : perGame(s)));

  const [m] = state.matches;
  $('scene').replaceChildren(...[picture(m.mapImage)].filter(Boolean));
  $('last').className = m.me.role || '';
  $('last').onclick = () => reveal(m.id);
  $('last').replaceChildren(...[
    el('span', { className: 'caption' },
      el('span', { className: 'label' }, `Last game, ${inside(m.time) ? time(m.time) : when(m.time)}`),
      el('strong', { className: 'value' }, full(m.bloodpoints)),
      el('strong', { className: 'name' }, nameOf(m)),
      el('span', { className: 'sub' }, [m.map, m.me.character && result(m.me)].filter(Boolean).join(', ') || (m.source === 'screen' ? 'From the scoreboard' : '')),
      meters(m.me.scores)),
    m.me.character ? el('span', { className: 'figure' }, picture(m.me.character.image)) : null,
  ].filter(Boolean));
}

const warning = (text) => el('p', {}, glyph('warn'), text);

function renderTiles(now) {
  const inside = (period) => {
    const test = Stats.inPeriod(now, period);
    return state.matches.filter((m) => test(m.time));
  };
  const start = (period) => Stats.periodStart(now, period);
  const daysOf = (period, count) => Stats.timeline(inside(period), 'day', count, Stats.periodStart(now, period, 1) - 1);
  const first = state.matches[state.matches.length - 1].time;
  const month = start('month');
  $('tiles').replaceChildren(
    tile('This week', `from ${date(start('week'), { weekday: 'long', month: 'short', day: 'numeric' })}`, inside('week'), daysOf('week', 7)),
    tile('This month', `from ${date(month, { month: 'long', day: 'numeric' })}`, inside('month'),
      daysOf('month', new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate())),
    tile('All saved games', `from ${date(first, { month: 'short', day: 'numeric', year: 'numeric' })}`, state.matches, Stats.fullTimeline(state.matches, now).points));

  const notes = [];
  for (const g of state.gaps.slice(-3)) {
    notes.push(warning(
      `Games between ${when(g.from)} and ${when(g.to)} may be missing. The stats site no longer listed them, so totals for those days could be low.`));
  }
  const { unknown } = Stats.summarise(state.matches);
  if (unknown) notes.push(warning(`${games(unknown)} had no bloodpoints value on the stats site, so only the game count includes ${unknown === 1 ? 'it' : 'them'}.`));
  const bare = state.matches.filter((m) => m.source === 'screen' && !m.bonuses).length;
  if (bare) notes.push(warning(`${games(bare)} read from the scoreboard ${bare === 1 ? 'counts' : 'count'} without offerings and event bonuses, so totals could be low.`));
  $('notes').replaceChildren(...notes);
}

/* ---------- chart ---------- */
/** Gridline spacing. Whole numbers only: there is no half a game. */
function niceStep(max) {
  const rough = max / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map((n) => n * mag).find((n) => n >= rough && Number.isInteger(n));
}

/** `lines` are texts, or elements for the parts of a bar. */
function showTip(target, lines) {
  const tip = $('tip');
  tip.replaceChildren(el('strong', {}, lines[0]), ...lines.slice(1).map((l) => (l instanceof Node ? l.cloneNode(true) : el('span', {}, l))));
  tip.hidden = false;
  const b = target.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(8, b.left + b.width / 2 - t.width / 2), innerWidth - t.width - 8)}px`;
  tip.style.top = `${Math.max(8, b.top - t.height - 6)}px`;
}
const hideTip = () => { $('tip').hidden = true; };

const byMetric = (r) => (metric === 'games' ? r.matches : r.total);
const key = (role, ...rest) => el('span', { className: 'key' }, el('i', { className: role }), ...rest);

/** Draws points of { value, parts, axis, tip, pick }. A point without `axis` gets no label below it. */
function renderChart(points, roles) {
  hideTip();
  const max = Math.max(0, ...points.map((p) => p.value || 0));
  const step = max ? niceStep(max) : 0;
  const top = step ? Math.ceil(max / step) * step : 1;
  const plot = el('div', { className: 'plot' });
  for (let v = step; step && v <= top; v += step) {
    const line = el('div', { className: 'grid' }, el('span', {}, compact.format(v)));
    line.style.bottom = `${(v / top) * 100}%`;
    plot.append(line);
  }
  const highest = points.findLastIndex((p) => p.value === max);
  const bars = el('div', { className: 'bars' });
  points.forEach((p, i) => {
    const tip = () => showTip(slot, p.tip);
    const slot = el('button', {
      className: `slot ${p.faint ? 'faint' : ''}`, 'aria-label': p.tip.map((l) => l.textContent ?? l).join(', '), onclick: p.pick,
      onpointerenter: tip, onpointerleave: hideTip, onfocus: tip, onblur: hideTip,
    });
    if (p.value) {
      const bar = el('span', { className: 'bar' }, ...p.parts);
      bar.style.height = `${(p.value / top) * 100}%`;
      if (i === highest) bar.append(el('b', {}, compact.format(p.value)));
      slot.append(bar);
    }
    if (p.axis) slot.append(el('span', { className: 'x' }, p.axis));
    bars.append(slot);
  });
  plot.append(bars);
  // The bars only grow in when it is another chart, not each time a sync redraws it.
  const now = [view, view === 'match' ? '' : metric, page, filter?.name].join();
  $('chart').className = now === drawn ? '' : 'grow-in';
  drawn = now;
  $('chart').replaceChildren(plot);
  $('legend').replaceChildren(...Object.keys(ROLES).filter((r) => roles.has(r)).map((r) => key(r, ROLES[r])));
}

/** Leaves out labels that would run into each other, starting from the newest. */
function thin(labels) {
  const apart = Math.ceil(labels.length / 9);
  let last = Infinity;
  return labels.map((l, i) => [l, i]).reverse().map(([l, i]) => {
    if (!l || last - i < apart) return null;
    last = i;
    return l;
  }).reverse();
}

/* ---------- tables ---------- */
const head = (...cells) => el('thead', {}, el('tr', {}, ...cells.map(([t, cls = '']) => el('th', { className: cls, scope: 'col' }, t))));
const num = (value, cls = '') => el('td', { className: `num ${cls}` }, value);

function showGames(name, test) {
  view = 'match';
  filter = { name, test };
  page = 0;
  render();
  $('views').scrollIntoView();
}
/** Opens one game in the full list. */
async function reveal(id) {
  await load(id);
  view = 'match';
  filter = null;
  page = Math.max(0, Math.floor(state.matches.findIndex((m) => m.id === id) / PAGE));
  render();
  $(`m${id}`)?.closest('tr').scrollIntoView({ block: 'center' });
}
function show(period, start) {
  const inside = Stats.inPeriod(start, period);
  showGames(periodName(start, period), (m) => inside(m.time));
}

function renderTimeline(points, period, title) {
  $('chart-title').textContent = `${metric === 'games' ? 'Games' : 'Bloodpoints'} ${title}`;
  const labels = thin(points.map((p) => date(p.start, period === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' })));
  const roles = new Set();
  renderChart(points.map((p, i) => {
    const split = Stats.split(p.list);
    split.forEach((r) => roles.add(r.role));
    const name = periodName(p.start, period);
    return {
      value: byMetric(p),
      parts: parts(split, byMetric),
      axis: labels[i],
      tip: p.matches
        ? [...(metric === 'games' ? [games(p.matches), bp(p.total)] : [bp(p.total), games(p.matches)]),
          ...split.map((r) => key(r.role, `${ROLES[r.role]}: ${metric === 'games' ? games(r.matches) : bp(r.total)}`)), name]
        : ['No games saved', name],
      pick: () => { if (p.matches) show(period, p.start); },
    };
  }), roles);
}

function renderAll() {
  const { period, points } = Stats.fullTimeline(state.matches, Date.now());
  renderTimeline(points, period, `per ${period}, all saved games`);

  const { game, day } = Stats.bests(state.matches);
  const characters = Stats.byCharacter(state.matches);
  const card = (label, value, sub, pick, who, cls = '') => el('button', { className: `best ${who?.role || ''} ${cls}`, onclick: pick },
    el('span', { className: 'label' }, label), el('span', { className: 'value' }, value), el('span', { className: 'sub' }, sub),
    who?.character ? el('span', { className: 'figure' }, picture(who.character.image)) : null);
  const inDay = day && Stats.inPeriod(day.start, 'day');
  $('bests').replaceChildren(...[
    game && card('Best game', full(game.bloodpoints), [game.me.character?.name, date(game.time, { month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join(', '),
      () => reveal(game.id), game.me, 'record'),
    day && card('Best day', full(day.total), `${periodName(day.start, 'day')}, ${games(day.matches)}`, () => show('day', day.start),
      Stats.byCharacter(state.matches.filter((m) => inDay(m.time)))[0], 'record'),
    ...Stats.split(state.matches).filter((r) => r.role !== 'unknown').map((r) => card(`As ${r.role}`, games(r.matches), perGame(r),
      () => showGames(`As ${r.role}`, (m) => m.me.role === r.role), characters.find((c) => c.role === r.role) || r)),
  ].filter(Boolean));

  $('characters').hidden = !characters.length;
  $('cast').replaceChildren(...characters.map((c) => el('button', {
    className: `character ${c.role || ''}`, onclick: () => showGames(c.name, (m) => m.me.character?.name === c.name),
  },
  el('span', { className: 'figure' }, picture(c.character.image)),
  el('span', { className: 'name' }, c.name),
  el('span', { className: 'value' }, full(c.total)),
  el('span', { className: 'sub' }, games(c.matches)),
  el('span', { className: 'sub' }, perGame(c)))));
}

function renderPeriods(period) {
  const { count, title, head: name } = PERIODS[period];
  renderTimeline(Stats.timeline(state.matches, period, count, Date.now()), period, title);
  const all = Stats.groupBy(state.matches, period);
  const best = Math.max(1, ...all.map((p) => p.total || 0));
  $('table').replaceChildren(
    head([name], ['Played as'], ['Games', 'num'], ['Average per game', 'num'], ['', 'shares'], ['Bloodpoints', 'num']),
    el('tbody', {}, ...onPage(all).map((p) => {
      const cast = Stats.byCharacter(p.list);
      const share = el('span', { className: 'share' }, ...parts(Stats.split(p.list), (r) => r.total));
      share.style.width = `${((p.total || 0) / best) * 100}%`;
      const record = p.total === best && all.length > 1;
      return el('tr', { className: 'click period', onclick: () => show(period, p.start) },
        el('td', {}, el('button', { className: 'link strong' }, periodName(p.start, period))),
        el('td', {}, el('span', { className: 'cast' },
          ...cast.slice(0, 5).map((c) => portrait(c.character, c.role, `${c.name}, ${games(c.matches)}`)),
          cast.length > 5 ? el('span', { className: 'dim' }, `+${cast.length - 5}`) : null)),
        num(whole.format(p.matches)), num(full(p.average)),
        el('td', { className: 'shares', 'aria-hidden': 'true' }, share),
        el('td', { className: `num points ${record ? 'gold' : ''}`, title: record ? `Your best ${period}` : '' }, full(p.total)));
    })));
  renderPages(all.length, `${name}s`);
}

function loadout(p) {
  const groups = [['perk', p.perks], ['offering', [p.offering]], ['item', [p.power]], ['item add-on', p.addOns]]
    .map(([kind, list]) => list.filter(Boolean).map(icon(kind))).filter((g) => g.length);
  return el('div', { className: 'loadout' }, ...groups.map((g) => el('span', {}, ...g)));
}

function detail(m) {
  const row = (p) => el('tr', { className: `${p.role || ''} ${p === m.me ? 'you' : ''}` },
    el('td', {}, el('div', { className: 'who' }, portrait(p.character, p.role),
      el('span', { className: 'strong' }, p.character?.name || 'Unknown character'), p === m.me ? el('span', { className: 'tag' }, 'You') : null)),
    el('td', {}, result(p) || null, p.seconds === null ? null : el('div', { className: 'dim' }, duration(p.seconds))),
    el('td', { className: 'load' }, loadout(p)),
    ...[0, 1, 2, 3].map((i) => {
      const value = p.scores[i]?.value ?? null;
      return el('td', { className: `num score ${value >= MAXED ? 'gold' : ''}`, title: p.scores[i]?.name || '' }, full(value), el('span', {}, meter(value)));
    }),
    num(full(p.bloodpoints), 'points'));
  // Survivors and killers score in different categories, so each side has its own headings.
  const side = (title, players) => {
    if (!players.length) return [];
    const names = players.find((p) => p.scores.length)?.scores.map((s) => s.name) || [];
    return [
      el('thead', {}, el('tr', {}, ...[title, 'Result', 'Loadout'].map((t) => el('th', { scope: 'col', className: t === 'Loadout' ? 'load' : '' }, t)),
        ...[0, 1, 2, 3].map((i) => el('th', { scope: 'col', className: 'num' }, names[i] || '')), el('th', { scope: 'col', className: 'num' }, 'Bloodpoints'))),
      el('tbody', {}, ...players.map(row)),
    ];
  };
  const all = [m.me, ...m.others];
  const { screen } = m;
  const agrees = screen?.bonuses && screen.bloodpoints === m.me.bloodpoints;
  const check = screen && el('p', { className: 'check' }, agrees ? glyph('check') : null, !screen.bonuses
    ? `The scoreboard showed ${full(screen.score)}. Its bonuses couldn't be measured, so there was no total to compare.`
    : m.me.bloodpoints === null ? `The stats site had no total for this game. ${full(screen.bloodpoints)} was measured on your screen.`
      : agrees ? 'Checked: your screen and the stats site show the same bloodpoints.'
        : `Your screen gave ${full(screen.bloodpoints)}, the stats site ${full(m.me.bloodpoints)}. The stats site's number is used.`);
  return el('div', { className: 'players' }, el('table', {},
    ...side('Survivors', all.filter((p) => p.role === 'survivor')),
    ...side('Killer', all.filter((p) => p.role === 'killer')),
    ...side('Players', all.filter((p) => !p.role))), check);
}

/** Fetches everything about a game, for its details. */
async function load(id) {
  const match = await tracker.match(id);
  if (match) open.set(id, match);
  else open.delete(id);
}

const detailRow = (m) => el('tr', { className: 'details' }, el('td', { colSpan: 6, className: 'detail' }, detail(m)));

/** Opens or closes a game, touching only its own row. */
async function toggle(id) {
  if (!open.delete(id)) await load(id);
  const button = $(`m${id}`);
  if (!button) return;
  const row = button.closest('tr');
  const match = open.get(id);
  row.classList.toggle('open', Boolean(match));
  button.setAttribute('aria-expanded', String(Boolean(match)));
  if (row.nextElementSibling?.className === 'details') row.nextElementSibling.remove();
  if (match) row.after(detailRow(match));
}

const onPage = (list) => {
  page = Math.min(page, Math.max(0, Math.ceil(list.length / PAGE) - 1));
  return list.slice(page * PAGE, (page + 1) * PAGE);
};
const pageRange = (total) => `${whole.format(page * PAGE + 1)}–${whole.format(Math.min(total, (page + 1) * PAGE))}`;

/** Buttons for the pages around this one, first and last when there are many, and a box to type a page. */
function renderPages(total, noun) {
  const last = Math.ceil(total / PAGE) - 1;
  $('pages').hidden = last < 1;
  if (last < 1) return;
  const go = (to) => {
    page = to;
    $('page-input')?.blur();
    render();
    $('views').scrollIntoView();
  };
  const step = (id, label, to) => el('button', { id, disabled: to < 0 || to > last || to === page, onclick: () => go(to) }, label);
  const many = last >= 3;
  const near = Array.from({ length: last + 1 }, (_, n) => n).filter((n) => !many || Math.abs(n - page) <= 1);
  // A sync can redraw the page while a number is being typed.
  const old = $('page-input');
  const typed = old && old === document.activeElement ? old.value : String(page + 1);
  const input = el('input', {
    id: 'page-input', value: typed, inputMode: 'numeric', maxLength: 7, autocomplete: 'off', 'aria-label': `Page number, 1 to ${last + 1}`,
    onfocus: () => input.select(),
    onkeydown: (e) => {
      if (e.key !== 'Enter') return;
      const wanted = Number(input.value.replace(/[\s(),.]/g, '') || NaN);
      if (Number.isInteger(wanted)) go(Math.min(Math.max(wanted, 1), last + 1) - 1);
      else { input.value = page + 1; input.select(); }
    },
  });
  $('pages').replaceChildren(...[
    el('span', { className: 'dim' }, `${noun} ${pageRange(total)} of ${whole.format(total)}`),
    many ? step('page-first', 'First', 0) : null,
    step('page-prev', 'Previous', page - 1),
    ...near.map((n) => el('button', {
      id: `page-${n + 1}`, className: 'number', 'aria-label': `Page ${n + 1}`, 'aria-current': n === page ? 'page' : 'false', onclick: () => go(n),
    }, String(n + 1))),
    step('page-next', 'Next', page + 1),
    many ? step('page-last', 'Last', last) : null,
    el('label', { className: 'dim' }, 'Page', input, `of ${last + 1}`),
  ].filter(Boolean));
}

function renderMatches() {
  const list = state.matches
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => !filter || filter.test(m));
  const shown = onPage(list);
  const range = page ? `games ${pageRange(list.length)}` : `latest ${shown.length}`;
  $('chart-title').textContent = `Bloodpoints per game, ${filter
    ? filter.name + (list.length > PAGE ? ` (${range})` : '') : range}`;
  const points = [...shown].reverse().map(({ m }) => m);
  // The first game of each day carries the date.
  const labels = thin(points.map((m, i) => (i && Stats.periodKey(m.time, 'day') === Stats.periodKey(points[i - 1].time, 'day')
    ? null : date(m.time, { month: 'short', day: 'numeric' }))));
  renderChart(points.map((m, i) => ({
    value: m.bloodpoints,
    parts: [el('i', { className: m.me.role || 'unknown' })],
    faint: m.custom,
    axis: labels[i],
    tip: [bp(m.bloodpoints), key(m.me.role || 'unknown', [m.me.character?.name || ROLES[m.me.role || 'unknown'], m.map].filter(Boolean).join(', ')),
      when(m.time), m.custom ? 'Custom game, not counted' : ''].filter(Boolean),
    pick: async () => {
      if (!open.has(m.id)) await toggle(m.id);
      $(`m${m.id}`)?.closest('tr').scrollIntoView({ block: 'center' });
    },
  })), new Set(points.map((m) => m.me.role || 'unknown')));

  const days = new Map(Stats.groupBy(list.map(({ m }) => m), 'day').map((d) => [d.key, d]));
  let day = days.size > 1 ? null : [...days.keys()][0]; // A single day is already in the title.
  const rows = shown.flatMap(({ m, i }) => {
    const pace = Stats.perHour(state.matches, i, state.gaps);
    const isOpen = open.has(m.id);
    const dayKey = Stats.periodKey(m.time, 'day');
    const starts = dayKey !== day && days.get(dayKey);
    day = dayKey;
    return [
      starts ? el('tr', { className: 'day' }, el('th', { colSpan: 6, scope: 'colgroup' }, el('div', {},
        el('strong', {}, dayName(m.time)), el('span', {}, starts.matches ? games(starts.matches) : ''), el('span', {}, starts.total === null ? '' : bp(starts.total))))) : null,
      el('tr', { className: `click game ${isOpen ? 'open' : ''}`, onclick: () => toggle(m.id) },
        el('td', {}, el('div', { className: 'who' }, glyph('chevron'), portrait(m.me.character, m.me.role),
          el('div', {},
            el('button', { className: 'link strong', 'aria-expanded': String(isOpen), id: `m${m.id}` }, nameOf(m)),
            el('div', { className: 'dim' }, [time(m.time), m.me.character && m.me.role, result(m.me).toLowerCase()].filter(Boolean).join(', '))))),
        el('td', { className: 'place' }, el('span', { className: 'map' }, picture(m.mapImage)),
          el('div', {}, m.map || (m.source === 'screen' ? 'From the scoreboard' : '–'),
            m.custom ? el('div', { className: 'dim' }, 'Custom game, not counted') : null,
            m.source === 'screen' && !m.bonuses ? el('div', { className: 'dim' }, 'Without bonuses') : null)),
        el('td', {}, meters(m.me.scores)),
        num(duration(m.me.seconds)), num(pace === null ? '–' : full(pace)), num(full(m.bloodpoints), 'points')),
      isOpen ? detailRow(open.get(m.id)) : null,
    ].filter(Boolean);
  });
  $('table').replaceChildren(
    head(['Game'], ['Map'], ['Scores'], ['Time', 'num'], ['BP per hour', 'num'], ['Bloodpoints', 'num']),
    el('tbody', {}, ...rows));
  renderPages(list.length, 'Games');
}

/* ---------- page ---------- */
function renderSync() {
  const { status, added, message } = state.sync;
  const last = state.lastSync ? `Last synced ${when(state.lastSync)}` : '';
  const text = {
    syncing: 'Syncing…',
    error: 'The last sync failed',
    ok: `${last}, ${added ? `${added} new` : 'nothing new'}`,
    imported: added ? `Imported ${games(added)}` : 'Those games were already saved',
    unlinked: 'No game platform linked',
    signedout: 'The stats site signed you out',
  }[status] || last;
  const reading = state.readingScreen && status !== 'syncing' ? 'Reading the scoreboard while you play' : '';
  const node = $('sync-text');
  node.className = ['error', 'unlinked', 'signedout'].includes(status) ? 'bad' : status;
  node.title = [text, reading].filter(Boolean).join('. ');
  node.replaceChildren(...[text, reading].filter(Boolean).map((t) => el('span', {}, t)));
  // The header has no room for what went wrong and what to do about it.
  const alert = status === 'error' ? message
    : status === 'unlinked' ? 'Your Behaviour account has no game platform linked. On the stats site, press Link Platforms, then reload the page.' : '';
  $('alert').hidden = !alert;
  if ($('alert').textContent !== alert) $('alert').replaceChildren(glyph('warn'), alert);
  $('sync').disabled = status === 'syncing';
  $('sync').hidden = !state.linked;
  $('sync-label').textContent = status === 'signedout' ? 'Sign in' : 'Sync now';
}

function render() {
  if (!state) return;
  renderSync();
  const any = state.matches.length > 0;
  $('empty').hidden = any;
  $('content').hidden = !any;
  if (!any) return;
  const focus = document.activeElement?.id;
  const today = Stats.periodKey(Date.now(), 'day');
  if (totals.matches !== state.matches || totals.today !== today) {
    totals = { matches: state.matches, today };
    renderHero(Date.now());
    renderTiles(Date.now());
  }
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
  $('metrics').hidden = view === 'match';
  for (const b of document.querySelectorAll('[data-metric]')) b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
  $('clear-filter').hidden = !(view === 'match' && filter);
  if (filter) $('clear-filter').replaceChildren(filter.name, glyph('close'));
  $('bests').hidden = view !== 'all';
  $('characters').hidden = view !== 'all';
  $('list').hidden = view === 'all';
  if (view === 'match') renderMatches();
  else if (view === 'all') renderAll();
  else renderPeriods(view);
  if (focus) $(focus)?.focus({ preventScroll: true });
}

function renderUpdate(u) {
  const views = {
    idle: ['', 'Check for updates', tracker.checkUpdate],
    dev: ['Updates only work in the installed app.', 'Check for updates', tracker.checkUpdate],
    checking: ['Checking…', 'Check for updates', null],
    current: ['You have the latest version.', 'Check for updates', tracker.checkUpdate],
    available: [`Version ${u.next} is available.`, 'Download update', tracker.downloadUpdate],
    downloading: [`Downloading ${u.percent}%`, 'Download update', null],
    ready: [`Version ${u.next} is ready.`, 'Restart and update', tracker.installUpdate],
    error: [`Update failed: ${u.message}`, 'Try again', tracker.checkUpdate],
  };
  const [text, label, action] = views[u.status];
  $('version').textContent = `Version ${u.version}`;
  $('update-text').textContent = text;
  $('update-text').classList.toggle('bad', u.status === 'error');
  $('update').textContent = label;
  $('update').disabled = !action;
  $('update').classList.toggle('primary', u.status === 'available' || u.status === 'ready');
  $('update').onclick = action && (() => action());
}

for (const b of document.querySelectorAll('[data-view]')) {
  b.addEventListener('click', () => { view = b.dataset.view; localStorage.view = view; filter = null; page = 0; render(); });
}
for (const b of document.querySelectorAll('[data-metric]')) {
  b.addEventListener('click', () => { metric = b.dataset.metric; localStorage.metric = metric; render(); });
}
$('clear-filter').addEventListener('click', () => { filter = null; page = 0; render(); });
$('sync').addEventListener('click', () => tracker.sync());
function openImport() {
  $('paste').value = '';
  $('import-error').textContent = '';
  $('copy-command').textContent = 'Copy';
  $('import-dialog').showModal();
  $('paste').focus();
}
function importDone({ ok, message }) {
  $('import-error').textContent = ok ? '' : message;
  if (ok) $('import-dialog').close();
}
$('import').addEventListener('click', openImport);
$('empty-import').addEventListener('click', openImport);
$('import-cancel').addEventListener('click', () => $('import-dialog').close());
$('import-go').addEventListener('click', async () => importDone(await tracker.importText($('paste').value)));
$('import-file').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (!file) return;
  if (/\.(png|jpe?g)$/i.test(file.name)) readShot(file, file.lastModified);
  else importDone(await tracker.importText(await file.text()));
});
$('paste').addEventListener('paste', (e) => {
  const picture = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
  if (!picture) return;
  e.preventDefault();
  readShot(picture, Date.now());
});

let shot = null;
async function readShot(file, time) {
  $('import-error').textContent = '';
  const read = await tracker.readScreenshot(new Uint8Array(await file.arrayBuffer()));
  if (!read.ok) { importDone(read); return; }
  shot = read;
  $('import-dialog').close();
  $('shot-text').textContent = `The scoreboard shows ${full(read.score)} for you as ${read.killer ? 'killer' : 'survivor'}. That leaves out offerings and event bonuses, so change the number if you know what you really earned.`;
  $('shot-points').value = read.score;
  const local = new Date(time - new Date(time).getTimezoneOffset() * 60000);
  $('shot-time').value = local.toISOString().slice(0, 16);
  $('shot-error').textContent = '';
  $('shot-dialog').showModal();
}
$('shot-cancel').addEventListener('click', () => $('shot-dialog').close());
$('shot-add').addEventListener('click', async () => {
  const { ok, message } = await tracker.addGame({
    time: new Date($('shot-time').value).getTime(),
    bloodpoints: $('shot-points').value === '' ? null : Number($('shot-points').value),
    score: shot.score,
    killer: shot.killer,
  });
  $('shot-error').textContent = ok ? '' : message;
  if (ok) $('shot-dialog').close();
});

function showNews(entries, title) {
  $('news-title').textContent = title;
  $('news').replaceChildren(...entries.flatMap((e) => [
    el('h3', {}, `Version ${e.version}`),
    el('ul', {}, ...e.changes.map((c) => el('li', {}, c)))]));
  $('news-dialog').showModal();
}

/* ---------- export ---------- */
$('show-export').addEventListener('click', () => {
  $('export-text').textContent = '';
  $('export-text').className = '';
  $('export-dialog').showModal();
});
for (const b of document.querySelectorAll('[data-export]')) {
  b.addEventListener('click', async () => {
    const { ok, count, file, message } = await tracker.exportGames(b.dataset.export);
    $('export-text').className = message ? 'error' : '';
    $('export-text').textContent = ok ? `Saved ${games(count)} to ${file}.` : message || '';
  });
}
$('export-close').addEventListener('click', () => $('export-dialog').close());

/* ---------- settings ---------- */
function renderSettings(settings) {
  for (const box of document.querySelectorAll('[data-setting]')) box.checked = settings[box.dataset.setting];
}
for (const box of document.querySelectorAll('[data-setting]')) {
  box.addEventListener('change', () => tracker.setSetting(box.dataset.setting, box.checked));
}
$('show-settings').addEventListener('click', async () => {
  renderSettings(await tracker.settings());
  $('settings-dialog').showModal();
});
$('settings-close').addEventListener('click', () => $('settings-dialog').close());
tracker.onSettings(renderSettings);

/* ---------- status ---------- */
async function renderStatus() {
  const s = await tracker.status();
  const { game, picture, board, score, balance, error } = s.seen;
  const site = [];
  if (s.sync.status === 'signedout') site.push('You are signed out. Press Sign in at the top.');
  else if (s.sync.status === 'error') site.push(s.sync.message);
  if (s.lastSync) site.push(`Last answered ${when(s.lastSync)}.`);
  else if (!site.length) site.push('Not synced yet.');
  if (s.siteList) site.push(s.siteList.newest ? `It listed ${games(s.siteList.count)}. The newest started ${when(s.siteList.newest)}.` : 'It listed no games.');

  const screen = [];
  if (!s.readScreen) screen.push('Turned off. You can turn it on in Settings.');
  else if (!game) screen.push('Dead by Daylight has not been open since this app started.');
  else {
    screen.push(`Dead by Daylight was last seen ${when(game.time)}, at ${game.width} × ${game.height}.`);
    if (!picture) screen.push('Its picture comes through black, so nothing can be read. Try another display mode in the game, such as windowed fullscreen.');
    if (!board) screen.push('No scoreboard has been seen yet.');
    else if (score && board.time - score.time < 60000) screen.push(`The last scoreboard was seen ${when(board.time)}, with a score of ${full(score.value)}.`);
    else screen.push(`The last scoreboard was seen ${when(board.time)}, but its score was unclear, so nothing was saved.`);
    screen.push(balance ? `Your bloodpoint balance was last read ${when(balance.time)}: ${full(balance.value)}.` : 'Your bloodpoint balance has not been read yet.');
  }
  if (error) screen.push(`Something went wrong: ${error}`);
  $('status').replaceChildren(
    el('section', {}, el('h3', {}, 'Stats site'), ...site.map((t) => el('p', {}, t))),
    el('section', {}, el('h3', {}, 'Scoreboard reading'), ...screen.map((t) => el('p', {}, t))));
}
let statusTimer;
$('show-status').addEventListener('click', async () => {
  await renderStatus();
  $('status-dialog').showModal();
  statusTimer = setInterval(renderStatus, 2000);
});
$('status-dialog').addEventListener('close', () => clearInterval(statusTimer));
$('status-close').addEventListener('click', () => $('status-dialog').close());

$('news-close').addEventListener('click', () => $('news-dialog').close());
$('show-changelog').addEventListener('click', async () => showNews(await tracker.changelog(), 'What\'s new'));
tracker.news().then((entries) => { if (entries.length) showNews(entries, 'Bloodpoint Tracker was updated'); });
$('main').focus(); // So the arrow and page keys scroll it.
$('copy-command').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('command').textContent);
  $('copy-command').textContent = 'Copied';
});
$('open-site').addEventListener('click', () => tracker.openSite());
$('sign-in').addEventListener('click', () => tracker.openSite());

// The games only come along when they changed.
async function receive({ matches, ...rest }) {
  if (!state && !matches) return; // The first answer is still on its way.
  state = { ...state, ...rest, matches: matches || state.matches };
  if (!matches) { renderSync(); return; }
  await Promise.all([...open.keys()].map(load));
  render();
}
tracker.onState(receive);
tracker.onUpdate(renderUpdate);
tracker.state().then(receive);
tracker.updateState().then(renderUpdate);
// Keeps "Today" honest when the app stays open past midnight.
let day = Stats.periodKey(Date.now(), 'day');
setInterval(() => {
  const now = Stats.periodKey(Date.now(), 'day');
  if (now !== day) { day = now; render(); }
}, 60000);
