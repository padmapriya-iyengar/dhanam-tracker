const search = document.querySelector('#guide-search');
const sections = [...document.querySelectorAll('main section')];
const status = document.querySelector('#search-status');
const menu = document.querySelector('#menu-button');
const toc = document.querySelector('.toc');
const links = [...document.querySelectorAll('.toc a')];

function filterSections() {
  const query = search?.value.trim().toLowerCase() || '';
  let matches = 0;
  sections.forEach(section => {
    const visible = !query || section.textContent.toLowerCase().includes(query);
    section.classList.toggle('hidden-search', !visible);
    if (visible) matches++;
  });
  if (status) {
    status.hidden = !query;
    status.textContent = matches ? `${matches} matching sections` : 'No matching sections. Try “salary”, “recovery” or “statement”.';
  }
}
search?.addEventListener('input', filterSections);
menu?.addEventListener('click', () => {
  const open = toc?.classList.toggle('open') || false;
  menu.setAttribute('aria-expanded', String(open));
});
links.forEach(link => link.addEventListener('click', () => {
  if (search) search.value = '';
  filterSections();
  toc?.classList.remove('open');
  menu?.setAttribute('aria-expanded', 'false');
}));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    toc?.classList.remove('open');
    menu?.setAttribute('aria-expanded', 'false');
  }
});
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting && entry.target.id) {
        links.forEach(link => link.classList.toggle('active', link.hash === `#${entry.target.id}`));
      }
    });
  }, { rootMargin: '-20% 0px -70%' });
  sections.forEach(section => observer.observe(section));
}

// New captures can be added without editing HTML; missing files retain their labelled slot.
document.querySelectorAll('.shot-placeholder').forEach(slot => {
  const source = slot.querySelector('code')?.textContent.trim();
  if (!source) return;
  const img = new Image();
  img.alt = slot.querySelector('strong')?.textContent || 'PockIt screenshot';
  img.decoding = 'async';
  img.onload = () => {
    const link = document.createElement('a');
    link.href = source;
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', `Open full-size screenshot: ${img.alt}`);
    link.append(img);
    slot.replaceWith(link);
  };
  img.src = source;
});
