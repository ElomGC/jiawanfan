const quotes = [
  '可最后 我才发现 你是甜美闯入我心房',
  '到最后 我才发现 遇见你 我变得真正开朗',
  '请来一束追光照进你心里',
  '水母同样拥有自己的魅力',
  '可今天 我又发现 你的甜美每天都不重样',
  '到今天 我又发现 嘉然默默陪在你我身旁',
  '愿你放下压力笑着做自己',
  '顶碗人和我会一直陪着你'
];
const quoteText = document.querySelector('#random-sentence');
let quoteIndex = Math.floor(Math.random() * quotes.length);
quoteText.textContent = quotes[quoteIndex];
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => {
    quoteIndex = (quoteIndex + 1) % quotes.length;
    quoteText.textContent = quotes[quoteIndex];
  }, 5000);
}

const clipList = document.querySelector('#random-videos');
const clipPlayer = document.querySelector('#clip-player');
const clipStatus = document.querySelector('#clip-status');
const clipButton = document.querySelector('#clip-shuffle');
const yearIds = new Set(Array.from(document.querySelectorAll('.year-link'), link => link.dataset.video));
const count = 4;
let current = [];

function durationLabel(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function videoCard({ id, title, author, duration }) {
  const item = document.createElement('li');
  item.className = 'video-card';
  const link = document.createElement('a');
  link.className = 'video-link';
  link.href = `https://www.bilibili.com/video/${id}/`;
  const media = document.createElement('span');
  media.className = 'video-media';
  const cover = document.createElement('img');
  cover.src = `assets/covers/${id}.webp`;
  cover.loading = 'lazy';
  cover.alt = '';
  cover.addEventListener('error', () => {
    cover.remove();
    media.prepend('封面暂不可用');
  }, { once: true });
  const runtime = document.createElement('span');
  runtime.className = 'duration';
  runtime.textContent = durationLabel(duration);
  media.append(cover, runtime);
  const name = document.createElement('strong');
  name.textContent = title;
  const credit = document.createElement('small');
  credit.className = 'video-author';
  credit.textContent = author;
  link.append(media, name, credit);

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'button';
  play.textContent = '▶  站内播放';
  play.setAttribute('aria-label', `站内播放 ${title}`);
  play.addEventListener('click', () => {
    const frame = document.createElement('iframe');
    frame.src = `https://player.bilibili.com/player.html?bvid=${id}&autoplay=0`;
    frame.title = title;
    frame.allowFullscreen = true;
    clipPlayer.replaceChildren(frame);
    clipStatus.textContent = '如站内播放器不可用，可点击视频封面前往 B 站。';
    clipPlayer.scrollIntoView({ block: 'nearest' });
  });
  item.append(link, play);
  return item;
}

function showClips(videos) {
  current = videos;
  clipList.replaceChildren(...videos.map(videoCard));
  clipPlayer.replaceChildren();
}

function nextGroup(videos) {
  const visible = new Set(current.map(item => item.id));
  const remaining = videos.filter(item => !visible.has(item.id));
  const pool = remaining.length >= count ? remaining : [...videos];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

async function loadClips() {
  try {
    const response = await fetch('assets/covers/index.json', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Video collection unavailable');
    const videos = (await response.json()).filter(item =>
      typeof item?.id === 'string' && /^BV[A-Za-z0-9]{10}$/.test(item.id) &&
      !yearIds.has(item.id) && item.title && item.author && Number.isInteger(item.duration)
    );
    if (!videos.length) throw new Error('No covered clips');
    showClips(videos.slice(0, count));
    clipButton.hidden = videos.length <= count;
    clipButton.addEventListener('click', () => {
      showClips(nextGroup(videos));
      clipStatus.textContent = '已换一组切片。';
    });
  } catch {
    clipStatus.textContent = '切片合集暂时不可用，可先观看历史时刻。';
  }
}

loadClips();

const clipArchive = document.querySelector('#clip-archive');

clipArchive.addEventListener('toggle', async () => {
  if (!clipArchive.open || clipArchive.dataset.load) return;
  clipArchive.dataset.load = 'loading';
  const list = document.querySelector('#all-clip-links');
  const filter = document.querySelector('#all-clip-query');
  const range = document.querySelector('#all-clip-status');
  const previous = document.querySelector('#all-clip-previous');
  const next = document.querySelector('#all-clip-next');
  range.textContent = '正在加载旧站切片…';
  try {
    const response = await fetch('videoBvids.json', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Archive unavailable');
    const ids = [...new Set((await response.json()).filter(id =>
      typeof id === 'string' && /^BV[A-Za-z0-9]{10}$/.test(id)
    ))];
    const size = 28;
    let page = 0;
    function showArchive() {
      const term = filter.value.trim().toLowerCase();
      const matches = ids.filter(id => id.toLowerCase().includes(term));
      const start = page * size;
      const batch = matches.slice(start, start + size);
      list.replaceChildren(...batch.map(id => {
        const row = document.createElement('li');
        const link = document.createElement('a');
        link.href = `https://www.bilibili.com/video/${id}/`;
        link.textContent = id;
        row.append(link);
        return row;
      }));
      range.textContent = matches.length
        ? `${matches.length} 条 · ${start + 1}–${start + batch.length}`
        : '没有匹配的切片。';
      previous.disabled = page === 0;
      next.disabled = start + size >= matches.length;
    }
    filter.addEventListener('input', () => { page = 0; showArchive(); });
    previous.addEventListener('click', () => { page--; showArchive(); });
    next.addEventListener('click', () => { page++; showArchive(); });
    showArchive();
    clipArchive.dataset.load = 'ready';
  } catch {
    range.textContent = '旧站切片暂时无法加载，合上后可以重新打开。';
    delete clipArchive.dataset.load;
  }
});
