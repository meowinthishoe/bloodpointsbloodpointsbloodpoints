'use strict';
/* exported draw */
/** Fills the picture. Marks the page as done when it is ready, without the pictures that took longer than `patience` ms. */
async function draw({ title, total, scene, facts, cast }, patience) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, className, ...children) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(Boolean));
    return node;
  };
  const loading = [];
  const image = (src) => {
    if (!src) return null;
    const img = new Image();
    img.decoding = 'sync'; // painted together with the rest of the page, not a few frames later
    img.src = src;
    const late = new Promise((_, fail) => { setTimeout(fail, patience); });
    loading.push(Promise.race([img.decode(), late]).catch(() => img.remove()));
    return img;
  };

  $('title').textContent = title;
  $('total').textContent = total;
  $('total').className = total.length > 11 ? 'long' : '';
  $('scene').append(...[image(scene)].filter(Boolean));
  $('facts').append(...facts.map(([value, label]) => el('div', '', el('dt', '', label), el('dd', '', value))));
  $('cast').append(...cast.map((c) => el('div', `who ${c.role || ''}`, c.image ? el('span', '', image(c.image)) : null,
    el('div', '', el('strong', '', c.name), el('small', '', c.games)))));
  await Promise.all([document.fonts.ready, ...loading]);
  await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  document.documentElement.className = 'done'; // src/recap.js waits for a frame with this in it
}
