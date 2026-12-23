'use strict';
/* global Stats, tracker */
const $ = (id) => document.getElementById(id);
const PAGE = 50;
const PERIODS = {
  day: { count: 30, title: 'per day, last 30 days', head: 'Day' },
  week: { count: 16, title: 'per week, last 16 weeks', head: 'Week' },
  month: { count: 12, title: 'per month, last 12 months', head: 'Month' },
};

/** Remembers a choice for the next time the window opens. */
const saved = (key, allowed) => (allowed.includes(localStorage[key]) ? localStorage[key] : allowed[0]);

let state = null;
let view = saved('view', ['day', 'match', 'week', 'month', 'all']);
let metric = saved('metric', ['bloodpoints', 'games']); // what the day, week and month charts show
let filter = null; // { name, test }: only the games that pass in Game view
let page = 0;
const open = new Map(); // id -> the whole game, for the games that are opened
let totals = {}; // what the tiles were last drawn for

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

/* ---------- totals ---------- */
function tile(label, matches) {
  const s = Stats.summarise(matches);
  return el('div', { className: 'tile' },
    el('span', { className: 'label' }, label),
    el('span', { className: 'value' }, full(s.total)),
    el('span', { className: 'games' }, s.matches ? games(s.matches) : 'No games saved'),
    s.average === null ? null : el('span', { className: 'sub' }, `${full(s.average)} per game`));
}

function renderTiles(now) {
  const inside = (period) => {
    const test = Stats.inPeriod(now, period);
    return state.matches.filter((m) => test(m.time));
  };
  $('tiles').replaceChildren(
    tile('Today', inside('day')),
    tile('This week', inside('week')),
    tile('This month', inside('month')),
    tile('All saved games', state.matches));

  const notes = [el('p', {}, `Saved history starts ${date(state.matches[state.matches.length - 1].time, { month: 'long', day: 'numeric', year: 'numeric' })}. Weeks start on Monday.`)];
  for (const g of state.gaps.slice(-3)) {
    notes.push(el('p', { className: 'warn' },
      `Games between ${when(g.from)} and ${when(g.to)} may be missing. The stats site no longer listed them, so totals for those days could be low.`));
  }
  const { unknown } = Stats.summarise(state.matches);
  if (unknown) notes.push(el('p', { className: 'warn' }, `${games(unknown)} had no bloodpoints value on the stats site, so only the game count includes ${unknown === 1 ? 'it' : 'them'}.`));
  const bare = state.matches.filter((m) => m.source === 'screen' && !m.bonuses).length;
  if (bare) notes.push(el('p', { className: 'warn' }, `${games(bare)} read from the scoreboard ${bare === 1 ? 'counts' : 'count'} without offerings and event bonuses, so totals could be low.`));
  $('notes').replaceChildren(...notes);
}

/* ---------- chart ---------- */
/** Gridline spacing. Whole numbers only: there is no half a game. */
function niceStep(max) {
  const rough = max / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map((n) => n * mag).find((n) => n >= rough && Number.isInteger(n));
}

