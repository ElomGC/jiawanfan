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

const lotteryPlayer = document.querySelector('#lottery-player');
const coverLibrary = new Map();

function playClip(id, title, target) {
  document.dispatchEvent(new Event('jiawanfan:play-clip'));
  const otherPlayer = target === clipPlayer ? lotteryPlayer : clipPlayer;
  otherPlayer.replaceChildren();
  const frame = document.createElement('iframe');
  const autoplay = target === lotteryPlayer ? 1 : 0;
  frame.src = `https://player.bilibili.com/player.html?bvid=${id}&autoplay=${autoplay}`;
  frame.title = title;
  frame.allowFullscreen = true;
  frame.allow = 'autoplay';
  target.replaceChildren(frame);
  target.scrollIntoView({ block: 'nearest' });
}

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
    playClip(id, title, clipPlayer);
    clipStatus.textContent = '如站内播放器不可用，可点击视频封面前往 B 站。';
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
    const clips = typeof initialData === 'undefined'
      ? await fetch('assets/covers/index.json').then(response => response.json())
      : initialData.clips;
    const withCovers = clips.filter(item =>
      typeof item?.id === 'string' && /^BV[A-Za-z0-9]{10}$/.test(item.id) &&
      item.title && item.author && Number.isInteger(item.duration)
    );
    for (const video of withCovers) coverLibrary.set(video.id, video);
    const videos = withCovers.filter(item => !yearIds.has(item.id));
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

const lotteryDraw = document.querySelector('#lottery-draw');
const lotteryStatus = document.querySelector('#lottery-status');
const lotteryResult = document.querySelector('#lottery-result');
const lotteryCover = document.querySelector('#lottery-cover');
const lotteryPick = document.querySelector('#lottery-pick');
const lotteryAuthor = document.querySelector('#lottery-author');
const lotteryVideoTitle = document.querySelector('#lottery-video-title');
const candyFlavours = [
  '晚比', '然比', '服软', '天然', '天作', '纯爱', '赢民', '傲娇',
  '干饭', '然攻', '晚攻', '互攻', '憨憨', '甜美', '如约'
];
const lotteryLink = document.querySelector('#lottery-link');
const lotteryPlay = document.querySelector('#lottery-play');
let archive = [];
let lotteryPreviews;
let tickets = [];
let drawn;

function loadLotteryPreviews() {
  lotteryPreviews ??= fetch('assets/lottery-previews.json', { signal: AbortSignal.timeout(15000) })
    .then(response => {
      if (!response.ok) throw new Error('Lottery previews unavailable');
      return response.json();
    })
    .catch(() => {
      lotteryPreviews = null;
      return {};
    });
  return lotteryPreviews;
}

function showLotteryCover(src) {
  const placeholder = document.createElement('span');
  placeholder.textContent = '封面暂不可用';
  if (!src) {
    lotteryCover.replaceChildren(placeholder);
    return;
  }
  const image = document.createElement('img');
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => image.replaceWith(placeholder), { once: true });
  image.src = src;
  lotteryCover.replaceChildren(image);
}

async function drawClip() {
  lotteryDraw.disabled = true;
  try {
    const previews = loadLotteryPreviews();
    if (!archive.length) {
      lotteryStatus.textContent = '正在打开糖罐…';
      const ids = typeof initialData === 'undefined'
        ? await fetch('videoBvids.json').then(response => response.json())
        : initialData.videos;
      archive = [...new Set(ids.filter(id =>
        typeof id === 'string' && /^BV[A-Za-z0-9]{10}$/.test(id)
      ))];
      if (!archive.length) throw new Error('Empty archive');
    }

    if (!tickets.length) tickets = [...archive];
    const index = Math.floor(Math.random() * tickets.length);
    drawn = tickets[index];
    tickets[index] = tickets[tickets.length - 1];
    tickets.pop();
    lotteryPlayer.replaceChildren();

    const featured = coverLibrary.get(drawn);
    const selected = drawn;
    const flavour = candyFlavours[Math.floor(Math.random() * candyFlavours.length)];
    lotteryPick.textContent = '抽到一碗' + flavour + '糖！';
    lotteryLink.href = `https://www.bilibili.com/video/${selected}/`;
    if (featured) {
      lotteryVideoTitle.textContent = featured.title;
      lotteryAuthor.textContent = featured.author;
      showLotteryCover(`assets/covers/${selected}.webp`);
    } else {
      lotteryVideoTitle.textContent = `B 站视频 · ${selected}`;
      lotteryAuthor.textContent = '正在加载视频资料…';
      lotteryCover.textContent = '正在加载封面…';
      previews.then(data => {
        if (drawn !== selected) return;
        const preview = data[selected];
        if (preview) lotteryVideoTitle.textContent = preview.title;
        lotteryAuthor.textContent = preview?.author || '作者暂不可用';
        showLotteryCover(preview?.cover);
      });
    }
    lotteryResult.hidden = false;
    lotteryResult.classList.remove('lottery-pop');
    // Commit the class removal so each new draw can replay the reveal.
    void lotteryResult.offsetWidth;
    lotteryResult.classList.add('lottery-pop');
    lotteryDraw.textContent = '再抽一碗';
    const position = archive.length - tickets.length;
    lotteryStatus.textContent = '抽了' + position + '碗！';
  } catch {
    lotteryStatus.textContent = '糖罐暂时打不开，点一下可以重试。';
  } finally {
    lotteryDraw.disabled = false;
  }
}

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer.disconnect();
      loadLotteryPreviews();
    }
  }, { rootMargin: '250px' });
  observer.observe(lotteryDraw);
}
lotteryDraw.addEventListener('click', drawClip);
lotteryPlay.addEventListener('click', () => {
  if (drawn) playClip(drawn, lotteryVideoTitle.textContent, lotteryPlayer);
});
