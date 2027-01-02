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
let view = saved('view', ['day', 'match', 'week', 'month', 'all', 'stats', 'insights', 'balance']);
let metric = saved('metric', ['bloodpoints', 'games', 'escapes', 'kills']); // what the day, week and month charts show
let group = saved('group', ['character', 'map', 'offering', 'perk', 'pair', 'build', 'power', 'addOn', 'kills', 'note', 'faced', 'against', 'time']); // what the Insights tab compares
let sort = { by: 'perHour', down: true }; // in the Insights tab
let side = saved('side', ['survivor', 'killer']); // whose numbers the Stats tab shows
let span = saved('span', ['all', 'month']); // and over how long
let mode = localStorage.mode || 'all'; // the game mode
let statList = saved('statList', ['characters', 'perks']);
let statSort = {}; // the column each of its lists is sorted by. Without one, by the first
let trend = localStorage.trend || 'rate'; // what its line shows
let hours = new Map(); // id -> the hours a game counts for in BP per hour
let paces = new Map(); // id -> its BP per hour, as { perHour, about }
let waits = new Map(); // id -> how long you waited for it, in milliseconds
const drafts = new Map(); // id -> a note that is still being typed
let filter = null; // { name, test }: only the games that pass in Game view
let page = 0;
const open = new Map(); // id -> the whole game, for the games that are opened
let totals = {}; // what the totals were last drawn for
let drawn = ''; // the chart that is showing

/* ---------- farming or normal games ---------- */
const PLAY = { '': 'Farming and normal', farm: 'Probably farming', normal: 'Normal games' };
const PLAY_ABOUT = 'Probably farming: you maxed at least 3 of the 4 score categories, and everyone who stayed got at least 3 of theirs to 8,000 or more. A game without all scores, such as one read from the scoreboard, is in neither.';
for (const node of document.querySelectorAll('select.play')) {
  node.replaceChildren(...Object.entries(PLAY).map(([value, name]) => Object.assign(document.createElement('option'), { value, textContent: name })));
  node.title = PLAY_ABOUT;
}
/** Whether a game is of the kind that is picked in one of those boxes. */
const isPlay = (id) => { const { value } = $(id); return (m) => !value || m.play === value; };
/** The same for the name of a list of games. */
const playName = (id) => ({ farm: ', farming', normal: ', normal games' }[$(id).value] || '');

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
const percent = (n) => (n === null ? '–' : `${Math.round(n * 100)}%`);
const percentTenths = (n) => (n === null ? '–' : `${tenths(n * 100)}%`);
const oneDecimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const tenths = (n) => (n === null ? '–' : oneDecimal.format(n));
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
const PICTURES = 'https://assets.live.bhvraccount.com/';
const WIKI_PICTURES = 'https://deadbydaylight.wiki.gg/images/';
const address = (path) => (!path ? null : path.startsWith('https') ? path : PICTURES + path);
/**
 * A picture from the stats site, or when there is none or it can't load the one
 * that `spare` finds. Without either it disappears quietly.
 * `size` is 'small' up to 64 pixels across, 'medium' up to 200, or 'full':
 * a picture takes memory for its whole size, however small it is shown.
 */
function picture(path, size, alt = '', spare = null) {
  if (!path && !spare) return null;
  const load = (from) => {
    const url = address(from);
    const small = `${size}-${devicePixelRatio > 1 ? 2 : 1}x/`; // See pictures.js.
    img.src = size === 'full' ? url : url.replace(PICTURES, `picture://site-${small}`).replace(WIKI_PICTURES, `picture://wiki-${small}`);
  };
  const other = async () => {
    const found = await spare?.();
    spare = null; // only once
    if (found && found !== path) load(found);
    else img.remove();
  };
  const img = el('img', { alt, loading: 'lazy', onerror: other });
  if (path) load(path);
  else other();
  return img;
}

let everyPerk = null;
/** Every perk in the game, asked for once: a promise of [{ name, role, image, spare, former }], empty when it can't be loaded. */
function allPerks() {
  everyPerk ||= tracker.perks().catch(() => []).then((list) => {
    if (!list.length) everyPerk = null;
    return list;
  });
  return everyPerk;
}
/** A perk's picture. The wiki helps out where the stats site has none. */
const perkPicture = (p, size) => picture(p.image, size, '', p.name ? async () => (await allPerks()).find((o) => o.name === p.name || o.former === p.name)?.spare : null);
/** Marks an element so that pointing at it tells what the thing does. `kind` is the icon's. */
function explained(node, kind, name) {
  if (!name) return node;
  node.dataset.kind = kind.split(' ').pop(); // "item add-on" is an add-on
  node.dataset.name = name;
  return node;
}
const icon = (kind) => (it) => explained(el('span', { className: `icon ${kind}`, role: 'img', ariaLabel: it.name || '' }, kind === 'perk' ? perkPicture(it, 'small') : picture(it.image, 'small')), kind, it.name);
const portrait = (character, role, title = '') => el('span', { className: `portrait ${role || ''}`, title }, picture(character?.image, 'small'));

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
    el('span', { className: 'figures' }, el('span', { className: 'value' }, full(s.total)), el('span', { className: 'spark', 'aria-hidden': 'true' }, ...points.map((p, i) => {
      const next = points[i + 1];
      const bar = el('i', { className: p.key <= current && (!next || next.key > current) ? 'now' : '' });
      bar.style.height = `${((p.total || 0) / max) * 100}%`;
      return bar;
    }))),
    el('span', { className: 'sub' }, s.matches ? [games(s.matches), perGame(s)].filter(Boolean).join(', ') : 'No games saved'));
}

function renderHero(now) {
  const inside = Stats.inPeriod(now, 'day');
  const s = Stats.summarise(state.matches.filter((m) => inside(m.time)));
  $('today').replaceChildren(
    el('span', { className: 'label' }, 'Today'),
    el('strong', { className: `value ${s.matches ? '' : 'none'}` }, s.matches ? full(s.total) : 'No games yet'),
    el('span', { className: 'sub' }, s.matches ? el('strong', {}, games(s.matches)) : 'Your next game shows up here.', s.average === null ? null : perGame(s)));

  const [m] = state.matches;
  $('scene').replaceChildren(...[picture(m.mapImage, 'full')].filter(Boolean));
  $('last').className = m.me.role || '';
  $('last').onclick = () => reveal(m.id);
  $('last').replaceChildren(...[
    el('span', { className: 'caption' },
      el('span', { className: 'label' }, `Last game, ${inside(m.time) ? time(m.time) : when(m.time)}`),
      el('strong', { className: 'value' }, full(m.bloodpoints)),
      el('strong', { className: 'name' }, nameOf(m)),
      el('span', { className: 'sub' }, [m.map, m.me.character && result(m.me)].filter(Boolean).join(', ') || (m.source === 'screen' ? 'From the scoreboard' : '')),
      meters(m.me.scores)),
    m.me.character ? el('span', { className: 'figure' }, picture(m.me.character.image, 'full')) : null,
  ].filter(Boolean));
}

const warning = (...text) => el('p', {}, glyph('warn'), ...text);

function sessionTile() {
  const s = Stats.lastSession(state.matches);
  const ids = new Set(s.list.map((m) => m.id));
  const sub = [games(s.matches), s.ms === null ? '' : `${Math.floor(s.ms / 3600000)}h ${Math.floor(s.ms / 60000) % 60}m`,
    s.matches > 1 && s.best ? `best ${full(s.best.bloodpoints)}` : ''].filter(Boolean).join(', ');
  return el('button', { className: 'tile', title: 'Show these games', onclick: () => showGames('Last session', (m) => ids.has(m.id)) },
    el('span', { className: 'label' }, el('strong', {}, 'Last session'), date(s.end, { weekday: 'short', month: 'short', day: 'numeric' })),
    el('span', { className: 'value' }, full(s.total)),
    el('span', { className: 'sub' }, sub));
}

/** Your escape rate: over every game if the stats site told it, else over the saved ones. Null when neither is known. */
function escapeTile() {
  const [all, month] = ['all', 'month'].map((p) => state.siteStats?.modes[0][p].survivor?.totals.rate ?? null);
  const here = Stats.results(state.matches).escapes;
  if (all === null && here.rate === null) return null;
  return el('button', {
    className: 'tile', title: 'Show your stats', onclick: () => {
      side = 'survivor';
      localStorage.side = side;
      openView('stats');
      $('views').scrollIntoView();
    },
  },
  el('span', { className: 'label' }, el('strong', {}, 'Escape rate'), all === null ? 'saved games' : 'all time'),
  el('span', { className: 'value' }, percentTenths(all ?? here.rate)),
  el('span', { className: 'sub' }, all === null ? `of ${games(here.of)} as survivor` : month === null ? 'None in the last 30 days' : `${percentTenths(month)} in the last 30 days`));
}

function renderGoals() {
  const names = { day: 'Today', week: 'This week', once: 'Goal' };
  const goals = Stats.goalProgress(state.matches, state.goals, Date.now());
  // The latest one of each role. When you did it, it stays for the rest of the day.
  const isToday = Stats.inPeriod(Date.now(), 'day');
  const all = Stats.challengeProgress(state.matches, state.challenges);
  const taken = ['survivor', 'killer'].map((role) => all.find((t) => t.challenge.role === role)).filter((t) => t && (!t.by || isToday(t.by.time)));
  $('goals').hidden = !goals.length && !taken.length;
  $('goals').replaceChildren(...goals.map((g) => {
    const due = g.deadline;
    const short = { month: 'short', day: 'numeric' };
    const plan = !due || !g.left ? null
      : !due.days ? `Ended ${date(due.by, short)}, ${full(g.left)} short`
        : `${full(due.perDay)} a day needed, ${full(due.today)} so far today. ${due.ahead >= 0 ? 'On track.' : `${full(-due.ahead)} behind.`}`;
    const fill = el('i', { className: g.left ? '' : 'full' });
    fill.style.width = `${Math.min(100, (g.done / g.target) * 100)}%`;
    return el('button', { className: 'goal', title: 'Change your goals', onclick: openGoals },
      el('strong', {}, due ? `Goal by ${date(due.by, short)}` : names[g.kind]),
      el('span', { className: 'dim' }, !g.left ? 'Reached' : g.games === null ? `${full(g.left)} left` : el('span', { title: `Going by your last few games, which paid ${full(Stats.recentPace(state.matches))} on average` }, `about ${games(g.games)} left`)),
      el('span', { className: 'progress' }, fill),
      el('span', { className: 'dim' }, `${full(g.done)} of ${full(g.target)}`, plan && el('span', { className: due.days && due.ahead < 0 ? 'plan behind' : 'plan' }, plan)));
  }), ...taken.map((t) => el('button', { className: 'goal', title: 'Open your challenge', onclick: () => openChallenge(t.challenge.role) },
    el('strong', {}, t.challenge.role === 'killer' ? 'Killer challenge' : 'Survivor challenge'),
    el('span', { className: t.by ? 'gold' : 'dim' }, t.by ? 'Done' : t.games.length ? `${games(t.games.length)} so far` : 'Not tried yet'),
    el('span', {}, t.challenge.text))));
}

const ENDLESS_TIER = Stats.DEEP_PASS + 1; // The game shows ∞.
const tierText = (tier) => (tier === ENDLESS_TIER ? '∞' : tier ?? '');
/** One part of the Rift Pass: its bar, and what is still to do for it. */
function riftPart(node, name, part) {
  const fill = el('i', { className: part && !part.left ? 'full' : '' });
  fill.style.width = `${part ? (part.done / part.of) * 100 : 0}%`;
  const pace = part?.perDay >= 0.05 ? `, ${tenths(part.perDay)} a day` : '';
  node.replaceChildren(el('strong', {}, name),
    el('span', { className: 'dim' }, !part ? '' : part.left ? `${part.left} ${part.left === 1 ? 'tier' : 'tiers'} left${pace}` : 'Done'),
    el('span', { className: 'progress' }, fill));
}
function renderRift() {
  const { rift } = state;
  $('rift').hidden = !rift;
  if (!rift) return;
  const { pass, isKnown, mine } = rift;
  const now = Date.now();
  const isOver = Boolean(pass?.until) && pass.until <= now; // It ended while this showed.
  const until = isOver ? null : pass?.until ?? null;
  const progress = mine && !isOver ? Stats.riftProgress(mine.tier, until, now) : null;
  const some = (n, name) => `${n} ${name}${n === 1 ? '' : 's'}`;
  const minutes = until ? Math.floor((until - now) / 60000) : 0;
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24];
  const left = days ? `${some(days, 'day')}, ${some(hours, 'hour')}` : `${some(hours, 'hour')}, ${some(minutes % 60, 'minute')}`;
  $('rift-title').textContent = pass && !isOver ? `Rift Pass: ${pass.name}` : 'Rift Pass';
  $('rift-left').title = until ? 'The wiki only gives the day. The app counts to 11 AM in New York, when a pass usually ends.' : '';
  $('rift-left').textContent = until ? `Ends in ${left} (${date(until, { month: 'long', day: 'numeric' })})`
    : !isKnown ? 'Its last day could not be loaded from the wiki' : pass && !isOver ? 'Its last day is not known yet' : 'The next pass is not listed yet';
  if (document.activeElement !== $('rift-tier')) $('rift-tier').value = tierText(progress && mine.tier);
  $('rift-less').disabled = !progress || mine.tier <= 1;
  $('rift-more').disabled = Boolean(progress) && mine.tier >= ENDLESS_TIER;
  riftPart($('rift-main'), `Main pass, tier ${Stats.MAIN_PASS}`, progress?.main);
  riftPart($('rift-deep'), `Deep pass, tier ${Stats.DEEP_PASS}`, progress?.deep);
  $('rift-text').textContent = progress ? `${mine.by === 'screen' ? 'Read from the game' : 'Entered'} ${when(mine.time)}` : 'Type the tier that the game shows on the Rift Pass screen. If it shows ∞, type 101.';
}
function saveTier(tier) {
  if (Number.isInteger(tier) && tier >= 1 && tier <= ENDLESS_TIER) tracker.setRiftTier(tier);
  else tier = state.rift.mine?.tier;
  $('rift-tier').value = tierText(tier);
}
$('rift-tier').addEventListener('change', () => saveTier($('rift-tier').value.trim() === '∞' ? ENDLESS_TIER : Number($('rift-tier').value)));
$('rift-less').addEventListener('click', () => saveTier(state.rift.mine.tier - 1));
$('rift-more').addEventListener('click', () => saveTier((state.rift.mine?.tier ?? 1) + 1));

/** A backup with more games than the app, as after a lost or damaged history. */
function behindNote() {
  const { behind } = state;
  if (!behind) return null;
  return warning(el('span', {}, `Your backup from ${when(behind.time)} has ${games(behind.count)}, more than the ${whole.format(state.matches.length)} here. Restoring adds the missing ones. Until then new backups wait, so this one stays safe. `,
    el('button', {
      className: 'link', onclick: async () => {
        const { ok, message } = await tracker.restoreBackup();
        if (!ok) { $('alert').hidden = false; $('alert').replaceChildren(glyph('warn'), message); }
      },
    }, 'Restore this backup')));
}

