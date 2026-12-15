const musicButton = document.querySelector('#music-toggle');
const musicStatus = document.querySelector('#music-status');
const musicLink = document.querySelector('#music-source-link');
const musicAudio = document.createElement('audio');
musicAudio.preload = 'none';
musicAudio.volume = .55;

const tracks = [
  { title: '水母之歌 5.0 · 嘉晚饭生日会版', id: '1852741765', link: 'https://music.163.com/#/dj?id=2489306085' },
  { title: '甜美过滤 · 嘉然演唱版', id: '1957483732', link: 'https://music.163.com/#/song?id=1957483732' }
];

function chooseMotif() {
  let motif = 'bowl';
  try {
    const previous = sessionStorage.getItem('jiawanfan-music-motif');
    motif = previous === 'bowl' ? 'candy' : 'bowl';
    sessionStorage.setItem('jiawanfan-music-motif', motif);
  } catch {
    // Playback does not depend on session storage.
  }
  musicButton.dataset.motif = motif;
  return motif;
}

let track = chooseMotif() === 'bowl' ? 0 : 1;
let requested = false;
let generation = 0;

function reflectMusic(playing) {
  musicButton.setAttribute('aria-pressed', String(playing));
  const label = `${playing || requested ? '暂停' : '播放'}：${tracks[track].title}`;
  musicButton.setAttribute('aria-label', label);
  musicButton.title = label;
}

function playTrack() {
  const id = ++generation;
  requested = true;
  musicStatus.hidden = true;
  const item = tracks[track];
  const source = `https://music.163.com/song/media/outer/url?id=${item.id}.mp3`;
  if (musicAudio.getAttribute('src') !== source) musicAudio.src = source;
  reflectMusic(false);
  musicAudio.play().catch(() => {
    if (id !== generation || !requested) return;
    requested = false;
    reflectMusic(false);
    musicLink.href = item.link;
    musicLink.textContent = `在网易云打开《${item.title.split(' · ')[0]}》`;
    musicStatus.hidden = false;
  });
}

function pauseMusic() {
  generation++;
  requested = false;
  musicAudio.pause();
  reflectMusic(false);
}

musicAudio.addEventListener('playing', () => {
  if (requested) reflectMusic(true);
});
musicAudio.addEventListener('pause', () => reflectMusic(false));
musicAudio.addEventListener('ended', () => {
  if (!requested) return;
  track = (track + 1) % tracks.length;
  playTrack();
});

musicButton.addEventListener('click', () => {
  if (requested) pauseMusic();
  else playTrack();
});
document.addEventListener('jiawanfan:play-clip', pauseMusic);
reflectMusic(false);
