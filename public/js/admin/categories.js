// Categories: add, rename, reorder, delete.
import { $, el } from '../dom.js';
import { db, run, toast, unwrap } from './api.js';
import { store } from './store.js';

export async function loadCategories() {
  store.categories = unwrap(await db.from('categories').select('*').order('sort_order').order('name'));
  renderCategories();
  store.emit('categories');
}

export function slugify(name) {
  return name.normalize('NFKD').toLowerCase().replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `category-${Date.now().toString(36)}`;
}

const friendly = (error) => {
  if (/duplicate key/i.test(error.message)) return new Error('A category with that name already exists.');
  if (/foreign key/i.test(error.message)) return new Error('Move or delete the videos in this category first.');
  return new Error(error.message);
};

async function change(query) {
  const { data, error } = await query;
  if (error) throw friendly(error);
  return data;
}

async function move(index, step) {
  const order = [...store.categories];
  const [item] = order.splice(index, 1);
  order.splice(index + step, 0, item);
  for (const [position, category] of order.entries()) {
    const sortOrder = (position + 1) * 10;
    if (category.sort_order !== sortOrder) {
      await change(db.from('categories').update({ sort_order: sortOrder }).eq('id', category.id));
    }
  }
  await loadCategories();
}

export function renderCategories() {
  $('#category-list').replaceChildren(...store.categories.map((category, index) => {
    const count = store.videos.filter((v) => v.category_id === category.id).length;
    const input = el('input', { value: category.name, maxLength: 60, 'aria-label': `Name of ${category.name}` });
    const button = (label, task, extra = {}) =>
      el('button', { type: 'button', class: 'btn btn--small', ...extra, onclick: (e) => run(e.currentTarget, task) }, label);
    return el('li', {},
      input,
      el('span', { class: 'count' }, `${count} video${count === 1 ? '' : 's'}`),
      button('Rename', async () => {
        const name = input.value.trim();
        if (!name) throw new Error('Enter a name.');
        // The web address (slug) stays the same so shared links keep working.
        await change(db.from('categories').update({ name }).eq('id', category.id));
        toast('Category renamed.');
        await loadCategories();
      }),
      button('Up', () => move(index, -1), { disabled: index === 0, 'aria-label': `Move ${category.name} up` }),
      button('Down', () => move(index, 1), { disabled: index === store.categories.length - 1, 'aria-label': `Move ${category.name} down` }),
      button('Delete', async () => {
        if (count) throw new Error('Move or delete the videos in this category first.');
        if (!confirm(`Delete the category “${category.name}”?`)) return;
        await change(db.from('categories').delete().eq('id', category.id));
        toast('Category deleted.');
        await loadCategories();
      }, { class: 'btn btn--small btn--danger' }));
  }));
}

export function initCategories() {
  store.on('videos', renderCategories);
  $('#category-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('#category-name');
    run(event.submitter, async () => {
      const name = input.value.trim();
      if (!name) throw new Error('Enter a name.');
      const last = Math.max(0, ...store.categories.map((c) => c.sort_order));
      await change(db.from('categories').insert({ name, slug: slugify(name), sort_order: last + 10 }));
      input.value = '';
      toast('Category added.');
      await loadCategories();
    });
  });
}