const gapKey = ({ from, to }) => `${from}-${to}`;
/** The messages about missing games that you have hidden. */
function hiddenGaps() {
  try {
    const list = JSON.parse(localStorage.hiddenGaps || '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
function hideGap(gap) {
  localStorage.hiddenGaps = JSON.stringify([...hiddenGaps(), gapKey(gap)].slice(-200)); // of every account
  renderTiles(Date.now());
}

function renderTiles(now) {
  const inside = (period) => {
    const test = Stats.inPeriod(now, period);
    return state.matches.filter((m) => test(m.time));
  };
  const start = (period) => Stats.periodStart(now, period);
  const daysOf = (period, count) => Stats.timeline(inside(period), 'day', count, Stats.periodStart(now, period, 1) - 1);
  const first = state.matches[state.matches.length - 1].time;
  const month = start('month');
  $('tiles').replaceChildren(...[
    sessionTile(),
    tile('This week', `from ${date(start('week'), { weekday: 'short', month: 'short', day: 'numeric' })}`, inside('week'), daysOf('week', 7)),
    tile('This month', `from ${date(month, { month: 'long', day: 'numeric' })}`, inside('month'),
      daysOf('month', new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate())),
    tile('All saved games', `from ${date(first, { month: 'short', day: 'numeric', year: 'numeric' })}`, state.matches, Stats.fullTimeline(state.matches, now).points),
    escapeTile(),
  ].filter(Boolean));

  const notes = [behindNote()].filter(Boolean);
  const hidden = hiddenGaps();
  for (const g of state.gaps.filter((x) => !hidden.includes(gapKey(x))).slice(-3)) {
    notes.push(warning(el('span', {},
      `Games between ${when(g.from)} and ${when(g.to)} may be missing. The stats site no longer listed them, so totals for those days could be low. `,
      el('button', { className: 'link', 'aria-label': `Hide the message about games between ${when(g.from)} and ${when(g.to)}`, onclick: () => hideGap(g) }, 'Hide'))));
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

/** `lines` are texts, or elements for the parts of a bar. `className` is 'info' for a longer text. */
function showTip(target, lines, className = '') {
  const tip = $('tip');
  tip.className = className;
  tip.replaceChildren(el('strong', {}, lines[0]), ...lines.slice(1).map((l) => (l instanceof Node ? l.cloneNode(true) : el('span', {}, l))));
  if (!tip.matches(':popover-open')) tip.showPopover(); // A popover also shows over a dialog.
  const b = target.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(8, b.left + b.width / 2 - t.width / 2), innerWidth - t.width - 8)}px`;
  const above = b.top - t.height - 6;
  tip.style.top = `${above >= 8 ? above : Math.max(8, Math.min(b.bottom + 6, innerHeight - t.height - 8))}px`;
}
let pointed = null; // what the text in the tip is about
const hideTip = () => { pointed = null; if ($('tip').matches(':popover-open')) $('tip').hidePopover(); };

/** Shows what a perk, offering, item or add-on does. */
async function explain(target) {
  const { kind, name } = target.dataset;
  pointed = target;
  // Quick answers, which are those saved before, don't flash "Looking it up" first.
  const slow = setTimeout(() => { if (pointed === target) showTip(target, [name, 'Looking it up…'], 'info'); }, 80);
  const { status, blocks, more, spare } = await tracker.describe(kind, name).catch(() => ({ status: 'error' }));
  clearTimeout(slow);
  if (pointed !== target || !target.isConnected) return;
  const text = (blocks || []).map(({ level, parts: pieces }) => el('p', { className: level ? `point level-${level}` : '' },
    ...pieces.map((p) => (p.bold ? el('b', {}, p.text) : p.text))));
  showTip(target, [name, ...(status === 'ok' ? [...text, el('small', {}, `${more ? 'Shortened. ' : ''}From ${spare ? 'dbd.tricky.lol, a fan site' : 'the Dead by Daylight Wiki (wiki.gg)'}`)]
    : [status === 'none' ? 'There is no description of this yet.' : 'No description could be loaded. Try again in a moment.'])], 'info');
}
for (const [enter, leave] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
  document.addEventListener(enter, (e) => {
    const target = e.target.closest?.('[data-kind]');
    if (target && target !== pointed) explain(target);
  });
  document.addEventListener(leave, (e) => {
    if (pointed && !pointed.contains(e.relatedTarget)) hideTip();
  });
}
document.addEventListener('scroll', () => { if (pointed) hideTip(); }, true);

/** What the Day, Week, Month and All charts can show. `roles` are the ones a value is about. */
const METRICS = {
  bloodpoints: { title: 'Bloodpoints', value: (p) => p.total, show: bp },
  games: { title: 'Games', value: (p) => p.matches, show: games },
  escapes: {
    title: 'Escape rate', roles: ['survivor'], label: (v) => `${Math.round(v)}%`,
    value: (p) => { const { rate } = Stats.results(p.list).escapes; return rate === null ? null : rate * 100; },
    show: (v, p) => (v === null ? 'No results known' : `Escaped ${Math.round(v)}% of ${games(Stats.results(p.list).escapes.of)}`),
  },
  kills: {
    title: 'Average kills', roles: ['killer'], label: tenths,
    value: (p) => Stats.results(p.list).kills.average,
    show: (v, p) => (v === null ? 'No results known' : `${tenths(v)} kills per game in ${games(Stats.results(p.list).kills.of)}`),
  },
};
const key = (role, ...rest) => el('span', { className: 'key' }, el('i', { className: role }), ...rest);

/** Draws points of { value, parts, axis, tip, pick }. A point without `axis` gets no label below it. */
function renderChart(points, roles, label = (v) => compact.format(v)) {
  hideTip();
  const max = Math.max(0, ...points.map((p) => p.value || 0));
  const step = max ? niceStep(max) : 0;
  const top = step ? Math.ceil(max / step) * step : 1;
  const plot = el('div', { className: 'plot' });
  for (let v = step; step && v <= top; v += step) {
    const line = el('div', { className: 'grid' }, el('span', {}, label(v)));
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
      if (i === highest) bar.append(el('b', {}, label(p.value)));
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
const ABOUT_PACE = 'An estimate: how long this game took plus your usual wait, because the time since the game before it isn\'t known or was an hour or more.';
const num = (value, cls = '') => el('td', { className: `num ${cls}` }, value);

/** Shows the games that pass. What was still in the search form would leave some of them out. */
function showGames(name, test) {
  $('search').reset();
  view = 'match';
  filter = { name, test };
  page = 0;
  render();
  $('views').scrollIntoView();
}
/** Opens one game in the full list. */
async function reveal(id) {
  await load(id);
  $('search').reset();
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
  const { title: what, value, show: say, roles: about, label } = METRICS[metric];
  $('chart-title').textContent = `${what} ${title}`;
  const labels = thin(points.map((p) => date(p.start, period === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' })));
  const roles = new Set();
  renderChart(points.map((p, i) => {
    // A rate can't be split into roles: it is about one of them.
    const split = about ? [] : Stats.split(p.list);
    (about || split.map((r) => r.role)).forEach((r) => roles.add(r));
    const name = periodName(p.start, period);
    return {
      value: value(p),
      parts: about ? about.map((r) => el('i', { className: r })) : parts(split, value),
      axis: labels[i],
      tip: p.matches
        ? [say(value(p), p), ...(about ? [] : [metric === 'games' ? bp(p.total) : games(p.matches)]),
          ...split.map((r) => key(r.role, `${ROLES[r.role]}: ${say(value(r))}`)), name]
        : ['No games saved', name],
      pick: () => { if (p.matches) show(period, p.start); },
    };
  }), roles, label);
}

/* ---------- insights ---------- */
const FEW = 5; // rows with fewer games say little, so they go below the others
const COLUMNS = {
  matches: ['Games', (r) => r.matches, (v) => whole.format(v)],
  escapes: ['Escaped', (r) => r.escapes.rate, percent, (r) => `Known for ${games(r.escapes.of)} as survivor`],
  kills: ['Kills', (r) => r.kills.average, tenths, (r) => `Per game, known for ${games(r.kills.of)} as killer`],
  average: ['BP per game', (r) => r.average, full],
  perHour: ['BP per hour', (r) => r.perHour, full, (r) => `Known for ${games(r.timed)}`],
  wait: ['Between games', (r) => r.wait.usual, (v) => (v === null ? '–' : duration(v / 1000)), (r) => `Known for ${games(r.wait.of)}`],
};
const GROUP_NAMES = { character: 'Character', map: 'Map', offering: 'Offering', perk: 'Perk', pair: 'Perk pair', build: 'Build', power: 'Item or power', addOn: 'Add-on', kills: 'Kills', note: 'Note', faced: 'Killer', against: 'Perk', time: 'When' };

const KINDS = { offering: 'offering', perk: 'perk', against: 'perk', power: 'item', addOn: 'item add-on' }; // those the wiki describes

/** The picture in front of a row, in the shape it has everywhere else. */
function rowPicture(r) {
  if (group === 'map') return el('span', { className: 'thumb' }, picture(r.item.image, 'medium'));
  if (group === 'note' || group === 'time' || group === 'kills') return null;
  if (group === 'build' || group === 'pair') return el('span', { className: 'build' }, ...r.item.perks.map(icon('perk')));
  const kind = KINDS[group];
  if (kind) return r.item.image ? icon(kind)(r.item) : el('span', { className: `icon ${kind}` });
  return portrait(r.item, r.role);
}

/** Headings that sort their column. `pick` gets the new { by, down }. */
const sortHeads = (names, columns, now, pick) => names.map((name) => el('th', { scope: 'col', className: 'num', 'aria-sort': name === now.by ? (now.down ? 'descending' : 'ascending') : 'none' },
  el('button', {
    id: `sort-${name}`, className: `link sort ${name === now.by ? 'on' : ''}`,
    onclick: () => { pick({ by: name, down: name === now.by ? !now.down : true }); render(); },
  }, columns[name][0], name === now.by ? (now.down ? ' ↓' : ' ↑') : '')));
/** Sorts rows by a column, those without a value last. */
const sortRows = (rows, value, down, tie) => rows.sort((a, b) => {
  const [x, y] = [value(a), value(b)];
  if (x === null || y === null) return (x === null) - (y === null);
  return (down ? y - x : x - y) || tie(a, b);
});

const weekdayName = (n, style = 'long') => date(new Date(2024, 0, 1 + n), { weekday: style }); // January 1, 2024 was a Monday
const hourName = (h) => date(new Date(2024, 0, 1, h), { hour: 'numeric', minute: '2-digit' });
const blockName = (n) => `${hourName(n * 3)} – ${hourName(n * 3 + 3)}`;
/** What a row of the Insights tab is called. `by` is one of Stats' groups. */
const rowName = (by, { name, item }) => (by === 'weekday' ? weekdayName(Number(name)) : by === 'block' ? blockName(Number(name))
  : by === 'build' || by === 'pair' ? buildName(item.perks) : item.label || name);
const buildName = (perks) => perks.map((p) => p.name).join(', ');

/** The week as a grid: the lighter a square, the more bloodpoints per hour. */
function renderWeek(list, test) {
  const STEPS = 5;
  const cells = Stats.week(list, hours).flat();
  const enough = cells.filter((c) => c.timed >= FEW);
  const [low, high] = [Math.min(...enough.map((c) => c.perHour)), Math.max(...enough.map((c) => c.perHour))];
  const level = (c) => (c.timed < FEW ? 'few' : `level-${high > low ? Math.min(STEPS, 1 + Math.floor(((c.perHour - low) / (high - low)) * STEPS)) : STEPS}`);
  const best = enough.find((c) => c.perHour === high);
  $('week-best').textContent = best ? `Best: ${weekdayName(best.weekday)}, ${blockName(best.block)}, with ${full(best.perHour)} per hour.` : `Squares get a colour from ${FEW} games on.`;
  $('week-legend').replaceChildren(el('span', {}, 'Less'), ...Array.from({ length: STEPS }, (_, i) => el('i', { className: `level-${i + 1}` })), el('span', {}, 'More'),
    el('i', { className: 'few' }), el('span', {}, `Under ${FEW} games`));
  const square = (c) => {
    if (!c.matches) return el('span', { className: 'cell' });
    const name = `${weekdayName(c.weekday)}, ${blockName(c.block)}`;
    const lines = [c.perHour === null ? 'BP per hour unknown' : `${full(c.perHour)} BP per hour`, name, games(c.matches), perGame(c)].filter(Boolean);
    const tip = () => showTip(node, lines);
    const node = el('button', {
      className: `cell ${level(c)}`, 'aria-label': lines.join(', '), onpointerenter: tip, onpointerleave: hideTip, onfocus: tip, onblur: hideTip,
      onclick: () => { hideTip(); showGames(name, (m) => !m.custom && test(m) && Stats.isIn('weekday', String(c.weekday))(m) && Stats.isIn('block', String(c.block))(m)); },
    });
    return node;
  };
  $('week').replaceChildren(el('span'), ...Array.from({ length: 8 }, (_, b) => el('span', { className: 'hour' }, hourName(b * 3))),
    ...cells.flatMap((c) => [c.block ? null : el('span', { className: 'weekday' }, weekdayName(c.weekday, 'short')), square(c)]).filter(Boolean));
}

/** The characters you played, to look at one of them. Those with the most games are first. */
function renderWho(role) {
  const node = $('insight-who');
  const cast = Stats.byCharacter(state.matches);
  const of = (r) => cast.filter((c) => c.role === r);
  const was = node.value;
  node.replaceChildren(el('option', { value: '' }, 'All characters'), ...['survivor', 'killer'].filter((r) => (!role || r === role) && of(r).length)
    .map((r) => el('optgroup', { label: r === 'killer' ? 'Killers' : 'Survivors' }, ...of(r).map((c) => el('option', { value: c.name }, `${c.name} (${whole.format(c.matches)})`)))));
  node.value = was;
  if (node.selectedIndex < 0) node.value = '';
}

/** How long you usually wait for a game, for each role you played. */
function renderWaits(list) {
  const tiles = ['survivor', 'killer'].map((role) => [role, Stats.waiting(list.filter((m) => m.me.role === role), waits)]).filter(([, w]) => w.of);
  $('waits').hidden = !tiles.length;
  $('waits').replaceChildren(...tiles.map(([role, w]) => el('div', { className: 'tile' },
    el('span', { className: 'label' }, el('strong', {}, `Between games as ${role}`)),
    el('span', { className: 'value' }, duration(w.usual / 1000)),
    el('span', { className: 'sub' }, `${percent(w.share)} of your time, in ${games(w.of)}`))));
}

function renderInsights() {
  const days = Number($('insight-days').value);
  const from = days ? Stats.periodStart(Date.now(), 'day', 1 - days).getTime() : 0;
  const role = $('insight-role').value;
  renderWho(role);
  const who = $('insight-who').value;
  const isKind = isPlay('insight-play');
  const test = (m) => m.time >= from && isKind(m) && (!role || m.me.role === role) && (!who || m.me.character?.name === who);
  const list = state.matches.filter((m) => !m.custom && test(m));
  // The Time tab has two lists, one below the other.
  const sections = (group === 'time' ? ['block', 'weekday'] : [group]).map((by_) => ({ by: by_, rows: Stats.insights(list, by_, hours, waits) }));
  const rows = sections.flatMap((s) => s.rows);
  $('week-card').hidden = group !== 'time' || !list.length;
  if (group === 'time') { renderWeek(list, test); renderWaits(list); }
  const shown = Object.entries(COLUMNS).filter(([name, [, value]]) => name === 'average' || (name !== 'wait' || group === 'time') && name !== group && rows.some((r) => value(r) !== null));
  const by = shown.some(([name]) => name === sort.by) ? sort.by : 'average';
  const [, value] = COLUMNS[by];
  for (const s of sections) sortRows(s.rows, value, sort.down, (a, b) => b.matches - a.matches);
  const sorted = sections.flatMap((s) => s.rows);
  // There can be thousands of pairs, and one from a few games says nothing.
  const MOST = 100;
  const few = group === 'pair' ? [] : sorted.filter((r) => r.matches < FEW);
  const enough = sorted.filter((r) => r.matches >= FEW).slice(0, group === 'pair' ? MOST : undefined);
  const best = Math.max(1, ...enough.map((r) => value(r) || 0));

  const row = (r, by_ = group) => {
    const name_ = rowName(by_, r);
    const share = el('span', { className: 'share' }, el('i', { className: r.role || 'unknown' }));
    share.style.width = `${Math.min(1, (value(r) || 0) / best) * 100}%`;
    const open_ = !who && (group === 'character' || group === 'faced') ? () => openProfile(r.name, group === 'faced', $('insight-days').value, $('insight-play').value) : () => showGames((group === 'faced' || group === 'against' ? `Against ${name_}` : name_) + (who && who !== name_ ? `, as ${who}` : '') + playName('insight-play'), (m) => !m.custom && test(m) && Stats.isIn(by_, r.name)(m));
    return el('tr', { className: `click insight ${r.matches < FEW ? 'few' : ''}`, onclick: open_ },
      el('td', {}, explained(el('div', { className: 'who' }, rowPicture(r), el('button', { className: 'link strong' }, name_)), KINDS[group] || '', KINDS[group] && r.name !== Stats.NO_OFFERING ? r.name : null)),
      ...shown.map(([name, [, read, write, title]]) => el('td', { className: `num ${name === by ? 'points' : ''}`, title: title ? title(r) : '' }, write(read(r)))),
      el('td', { className: 'shares', 'aria-hidden': 'true' }, share));
  };
  const header = el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, GROUP_NAMES[group]),
    ...sortHeads(shown.map(([name]) => name), COLUMNS, { by, down: sort.down }, (next) => { sort = next; }),
    el('th', { className: 'shares' })));
  const wide = shown.length + 2;
  const heading = (text) => el('tr', { className: 'day' }, el('th', { colSpan: wide, scope: 'colgroup' }, el('div', {}, el('strong', {}, text))));
  const inSections = sections.flatMap((s) => [heading(s.by === 'block' ? 'Time of day' : 'Weekday'), ...s.rows.map((r) => row(r, s.by))]);
  $('table').replaceChildren(header, el('tbody', {},
    ...(group === 'time' && rows.length ? inSections : [
      ...enough.map((r) => row(r)),
      ...(few.length ? [heading(`Fewer than ${FEW} games`), ...few.map((r) => row(r))] : [])]),
    ...(group === 'pair' && rows.length && !enough.length ? [el('tr', {}, el('td', { colSpan: wide, className: 'dim' }, `No two perks were together in ${FEW} games yet.`))] : []),
    ...(rows.length ? [] : [el('tr', {}, el('td', { colSpan: wide, className: 'dim' }, 'No games with this known. Games synced from the stats site have all details; those from the scoreboard don\'t.'))])));
  $('pages').hidden = true;

  const unclear = [...new Set(list.filter((m) => m.me.role === 'survivor' && m.me.status?.name && !m.me.outcome).map(({ me }) => result(me)))];
  const about = {
    character: 'Click a character to see everything about it.',
    faced: 'Click a killer to see how you do against it, and with what.',
    pair: `Two perks you had in the same game, whatever the other two were. Only pairs with ${FEW} games or more, and at most ${MOST}: sort by another column to see others.`,
    build: 'Games with four perks. The order doesn\'t matter.',
    kills: 'Your games as killer by how many survivors died: 4K is all four. Only games with the usual four survivors and a clear result for each. Click a row to see its games.',
    note: 'Open a game to give it a note. Notes with a comma count as several, so "2x event, with friends" is in both rows.',
    against: 'As survivor these are the killer\'s perks, as killer those of all survivors. A perk that several survivors brought counts once per game.',
    time: 'Games count at the time they started, in your computer\'s time zone. Between games is the scoreboard, menus, queue and lobby together: the usual time from the end of one game to the start of the next, without breaks of an hour or more.',
  }[group];
  $('list-notes').replaceChildren(...[
    about ? el('p', {}, about) : null,
    $('insight-play').value ? el('p', {}, PLAY_ABOUT) : null,
    el('p', {}, 'Bloodpoints include offerings and event bonuses. BP per hour runs from the end of one game to the end of the next, so it counts queues and lobbies, but only when that is under an hour.'),
    unclear.length ? warning(`The stats site gave a result this app doesn't know (${unclear.join(', ')}), so those games are left out of Escaped.`) : null,
  ].filter(Boolean));
}

/* ---------- stats ---------- */
/** What the Stats tab shows, as [name, label, format]. A number the site left out isn't shown. */
const TOTALS = {
  survivor: [['games', 'Games', full], ['escapes', 'Escapes', full], ['hours', 'Hours in matches', full], ['bloodpoints', 'Bloodpoints', full],
    ['average', 'Bloodpoints per game', full], ['heals', 'Survivors healed', full], ['chases', 'Chases won', full],
    ['longestChase', 'Longest chase', duration], ['hooked', 'Times hooked', full], ['hookedAverage', 'Times hooked per game', tenths]],
  killer: [['games', 'Games', full], ['kills', 'Kills', full], ['hours', 'Hours in matches', full], ['bloodpoints', 'Bloodpoints', full],
    ['average', 'Bloodpoints per game', full], ['hooks', 'Hooks', full], ['hooksAverage', 'Hooks per game', tenths], ['hits', 'Hits', full],
    ['chases', 'Chases won', full], ['generators', 'Generators damaged', full], ['pallets', 'Pallets destroyed', full], ['walls', 'Walls broken', full]],
};
/** 2v8 has cages in place of hooks. */
function caged(label) {
  const modes = state.siteStats?.modes || [];
  const has = (id) => modes.some((m) => m.id === id);
  if (mode === 'Calamari' && has(mode)) return label.replace('Hooks', 'Cages').replace(/hooked/i, (w) => (w === 'Hooked' ? 'Caged' : 'caged'));
  return !has('Calamari') || has(mode) && mode !== 'all' ? label : label.replace('Hooks', 'Hooks and cages').replace(/hooked/i, '$& or caged');
}
const RATE = { survivor: 'Escape rate', killer: 'Kill rate' };
const statColumns = () => ({
  characters: {
    games: ['Games', full], hours: ['Hours', tenths], pick: ['Pick rate', percentTenths], rate: [RATE[side], percentTenths],
    ...(side === 'survivor' ? { hookedAverage: [caged('Hooked per game'), tenths] } : { hooksAverage: [caged('Hooks per game'), tenths] }),
    chases: ['Chases won', full], average: ['BP per game', full],
  },
  perks: { pick: ['Used in', percentTenths], rate: [RATE[side], percentTenths] },
}[statList]);

function rateTile(label, rate, sub) {
  const fill = el('i', { className: side });
  fill.style.width = `${Math.min(1, rate || 0) * 100}%`;
  return el('div', { className: 'tile' },
    el('span', { className: 'label' }, el('strong', {}, RATE[side]), label),
    el('span', { className: 'value' }, percentTenths(rate)),
    el('span', { className: 'progress', 'aria-hidden': 'true' }, fill),
    el('span', { className: 'sub' }, sub));
}

/** The totals of saved games, for when only farming or normal ones are picked. */
function playTiles(list) {
  const all = Stats.overview(list, hours);
  const tile = (label, value, sub) => el('div', { className: 'tile' }, el('span', { className: 'label' }, el('strong', {}, label), 'saved games'),
    el('span', { className: 'value' }, value), el('span', { className: 'sub' }, sub));
  return [
    tile('Games', whole.format(all.matches), all.seconds === null ? '' : `${tenths(all.seconds / 3600)} hours in matches`),
    tile('BP per game', full(all.average), all.total === null ? '' : `${full(all.total)} in total`),
    tile('BP per hour', full(all.perHour), all.timed ? `in ${games(all.timed)}` : 'Not known yet'),
  ];
}

function renderStats() {
  const { siteStats, statsProblem, readingStats, siteOpen, linked } = state;
  for (const [name, now] of [['side', side], ['span', span], ['stat-list', statList]]) {
    for (const b of document.querySelectorAll(`[data-${name}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${name}`) === now));
  }
  const picked = siteStats?.modes.find((m) => m.id === mode) || siteStats?.modes[0];
  const fromSite = (label, period) => {
    const totals = picked[period][side]?.totals;
    const done = side === 'survivor' ? totals?.escapes : totals?.kills;
    return rateTile(label, totals?.rate ?? null, !totals ? `No games as ${side}`
      : [done === null ? '' : `${full(done)} ${side === 'survivor' ? 'escapes' : 'kills'}`, totals.games === null ? '' : games(totals.games)].filter(Boolean).join(' in '));
  };
  // The site only has totals of all games together, so farming or normal ones can only come from the saved games.
  const kind = $('stats-play').value;
  const isKind = isPlay('stats-play');
  const since = kind && span === 'month' ? Stats.periodStart(Date.now(), 'day', -29).getTime() : 0;
  const mine = state.matches.filter((m) => m.time >= since && isKind(m));
  const { escapes, kills } = Stats.results(mine);
  const played = Stats.summarise(mine.filter((m) => m.me.role === side)).matches;
  const unclear = played ? `${games(played)} as ${side}, without a clear result` : `No games as ${side}`;
  // Kills are only known for games with the usual four survivors.
  const here = side === 'survivor' ? rateTile('saved games', escapes.rate, escapes.of ? `${games(escapes.of)} with a known result` : unclear)
    : rateTile('saved games', kills.average === null ? null : kills.average / 4, kills.of ? `${tenths(kills.average)} kills per game in ${games(kills.of)}` : unclear);
  $('rates').replaceChildren(...(kind ? playTiles(mine.filter((m) => m.me.role === side)) : siteStats ? [fromSite('all time', 'all'), fromSite('last 30 days', 'month')] : []), here);

  const l = side === 'survivor' ? Stats.lobbies(mine) : { of: 0, escapedOf: 0 };
  const lobbyTile = (label, value, sub, title = '') => el('div', { className: 'tile', title }, el('span', { className: 'label' }, el('strong', {}, label), 'saved games'),
    el('span', { className: 'value' }, value), el('span', { className: 'sub' }, sub));
  const byScore = 'By the score on the scoreboard, which leaves out offerings and event bonuses';
  $('lobby').hidden = !l.of && !l.escapedOf;
  $('lobby').replaceChildren(...[
    l.of ? lobbyTile('Best survivor', percent(l.top), `of ${games(l.of)}, by score`, byScore) : null,
    l.of ? lobbyTile('Usual place', tenths(l.place), 'of 4 survivors, by score', byScore) : null,
    l.escapedOf ? lobbyTile('Teammates who escape', tenths(l.escaped), `of 3, in ${games(l.escapedOf)}`) : null,
  ].filter(Boolean));
  $('spans').hidden = !siteStats && !kind;
  if (kind) {
    for (const id of ['mode', 'trend', 'totals', 'emblems', 'stats-lists', 'list', 'pages']) $(id).hidden = true;
    $('stats-when').textContent = '';
    $('stats-notes').replaceChildren(el('p', {}, `${PLAY_ABOUT} The stats site only counts all games together, so these numbers come from the games saved in the app. `,
      el('button', { className: 'link', onclick: () => {
        $('insight-play').value = kind;
        $('insight-role').value = side;
        $('insight-who').value = '';
        $('insight-days').value = span === 'month' ? '30' : '';
        openView('insights');
      } }, 'See characters, perks and maps in Insights')));
    return;
  }
  renderTrend();

  // With one mode there is nothing to choose.
  $('mode').hidden = !siteStats || siteStats.modes.length < 3;
  const options = (siteStats?.modes || []).map(({ id, name }) => [id, name]);
  if ($('mode').dataset.options !== JSON.stringify(options)) {
    $('mode').dataset.options = JSON.stringify(options);
    $('mode').replaceChildren(...options.map(([value, name]) => el('option', { value }, name)));
  }
  if (picked) $('mode').value = picked.id;
  $('stats-when').textContent = siteStats?.updated ? `Counted by the stats site ${date(siteStats.updated, { month: 'short', day: 'numeric' })}` : '';
  const counted = siteStats?.games[span][side] || 0;
  const detailed = siteStats?.modes[0][span][side]?.totals.games || 0;
  const partly = counted > detailed && picked.id === 'all'
    ? [warning(`The stats site gives details for ${whole.format(detailed)} of your ${games(counted)} as ${side} here, so the others are left out.`)] : [];
  $('stats-notes').replaceChildren(...(siteStats ? partly : [
    readingStats ? el('p', { role: 'status' }, 'Getting your numbers since September 2020 from the stats site. This can take a few minutes.') : !linked ? warning(el('span', {}, 'Sign in to the stats site to see your numbers since September 2020. ', el('button', { className: 'link', onclick: () => tracker.openSite() }, 'Open the stats site')))
      : statsProblem === 'none' ? warning('The stats site has no statistics for your account yet. After you link a platform, they can take a day to show up there.')
        : statsProblem ? warning(`The statistics of the stats site could not be read: ${statsProblem}. The app tries again at the next sync, or when you press Sync now. You can also press Match history site at the top, and then Import statistics there.`)
          : siteOpen ? warning('Press Import statistics in the stats site window to get your numbers since September 2020, or close that window and the app fetches them itself.')
            : el('p', {}, 'Your numbers since September 2020 show up here after the next sync with the stats site.')]));

  const shown = picked?.[span][side];
  $('totals').hidden = !shown;
  $('emblems').hidden = !shown?.emblems.length;
  $('stats-lists').hidden = !shown;
  $('list').hidden = !shown;
  if (!shown) return;

  const during = span === 'all' ? 'all time' : 'last 30 days';
  $('totals-title').textContent = `As ${side}, ${during}${picked.id === 'all' ? '' : `, ${picked.name}`}`;
  $('totals-list').replaceChildren(...TOTALS[side].filter(([name]) => shown.totals[name] !== null)
    .map(([name, label, write]) => el('div', {}, el('dt', {}, caged(label)), el('dd', {}, write(shown.totals[name])))));
  $('emblem-table').replaceChildren(
    head(['Emblem'], ['Iridescent', 'num'], ['Gold', 'num'], ['Silver', 'num'], ['Bronze', 'num']),
    el('tbody', {}, ...shown.emblems.map((e) => el('tr', {}, el('td', { className: 'strong' }, e.name), ...e.counts.map((n) => num(full(n)))))));

  const all = statColumns();
  const columns = Object.keys(all).filter((name) => shown[statList].some((r) => r[name] !== null));
  const chosen = statSort[statList];
  const now = columns.includes(chosen?.by) ? chosen : { by: columns[0], down: true };
  const rows = sortRows([...shown[statList]], (r) => r[now.by] ?? null, now.down, (a, b) => (b.games || 0) - (a.games || 0) || a.name.localeCompare(b.name));
  const isFew = (r) => statList === 'characters' && r.games !== null && r.games < FEW;
  const ordered = [...rows.filter((r) => !isFew(r)), ...rows.filter(isFew)];
  const perks = statList === 'perks';
  const row = (r, i, list) => [
    isFew(r) && (!i || !isFew(list[i - 1])) ? el('tr', { className: 'day' }, el('th', { colSpan: columns.length + 1, scope: 'colgroup' }, el('div', {}, el('strong', {}, `Fewer than ${FEW} games`)))) : null,
    el('tr', { className: `insight ${isFew(r) ? 'few' : ''}` },
      el('td', {}, explained(el('div', { className: 'who' }, perks ? icon('perk')(r) : portrait(r, side), el('span', { className: 'strong' }, r.name)), 'perk', perks ? r.name : null)),
      ...columns.map((name) => num(all[name][1](r[name]), name === now.by ? 'points' : ''))),
  ].filter(Boolean);
  $('table').replaceChildren(
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, perks ? 'Perk' : 'Character'),
      ...sortHeads(columns, all, now, (next) => { statSort[statList] = next; page = 0; }))),
    el('tbody', {}, ...(ordered.length ? onPage(ordered).flatMap(row) : [el('tr', {}, el('td', { className: 'dim' }, 'The stats site lists none for this period.'))])));
  renderPages(ordered.length, perks ? 'Perks' : 'Characters');
  $('list-notes').replaceChildren(el('p', {}, 'From the Statistics page of the stats site, which counts every game since September 1, 2020, in all game modes, once a day. All modes adds up what it gives for each mode. The numbers for saved games come from the games in this app and include your latest ones.'));
}

