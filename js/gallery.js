const gallery = document.querySelector('#pixiv-gallery');
const galleryStatus = document.querySelector('#gallery-status');
const galleryShuffle = document.querySelector('#gallery-shuffle');
const gallerySummary = document.querySelector('#gallery-summary');
const galleryFilters = document.querySelector('#gallery-filters');
const artDialog = document.querySelector('#art-dialog');
const artImage = document.querySelector('#art-image');
const artError = document.querySelector('#art-error');
const scopeLabels = { all: '全部', pair: '双人', jia: '嘉然', wan: '向晚' };
const pageSize = 8;

function openArtwork(work, imageUrl) {
  document.querySelector('#art-title').textContent = work.title;
  document.querySelector('#art-credit').textContent = work.artist;
  document.querySelector('#art-original').href = `https://www.pixiv.net/artworks/${work.id}`;
  artError.hidden = true;
  artImage.hidden = false;
  artImage.alt = work.title;
  artImage.src = imageUrl;
  artDialog.showModal();
}

artImage.addEventListener('error', () => {
  artImage.hidden = true;
  artError.hidden = false;
});

function artworkCard(work) {
  const card = document.createElement('article');
  card.className = 'artwork';
  const opener = document.createElement('button');
  opener.className = 'artwork-preview';
  opener.type = 'button';
  const media = document.createElement('span');
  media.className = 'artwork-media';
  const image = document.createElement('img');
  const imageUrl = `gallery/${work.key}.webp`;
  image.src = imageUrl;
  image.alt = '';
  image.loading = 'lazy';
  media.append(image);
  image.addEventListener('error', () => { media.textContent = '缩略图暂不可用'; }, { once: true });

  const caption = document.createElement('span');
  caption.className = 'artwork-caption';
  const title = document.createElement('strong');
  title.className = 'artwork-name';
  title.textContent = work.title;
  const credit = document.createElement('small');
  credit.textContent = work.artist;
  const label = document.createElement('span');
  label.className = 'artwork-action';
  label.textContent = '查看大图';
  caption.append(title, credit, label);
  opener.append(media, caption);
  opener.addEventListener('click', () => openArtwork(work, imageUrl));
  card.append(opener);
  return card;
}

function normalizeWorks(data) {
  const seen = new Set();
  return data.flatMap(item => {
    if (typeof item?.id !== 'string' || !/^[0-9]{1,16}$/.test(item.id) ||
        typeof item.title !== 'string' || typeof item.artist !== 'string') return [];
    const key = item.key ?? item.id;
    if (!/^[0-9]{1,16}(-[2-5])?$/.test(key) || key.split('-')[0] !== item.id || seen.has(key)) return [];
    seen.add(key);
    const scope = ['pair', 'jia', 'wan'].includes(item.scope) ? item.scope : 'pair';
    return [{ ...item, key, scope }];
  });
}

const groups = { all: [], pair: [], jia: [], wan: [] };
let scope = 'all';
let offset = 0;
let fingerprint = '';
let refreshing = false;

function renderPage() {
  const group = groups[scope];
  const page = group.slice(offset, offset + pageSize);
  gallery.toggleAttribute('data-single', page.length === 1);
  gallery.replaceChildren(...page.map(artworkCard));
  gallerySummary.textContent = page.length ? `${group.length} 张 · ${offset + 1}–${offset + page.length}` : '';
  galleryShuffle.hidden = group.length <= pageSize;
}

function renderFilters() {
  const focusedTab = document.activeElement?.dataset.galleryScope;
  galleryFilters.replaceChildren(...Object.entries(groups).flatMap(([name, entries]) => {
    if (!entries.length) return [];
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.galleryScope = name;
    button.textContent = scopeLabels[name];
    button.setAttribute('aria-pressed', String(name === scope));
    button.addEventListener('click', () => {
      scope = name;
      offset = 0;
      for (const peer of galleryFilters.children) peer.setAttribute('aria-pressed', String(peer === button));
      galleryStatus.textContent = '';
      renderPage();
    });
    return [button];
  }));
  galleryFilters.hidden = !(groups.jia.length || groups.wan.length);
  if (focusedTab) galleryFilters.querySelector(`[data-gallery-scope="${focusedTab}"]`)?.focus();
}

async function refreshGallery(initial) {
  if (refreshing) return;
  refreshing = true;
  try {
    if (!initial) {
      const response = await fetch('gallery/index.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Gallery unavailable');
      initial = await response.json();
    }
    const works = normalizeWorks(initial);
    const next = JSON.stringify(works);
    if (fingerprint === next) {
      if (!works.length) galleryStatus.textContent = '暂时没有收录的插画。';
      return;
    }
    const wasLoaded = Boolean(fingerprint);
    fingerprint = next;
    // Shuffle only after the manifest changes, so polling keeps the current page stable.
    for (let i = works.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [works[i], works[j]] = [works[j], works[i]];
    }
    groups.all = works;
    groups.pair = [];
    groups.jia = [];
    groups.wan = [];
    for (const work of works) groups[work.scope].push(work);
    if (!groups[scope].length) scope = 'all';
    if (offset >= groups[scope].length) offset = 0;
    renderFilters();
    renderPage();
    galleryStatus.textContent = !works.length ? '暂时没有收录的插画。' : wasLoaded ? '画廊已加载最新清单。' : '';
  } catch {
    if (!fingerprint) galleryStatus.textContent = '画廊暂时不可用，请稍后再来。';
  } finally {
    refreshing = false;
  }
}

galleryShuffle.addEventListener('click', () => {
  offset = offset + pageSize >= groups[scope].length ? 0 : offset + pageSize;
  galleryStatus.textContent = '';
  renderPage();
});

refreshGallery(typeof initialData === 'undefined' ? null : initialData.gallery);
if (location.protocol === 'https:' || location.protocol === 'http:') {
  setInterval(() => {
    if (!document.hidden) refreshGallery();
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshGallery();
  });
}
