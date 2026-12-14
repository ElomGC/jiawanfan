const gallery = document.querySelector('#pixiv-gallery');
const galleryStatus = document.querySelector('#gallery-status');
const galleryButton = document.querySelector('#gallery-shuffle');
const pageSize = 6;

function renderGallery(works) {
  gallery.replaceChildren(...works.map(({ id, title, artist }) => {
    const link = document.createElement('a');
    link.className = 'artwork';
    link.href = `https://www.pixiv.net/artworks/${id}`;
    const picture = document.createElement('img');
    picture.src = `gallery/${id}.webp`;
    picture.loading = 'lazy';
    picture.alt = '';
    picture.addEventListener('error', () => {
      const fallback = document.createElement('span');
      fallback.className = 'artwork-fallback';
      fallback.textContent = '缩略图暂不可用';
      picture.replaceWith(fallback);
    }, { once: true });
    const caption = document.createElement('span');
    caption.className = 'artwork-caption';
    const name = document.createElement('strong');
    name.textContent = title;
    const credit = document.createElement('small');
    credit.textContent = artist;
    caption.append(name, credit);
    link.append(picture, caption);
    return link;
  }));
}

async function loadGallery() {
  galleryStatus.textContent = '正在加载画廊…';
  try {
    const response = await fetch('gallery/index.json', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Gallery unavailable');
    const works = (await response.json()).filter(item =>
      typeof item?.id === 'string' && /^[0-9]{1,16}$/.test(item.id) &&
      typeof item.title === 'string' && typeof item.artist === 'string'
    );
    if (!works.length) {
      galleryStatus.textContent = '暂时没有通过筛选的插画。';
      return;
    }
    let offset = 0;
    renderGallery(works.slice(0, pageSize));
    galleryStatus.textContent = '';
    galleryButton.hidden = works.length <= pageSize;
    galleryButton.addEventListener('click', () => {
      offset = offset + pageSize >= works.length ? 0 : offset + pageSize;
      renderGallery(works.slice(offset, offset + pageSize));
      galleryStatus.textContent = `已换一组插画，从第 ${offset + 1} 张开始。`;
    });
  } catch {
    galleryStatus.textContent = '画廊暂时不可用，请稍后再来。';
  }
}

loadGallery();