/* ---------- stats over time ---------- */
const LONG = 120; // days; from here on the line has one point per week
/** The totals that can be shown over time, as [name, label, format, factor]. */
const trendsOf = () => [['rate', RATE[side]], ...TOTALS[side]].map(([name, label]) => [name, name === 'rate' ? label : caged(label), name === 'rate' ? 100 : 1]);

/** A round distance between grid lines, for values that needn't start at 0. */
function fineStep(range) {
  const mag = 10 ** Math.floor(Math.log10(range / 3));
  return [1, 2, 5, 10].map((n) => n * mag).find((n) => n >= range / 3);
}

/** The all-time totals of the stats site, for each day the app got them. */
function renderTrend() {
  const saved_ = Object.entries(state.statHistory).sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, sides]) => ({ day, totals: sides[side] })).filter((e) => e.totals);
  const options = trendsOf().filter(([name]) => saved_.some((e) => e.totals[name] !== null && e.totals[name] !== undefined));
  $('trend').hidden = !options.length;
  if (!options.length) return;
  const [name, label, factor] = options.find(([n]) => n === trend) || options[0];
  const list = JSON.stringify(options);
  if ($('trend-of').dataset.options !== list) {
    $('trend-of').dataset.options = list;
    $('trend-of').replaceChildren(...options.map(([value, text]) => el('option', { value }, text)));
  }
  $('trend-of').value = name;
  $('trend-title').textContent = `${label} over time`;
  const known = saved_.map(({ day, totals }) => ({ start: new Date(`${day}T00:00`).getTime(), value: totals[name] })).filter((p) => Number.isFinite(p.value)).map((p) => ({ ...p, value: p.value * factor }));
  const [first, last] = [known[0], known[known.length - 1]];
  const short = (t) => date(t, { month: 'short', day: 'numeric', year: 'numeric' });
  const unit = name === 'rate' ? '%' : '';
  const exact = new Intl.NumberFormat(undefined, { maximumFractionDigits: name === 'rate' ? 2 : 1 });
  const write = (v) => (name === 'longestChase' ? duration(v) : exact.format(v) + unit);
  $('trend-chart').hidden = known.length < 2;
  if (known.length < 2) {
    $('trend-text').textContent = `${write(first.value)} on ${short(first.start)}. This is the first day the app has, so there is nothing to compare it with yet. The stats site counts again once a day, and then a line shows up here.`;
    return;
  }

  const [low, high] = [Math.min(...known.map((p) => p.value)), Math.max(...known.map((p) => p.value))];
  const step = fineStep(high - low || Math.abs(high) / 10 || 1);
  const from = Math.floor(low / step) * step;
  const to = Math.max(from + step, Math.ceil(high / step) * step);
  const digits = Math.min(4, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
  const axis = new Intl.NumberFormat(undefined, to >= 1e6 ? { notation: 'compact', maximumSignificantDigits: 5 } : { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const change = last.value - first.value;
  const by = name === 'rate' ? `${exact.format(Math.abs(change))} points` : write(Math.abs(change));
  $('trend-text').textContent = `${write(last.value)} on ${short(last.start)}, ${change ? `${by} ${change > 0 ? 'up' : 'down'} from` : 'the same as on'} ${short(first.start)}. All game modes, counted by the stats site.`;

  // One place for each day or week, so the line shows how much time passed.
  const period = last.start - first.start > LONG * 86400000 ? 'week' : 'day';
  const byKey = new Map(known.map((p) => [Stats.periodKey(p.start, period), p])); // the last one of each
  const places = [];
  for (let n = 0; !places.length || places[places.length - 1] < Stats.periodKey(last.start, period); n += 1) places.push(Stats.periodKey(Stats.periodStart(first.start, period, n), period));
  const at = (v) => ((v - from) / (to - from)) * 100;
  const plot = el('div', { className: 'plot' });
  for (let v = from; v <= to + step / 2; v += step) {
    const line = el('div', { className: 'grid' }, el('span', {}, name === 'longestChase' ? duration(v) : axis.format(v) + unit));
    line.style.bottom = `${at(v)}%`;
    plot.append(line);
  }
  const svg = document.createElementNS(NS, 'svg');
  const line = document.createElementNS(NS, 'polyline');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  line.setAttribute('class', side);
  line.setAttribute('points', places.map((k, i) => [k, i]).filter(([k]) => byKey.has(k)).map(([k, i]) => `${((i + 0.5) / places.length) * 100},${100 - at(byKey.get(k).value)}`).join(' '));
  svg.append(line);
  const labels = thin(places.map((k) => (byKey.has(k) ? date(byKey.get(k).start, { month: 'short', day: 'numeric' }) : null)));
  plot.append(svg, el('div', { className: 'bars' }, ...places.map((k, i) => {
    const p = byKey.get(k);
    if (!p) return el('span', { className: 'slot' });
    const lines = [write(p.value), short(p.start)];
    const tip = () => showTip(slot, lines);
    const dot = el('i', { className: `dot ${side}` });
    dot.style.bottom = `${at(p.value)}%`;
    const slot = el('button', { className: 'slot', 'aria-label': lines.join(', '), onpointerenter: tip, onpointerleave: hideTip, onfocus: tip, onblur: hideTip },
      dot, labels[i] ? el('span', { className: 'x' }, labels[i]) : null);
    return slot;
  })));
  $('trend-chart').replaceChildren(plot);
}

/* ---------- balance ---------- */
const isNearCap = ({ value }) => value >= state.cap * 0.9;
function renderBalance() {
  const { balances, cap } = state;
  const last = balances[balances.length - 1];
  $('chart-card').hidden = !last;
  $('list').hidden = !last;
  if (!last) {
    $('balance-now').replaceChildren(el('h2', {}, 'No balance read yet'), el('p', { className: 'dim' }, state.readingScreen
      ? 'The app reads your bloodpoints from the top right corner of the game\'s menus and lobby while you play. Leave it running and they show up here.'
      : 'Turn on "Read the scoreboard after each game" in Settings. The app then also reads your bloodpoints from the game\'s menus.'));
    return;
  }
  const near = isNearCap(last);
  const toCap = Stats.gamesFor(state.matches, cap - last.value);
  const fill = el('i', { className: near ? 'full' : '' });
  fill.style.width = `${Math.min(100, (last.value / cap) * 100)}%`;
  $('balance-now').replaceChildren(
    el('span', { className: 'label dim' }, `Balance, read ${when(last.time)}`),
    el('span', { className: 'value' }, full(last.value)),
    el('span', { className: 'progress' }, fill),
    el('span', { className: near ? 'gold' : 'dim' }, last.value >= cap
      ? 'Full. Games pay nothing until you spend some.' : `${full(cap - last.value)} until the cap of ${full(cap)}${toCap === null ? '' : `, about ${games(toCap)}`}${near ? '. Spend some soon.' : ''}`));

  const all = Stats.balanceDays(balances);
  const byKey = new Map(all.map((d) => [d.key, d]));
  const days = Array.from({ length: 30 }, (_, i) => Stats.periodStart(Date.now(), 'day', i - 29));
  const labels = thin(days.map((d) => date(d, { month: 'short', day: 'numeric' })));
  $('chart-title').textContent = 'Balance at the end of each day, last 30 days';
  renderChart(days.map((start, i) => {
    const d = byKey.get(Stats.periodKey(start, 'day'));
    const name = periodName(start, 'day');
    return {
      value: d ? d.value : null, parts: [el('i', { className: 'unknown' })], axis: labels[i],
      tip: d ? [bp(d.value), `Came in: ${full(d.earned)}`, `Spent: ${full(d.spent)}`, name] : ['Not read', name],
      pick: () => {},
    };
  }), new Set());
  $('table').replaceChildren(
    head(['Day'], ['Came in', 'num'], ['Spent', 'num'], ['Balance', 'num']),
    el('tbody', {}, ...onPage(all).map((d) => el('tr', {}, el('td', { className: 'strong' }, periodName(d.start, 'day')),
      num(full(d.earned)), num(full(d.spent)), num(full(d.value), 'points')))));
  renderPages(all.length, 'Days');
  $('list-notes').replaceChildren(el('p', {}, 'Read from your screen while the app runs, so it misses what happens on other computers or with the app closed. Came in also counts challenges, the Rift and codes. If you earned and spent between two readings, only the difference shows.'));
}

function renderAll() {
  const { period, points } = Stats.fullTimeline(state.matches, Date.now());
  renderTimeline(points, period, `per ${period}, all saved games`);

  const { game, day } = Stats.bests(state.matches);
  const characters = Stats.byCharacter(state.matches);
  const card = (label, value, sub, pick, who, cls = '') => el('button', { className: `best ${who?.role || ''} ${cls}`, onclick: pick },
    el('span', { className: 'label' }, label), el('span', { className: 'value' }, value), el('span', { className: 'sub' }, sub),
    who?.character ? el('span', { className: 'figure' }, picture(who.character.image, 'medium')) : null);
  const inDay = day && Stats.inPeriod(day.start, 'day');
  $('bests').replaceChildren(...[
    game && card('Best game', full(game.bloodpoints), [game.me.character?.name, date(game.time, { month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join(', '),
      () => reveal(game.id), game.me, 'record'),
    day && card('Best day', full(day.total), `${periodName(day.start, 'day')}, ${games(day.matches)}`, () => show('day', day.start),
      Stats.byCharacter(state.matches.filter((m) => inDay(m.time)))[0], 'record'),
    ...Stats.split(state.matches).filter((r) => r.role !== 'unknown').map((r) => card(`As ${r.role}`, games(r.matches), perGame(r),
      () => showGames(`As ${r.role}`, (m) => m.me.role === r.role), characters.find((c) => c.role === r.role) || r)),
  ].filter(Boolean));

  const { days, escapes, kills } = Stats.streaks(state.matches, Date.now());
  const busiest = Stats.groupBy(state.matches, 'day').reduce((a, d) => (!a || d.matches > a.matches ? d : a), null);
  const streak = (label, longest, now, pick) => (!longest ? null : el('button', { className: 'tile', title: 'Show these games', onclick: pick },
    el('span', { className: 'label' }, el('strong', {}, label)),
    el('span', { className: `value ${now === longest ? 'gold' : ''}` }, whole.format(longest)),
    el('span', { className: 'sub' }, now === longest ? 'Going on now' : now ? `Now ${whole.format(now)}` : 'Your longest')));
  const showRun = (name, run) => { const ids = new Set(run.map((m) => m.id)); showGames(name, (m) => ids.has(m.id)); };
  const runTiles = [
    streak('Days in a row', days.longest.count, days.now.count, () => {
      const [from, to] = [days.longest.start, Stats.periodStart(days.longest.end, 'day', 1).getTime()];
      showGames('Longest run of days', (m) => m.time >= from && m.time < to);
    }),
    streak('Escapes in a row', escapes.longest.length, escapes.now.length, () => showRun('Longest escape streak', escapes.longest)),
    streak('4-kill games in a row', kills.longest.length, kills.now.length, () => showRun('Longest 4-kill streak', kills.longest)),
    busiest?.matches ? el('button', { className: 'tile', title: 'Show these games', onclick: () => show('day', busiest.start) },
      el('span', { className: 'label' }, el('strong', {}, 'Most games in a day')), el('span', { className: 'value' }, whole.format(busiest.matches)),
      el('span', { className: 'sub' }, periodName(busiest.start, 'day'))) : null,
  ].filter(Boolean);
  $('streaks').hidden = !runTiles.length;
  $('streaks').replaceChildren(...runTiles);

  const before = Stats.onThisDay(state.matches, Date.now()).slice(0, 4);
  const ago = (months) => (months < 12 ? `${months} ${months === 1 ? 'month' : 'months'} ago` : `${months / 12} ${months === 12 ? 'year' : 'years'} ago`);
  $('this-day').hidden = !before.length;
  $('this-day-list').replaceChildren(...before.map((d) => el('button', { className: 'tile', title: 'Show these games', onclick: () => show('day', d.start) },
    el('span', { className: 'label' }, el('strong', {}, ago(d.months))),
    el('span', { className: 'value' }, full(d.total)),
    el('span', { className: 'sub' }, `${games(d.matches)}${d.best ? `, best ${full(d.best.bloodpoints)}${d.best.me.character?.name ? ` as ${d.best.me.character.name}` : ''}` : ''}`))));

  const goals = Stats.milestones(state.matches, state.siteStats);
  const cast = goals.filter((m) => m.name && m.value).sort((a, b) => b.value / b.next - a.value / a.next).slice(0, 3);
  $('milestones').hidden = false;
  $('milestone-list').replaceChildren(...[...goals.filter((m) => !m.name && m.value), ...cast].map((m) => {
    const fill = el('i', { className: m.role || '' });
    fill.style.width = `${(m.value / m.next) * 100}%`;
    return el('div', { className: 'tile' },
      el('span', { className: 'label' }, el('strong', {}, m.name || (m.key === 'games' ? 'Games' : 'Bloodpoints'))),
      el('span', { className: 'value' }, compact.format(m.next)),
      el('span', { className: 'progress', 'aria-hidden': 'true' }, fill),
      el('span', { className: 'sub' }, m.key === 'bloodpoints' ? `${compact.format(m.next - m.value)} to go` : `${full(m.next - m.value)} to go`));
  }));

  $('characters').hidden = !characters.length;
  $('cast').replaceChildren(...characters.map((c) => el('button', {
    className: `character ${c.role || ''}`, title: `Everything about ${c.name}`, onclick: () => openProfile(c.name),
  },
  el('span', { className: 'figure' }, picture(c.character.image, 'medium')),
  el('span', { className: 'name' }, c.name),
  el('span', { className: 'value' }, full(c.total)),
  el('span', { className: 'sub' }, games(c.matches)),
  el('span', { className: 'sub' }, perGame(c)),
  c.best && el('span', { className: 'sub' }, `best ${full(c.best.bloodpoints)}`))));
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
  const id = `note-${m.id}`;
  const save = () => { drafts.delete(m.id); tracker.setNote(m.id, input.value); };
  const input = el('input', {
    id, value: drafts.get(m.id) ?? m.note ?? '', maxLength: 200, placeholder: '2x event, with friends…', autocomplete: 'off',
    oninput: () => drafts.set(m.id, input.value), onchange: save,
  });
  input.setAttribute('list', 'used-notes');
  const session = Stats.sessionAt(state.matches, state.matches.findIndex((x) => x.id === m.id));
  const parts_ = (t) => Stats.splitNote(t).map((x) => x.toLowerCase());
  /** Whether every game of the session has what is typed. */
  const onAll = () => {
    const typed = parts_(input.value);
    return typed.length > 0 && session.every((x) => { const has = parts_(x.note); return typed.every((t) => has.includes(t)); });
  };
  const whole_ = session.length < 2 ? null : el('button', {
    // Otherwise leaving the box saves the note, which redraws this button before the click.
    onpointerdown: (e) => e.preventDefault(),
    onclick: () => { drafts.delete(m.id); tracker.noteSession(m.id, input.value, onAll()); },
  });
  const label = () => {
    if (!whole_) return;
    whole_.disabled = !input.value.trim();
    whole_.textContent = onAll() ? `Take off all ${games(session.length)} of this session` : `Put on all ${games(session.length)} of this session`;
  };
  input.addEventListener('input', label);
  label();
  const note = el('p', { className: 'check' }, el('label', { htmlFor: id }, 'Note'), input, whole_);
  const keep = m.me.role && m.me.perks.length && m.me.perks.every((p) => p.name) ? el('p', { className: 'check' }, ownBuild(m.me.role, m.me.perks)
    ? `You played your build "${ownBuild(m.me.role, m.me.perks).name}".` : el('button', { className: 'link', onclick: () => openBuilds({ role: m.me.role, perks: m.me.perks }) }, 'Save these perks as your build')) : null;
  return el('div', { className: 'players' }, el('table', {},
    ...side('Survivors', all.filter((p) => p.role === 'survivor')),
    ...side('Killer', all.filter((p) => p.role === 'killer')),
    ...side('Players', all.filter((p) => !p.role))), check, note, keep, removal(m));
}

/** Removes a game that isn't from the stats site, on the second click. Null for the others, which would come back. */
function removal(m) {
  if (m.source !== 'screen' && !m.approx) return null;
  let sure = false;
  const button = el('button', {
    className: 'link', onclick: () => {
      if (sure) { tracker.removeGame(m.id); return; }
      sure = true;
      button.textContent = 'Click again to remove it';
    },
    onblur: () => { sure = false; button.textContent = 'Remove this game'; },
  }, 'Remove this game');
  return el('p', { className: 'check' }, m.source === 'screen' ? 'Read from the scoreboard.' : 'Pasted.', button);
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
  const find = Stats.search({
    text: $('find-text').value, role: $('find-role').value, play: $('find-play').value, min: $('find-min').value === '' ? null : Number($('find-min').value),
    from: $('find-from').value, to: $('find-to').value,
  });
  const list = state.matches.filter((m) => (!filter || filter.test(m)) && (!find || find(m)));
  $('find-clear').hidden = !find;
  const sum = Stats.summarise(list);
  $('found').textContent = !find && !filter ? '' : list.length ? [games(sum.matches), bp(sum.total), perGame(sum)].filter(Boolean).join(', ') : 'No games match.';
  const shown = onPage(list);
  $('chart-card').hidden = !list.length;
  const range = page ? `games ${pageRange(list.length)}` : `latest ${shown.length}`;
  $('chart-title').textContent = `Bloodpoints per game, ${filter
    ? filter.name + (list.length > PAGE ? ` (${range})` : '') : range}`;
  const points = [...shown].reverse();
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

  const days = new Map(Stats.groupBy(list, 'day').map((d) => [d.key, d]));
  let day = days.size > 1 ? null : [...days.keys()][0]; // A single day is already in the title.
  const rows = shown.flatMap((m) => {
    const pace = paces.get(m.id);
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
        el('td', { className: 'place' }, el('span', { className: 'map' }, picture(m.mapImage, 'medium')),
          el('div', {}, m.map || (m.source === 'screen' ? 'From the scoreboard' : '–'),
            m.custom ? el('div', { className: 'dim' }, 'Custom game, not counted') : null,
            m.source === 'screen' && !m.bonuses ? el('div', { className: 'dim' }, 'Without bonuses') : null,
            m.note ? el('div', {}, el('button', {
              className: 'note', title: 'Show games with this note',
              onclick: (e) => { e.stopPropagation(); showGames(m.note, (x) => x.note === m.note); },
            }, m.note)) : null)),
        el('td', {}, meters(m.me.scores)),
        num(duration(m.me.seconds)), num(!pace ? '–' : pace.about ? el('span', { title: ABOUT_PACE }, `~${full(pace.perHour)}`) : full(pace.perHour)), num(full(m.bloodpoints), 'points')),
      isOpen ? detailRow(open.get(m.id)) : null,
    ].filter(Boolean);
  });
  $('table').replaceChildren(
    head(['Game'], ['Map'], ['Scores'], ['Time', 'num'], ['BP per hour', 'num'], ['Bloodpoints', 'num']),
    el('tbody', {}, ...rows));
  renderPages(list.length, 'Games');
}

/* ---------- page ---------- */
function renderCapWarning() {
  const { balances, cap, capWarning } = state;
  const last = balances[balances.length - 1];
  const left = last && Stats.gamesFor(state.matches, cap - last.value);
  const text = !capWarning || !last || !isNearCap(last) ? ''
    : last.value >= cap ? `Your bloodpoints are full: ${full(last.value)}. Games pay nothing until you spend some.`
      : `Your bloodpoints are almost full: ${full(last.value)} of ${full(cap)}. ${left ? `Spend some, or in about ${games(left)} they stop paying out, going by your last few (${compact.format(Stats.recentPace(state.matches))} each).` : 'Spend some soon, or games stop paying out.'}`;
  $('cap-warning').hidden = !text;
  if ($('cap-warning').textContent !== text) $('cap-warning').replaceChildren(glyph('warn'), text);
}

let listedAccounts = ''; // what the box with accounts was last made for
function renderAccounts() {
  const { accounts, account } = state;
  $('account').hidden = !accounts || accounts.length < 2;
  const key = JSON.stringify(accounts);
  if (accounts && key !== listedAccounts) $('account').replaceChildren(...accounts.map((a) => el('option', { value: String(a.id) }, a.name + (a.signedOut ? ' (signed out)' : ''))));
  listedAccounts = key;
  $('account').value = String(account);
}
$('account').addEventListener('change', () => tracker.selectAccount(Number($('account').value)));

function renderSync() {
  renderAccounts();
  renderCapWarning();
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
  const reading = state.readingScreen && state.gameOpen && status !== 'syncing' ? 'Reading the scoreboard while you play' : '';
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
  $('empty-notes').replaceChildren(...(any ? [] : [behindNote()].filter(Boolean)));
  $('empty').hidden = any;
  $('content').hidden = !any;
  // Goals and the Rift Pass don't need games, so they also show without any. Moved only when needed, because that takes the focus away.
  const above = $(any ? 'tiles' : 'empty-more');
  if (above.nextElementSibling !== $('mine')) above.after($('mine'));
  renderRift();
  if (!any) {
    renderGoals();
    totals = {}; // Everything is drawn again once there are games.
    $('empty-goals').hidden = Object.values(state.goals).some(Boolean);
    $('empty-rift').hidden = Boolean(state.rift);
    $('empty-more').hidden = $('empty-goals').hidden && $('empty-rift').hidden;
    return;
  }
  if (pointed) hideTip(); // What it is about may be redrawn.
  const focus = document.activeElement?.id;
  const today = Stats.periodKey(Date.now(), 'day');
  if (totals.matches !== state.matches || totals.gaps !== state.gaps) {
    hours = Stats.allHours(state.matches, state.gaps);
    waits = Stats.allWaits(state.matches, state.gaps);
    paces = Stats.allPaces(state.matches, hours, waits);
  }
  if (['matches', 'goals', 'challenges', 'behind', 'gaps', 'siteStats', 'sessionBreak'].some((k) => totals[k] !== state[k]) || totals.today !== today) {
    const { matches, goals, challenges, behind, gaps, siteStats, sessionBreak } = state;
    totals = { matches, goals, challenges, behind, gaps, siteStats, sessionBreak, today };
    renderGoals();
    $('used-notes').replaceChildren(...[...new Set(matches.map((m) => m.note).filter(Boolean))].slice(0, 50).map((value) => el('option', { value })));
    renderHero(Date.now());
    renderTiles(Date.now());
  }
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
  for (const b of document.querySelectorAll('[data-group]')) b.setAttribute('aria-pressed', String(b.dataset.group === group));
  $('metrics').hidden = !['day', 'week', 'month', 'all'].includes(view);
  $('search').hidden = view !== 'match';
  $('insights-bar').hidden = view !== 'insights';
  $('balance-now').hidden = view !== 'balance';
  $('stats').hidden = view !== 'stats';
  $('week-card').hidden = true;
  $('waits').hidden = true;
  $('this-day').hidden = true;
  $('streaks').hidden = true;
  $('chart-card').hidden = view === 'insights' || view === 'stats';
  $('list-notes').replaceChildren();
  for (const b of document.querySelectorAll('[data-metric]')) b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
  $('clear-filter').hidden = !(view === 'match' && filter);
  if (filter) $('clear-filter').replaceChildren(filter.name, glyph('close'));
  $('bests').hidden = view !== 'all';
  $('milestones').hidden = true;
  $('characters').hidden = view !== 'all';
  $('list').hidden = view === 'all';
  if (view === 'match') renderMatches();
  else if (view === 'all') renderAll();
  else if (view === 'stats') renderStats();
  else if (view === 'insights') renderInsights();
  else if (view === 'balance') renderBalance();
  else renderPeriods(view);
  if (focus && document.activeElement?.id !== focus) {
    const node = $(focus);
    node?.focus({ preventScroll: true });
    if (focus.startsWith('note-')) node?.setSelectionRange(node.value.length, node.value.length);
  }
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

function openView(name) {
  view = name;
  localStorage.view = view;
  filter = null;
  page = 0;
  render();
}
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => openView(b.dataset.view));
for (const [name, choose] of [
  ['side', (to) => { side = to; localStorage.side = to; }],
  ['span', (to) => { span = to; localStorage.span = to; }],
  ['stat-list', (to) => { statList = to; localStorage.statList = to; }],
]) {
  for (const b of document.querySelectorAll(`[data-${name}]`)) {
    b.addEventListener('click', () => { choose(b.getAttribute(`data-${name}`)); page = 0; render(); });
  }
}
for (const b of document.querySelectorAll('[data-metric]')) {
  b.addEventListener('click', () => { metric = b.dataset.metric; localStorage.metric = metric; render(); });
}
for (const b of document.querySelectorAll('[data-group]')) {
  b.addEventListener('click', () => { group = b.dataset.group; localStorage.group = group; render(); });
}
$('trend-of').addEventListener('change', () => { trend = $('trend-of').value; localStorage.trend = trend; hideTip(); renderTrend(); });
$('mode').addEventListener('change', () => { mode = $('mode').value; localStorage.mode = mode; page = 0; render(); });
for (const id of ['insight-who', 'insight-role', 'insight-play', 'insight-days', 'stats-play']) $(id).addEventListener('change', render);
$('search').addEventListener('submit', (e) => e.preventDefault());
$('search').addEventListener('input', () => { page = 0; render(); });
$('find-clear').addEventListener('click', () => { $('search').reset(); page = 0; render(); $('find-text').focus(); });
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
$('empty-goals').addEventListener('click', () => openGoals());
$('empty-rift').addEventListener('click', () => tracker.setSetting('showRift', true));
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

/* ---------- goals ---------- */
let had = ''; // what the box for what you already have said when the window opened

function openGoals() {
  const { day, week, once } = state.goals;
  $('goal-day').value = day ?? '';
  $('goal-week').value = week ?? '';
  // A goal that was reached is done with. Its amount can be entered again to start over.
  const now = once && Stats.goalProgress(state.matches, { once }, Date.now())[0];
  const reached = now && !now.left;
  $('goal-once').value = once && !reached ? once.amount : '';
  had = now && !reached && now.done ? String(now.done) : '';
  $('goal-have').value = had;
  $('goal-have').setCustomValidity('');
  $('goal-by').value = (!reached && once?.by) || '';
  // A day that has passed may stay, so the other goals can still be changed.
  const today = Stats.periodKey(Date.now(), 'day');
  $('goal-by').min = $('goal-by').value && $('goal-by').value < today ? $('goal-by').value : today;
  $('goals-dialog').showModal();
}
$('show-goals').addEventListener('click', openGoals);
$('goals-cancel').addEventListener('click', () => $('goals-dialog').close());
$('goals-form').addEventListener('input', () => {
  const [amount, have] = [$('goal-once').value, $('goal-have').value];
  $('goal-have').setCustomValidity(amount && have && Number(have) >= Number(amount) ? 'This has to be less than the bloodpoints to earn.' : '');
});
$('goals-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const read = (id) => ($(id).value === '' ? null : Number($(id).value));
  // Left as it was, the goal carries on, also when a game was saved in the meantime.
  const have = $('goal-have').value === had ? null : read('goal-have') || 0;
  await tracker.setGoals({ day: read('goal-day'), week: read('goal-week'), once: read('goal-once'), have, by: $('goal-by').value || null });
  $('goals-dialog').close();
});

/* ---------- spending plan ---------- */
const PLAN = ['plan-who', 'plan-prestige', 'plan-level', 'plan-to-prestige', 'plan-to-level', 'plan-cost'];
let planned = null; // what is still to be earned for it

function renderPlan() {
  const value = (id) => ($(id).value === '' ? NaN : Number($(id).value));
  const atTop = value('plan-to-prestige') === 100;
  $('plan-to-level').disabled = atTop; // Prestige 100 has no levels to go through.
  const cost = $('plan-form').checkValidity() ? Stats.planCost({ prestige: value('plan-prestige'), level: value('plan-level') },
    { prestige: value('plan-to-prestige'), level: atTop ? 1 : value('plan-to-level') }, value('plan-cost')) : null;
  const have = state.balances.at(-1);
  planned = cost === null ? null : Math.max(0, cost - (have?.value || 0));
  $('plan-goal').disabled = !planned;
  const about = (n) => full(Math.round(n / 1000) * 1000);
  const left = planned ? Stats.gamesFor(state.matches, planned) : null;
  $('plan-result').replaceChildren(...(cost === null ? [el('p', {}, 'Pick a prestige and level above the one you have now.')] : [
    el('strong', {}, `About ${about(cost)} BP`),
    have ? el('p', {}, planned ? `You have ${full(have.value)}, so about ${about(planned)} to earn.` : `You have ${full(have.value)}, which should be enough.`) : null,
    left === null ? null : el('p', {}, `That is about ${games(left)}, if they pay like your last 5.`),
    cost > state.cap ? el('p', {}, `You can only hold ${full(state.cap)}, so spend as you go.`) : null,
  ].filter(Boolean)));
}
$('show-plan').addEventListener('click', () => {
  if (!state) return;
  $('plan-cost').value ||= Stats.PRESTIGE_COST;
  $('plan-names').replaceChildren(...Stats.byCharacter(state.matches).map((c) => el('option', { value: c.name })));
  renderPlan();
  $('plan-dialog').showModal();
});
try {
  const old = JSON.parse(localStorage.plan || '{}');
  for (const id of PLAN) if (typeof old[id] === 'string') $(id).value = old[id];
} catch { /* it starts empty */ }
$('plan-form').addEventListener('submit', (e) => e.preventDefault());
$('plan-form').addEventListener('input', () => {
  localStorage.plan = JSON.stringify(Object.fromEntries(PLAN.map((id) => [id, $(id).value])));
  renderPlan();
});
$('plan-goal').addEventListener('click', () => {
  $('plan-dialog').close();
  openGoals();
  $('goal-once').value = Math.ceil(planned / 1000) * 1000;
  $('goal-have').value = ''; // What you have is already taken off.
  $('goal-once').focus();
});
$('plan-close').addEventListener('click', () => $('plan-dialog').close());

/* ---------- compare ---------- */
let comparing = 'week';
/** The two periods as { name, from, to }, `to` not included. Null while a date is missing. */
function comparePeriods() {
  const now = Date.now();
  const day = (offset) => Stats.periodStart(now, 'day', offset).getTime();
  if (comparing === 'days') return [{ name: 'Last 30 days', from: day(-29), to: day(1) }, { name: '30 days before', from: day(-59), to: day(-29) }];
  if (comparing !== 'own') {
    const names = { week: ['This week', 'Last week'], month: ['This month', 'Last month'] }[comparing];
    return Stats.soFar(comparing, now).map(([from, to], i) => ({ name: names[i], from, to }));
  }
  const own = ['a', 'b'].map((side_) => {
    const [from, to] = ['from', 'to'].map((end) => $(`compare-${side_}-${end}`).value).map((d) => (d ? new Date(`${d}T00:00`) : null));
    if (!from || !to || to < from) return null;
    const short = (d) => date(d, { month: 'short', day: 'numeric' });
    return { name: `${short(from)} – ${short(to)}`, from: from.getTime(), to: Stats.periodStart(to, 'day', 1).getTime() };
  });
  return own.includes(null) ? null : own;
}
const signed = (text, n) => (n > 0 ? `+${text}` : n < 0 ? `−${text}` : 'same');
/** [label, value, format]. A last one says how the change is written, which is otherwise as a part of the old value. */
const COMPARED = [
  ['Games', (o) => o.matches, full], ['Bloodpoints', (o) => o.total, full], ['BP per game', (o) => o.average, full], ['BP per hour', (o) => o.perHour, full],
  ['Best game', (o) => o.best, full], ['Hours in matches', (o) => (o.seconds === null ? null : o.seconds / 3600), tenths],
  ['Escape rate', (o) => o.escapes.rate, percent, (x, y) => { const d = Math.round(x * 100) - Math.round(y * 100); return signed(`${Math.abs(d)} ${Math.abs(d) === 1 ? 'point' : 'points'}`, d); }],
  ['Kills per game', (o) => o.kills.average, tenths, (x, y) => { const d = Math.round(x * 10) - Math.round(y * 10); return signed(tenths(Math.abs(d) / 10), d); }],
];
function renderCompare() {
  for (const b of document.querySelectorAll('[data-compare]')) b.setAttribute('aria-pressed', String(b.dataset.compare === comparing));
  $('compare-dates').hidden = comparing !== 'own';
  const periods = comparePeriods();
  $('compare-table').hidden = !periods;
  $('compare-text').textContent = !periods ? 'Pick both periods. The last day of each has to be on or after its first.'
    : comparing === 'week' ? 'Last week counts up to the same day and time as this week.'
      : comparing === 'month' ? 'Last month counts up to the same day and time as this month.' : '';
  if (!periods) return;
  const role = $('compare-role').value;
  const isKind = isPlay('compare-play');
  const [a, b] = periods.map((p) => Stats.overview(state.matches.filter((m) => m.time >= p.from && m.time < p.to && isKind(m) && (!role || m.me.role === role)), hours));
  $('compare-table').replaceChildren(
    head([''], [periods[0].name, 'num'], [periods[1].name, 'num'], ['Change', 'num']),
    el('tbody', {}, ...COMPARED.filter(([, value]) => value(a) !== null || value(b) !== null).map(([label, value, write, difference]) => {
      const [x, y] = [value(a), value(b)];
      const change = x === null || y === null ? '–' : difference ? difference(x, y)
        : !y ? (x ? 'new' : 'same') : Math.round((Math.abs(x - y) / y) * 100) ? signed(percent(Math.abs(x - y) / y), x - y) : 'same';
      return el('tr', {}, el('td', { className: 'strong' }, label), num(write(x), 'points'), num(write(y), 'points'), num(change));
    })));
}
$('show-compare').addEventListener('click', () => {
  if (!state) return;
  if (!$('compare-a-from').value) {
    const key_ = (offset) => Stats.periodKey(Stats.periodStart(Date.now(), 'day', offset), 'day');
    [['a-from', -6], ['a-to', 0], ['b-from', -13], ['b-to', -7]].forEach(([id, offset]) => { $(`compare-${id}`).value = key_(offset); });
  }
  renderCompare();
  $('compare-dialog').showModal();
});
for (const b of document.querySelectorAll('[data-compare]')) b.addEventListener('click', () => { comparing = b.dataset.compare; renderCompare(); });
for (const id of ['compare-role', 'compare-play']) $(id).addEventListener('change', renderCompare);
$('compare-dates').addEventListener('input', renderCompare);
$('compare-close').addEventListener('click', () => $('compare-dialog').close());

/* ---------- perk boxes ---------- */
/** Four boxes to type perks in, with the names of `role` to pick from. */
function perkBoxes(node, id, onchange) {
  node.replaceChildren(...[0, 1, 2, 3].map((i) => {
    const face = el('span', { className: 'icon perk' });
    const input = el('input', { id: `${id}-${i}`, placeholder: `Perk ${i + 1}`, ariaLabel: `Perk ${i + 1}`, oninput: () => { draw(); onchange?.(); } });
    const draw = async () => {
      const found = await findPerk(input.value);
      face.replaceChildren(...[found && perkPicture(found, 'small')].filter(Boolean));
      explained(face, 'perk', found?.name);
      if (!found) { delete face.dataset.name; delete face.dataset.kind; }
    };
    input.setAttribute('list', 'perk-names');
    input.redraw = draw;
    return el('div', {}, face, input);
  }));
  const inputs = [...node.querySelectorAll('input')];
  return {
    set: (names) => inputs.forEach((input, i) => { input.value = names[i] || ''; input.redraw(); }),
    /** The perks that are filled in, or an `error` when one isn't a perk of that role. */
    async read(role) {
      const typed = inputs.map((input) => input.value.trim()).filter(Boolean);
      const found = await Promise.all(typed.map((name) => findPerk(name)));
      const all = await allPerks();
      const wrong = all.length ? typed.find((name, i) => found[i]?.role !== role) : null;
      return wrong ? { error: `"${wrong}" is not a ${role} perk.` } : { perks: typed.map((name, i) => ({ name: found[i]?.name || name, image: found[i]?.image || null })) };
    },
  };
}
const perkKey = (name) => Stats.buildKey([name]);
async function findPerk(name) {
  const key_ = perkKey(name);
  return key_ ? (await allPerks()).find((p) => perkKey(p.name) === key_ || (p.former && perkKey(p.former) === key_)) || null : null;
}
async function offerPerks(role) {
  $('perk-names').replaceChildren(...(await allPerks()).filter((p) => p.role === role).map((p) => p.name).sort((a, b) => a.localeCompare(b)).map((value) => el('option', { value })));
}

/* ---------- your builds ---------- */
let editing = { id: null, role: saved('buildRole', ['survivor', 'killer']) }; // the build in the form. Without an id it is a new one
const buildBoxes = perkBoxes($('build-perks'), 'build-perk');
const ownBuild = (role, perks_) => state.ownBuilds.find((b) => b.role === role && Stats.buildKey(b.perks.map((p) => p.name)) === Stats.buildKey(perks_.map((p) => p.name || '')));

/** How a list of games ended, for one role. */
function outcomeOf(role, list) {
  const { escapes, kills } = Stats.results(list);
  return role === 'killer' ? (kills.of ? `${tenths(kills.average)} kills` : '–') : escapes.of ? `${percent(escapes.rate)} escaped` : '–';
}

function renderBuilds() {
  for (const b of document.querySelectorAll('[data-build-role]')) b.setAttribute('aria-pressed', String(b.dataset.buildRole === editing.role));
  const isNew = !state.ownBuilds.some((b) => b.id === editing.id);
  $('build-heading').textContent = isNew ? 'New build' : 'Change this build';
  $('build-cancel').hidden = isNew;
  $('builds-table').hidden = !state.ownBuilds.length;
  $('builds-table').replaceChildren(head(['Build'], ['Games', 'num'], ['Result', 'num'], ['BP per game', 'num'], ['']), el('tbody', {}, ...state.ownBuilds.map((b) => {
    const has = Stats.hasBuild(b.perks.map((p) => p.name));
    const test = (m) => !m.custom && m.me.role === b.role && has(m);
    const list = state.matches.filter(test);
    return el('tr', {},
      el('td', {}, el('strong', {}, b.name), el('span', { className: 'build' }, ...b.perks.map(icon('perk'))), el('div', { className: 'dim' }, buildName(b.perks)),
        el('div', {}, list.length ? el('button', { className: 'link', onclick: () => { $('builds-dialog').close(); showGames(b.name, test); } }, 'Show games') : el('span', { className: 'dim' }, 'Not played yet'))),
      num(whole.format(list.length)), num(outcomeOf(b.role, list)), num(full(Stats.summarise(list).average)),
      el('td', {}, el('div', { className: 'pair' }, el('button', { className: 'link', 'aria-label': `Change ${b.name}`, onclick: () => editBuild(b) }, 'Change'),
        el('button', { className: 'link dim', 'aria-label': `Remove ${b.name}`, onclick: () => tracker.removeBuild(b.id) }, 'Remove'))));
  })));
}
/** Puts a build in the form, or empties it. */
function editBuild({ id = null, role = editing.role, name = '', perks: list = [] } = {}) {
  editing = { id, role };
  $('build-name').value = name;
  $('build-error').textContent = '';
  buildBoxes.set(list.map((p) => p.name));
  offerPerks(role);
  renderBuilds();
  if (list.length) $('build-name').focus();
}
function openBuilds(start) {
  if (!state) return;
  editBuild(start);
  $('builds-dialog').showModal();
  if (start) $('build-name').focus();
}
$('show-builds').addEventListener('click', () => openBuilds());
for (const b of document.querySelectorAll('[data-build-role]')) {
  b.addEventListener('click', () => {
    if (b.dataset.buildRole === editing.role) return;
    localStorage.buildRole = b.dataset.buildRole;
    editBuild({ id: editing.id, role: b.dataset.buildRole, name: $('build-name').value }); // Its perks are for the other role.
  });
}
$('build-form').addEventListener('input', () => { $('build-error').textContent = ''; });
$('build-cancel').addEventListener('click', () => editBuild());
$('build-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { id, role } = editing;
  const { error, perks: list } = await buildBoxes.read(role);
  const problem = error || await tracker.saveBuild({ id, name: $('build-name').value, role, perks: list });
  $('build-error').textContent = problem || '';
  if (!problem) editBuild();
});
$('builds-close').addEventListener('click', () => $('builds-dialog').close());

/* ---------- one character or killer ---------- */
let profiled = null; // { name, against }: who the page is about
function openProfile(name, against = false, days = '', play = '') {
  profiled = { name, against };
  $('profile-days').value = days;
  $('profile-play').value = play;
  renderProfile();
  if (!$('profile-dialog').open) $('profile-dialog').showModal();
  $('profile-dialog').scrollTop = 0;
}

/** The games the page is about: { all, test }. */
function profileGames() {
  const days = Number($('profile-days').value);
  const from = days ? Stats.periodStart(Date.now(), 'day', 1 - days).getTime() : 0;
  const isOne = Stats.isIn(profiled.against ? 'faced' : 'character', profiled.name);
  const isKind = isPlay('profile-play');
  return { all: state.matches.filter((m) => m.time >= from && isKind(m)), test: (m) => !m.custom && m.time >= from && isKind(m) && isOne(m) };
}

function renderProfile() {
  const { name, against } = profiled;
  const cast = Stats.byCharacter(state.matches);
  const faced = Stats.insights(state.matches, 'faced', hours).sort((a, b) => b.matches - a.matches);
  const option = (kind) => (c) => el('option', { value: `${kind}:${c.name}` }, `${c.name} (${whole.format(c.matches)})`);
  $('profile-who').replaceChildren(...[['Survivors you play', 'me', cast.filter((c) => c.role === 'survivor')], ['Killers you play', 'me', cast.filter((c) => c.role === 'killer')], ['Killers you face', 'faced', faced]]
    .filter(([, , list]) => list.length).map(([label, kind, list]) => el('optgroup', { label }, ...list.map(option(kind)))));
  $('profile-who').value = `${against ? 'faced' : 'me'}:${name}`;

  hideTip();
  const { all } = profileGames();
  const p = Stats.profile(all, hours, name, against);
  $('profile-games').hidden = !p;
  const title = el('h2', { id: 'profile-title' }, against ? `Against ${name}` : name);
  if (!p) {
    $('profile').replaceChildren(title, el('p', { className: 'dim' }, $('profile-play').value ? 'No games like that in this time.' : 'No games in this time.'));
    return;
  }
  const killer = p.role === 'killer';
  const rate = (r) => (killer ? tenths(r.kills.average) : percent(r.escapes.rate));
  const known = (r) => (killer ? r.kills.of : r.escapes.of);
  const box = (label, value, sub) => el('div', { className: 'tile' }, el('span', { className: 'label' }, el('strong', {}, label)), el('span', { className: 'value' }, value), el('span', { className: 'sub' }, sub));
  const others = against ? 'against the others' : killer ? 'with your other killers' : 'with your other survivors';
  const tiles = [
    box('Games', whole.format(p.matches), p.seconds === null ? '' : `${tenths(p.seconds / 3600)} hours played`),
    known(p) ? box(killer ? 'Kills per game' : 'Escaped', rate(p), known(p.rest) ? `${rate(p.rest)} ${others}` : `Known for ${games(known(p))}`) : null,
    box('BP per game', full(p.average), p.perHour === null ? '' : `${full(p.perHour)} per hour`),
    p.matches > 10 ? box('Last 10 games', known(p.lately) ? rate(p.lately) : full(p.lately.average), known(p.lately) ? `${killer ? 'kills per game' : 'escaped'}, ${full(p.lately.average)} BP` : 'BP per game') : null,
  ].filter(Boolean);
  const NAMES = { build: 'Best builds', perk: 'Best perks', map: 'Best maps', addOn: 'Best add-ons', power: 'Best items', character: 'Best survivors' };
  const face = (by, r) => (by === 'map' ? el('span', { className: 'thumb' }, picture(r.item.image, 'medium')) : by === 'build' ? el('span', { className: 'build' }, ...r.item.perks.map(icon('perk')))
    : by === 'character' ? portrait(r.item, p.role) : icon(KINDS[by])(r.item));
  const { test } = profileGames();
  const line = (by) => (r) => {
    const label = rowName(by, r);
    return el('li', {}, face(by, r), el('button', { className: 'link', onclick: () => { $('profile-dialog').close(); showGames(`${label}, ${against ? `against ${name}` : `as ${name}`}${playName('profile-play')}`, (m) => test(m) && Stats.isIn(by, r.name)(m)); } }, label),
      el('span', { className: 'figures' }, el('strong', {}, killer ? `${rate(r)} kills` : rate(r)), el('span', { className: 'dim' }, games(known(r)))));
  };
  $('profile').replaceChildren(...[
    el('div', { className: 'whole' }, el('span', { className: `portrait ${against ? 'killer' : p.role}` }, picture(p.item?.image, 'medium')), el('div', {}, title,
      p.game ? el('p', {}, 'Best game: ', el('button', { className: 'link', onclick: () => { $('profile-dialog').close(); reveal(p.game.id); } }, `${full(p.game.bloodpoints)} BP`), `, ${date(p.game.time, { month: 'short', day: 'numeric', year: 'numeric' })}`) : null)),
    el('div', { className: 'tiles' }, ...tiles),
    p.brings.length ? el('section', {}, el('h3', {}, 'Perks they usually bring'), el('ul', { className: 'brings' }, ...p.brings.map((b) => explained(el('li', {}, el('span', { className: 'icon perk' }, perkPicture(b, 'small')), el('span', {}, b.name, el('span', { className: 'dim' }, `${percent(b.share)} of games`))), 'perk', b.name)))) : null,
    el('div', { className: 'best-of' }, ...Object.entries(p.best).map(([by, rows]) => el('section', {}, el('h3', {}, NAMES[by]),
      rows.length ? el('ul', {}, ...rows.map(line(by))) : el('p', { className: 'dim' }, `None with ${FEW} games yet.`)))),
    el('p', { className: 'dim' }, `Best goes by ${killer ? 'kills per game' : 'how often you escaped'}, from ${FEW} games on.`),
  ].filter(Boolean));
}
$('profile-who').addEventListener('change', () => {
  const [, kind, name] = $('profile-who').value.match(/^(\w+):(.*)$/s);
  openProfile(name, kind === 'faced', $('profile-days').value, $('profile-play').value);
});
for (const id of ['profile-days', 'profile-play']) $(id).addEventListener('change', renderProfile);
$('profile-games').addEventListener('click', () => {
  const { test } = profileGames();
  $('profile-dialog').close();
  showGames((profiled.against ? `Against ${profiled.name}` : profiled.name) + playName('profile-play'), test);
});
$('profile-close').addEventListener('click', () => $('profile-dialog').close());

/* ---------- random build ---------- */
let perks = null; // every perk: [{ name, role, image }]
let randomRole = saved('randomRole', ['survivor', 'killer']);
let quality = saved('quality', ['any', 'good', 'ok', 'ass']);
let tiers = null; // the tier of each perk by its name, or null when the tier list can't be loaded
let gear = null; // { characters, items, addOns }, or null when the wiki can't tell
let build = []; // the four that are showing
let extras = {}; // and what goes with them: { character, item, addOns }
// Which tiers each kind of build picks from, with how likely each is for a perk.
const TIERS = { good: { S: 0.5, A: 0.5 }, ok: { B: 1 }, ass: { C: 0.4, D: 0.6 } };
/** The perks the next one can be. For all but a complete random build these are of one tier, picked by chance. */
function pool() {
  const left = perks.filter((p) => p.role === randomRole && !build.includes(p));
  const from = tiers && TIERS[quality];
  if (!from) return left;
  const names = Object.keys(from).filter((t) => left.some((p) => tiers[p.name] === t));
  let at = Math.random() * names.reduce((sum, t) => sum + from[t], 0);
  const tier = names.find((t) => { at -= from[t]; return at < 0; }) || names[0];
  return tier ? left.filter((p) => tiers[p.name] === tier) : left;
}
const pickFrom = (list) => list[Math.floor(Math.random() * list.length)];

/** Another one from the list than the one that is showing, if there is one. */
const other = (list, now) => pickFrom(list.filter((it) => it !== now)) || now || null;

function pickCharacter() {
  const all = gear?.characters.filter((c) => c.role === randomRole) || [];
  const played = all.filter((c) => c.played);
  return other($('random-played').checked && played.length ? played : all, extras.character);
}
/** For a good build only the best of these items or add-ons. All of them if none is known to be. */
function goodEnough(list) {
  const best = tiers && quality === 'good' ? list.filter((it) => it.best) : [];
  return best.length ? best : list;
}
const pickItem = () => other(goodEnough(gear.items), extras.item);
/** The add-ons that fit the killer or the item that is showing. */
function fitting() {
  const of = randomRole === 'killer' ? extras.character?.id : extras.item?.type;
  return goodEnough(gear?.addOns.filter((a) => a.role === randomRole && a.of === of) || []);
}
function pickAddOns() {
  const first = pickFrom(fitting());
  return [first, pickFrom(fitting().filter((a) => a !== first))].filter(Boolean);
}

function roll() {
  build = [];
  for (let next = pickFrom(pool()); next && build.length < 4; next = pickFrom(pool())) build = [...build, next];
  extras.character = pickCharacter();
  extras.item = randomRole === 'survivor' && gear ? pickItem() : null;
  extras.addOns = pickAddOns();
  renderRandom();
}

/** The character, item and add-ons below the four perks. */
function renderGear() {
  const { character, item, addOns = [] } = extras;
  const button = (id, label, it, kind, swap) => {
    const face = kind === 'character' ? el('span', { className: `portrait ${randomRole}` }, picture(it.image, 'small', '', async () => it.spare)) : el('span', { className: `icon ${kind}` }, picture(it.image, 'small'));
    const node = el('button', { id, onclick: () => { swap(); renderRandom(); } }, face, el('span', {}, el('span', { className: 'dim' }, label), it.name));
    return kind !== 'character' ? explained(node, kind, it.name) : node;
  };
  $('random-gear').replaceChildren(...[
    character && button('random-character', randomRole === 'killer' ? 'Killer' : 'Survivor', character, 'character', () => {
      extras.character = pickCharacter();
      if (randomRole === 'killer') extras.addOns = pickAddOns();
    }),
    item && button('random-item', 'Item', item, 'item', () => { extras.item = pickItem(); extras.addOns = pickAddOns(); }),
    ...addOns.map((a, i) => button(`random-add-on-${i}`, 'Add-on', a, 'item add-on', () => { extras.addOns = addOns.with(i, pickFrom(fitting().filter((x) => !addOns.includes(x))) || a); })),
  ].filter(Boolean));
}
const QUALITY = { good: 'Good', ok: 'OK', ass: 'Ass', any: 'Complete random' };
const only = (it) => it && { name: it.name, image: it.image };
function renderRandom() {
  for (const b of document.querySelectorAll('[data-random]')) b.setAttribute('aria-pressed', String(b.dataset.random === randomRole));
  for (const b of document.querySelectorAll('[data-quality]')) {
    b.setAttribute('aria-pressed', String(b.dataset.quality === (tiers ? quality : 'any')));
    b.disabled = !tiers && b.dataset.quality !== 'any';
  }
  $('random-about').textContent = !perks ? '' : !tiers ? 'The tier list of dbdbuilds.com could not be loaded, so only complete random works for now.'
    : { good: `Perks from the S and A tiers of dbdbuilds.com.${randomRole === 'survivor' ? ' The item is one of the best med-kits or toolboxes, with add-ons for more charges or speed.' : ''}`, ok: 'Perks from the B tier of dbdbuilds.com.', ass: 'Perks from the C and D tiers of dbdbuilds.com, mostly D.', any: 'Any perk. The letters are the tiers of dbdbuilds.com.' }[quality];
  hideTip();
  const focus = document.activeElement?.id;
  $('random-text').textContent = !perks ? 'Getting the perks…' : `From ${whole.format(perks.filter((p) => p.role === randomRole).length)} ${randomRole} perks`;
  $('random-perks').replaceChildren(...build.map((p, i) => explained(el('button', {
    id: `random-${i}`, onclick: () => { build = build.with(i, pickFrom(pool()) || p); renderRandom(); },
  }, el('span', { className: 'icon perk' }, perkPicture(p, 'medium')), tiers?.[p.name] ? el('span', { className: `tier tier-${tiers[p.name]}`, title: `${tiers[p.name]} tier` }, tiers[p.name]) : null, p.name), 'perk', p.name)));
  renderGear();
  const isUsed = state.builds.some((b) => b.role === randomRole && Stats.buildKey(b.perks.map((p) => p.name)) === Stats.buildKey(build.map((p) => p.name)));
  $('random-use').disabled = build.length < 4 || isUsed;
  $('random-use').textContent = isUsed ? 'Added below' : 'I\'ll play this';
  $('random-roll').disabled = !perks;

  $('random-used').hidden = !state.builds.length;
  $('random-table').replaceChildren(head(['Build'], ['Games', 'num'], ['Result', 'num'], ['BP per game', 'num'], ['']), el('tbody', {}, ...state.builds.map((b) => {
    const isIt = Stats.isIn('build', Stats.buildKey(b.perks.map((p) => p.name)));
    // A game that was already going when you picked it can't have it.
    const test = (m) => !m.custom && m.time >= b.time && m.me.role === b.role && isIt(m);
    const list = state.matches.filter(test);
    const { escapes, kills } = Stats.results(list);
    const how = b.role === 'survivor' ? (escapes.of ? `${percent(escapes.rate)} escaped` : '–') : kills.of ? `${tenths(kills.average)} kills` : '–';
    const name = buildName(b.perks);
    const about = [b.quality && b.quality !== 'any' ? QUALITY[b.quality] : null, b.character?.name, b.item?.name, ...(b.addOns || []).map((a) => a.name)].filter(Boolean).join(', ');
    return el('tr', {},
      el('td', {}, el('div', { className: 'who' }, el('span', { className: 'build' }, ...b.perks.map(icon('perk'))),
        el('div', {}, name, about ? el('div', { className: 'dim' }, about) : null,
          el('div', {}, list.length
          ? el('button', { className: 'link', onclick: () => { $('random-dialog').close(); showGames(name, test); } }, 'Show games') : el('span', { className: 'dim' }, 'Not played yet'))))),
      num(whole.format(list.length)), num(how), num(full(Stats.summarise(list).average)),
      el('td', {}, el('button', { className: 'link dim', 'aria-label': `Remove ${name}`, onclick: () => tracker.forgetBuild(b.time) }, 'Remove')));
  })));
  if (focus && document.activeElement?.id !== focus) $(focus)?.focus();
}
$('show-random').addEventListener('click', async () => {
  if (!state) return;
  renderRandom();
  $('random-dialog').showModal();
  if (perks && gear && tiers) return;
  const [all, things, list] = await Promise.all([allPerks(), tracker.gear().catch(() => null), tracker.tiers().catch(() => null)]);
  // What could not be loaded the last time may be there now.
  const isNew = !perks || (!gear && things) || (!tiers && list);
  gear ||= things;
  tiers ||= list;
  if (!isNew) return;
  if (['survivor', 'killer'].every((r) => all.filter((p) => p.role === r).length < 4)) {
    $('random-text').textContent = 'The list of perks could not be loaded. Try again later.';
    return;
  }
  perks = all;
  roll();
});
for (const b of document.querySelectorAll('[data-random]')) {
  b.addEventListener('click', () => { randomRole = b.dataset.random; localStorage.randomRole = randomRole; if (perks) roll(); else renderRandom(); });
}
for (const b of document.querySelectorAll('[data-quality]')) {
  b.addEventListener('click', () => { quality = b.dataset.quality; localStorage.quality = quality; if (perks) roll(); });
}
$('random-roll').addEventListener('click', roll);
$('random-use').addEventListener('click', () => tracker.useBuild({ role: randomRole, quality: tiers ? quality : 'any', perks: build.map(only), character: only(extras.character), item: only(extras.item), addOns: extras.addOns.map(only),
}));
$('random-played').checked = localStorage.randomPlayed !== 'no';
$('random-played').addEventListener('change', () => {
  localStorage.randomPlayed = $('random-played').checked ? 'yes' : 'no';
  if ($('random-played').checked && gear && extras.character && !extras.character.played) {
    extras.character = pickCharacter();
    if (randomRole === 'killer') extras.addOns = pickAddOns();
    renderRandom();
  }
});
$('random-close').addEventListener('click', () => $('random-dialog').close());

/* ---------- challenge ---------- */
let challengeRole = saved('challengeRole', ['survivor', 'killer']);
const offered = {}; // the challenge that is showing for each role, before you take it on
let making = false; // whether you're making your own
let own = null; // which is then this one, once it is right
const offer = () => { offered[challengeRole] = other(Stats.CHALLENGES.filter((c) => c.role === challengeRole), offered[challengeRole]); };

function renderChallenge() {
  for (const b of document.querySelectorAll('[data-challenge]')) b.setAttribute('aria-pressed', String(b.dataset.challenge === challengeRole));
  const all = Stats.challengeProgress(state.matches, state.challenges);
  const now = all.find((t) => !t.by && t.challenge.role === challengeRole);
  if (!now && !offered[challengeRole]) offer();
  const show = (t) => () => { $('challenge-dialog').close(); const ids = new Set(t.games.map((m) => m.id)); showGames(t.challenge.text, (m) => ids.has(m.id)); };
  const mine = making && !now;
  const text = now ? now.challenge.text : !mine ? offered[challengeRole].text : own?.text || 'Your own challenge';
  $('challenge-card').replaceChildren(el('strong', {}, text), now ? el('span', { className: 'dim' }, `Taken on ${date(now.time, { month: 'short', day: 'numeric' })}. `,
    now.games.length ? el('button', { className: 'link', onclick: show(now) }, `${games(now.games.length)} so far`) : 'No games yet.') : el('span', { className: 'dim' }, 'Counts from the next game you start.'));
  $('challenge-other').hidden = Boolean(now) || mine;
  $('challenge-take').hidden = Boolean(now);
  $('challenge-take').disabled = mine && !own;
  $('own-form').hidden = !mine;
  $('challenge-own').hidden = Boolean(now);
  $('challenge-own').textContent = mine ? 'Pick one for me' : 'Make your own';
  $('challenge-drop').hidden = !now;

  const past = all.filter((t) => t.by).sort((a, b) => b.by.time - a.by.time);
  $('challenge-past').hidden = !past.length;
  $('challenge-table').replaceChildren(head(['Challenge'], ['Done'], ['Took', 'num'], ['']), el('tbody', {}, ...past.map((t) => el('tr', {},
    el('td', {}, el('div', {}, t.challenge.text), el('div', { className: 'dim' }, t.by.me.character?.name || (t.challenge.role === 'killer' ? 'Killer' : 'Survivor'))),
    el('td', {}, date(t.by.time, { month: 'short', day: 'numeric' })),
    el('td', { className: 'num' }, el('button', { className: 'link', onclick: show(t) }, games(t.games.length))),
    el('td', {}, el('button', { className: 'link dim', 'aria-label': `Remove ${t.challenge.text}`, onclick: () => tracker.dropChallenge(t.time) }, 'Remove'))))));
}
function openChallenge(role = challengeRole) {
  if (!state) return;
  challengeRole = role;
  making = false;
  renderChallenge();
  $('challenge-dialog').showModal();
}
$('show-challenge').addEventListener('click', () => openChallenge());
for (const b of document.querySelectorAll('[data-challenge]')) {
  b.addEventListener('click', () => { challengeRole = b.dataset.challenge; localStorage.challengeRole = challengeRole; if (making) startOwn(); renderChallenge(); });
}
$('challenge-other').addEventListener('click', () => { offer(); renderChallenge(); });
const ownBoxes = perkBoxes($('own-perk-boxes'), 'own-perk', () => readOwn());
/** Fills the form for your own challenge with what goes with the role. */
async function startOwn() {
  const role = challengeRole;
  own = null;
  $('own-aim').replaceChildren(...Object.entries(Stats.AIMS).filter(([, a]) => a.role === role).map(([value, a]) => el('option', { value }, a.amount ? { kills: 'Kill survivors', fast: 'Kill all four in time' }[value] || a.text(a.start).replace(/^Get [\d,]+ /, 'Get points ') : a.text())));
  ownBoxes.set([]);
  $('own-perks').value = 'any';
  offerPerks(role);
  const cast = (names) => {
    const was = $('own-character').value;
    $('own-character').replaceChildren(el('option', { value: '' }, 'Anyone'), ...names.sort((a, b) => a.localeCompare(b)).map((value) => el('option', { value }, value)));
    $('own-character').value = names.includes(was) ? was : '';
  };
  cast(Stats.byCharacter(state.matches).filter((c) => c.role === role).map((c) => c.name));
  pickAim();
  gear ||= await tracker.gear().catch(() => null);
  if (gear && making && role === challengeRole) cast(gear.characters.filter((c) => c.role === role).map((c) => c.name));
}
function pickAim() {
  const aim = Stats.AIMS[$('own-aim').value];
  $('own-amount-label').hidden = !aim.amount;
  $('own-amount-label').firstElementChild.textContent = aim.amount || '';
  $('own-amount').max = aim.most || '';
  $('own-amount').value = aim.start || '';
  readOwn();
}
let ownAsked = 0;
/** Works out the challenge that is in the form, and says what is wrong with it. */
async function readOwn() {
  ownAsked += 1;
  const mine = ownAsked;
  const [aim, these] = [$('own-aim').value, $('own-perks').value];
  $('own-perk-boxes').hidden = these !== 'these';
  const { error, perks: list } = these === 'these' ? await ownBoxes.read(challengeRole) : { perks: [] };
  if (mine !== ownAsked) return; // Something else was typed in the meantime.
  const amount = Number($('own-amount').value);
  own = error || (these === 'these' && !list.length) ? null : Stats.ownChallenge({ aim, amount, character: $('own-character').value || null, perks: these === 'any' ? null : list.map((p) => p.name) });
  const { most } = Stats.AIMS[aim];
  $('own-error').textContent = error || (these === 'these' && !list.length ? 'Pick at least one perk.' : own ? '' : `Pick a whole number from 1 to ${full(most)}.`);
  renderChallenge();
}
$('own-aim').addEventListener('change', pickAim);
$('own-form').addEventListener('submit', (e) => e.preventDefault());
for (const id of ['own-amount', 'own-character', 'own-perks']) $(id).addEventListener('input', () => readOwn());
$('challenge-own').addEventListener('click', () => { making = !making; if (making) startOwn(); renderChallenge(); });
$('challenge-take').addEventListener('click', () => {
  if (making) {
    if (own) tracker.takeChallenge(own.own);
    making = false;
    return;
  }
  const { id } = offered[challengeRole];
  offered[challengeRole] = null; // so there is a new one after this
  tracker.takeChallenge(id);
});
$('challenge-drop').addEventListener('click', () => {
  const now = Stats.challengeProgress(state.matches, state.challenges).find((t) => !t.by && t.challenge.role === challengeRole);
  if (now) tracker.dropChallenge(now.time);
});
$('challenge-close').addEventListener('click', () => $('challenge-dialog').close());

/* ---------- recap ---------- */
let recap = { period: 'month', offset: 0 };
/** The start of the period, and of the one after it. */
function recapRange({ period, offset }) {
  if (period !== 'year') return [offset, offset + 1].map((n) => Stats.periodStart(Date.now(), period, n));
  const year = new Date().getFullYear() + offset;
  return [new Date(year, 0, 1), new Date(year + 1, 0, 1)];
}
async function renderRecap() {
  const [from, to] = recapRange(recap);
  const oldest = state.matches.length ? state.matches[state.matches.length - 1].time : Infinity;
  for (const b of document.querySelectorAll('[data-recap]')) b.setAttribute('aria-pressed', String(b.dataset.recap === recap.period));
  $('recap-back').disabled = from.getTime() <= oldest;
  $('recap-forward').disabled = recap.offset >= 0;
  const title = recap.period === 'year' ? String(from.getFullYear()) : periodName(from, recap.period);
  const r = Stats.recap(state.matches.filter((m) => m.time >= from.getTime() && m.time < to.getTime()));
  const ready = (on) => { $('recap-copy').disabled = !on; $('recap-save').disabled = !on; };
  ready(false);
  $('recap-text').className = '';
  $('recap-text').textContent = r ? 'Drawing…' : `No games saved for ${title}.`;
  if (!r) { $('recap-frame').replaceChildren(); return; }
  const asked = recap;
  const drawn = await tracker.drawRecap({
    title,
    total: full(r.total),
    scene: address(r.map?.item.image),
    facts: [
      [whole.format(r.matches), r.matches === 1 ? 'game' : 'games'],
      [full(r.average), 'per game'],
      r.seconds >= 3600 ? [whole.format(Math.round(r.seconds / 3600)), 'hours in matches'] : null,
      r.game ? [full(r.game.bloodpoints), 'best game'] : null,
      r.day ? [full(r.day.total), 'best day'] : null,
      r.escapes.rate === null ? null : [percent(r.escapes.rate), 'escaped'],
      r.kills.average === null ? null : [tenths(r.kills.average), 'kills per game'],
    ].filter(Boolean),
    cast: r.cast.map((c) => ({ name: c.name, role: c.role, games: games(c.matches), image: address(c.character.image) })),
  });
  if (asked !== recap) return;
  if (!drawn.ok) {
    $('recap-text').className = 'error';
    $('recap-text').textContent = drawn.message || '';
    return;
  }
  $('recap-text').textContent = '';
  $('recap-frame').replaceChildren(el('img', { src: drawn.url, alt: `Your bloodpoints, ${title}` }));
  ready(true);
}
const setRecap = (next) => { recap = { ...recap, ...next }; renderRecap(); };
$('show-recap').addEventListener('click', () => {
  $('recap-frame').replaceChildren();
  $('recap-dialog').showModal();
  setRecap({ offset: 0 });
});
for (const b of document.querySelectorAll('[data-recap]')) b.addEventListener('click', () => setRecap({ period: b.dataset.recap, offset: 0 }));
$('recap-back').addEventListener('click', () => setRecap({ offset: recap.offset - 1 }));
$('recap-forward').addEventListener('click', () => setRecap({ offset: recap.offset + 1 }));
$('recap-copy').addEventListener('click', async () => {
  const { ok, message } = await tracker.copyRecap();
  $('recap-text').className = message ? 'error' : '';
  $('recap-text').textContent = ok ? 'Copied. Paste it anywhere, such as in Discord.' : message || '';
});
$('recap-save').addEventListener('click', async () => {
  const { ok, file, message } = await tracker.saveRecap();
  $('recap-text').className = message ? 'error' : '';
  $('recap-text').textContent = ok ? `Saved as ${file}.` : message || '';
});
$('recap-close').addEventListener('click', () => $('recap-dialog').close());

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
/** The part of Settings about one webhook: its link, a test, and what went wrong. `id` starts the ids of its elements. */
function webhookPart(id, { save, test, saved: savedText }) {
  const says = (text, isError = false) => {
    $(`${id}-text`).className = isError ? 'error' : '';
    $(`${id}-text`).textContent = text;
  };
  $(`${id}-link`).addEventListener('change', async () => {
    const link = $(`${id}-link`).value.trim();
    if (!link) return;
    const ok = await save(link);
    if (ok) $(`${id}-link`).value = '';
    says(ok ? savedText : 'That is not a webhook link. It starts with https://discord.com/api/webhooks/', !ok);
  });
  $(`${id}-test`).addEventListener('click', async () => {
    $(`${id}-test`).disabled = true;
    says('Posting…');
    const { problem, text } = await test();
    $(`${id}-test`).disabled = false;
    says(problem || text, Boolean(problem));
  });
  $(`${id}-remove`).addEventListener('click', async () => {
    await save(null);
    says('Link removed.');
  });
  return {
    says,
    render(on, { saved, problem }) {
      $(`${id}-info`).hidden = !on;
      $(`${id}-link`).placeholder = saved ? 'Saved. Paste a new one here' : 'Paste it here';
      $(`${id}-test`).disabled = !saved;
      $(`${id}-remove`).hidden = !saved;
      if (problem) says(problem, true);
    },
  };
}
const sessionHook = webhookPart('webhook', {
  save: tracker.setWebhook,
  saved: 'Saved. Post your last session to try it.',
  test: async () => ({ problem: await tracker.testWebhook(), text: 'Posted. Look in your Discord channel.' }),
});
const prestigeHook = webhookPart('prestige', {
  save: tracker.setPrestigeWebhook,
  saved: 'Saved. Post a test to try it, best with the game open.',
  test: async () => {
    const { problem, picture } = await tracker.testPrestige();
    return { problem, text: picture ? 'Posted a picture of the game. Look in your Discord channel.' : 'Posted a message without a picture, because the game is not open.' };
  },
});
/** When the next session is posted, for what `nextPost` in main.js gives. `pause` is after how many minutes a session is over. */
function nextPostText({ state, at }, pause) {
  if (state === 'posting') return 'Getting your last games, then posting your session. This can take a few minutes.';
  if (state === 'unread') return 'Turn on "Read the scoreboard after each game" first.';
  if (state === 'waiting') return `Your session posts by itself, ${pause === 60 ? 'an hour' : `${pause} minutes`} after its last game.`;
  return `Your session posts at about ${time(at)}, unless you start another match before then.`;
}
/** How an account is doing, in a few words. */
function accountText({ linked, sync, sameAs, lastSync, games: count }) {
  const { status, message } = sync;
  if (sameAs) return `Signed in as "${sameAs}". Sign out there first.`;
  if (status === 'error') return message;
  if (status === 'signedout') return 'The stats site signed it out.';
  if (status === 'unlinked') return 'No game platform linked.';
  if (status === 'syncing') return 'Syncing…';
  if (!linked) return 'Not signed in yet.';
  return `${games(count)}${lastSync ? `, last synced ${when(lastSync)}` : ''}`;
}
/** The rows stay the same ones, so you can type a nickname while an account syncs. */
function renderAccountList({ accountsOn, accounts, accountsFull, mostAccounts, longestName }) {
  $('accounts-info').hidden = !accountsOn;
  const rows = new Map([...$('account-list').children].map((li) => [li.dataset.account, li]));
  for (const a of accounts) {
    const id = String(a.id);
    let row = rows.get(id);
    rows.delete(id);
    if (!row) {
      const name = el('input', { maxLength: longestName, autocomplete: 'off', spellcheck: false, onchange: () => tracker.renameAccount(a.id, name.value) });
      name.setAttribute('aria-label', 'Nickname');
      row = el('li', {}, name, el('span', {}),
        el('button', { onclick: () => tracker.signIn(a.id) }, 'Sign in'),
        a.isMain ? null : el('button', { onclick: async () => { $('account-text').textContent = (await tracker.removeAccount(a.id)) || ''; } }, 'Remove'));
      row.dataset.account = id;
      $('account-list').append(row);
    }
    const [name, text, signIn] = row.children;
    if (document.activeElement !== name) name.value = a.name;
    text.textContent = accountText(a);
    text.className = ['error', 'signedout', 'unlinked'].includes(a.sync.status) ? 'error' : '';
    signIn.hidden = a.linked && !['signedout', 'unlinked'].includes(a.sync.status);
  }
  for (const row of rows.values()) row.remove();
  $('account-add').disabled = accountsFull;
  $('account-most').textContent = accountsFull ? `That is the most: ${mostAccounts} accounts.` : '';
}
$('account-add').addEventListener('click', () => tracker.addAccount());

function renderSettings(settings) {
  for (const box of document.querySelectorAll('[data-setting]')) box.checked = settings[box.dataset.setting];
  $('session-break').value = settings.sessionBreak;
  $('overlay-info').hidden = !settings.overlay;
  $('overlay-corner').value = settings.overlayCorner;
  for (const box of document.querySelectorAll('[data-line]')) box.checked = settings.overlayLines.includes(box.dataset.line);
  $('discord-info').hidden = !settings.discord;
  for (const box of document.querySelectorAll('[data-part]')) box.checked = settings.discordParts.includes(box.dataset.part);
  $('discord-logo').value = settings.discordLogo;
  $('discord-party').value = settings.party;
  $('discord-text').textContent = settings.discordSays;
  sessionHook.render(settings.webhookOn, settings.webhook);
  $('webhook-next').textContent = settings.webhook.saved ? nextPostText(settings.webhook.next, settings.sessionBreak) : '';
  prestigeHook.render(settings.prestigeOn, settings.prestigeWebhook);
  $('note-key-info').hidden = !settings.noteKeyOn;
  $('note-key').value = settings.noteKey;
  if (document.activeElement !== $('note-text')) $('note-text').value = settings.noteText;
  $('note-key-text').textContent = settings.noteKeyOn && settings.noteKeyFailed ? `Another program uses ${settings.noteKey}. Pick another key.` : '';
  renderAccountList(settings);
  const { folder, time: last, error, behind } = settings.backup;
  $('backup-info').hidden = !settings.autoBackup;
  $('backup-text').className = error ? 'error' : '';
  $('backup-text').replaceChildren(...(error ? [`The last backup failed: ${error}`]
    : behind ? ['Waiting: the backup in this folder has more games than the app. Restore it from the main window, or choose another folder.']
      : [last ? `Last backup ${when(last)}, in ` : 'Goes in ', el('strong', {}, folder)]));
}
$('overlay-corner').addEventListener('change', () => tracker.setOverlayCorner($('overlay-corner').value));
for (const box of document.querySelectorAll('[data-line]')) box.addEventListener('change', () => tracker.setOverlayLine(box.dataset.line, box.checked));
for (const box of document.querySelectorAll('[data-part]')) box.addEventListener('change', () => tracker.setDiscordPart(box.dataset.part, box.checked));
$('session-break').addEventListener('change', () => tracker.setSessionBreak(Number($('session-break').value)));
$('discord-party').addEventListener('change', () => tracker.setParty(Number($('discord-party').value)));
$('discord-logo').addEventListener('change', () => tracker.setDiscordLogo($('discord-logo').value));
for (const id of ['note-key', 'note-text']) $(id).addEventListener('change', () => tracker.setNoteKey($('note-key').value, $('note-text').value));
$('backup-choose').addEventListener('click', () => tracker.chooseBackupFolder());
$('backup-open').addEventListener('click', () => tracker.openBackupFolder());
for (const box of document.querySelectorAll('[data-setting]')) {
  box.addEventListener('change', () => tracker.setSetting(box.dataset.setting, box.checked));
}
$('show-settings').addEventListener('click', async () => {
  sessionHook.says('');
  prestigeHook.says('');
  $('account-text').textContent = '';
  renderSettings(await tracker.settings());
  $('settings-dialog').showModal();
  $('settings-dialog').scrollTop = 0; // not where you left it
});
for (const id of ['settings-x', 'settings-close']) $(id).addEventListener('click', () => $('settings-dialog').close());
/** Whether the mouse is beside a window, over what is dimmed behind it. */
function isBeside(dialog, { target, clientX: x, clientY: y }) {
  const box = dialog.getBoundingClientRect();
  return target === dialog && (x < box.left || x > box.right || y < box.top || y > box.bottom);
}
let pressedBeside = false; // so selecting text and letting go outside doesn't close it
$('settings-dialog').addEventListener('pointerdown', (e) => { pressedBeside = isBeside($('settings-dialog'), e); });
$('settings-dialog').addEventListener('click', (e) => { if (pressedBeside && isBeside($('settings-dialog'), e)) $('settings-dialog').close(); });
tracker.onSettings((settings) => {
  renderSettings(settings);
  if (settings.showWeek === weekOn) return;
  weekOn = settings.showWeek;
  loadWeek();
});

/* ---------- this week in the game ---------- */
let weekOn = null; // whether it shows, once that is known
let weekAsked = 0;
async function loadWeek() {
  weekAsked += 1;
  const mine = weekAsked;
  const { on, failed, shrine, events = [] } = await tracker.thisWeek();
  if (mine !== weekAsked) return; // It was turned on or off in the meantime.
  weekOn = on;
  $('this-week-on').checked = on;
  const until = (t) => `until ${date(t, { month: 'long', day: 'numeric' })}`;
  if (pointed) hideTip(); // It may be about one of these perks.
  $('this-week-body').replaceChildren(...(!on ? [] : failed ? [el('p', { className: 'dim' }, 'The shrine and events could not be loaded. The app tries again within an hour.')] : [
    shrine && el('p', {}, el('strong', {}, 'Shrine of Secrets'), ` ${until(shrine.until)}`),
    shrine && el('ul', {}, ...shrine.perks.map((p) => explained(el('li', {}, el('span', { className: 'icon perk' }, perkPicture(p, 'small')),
      el('span', {}, p.name, p.character ? el('span', { className: 'dim' }, p.character) : null)), 'perk', p.name))),
    ...events.map((e) => el('p', {}, el('strong', {}, e.name), `${e.times ? `, ${e.times}x bloodpoints,` : ''} ${until(e.until)}`)),
    el('p', { className: 'dim' }, 'From dbd.tricky.lol, a fan site, and the Dead by Daylight Wiki.'),
  ].filter(Boolean)));
  $('this-week').hidden = false;
}
loadWeek();
setInterval(() => { if (weekOn) loadWeek(); }, 60 * 60 * 1000);

/* ---------- status ---------- */
async function renderStatus() {
  const s = await tracker.status();
  const { game, picture, board, score, balance, bloodweb, prestige, error } = s.seen;
  const site = [];
  if (s.sync.status === 'signedout') site.push('You are signed out. Press Sign in at the top.');
  else if (s.sync.status === 'error') site.push(s.sync.message);
  if (s.lastSync) site.push(`Last answered ${when(s.lastSync)}.`);
  else if (!site.length) site.push('Not synced yet.');
  if (s.siteList) site.push(s.siteList.newest ? `It listed ${games(s.siteList.count)}. The newest started ${when(s.siteList.newest)}.` : 'It listed no games.');

  site.push(s.statsRead ? `Your statistics were last read ${when(s.statsRead)}.`
    : s.statsProblem === 'none' ? 'It has no statistics for your account yet.' : s.statsProblem ? `Your statistics could not be read: ${s.statsProblem}.` : 'Your statistics have not been read yet.');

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
    const seconds = (ms) => (ms / 1000).toFixed(1);
    if (bloodweb?.looks > 1) screen.push(`At the bloodweb the app last looked every ${seconds(bloodweb.total / (bloodweb.looks - 1))} seconds, with at most ${seconds(bloodweb.longest)} seconds between two looks.`);
    if (prestige) screen.push(`A new prestige was last seen ${when(prestige.time)}${prestige.value === null ? '' : `: ${prestige.value}`}.`);
  }
  if (error) screen.push(`Something went wrong: ${error}`);
  $('report-send').hidden = !s.sendsReports;
  $('report-about').textContent = s.sendsReports ? 'It has what you type, the version of the app and Windows, your screen size, and what you did in the app and it saw in the last 20 minutes. No pictures, names or links.'
    : 'Sending is off. Turn on "Send bug reports" in Settings, or copy the report and pass it on yourself.';
  $('status').replaceChildren(
    el('section', {}, el('h3', {}, s.account ? `Stats site, ${s.account}` : 'Stats site'), ...site.map((t) => el('p', {}, t))),
    el('section', {}, el('h3', {}, 'Scoreboard reading'), ...screen.map((t) => el('p', {}, t))));
}
let statusTimer;
$('show-status').addEventListener('click', async () => {
  saysReport('');
  await renderStatus();
  $('status-dialog').showModal();
  statusTimer = setInterval(renderStatus, 2000);
});
$('status-dialog').addEventListener('close', () => clearInterval(statusTimer));
$('status-close').addEventListener('click', () => $('status-dialog').close());
const saysReport = (text, isError = false) => {
  $('report-text').className = isError ? 'error' : '';
  $('report-text').textContent = text;
};
$('report-copy').addEventListener('click', async () => {
  await tracker.copyReport($('report-what').value);
  saysReport('Copied. Paste it in a message to whoever looks into it.');
});
$('report-send').addEventListener('click', async () => {
  $('report-send').disabled = true;
  saysReport('Sending…');
  const problem = await tracker.sendReport($('report-what').value);
  $('report-send').disabled = false;
  if (!problem) $('report-what').value = '';
  saysReport(problem || 'Sent. Thank you!', Boolean(problem));
});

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