function showTip(target, lines) {
  const tip = $('tip');
  tip.replaceChildren(el('strong', {}, lines[0]), ...lines.slice(1).map((l) => el('span', {}, l)));
  tip.hidden = false;
  const b = target.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(8, b.left + b.width / 2 - t.width / 2), innerWidth - t.width - 8)}px`;
  tip.style.top = `${Math.max(8, b.top - t.height - 6)}px`;
}
const hideTip = () => { $('tip').hidden = true; };

function bar(fraction) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const rect = document.createElementNS(NS, 'rect');
  // Runs past the baseline and is clipped there: round top, square foot.
  svg.setAttribute('aria-hidden', 'true');
  rect.setAttribute('width', '100%');
  rect.setAttribute('height', `${fraction * 100}%`);
  rect.setAttribute('y', `${(1 - fraction) * 100}%`);
  rect.setAttribute('rx', '4');
  const foot = rect.cloneNode();
  foot.setAttribute('height', `${fraction * 50}%`);
  foot.setAttribute('y', `${(1 - fraction * 0.5) * 100}%`);
  foot.setAttribute('rx', '0');
  svg.append(rect, foot);
  return svg;
}

function renderChart(points) {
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
  const every = Math.ceil(points.length / 8);
  const bars = el('div', { className: 'bars' });
  points.forEach((p, i) => {
    const tip = () => showTip(slot, p.tip);
    const slot = el('button', {
      className: 'slot', 'aria-label': p.tip.join(', '), onclick: p.pick,
      onpointerenter: tip, onpointerleave: hideTip, onfocus: tip, onblur: hideTip,
    });
    if (p.value) slot.append(bar(p.value / top));
    if ((points.length - 1 - i) % every === 0) slot.append(el('span', { className: 'x' }, p.axis));
    bars.append(slot);
  });
  plot.append(bars);
  $('chart').replaceChildren(plot);
}

/* ---------- tables ---------- */
const head = (...cells) => el('thead', {}, el('tr', {}, ...cells.map(([t, num]) => el('th', { className: num ? 'num' : '', scope: 'col' }, t))));
const num = (value, cls = '') => el('td', { className: `num ${cls}` }, value);

function showGames(name, test) {
  view = 'match';
  filter = { name, test };
  page = 0;
  render();
}
function show(period, start) {
  const inside = Stats.inPeriod(start, period);
  showGames(periodName(start, period), (m) => inside(m.time));
}

function renderTimeline(points, period, title) {
  $('chart-title').textContent = `${metric === 'games' ? 'Games' : 'Bloodpoints'} ${title}`;
  renderChart(points.map((p) => ({
    value: metric === 'games' ? p.matches : p.total,
    axis: date(p.start, period === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' }),
    tip: p.matches
      ? [...(metric === 'games' ? [games(p.matches), bp(p.total)] : [bp(p.total), games(p.matches)]), periodName(p.start, period)]
      : ['No games saved', periodName(p.start, period)],
    pick: () => { if (p.matches) show(period, p.start); },
  })));
}

function renderAll() {
  const { period, points } = Stats.fullTimeline(state.matches, Date.now());
  renderTimeline(points, period, `per ${period}, all saved games`);

  const { game, day } = Stats.bests(state.matches);
  const roles = ['survivor', 'killer'].map((role) => [role, Stats.summarise(state.matches.filter((m) => m.me.role === role))]);
  const card = (label, value, sub, pick, cls = '') => el('button', { className: `best ${cls}`, onclick: pick },
    el('span', { className: 'label' }, label), el('span', { className: 'value' }, value), el('span', { className: 'sub' }, sub));
  $('bests').replaceChildren(...[
    game && card('Best game', full(game.bloodpoints), [game.me.character?.name, when(game.time)].filter(Boolean).join(', '),
      async () => { await load(game.id); show('day', game.time); }, 'record'),
    day && card('Best day', full(day.total), `${periodName(day.start, 'day')}, ${games(day.matches)}`, () => show('day', day.start), 'record'),
    ...roles.map(([role, r]) => r.matches && card(`As ${role}`, games(r.matches), r.average === null ? '' : `${full(r.average)} per game`,
      () => showGames(`As ${role}`, (m) => m.me.role === role))),
  ].filter(Boolean));

  $('table').replaceChildren(
    head(['Character'], ['Games', 1], ['Average per game', 1], ['Bloodpoints', 1]),
    el('tbody', {}, ...Stats.byCharacter(state.matches).map((c) => el('tr', {
      className: 'click', onclick: () => showGames(c.name, (m) => m.me.character?.name === c.name),
    },
      el('td', {}, el('div', { className: 'who' }, portrait(c.character, c.role), el('button', { className: 'link strong' }, c.name), el('span', { className: 'dim' }, c.role || ''))),
      num(whole.format(c.matches)), num(full(c.average)), num(full(c.total), 'points')))));
  $('pages').hidden = true;
}

function renderPeriods(period) {
  const { count, title, head: name } = PERIODS[period];
  renderTimeline(Stats.timeline(state.matches, period, count, Date.now()), period, title);
  $('table').replaceChildren(
    head([name], ['Games', 1], ['Average per game', 1], ['Bloodpoints', 1]),
    el('tbody', {}, ...Stats.groupBy(state.matches, period).map((p) => el('tr', {
      className: 'click', onclick: () => show(period, p.start),
    },
    el('td', {}, el('button', { className: 'link' }, periodName(p.start, period))),
    num(whole.format(p.matches)), num(full(p.average)), num(full(p.total), 'points')))));
  $('pages').hidden = true;
}

/** A picture from the stats site. It disappears quietly when it can't load. */
function picture(path, alt = '') {
  const img = el('img', { alt, loading: 'lazy', onerror: () => img.remove() });
  if (path) img.src = path.startsWith('https') ? path : `https://assets.live.bhvraccount.com/${path}`;
  return path ? img : null;
}
const icon = (kind) => (it) => el('span', { className: `icon ${kind}`, title: it.name || '' }, picture(it.image, it.name || ''));
const portrait = (character, role) => el('span', { className: `portrait ${role || ''}` }, picture(character?.image));

