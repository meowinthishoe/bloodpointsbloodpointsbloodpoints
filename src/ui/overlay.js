'use strict';
const $ = (id) => document.getElementById(id);
const whole = new Intl.NumberFormat();
const full = (n) => (n === null ? '–' : whole.format(Math.round(n)));
const games = (n) => `${whole.format(n)} ${n === 1 ? 'game' : 'games'}`;

function goal(g) {
  const names = { day: 'Today', week: 'This week', once: 'Goal' };
  const node = document.createElement('div');
  const text = document.createElement('div');
  const name = document.createElement('span');
  const left = document.createElement('span');
  const bar = document.createElement('div');
  const fill = document.createElement('i');
  node.className = 'goal';
  text.className = 'line';
  bar.className = 'bar';
  name.textContent = names[g.kind];
  left.textContent = !g.left ? 'Reached' : g.games === null ? `${full(g.left)} left` : `about ${games(g.games)}`;
  fill.className = g.left ? '' : 'full';
  fill.style.width = `${Math.min(100, (g.done / g.target) * 100)}%`;
  text.append(name, left);
  bar.append(fill);
  node.append(text, bar);
  return node;
}

/** Called by overlay.js in the main process each time something changed. */
function draw({ today, goals, last, corner }) {
  document.body.className = corner;
  $('today').textContent = today.matches ? full(today.total) : '0';
  $('games').textContent = games(today.matches);
  $('goals').replaceChildren(...goals.map(goal));
  $('who').textContent = !last ? '' : last.name || { survivor: 'Survivor', killer: 'Killer' }[last.role] || 'Last game';
  $('last').textContent = last ? full(last.bloodpoints) : '';
  $('last').parentElement.className = `line last ${last?.role || ''}`;
  $('last').parentElement.hidden = !last;
}