/** Perks are called differently from now on, so what was loaded with their names is loaded again. */
function forgetNames() {
  everyPerk = null;
  [perks, tiers, build, filter] = [null, null, [], null];
  if (weekOn) loadWeek();
}

/** Another account is showing, so what was open or being typed about the one before goes. */
function forgetAccount() {
  open.clear();
  drafts.clear();
  [filter, page] = [null, 0];
  for (const dialog of document.querySelectorAll('dialog[open]')) if (dialog.id !== 'settings-dialog') dialog.close();
}

// The games only come along when they changed.
async function receive({ matches, ...rest }) {
  Stats.setSessionBreak(rest.sessionBreak);
  if (!state && !(matches && rest.balances)) return; // The first full answer is still on its way.
  if (state && state.account !== rest.account) forgetAccount();
  const old = state;
  // An unchanged object arrives as a new copy each time. Keep the old one, so nothing is redrawn for it.
  for (const k of ['goals', 'rift', 'behind', 'gaps', 'builds', 'ownBuilds', 'challenges']) if (old && JSON.stringify(old[k]) === JSON.stringify(rest[k])) rest[k] = old[k];
  state = { ...old, ...rest, matches: matches || old.matches };
  if (old && old.oldPerkNames !== state.oldPerkNames) forgetNames();
  const redraw = ['goals', 'rift', 'behind', 'gaps', 'balances', 'siteStats', 'statHistory', 'builds', 'ownBuilds', 'challenges', 'statsProblem', 'readingStats', 'siteOpen', 'linked', 'sessionBreak'].some((k) => old?.[k] !== state[k]);
  if (!matches && !redraw) { renderSync(); return; }
  await Promise.all([...open.keys()].map(load));
  render();
  if ($('builds-dialog').open) renderBuilds();
  if ($('profile-dialog').open) renderProfile();
  if ($('random-dialog').open) renderRandom();
  if ($('challenge-dialog').open) renderChallenge();
  if ($('compare-dialog').open) renderCompare();
  if ($('plan-dialog').open) renderPlan();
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
  else if (state?.rift) renderRift(); // Its time counts down.
}, 60000);