/** Four small meters, one per score category. Each category tops out at 10,000. */
function meters(scores) {
  if (!scores.length) return null;
  return el('div', { className: 'meters' }, ...scores.map((s) => {
    const fill = el('i', { className: s.value >= 10000 ? 'full' : '' });
    fill.style.width = `${Math.min(100, (s.value || 0) / 100)}%`;
    return el('span', { title: `${s.name ? `${s.name}: ` : ''}${full(s.value)}` }, fill);
  }));
}

function loadout(p) {
  const groups = [['perk', p.perks], ['offering', [p.offering]], ['item', [p.power, ...p.addOns]]]
    .map(([kind, list]) => list.filter(Boolean).map(icon(kind))).filter((g) => g.length);
  return el('div', { className: 'loadout' }, ...groups.flatMap((g, i) => [i ? el('span', { className: 'split' }) : null, ...g]));
}

function detail(m) {
  const row = (p, you) => el('tr', { className: `${p.role || ''} ${you ? 'you' : ''}` },
    el('td', {}, el('div', { className: 'who' }, portrait(p.character, p.role), el('span', { className: you ? 'strong' : '' }, `${p.character?.name || 'Unknown character'}${you ? ' (you)' : ''}`))),
    el('td', { className: 'dim' }, p.status?.name || ''),
    el('td', {}, loadout(p)),
    ...[0, 1, 2, 3].map((i) => el('td', { className: `num ${p.scores[i]?.value >= 10000 ? 'gold' : ''}`, title: p.scores[i]?.name || '' }, full(p.scores[i]?.value ?? null))),
    num(duration(p.seconds)), num(full(p.bloodpoints), 'points'));
  const others = [...m.others].sort((a, b) => (a.role === 'killer') - (b.role === 'killer'));
  const { screen } = m;
  const check = screen && el('p', { className: 'check' }, !screen.bonuses
    ? `The scoreboard showed ${full(screen.score)}. Its bonuses couldn't be measured, so there was no total to compare.`
    : m.me.bloodpoints === null ? `The stats site had no total for this game. ${full(screen.bloodpoints)} was measured on your screen.`
      : screen.bloodpoints === m.me.bloodpoints ? 'Checked: your screen and the stats site show the same bloodpoints.'
        : `Your screen gave ${full(screen.bloodpoints)}, the stats site ${full(m.me.bloodpoints)}. The stats site's number is used.`);
  return el('div', {}, el('table', {},
    head(['Player'], ['Result'], ['Loadout'], ['Obj / Brut', 1], ['Surv / Dev', 1], ['Alt / Hunt', 1], ['Bold / Sac', 1], ['Time', 1], ['Bloodpoints', 1]),
    el('tbody', {}, row(m.me, true), ...others.map((p) => row(p, false)))), check);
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

const pageRange = (total) => `${whole.format(page * PAGE + 1)}–${whole.format(Math.min(total, (page + 1) * PAGE))}`;

/** Buttons for the pages around this one, first and last when there are many, and a box to type a page. */
function renderPages(total) {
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
    el('span', { className: 'dim' }, `Games ${pageRange(total)} of ${whole.format(total)}`),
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
  page = Math.min(page, Math.max(0, Math.ceil(list.length / PAGE) - 1));
  const onPage = list.slice(page * PAGE, (page + 1) * PAGE);
  const range = page ? `games ${pageRange(list.length)}` : `latest ${onPage.length}`;
  $('chart-title').textContent = `Bloodpoints per game, ${filter
    ? filter.name + (list.length > PAGE ? ` (${range})` : '') : range}`;
  renderChart(onPage.map(({ m }) => ({
    value: m.bloodpoints,
    axis: date(m.time, { month: 'short', day: 'numeric' }),
    tip: [bp(m.bloodpoints), when(m.time),
      [m.me.character?.name, m.map].filter(Boolean).join(', '), m.custom ? 'Custom game, not counted' : ''].filter(Boolean),
    pick: () => toggle(m.id),
  })).reverse());

  const rows = onPage.flatMap(({ m, i }) => {
    const pace = Stats.perHour(state.matches, i, state.gaps);
    const isOpen = open.has(m.id);
    return [
      el('tr', { className: `click game ${isOpen ? 'open' : ''}`, onclick: () => toggle(m.id) },
        el('td', {}, el('div', { className: 'who' }, portrait(m.me.character, m.me.role),
          el('div', {},
            el('button', { className: 'link strong', 'aria-expanded': String(isOpen), id: `m${m.id}` }, m.me.character?.name || when(m.time)),
            el('div', { className: 'dim' }, [m.me.character ? when(m.time) : null, m.me.role].filter(Boolean).join(', '))))),
        el('td', {}, el('div', { className: 'who' }, el('span', { className: 'map' }, picture(m.mapImage)),
          el('div', {}, m.map || (m.source === 'screen' ? 'From the scoreboard' : '–'),
            m.custom ? el('div', { className: 'dim' }, 'Custom game, not counted') : null,
            m.source === 'screen' && !m.bonuses ? el('div', { className: 'dim' }, 'Without bonuses') : null))),
        el('td', {}, meters(m.me.scores)),
        num(duration(m.me.seconds)), num(pace === null ? '–' : full(pace)), num(full(m.bloodpoints), 'points')),
      isOpen ? detailRow(open.get(m.id)) : null,
    ].filter(Boolean);
  });
  $('table').replaceChildren(
    head(['Game'], ['Map'], ['Scores'], ['Time', 1], ['BP per hour', 1], ['Bloodpoints', 1]),
    el('tbody', {}, ...rows));
  renderPages(list.length);
}

/* ---------- page ---------- */
function renderSync() {
  const { status, added, message } = state.sync;
  const node = $('sync-text');
  const last = state.lastSync ? `Last synced ${when(state.lastSync)}` : '';
  node.classList.toggle('bad', ['error', 'unlinked', 'signedout'].includes(status));
  if (status === 'syncing') node.textContent = 'Syncing…';
  else if (status === 'error') node.textContent = message;
  else if (status === 'ok') node.textContent = `${last}, ${added ? `${added} new` : 'nothing new'}`;
  else if (status === 'imported') node.textContent = added ? `Imported ${games(added)}` : 'Those games were already saved';
  else if (status === 'unlinked') node.textContent = 'Your Behaviour account has no game platform linked. On the stats site, press Link Platforms, then reload the page.';
  else if (status === 'signedout') node.textContent = 'The stats site signed you out.';
  else node.textContent = last;
  if (state.readingScreen && status !== 'syncing') node.textContent = `${node.textContent.replace(/([^.])$/, '$1.')} Reading the scoreboard while you play.`.trim();
  $('sync').disabled = status === 'syncing';
  $('sync').hidden = !state.linked;
  $('sync').textContent = status === 'signedout' ? 'Sign in' : 'Sync now';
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
    renderTiles(Date.now());
  }
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
  $('metrics').hidden = view === 'match';
  for (const b of document.querySelectorAll('[data-metric]')) b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
  $('clear-filter').hidden = !(view === 'match' && filter);
  if (filter) $('clear-filter').textContent = `${filter.name} ✕`;
  $('bests').hidden = view !== 'all';
  $('table-title').hidden = view !== 'all';
  $('chart').classList.toggle('games', view !== 'match' && metric === 'games');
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
  if (!s.readScreen) screen.push('Turned off. Right-click the icon next to the clock to turn it on.');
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
    el('h3', {}, 'Stats site'), ...site.map((t) => el('p', {}, t)),
    el('h3', {}, 'Scoreboard reading'), ...screen.map((t) => el('p', {}, t)));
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
