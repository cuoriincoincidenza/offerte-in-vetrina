(() => {
  const { base, total, current } = document.body.dataset;
  const root = new URL(base, location.href);
  const grid = document.querySelector('.grid');
  const dialog = document.querySelector('dialog');
  const savedLink = document.querySelector('.saved');
  const search = document.querySelector('input[type=search]');
  const sort = document.querySelector('select');
  const filters = document.querySelectorAll('[data-filter]');
  const params = new URLSearchParams(location.search);
  const storageKey = 'intrallazzi:saved:' + root.pathname;
  let favorites = new Set();
  let onlySaved = params.has('salvati');
  let category = 'grid';
  let loaded;
  const cards = [...grid.children];
  const initial = new Set(cards);
  const clean = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

  function localLinks(element) {
    if (location.protocol !== 'file:') return;
    for (const link of element.querySelectorAll('a[href]')) {
      const url = new URL(link.href);
      if (url.protocol === 'file:' && url.pathname.endsWith('/')) {
        url.pathname += 'index.html';
        link.href = url.href;
      }
    }
  }
  localLinks(document);
  document.querySelectorAll('[data-guide]').forEach((button) => button.onclick = () => dialog.showModal());
  dialog.onclick = (event) => {
    if (event.target === dialog && !dialog.matches(':hover')) dialog.close();
  };

  function showPrices(element) {
    for (const template of element.querySelectorAll('template[data-expires]')) {
      const expires = Number(template.dataset.expires);
      const now = Date.now();
      if (now < Number(template.dataset.checked) || now >= expires) continue;
      const fallback = template.nextElementSibling;
      const content = document.createElement('div');
      fallback.hidden = true;
      content.append(template.content.cloneNode(true));
      fallback.before(content);
      const expire = () => {
        if (!content.isConnected) return;
        content.remove();
        fallback.hidden = false;
        render();
      };
      setTimeout(expire, expires - now);
      window.addEventListener('pageshow', () => { if (Date.now() >= expires) expire(); });
    }
  }

  function readSaved() {
    try {
      const ids = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(ids)) favorites = new Set(ids.filter(id => /^[a-f0-9]{64}$/.test(id)));
    } catch { /* Il browser può disattivare la memoria locale. */ }
  }

  function updateHearts() {
    savedLink.querySelector('b').textContent = favorites.size;
    savedLink.setAttribute('aria-pressed', String(onlySaved));
    for (const card of cards) {
      const heart = card.querySelector('.favorite');
      const saved = favorites.has(card.dataset.id);
      heart.setAttribute('aria-pressed', String(saved));
      heart.setAttribute('aria-label', saved ? 'Rimuovi dai salvati' : 'Salva offerta');
    }
  }

  grid.onclick = (event) => {
    const button = event.target.closest('.favorite');
    if (!button) return;
    const id = button.closest('.post').dataset.id;
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    try { localStorage.setItem(storageKey, JSON.stringify([...favorites])); } catch { /* Solo per questa pagina. */ }
    render();
  };
  window.addEventListener('storage', () => { readSaved(); render(); });

  // Le altre pagine sono necessarie solo per ricerche, ordinamento e preferiti.
  async function loadAll() {
    const status = document.getElementById('status');
    status.hidden = false;
    status.textContent = 'Cerco nelle altre pagine…';
    const seen = new Set(cards.map(card => card.dataset.id));
    try {
      for (let i = 1; i <= Number(total); i++) {
        if (i === Number(current)) continue;
        const url = new URL(i === 1 ? 'index.html' : 'pagina/' + i + '/index.html', root);
        const response = await fetch(url);
        if (!response.ok) throw Error();
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        for (const card of doc.querySelectorAll('.post')) {
          if (seen.has(card.dataset.id)) continue;
          seen.add(card.dataset.id);
          for (const part of [card, ...Array.from(card.querySelectorAll('template'), t => t.content)]) {
            for (const node of part.querySelectorAll('[src], [href]')) {
              const attr = node.hasAttribute('src') ? 'src' : 'href';
              const path = node.getAttribute(attr);
              if (!path.startsWith('#')) node.setAttribute(attr, new URL(path, url).href);
            }
          }
          cards.push(card);
          grid.append(card);
          showPrices(card);
        }
      }
      status.hidden = true;
    } catch {
      status.textContent = 'Alcune pagine non sono disponibili. Ricarica per riprovare.';
    }
    render();
  }

  function render() {
    updateHearts();
    if (!sort) return;
    const query = clean(search.value.trim());
    const full = !!(query || onlySaved || category !== 'grid' || sort.value !== 'recent');
    if (total > 1 && full && !loaded) loaded = loadAll();
    const nav = document.querySelector('nav');
    if (nav) nav.hidden = full;
    document.querySelector('.toolbar h2 span').textContent = onlySaved ? 'Offerte salvate' : query ? 'Risultati' : 'Ultime offerte';
    filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
    const visible = [];
    for (const card of cards) {
      const text = clean(card.querySelector('.description p:not(.description [hidden] *)')?.textContent || '');
      card.hidden = (!full && !initial.has(card)) || (onlySaved && !favorites.has(card.dataset.id)) ||
        (category !== 'grid' && !card.dataset.type.split(' ').includes(category)) ||
        !query.split(/\s+/).every(word => text.includes(word));
      if (card.hidden) continue;
      const price = card.querySelector('.price:not([hidden] *)');
      const amount = price?.querySelector('strong').textContent.replace(/[^\d,]/g, '').replace(',', '.');
      const discount = parseInt(price?.querySelector('.discount')?.textContent.slice(1)) || 0;
      const key = { low: Number(amount), high: -Number(amount), discount: -discount }[sort.value];
      const date = Date.parse(card.querySelector('.published')?.dateTime) || 0;
      visible.push({ card, key: Number.isFinite(key) ? key : Infinity, date, expired: card.hasAttribute('data-expired') });
    }
    visible.sort((a,b) => a.expired - b.expired || a.key - b.key || b.date - a.date);
    visible.forEach(({ card }, i) => { card.style.order = i; });
    const empty = document.querySelector('.empty');
    empty.hidden = visible.length > 0;
    empty.querySelector('h2').textContent = !full ? 'Nessun prodotto pubblicato' :
      onlySaved && !favorites.size ? 'Nessuna offerta salvata' : 'Nessuna offerta trovata';
    empty.querySelector('p').textContent = !full ? 'Le nuove offerte appariranno qui.' :
      onlySaved && !favorites.size ? 'Tocca il cuore su una scheda per salvarla.' : 'Prova un’altra categoria o cambia la ricerca.';
    empty.querySelector('button').hidden = !full;
  }

  readSaved();
  showPrices(grid);
  if (sort) {
    const scroll = () => document.querySelector('main').scrollIntoView();
    search.value = params.get('q') || '';
    search.oninput = render;
    search.form.onsubmit = (event) => { event.preventDefault(); render(); scroll(); };
    sort.onchange = render;
    filters.forEach(button => button.onclick = () => {
      category = button.dataset.filter;
      render();
    });
    savedLink.onclick = (event) => {
      event.preventDefault();
      onlySaved = !onlySaved;
      category = 'grid';
      search.value = '';
      render();
      scroll();
    };
    document.querySelector('.empty button').onclick = () => {
      category = 'grid';
      onlySaved = false;
      search.value = '';
      sort.value = 'recent';
      render();
    };
    if (search.value || onlySaved) scroll();
  } else if (location.protocol === 'file:') search.form.action = new URL('index.html', root);
  render();
})();
