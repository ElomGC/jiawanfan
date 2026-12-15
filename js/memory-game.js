// Pair checking and restart adapted from Andrés Valencia Oliveros's Memory Game (MIT).
// https://github.com/anvalenciao/memory-game
const memoryDialog = document.querySelector('#memory-game');
const memoryBoard = document.querySelector('#memory-board');
const memoryStatus = document.querySelector('#memory-status');
const faces = [
  { icon: '1F36C', label: '嘉心糖' },
  { icon: '1F963', label: '顶碗' },
  { icon: '1FABC', label: '水母之歌' },
  { icon: '1F380', label: '双人蝴蝶结' }
];
let cards = [];
let flipped = [];
let hits = 0;
let moves = 0;
let flipBack;

function showCard(card, visible) {
  card.image.hidden = !visible;
  card.cover.hidden = visible;
  card.button.setAttribute('aria-pressed', String(visible));
  card.button.setAttribute('aria-label', visible ? card.face.label : card.label);
}

function showProgress() {
  memoryStatus.textContent = hits === faces.length
    ? `配齐了！共翻了 ${moves} 轮。`
    : `已配对 ${hits} / ${faces.length} · 翻了 ${moves} 轮`;
}

function checkCards(card) {
  if (card.matched || flipped.includes(card) || flipped.length === 2) return;
  flipped.push(card);
  showCard(card, true);
  if (flipped.length !== 2) return;

  moves++;
  if (flipped[0].face === flipped[1].face) {
    hits++;
    for (const match of flipped) {
      match.matched = true;
      match.button.setAttribute('aria-disabled', 'true');
      match.button.setAttribute('aria-label', `${match.face.label}，已配对`);
    }
    flipped = [];
  } else {
    flipBack = setTimeout(() => {
      for (const mismatch of flipped) showCard(mismatch, false);
      flipped = [];
    }, 800);
  }
  showProgress();
}

function restartMemory() {
  clearTimeout(flipBack);
  flipped = [];
  hits = 0;
  moves = 0;
  cards = faces.concat(faces);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  memoryBoard.replaceChildren(...cards.map((face, index) => {
    const button = document.createElement('button');
    button.className = 'memory-card';
    button.type = 'button';
    const cover = document.createElement('span');
    cover.textContent = '✦';
    cover.setAttribute('aria-hidden', 'true');
    const image = document.createElement('img');
    image.src = `assets/memory/${face.icon}.svg`;
    image.alt = '';
    const card = { face, button, cover, image, label: `翻开第 ${index + 1} 张牌`, matched: false };
    showCard(card, false);
    button.append(cover, image);
    button.addEventListener('click', () => checkCards(card));
    return button;
  }));
  showProgress();
}

document.querySelector('#memory-open').addEventListener('click', () => {
  if (!cards.length) restartMemory();
  memoryDialog.showModal();
});
document.querySelector('#memory-reset').addEventListener('click', restartMemory);
