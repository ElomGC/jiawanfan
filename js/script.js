const quotes = [
  "可最后 我才发现 你是甜美闯入我心房",
  "到最后 我才发现 遇见你 我变得真正开朗",
  "可今天 我又发现 你的甜美每天都不重样",
  "到今天 我又发现 嘉然默默陪在你我身旁",
  "请来一束追光照进你心里",
  "水母同样拥有自己的魅力",
  "愿你放下压力笑着做自己",
  "顶碗人和我会一直陪着你"
];
const sentence = document.querySelector('#random-sentence');
let quoteIndex = Math.floor(Math.random() * quotes.length);
sentence.textContent = quotes[quoteIndex];
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => {
    quoteIndex = (quoteIndex + 1) % quotes.length;
    sentence.textContent = quotes[quoteIndex];
  }, 5000);
}

const clipList = document.querySelector('#random-videos');
const clipPlayer = document.querySelector('#clip-player');
const clipStatus = document.querySelector('#clip-status');
const clipButton = document.querySelector('#clip-shuffle');
let visibleClips = [];

function showClips(ids) {
  const available = ids.filter(id => !visibleClips.includes(id));
  const pool = available.length >= 4 ? available : [...ids];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  visibleClips = pool.slice(0, 4);
  clipList.replaceChildren(...visibleClips.map(id => {
    const item = document.createElement('li');
    item.className = 'clip';
    const link = document.createElement('a');
    link.href = `https://www.bilibili.com/video/${id}/`;
    link.textContent = id;
    link.setAttribute('aria-label', `去 B 站观看 ${id}`);
    const play = document.createElement('button');
    play.type = 'button';
    play.textContent = '站内播放';
    play.setAttribute('aria-label', `站内播放 ${id}`);
    play.addEventListener('click', () => {
      const frame = document.createElement('iframe');
      frame.src = `https://player.bilibili.com/player.html?bvid=${id}&autoplay=0`;
      frame.title = `B 站切片 ${id}`;
      frame.allowFullscreen = true;
      clipPlayer.replaceChildren(frame);
      clipStatus.textContent = '如站内播放器不可用，可点击 BV 号前往 B 站。';
      clipPlayer.scrollIntoView({ block: 'nearest' });
    });
    item.append(link, play);
    return item;
  }));
  clipPlayer.replaceChildren();
}

async function loadClips() {
  try {
    const response = await fetch('videoBvids.json', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Video list unavailable');
    const ids = [...new Set((await response.json()).filter(id =>
      typeof id === 'string' && /^BV[A-Za-z0-9]{10}$/.test(id)
    ))];
    if (!ids.length) throw new Error('No videos');
    showClips(ids);
    clipButton.hidden = ids.length <= 4;
    clipButton.addEventListener('click', () => {
      showClips(ids);
      clipStatus.textContent = '已换一组切片。';
    });
  } catch {
    clipStatus.textContent = '完整切片清单暂不可用，可先观看列表中的视频。';
  }
}

loadClips();
