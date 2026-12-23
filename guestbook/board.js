'use strict';

const messages = document.querySelector('#messages');
const search = document.querySelector('#search');
const status = document.querySelector('#status');
const more = document.querySelector('#more');
const pageSize = 20;
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'medium', hourCycle: 'h23',
});
const allowedImages = {
  'https://cravatar.cn': /^\/avatar\/[a-f\d]*\/?$/i,
  'https://www.tovery.net': /^\/images\/\d+\.gif$/i,
  'https://jiawanfan.asoul.us.kg': /^\/wp-(?:content\/(?:comment-image|uploads)|includes\/images\/smilies)\/[^?#]+\.(?:gif|png|jpe?g|webp)$/i,
};
let entries = [];
let filtered = [];
let shown = 0;

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function imageUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (!url.username && !url.password && allowedImages[url.origin]?.test(url.pathname)) return url.href;
  } catch {
    // Missing and invalid historical images use a placeholder.
  }
  return null;
}

function image(src, className, alt) {
  const element = node('img', className);
  element.alt = alt;
  element.loading = 'lazy';
  element.referrerPolicy = 'no-referrer';
  element.src = src;
  return element;
}

function message(entry) {
  const article = node('article');
  article.id = entry.id;
  const person = node('div', 'person');
  const placeholder = node('span', 'avatar', Array.from(entry.name)[0] || '访');
  placeholder.setAttribute('aria-hidden', 'true');
  const url = imageUrl(entry.avatar);
  if (url) {
    const avatar = image(url, 'avatar', '');
    avatar.addEventListener('error', () => avatar.replaceWith(placeholder), { once: true });
    person.append(avatar);
  } else {
    person.append(placeholder);
  }
  const identity = node('div');
  const meta = node('p', 'meta');
  const time = node('time', '', dateFormat.format(new Date(entry.time)));
  time.dateTime = entry.time;
  const permalink = node('a', '', '链接');
  permalink.href = '#' + entry.id;
  meta.append(time, node('span', '', entry.source || '本站'), permalink);
  const parent = entries.find(item => item.id === entry.replyTo);
  if (parent) {
    const reply = node('a', '', '回复 ' + parent.name);
    reply.href = '#' + parent.id;
    meta.append(reply);
  }
  identity.append(node('strong', '', entry.name), meta);
  person.append(identity);
  article.append(person);
  if (entry.text) article.append(node('p', 'message', entry.text));
  for (const attachment of Array.isArray(entry.images) ? entry.images : []) {
    const src = imageUrl(attachment?.src);
    if (!src) continue;
    const preview = image(src, 'attachment', attachment.alt || '原留言图片');
    preview.addEventListener('error', () => {
      if (attachment.fallback) preview.replaceWith(node('span', 'attachment', attachment.fallback));
      else preview.remove();
    }, { once: true });
    article.append(preview);
  }
  return article;
}

function appendPage() {
  const page = filtered.slice(shown, shown + pageSize);
  messages.append(...page.map(message));
  shown += page.length;
  more.hidden = shown >= filtered.length;
}

function render(minimum = pageSize) {
  const query = search.value.trim().toLowerCase();
  filtered = entries.filter(entry => (entry.name + '\n' + entry.text).toLowerCase().includes(query));
  shown = 0;
  messages.replaceChildren();
  status.textContent = filtered.length ? '共 ' + filtered.length + ' 条留言' : '没有找到留言';
  do {
    appendPage();
  } while (shown < minimum && shown < filtered.length);
}

function openPermalink() {
  const target = location.hash.slice(1);
  const index = entries.findIndex(entry => entry.id === target);
  if (index === -1) return;
  if (!document.getElementById(target)) {
    search.value = '';
    render(index + 1);
  }
  document.getElementById(target)?.scrollIntoView();
}

search.addEventListener('input', () => render());
more.addEventListener('click', appendPage);
window.addEventListener('hashchange', openPermalink);

async function load() {
  try {
    const response = await fetch('messages.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('Could not load messages');
    const records = await response.json();
    entries = records.filter(entry =>
      entry && /^[a-z]+-\d+$/.test(entry.id) && typeof entry.name === 'string' &&
      typeof entry.text === 'string' && Number.isFinite(Date.parse(entry.time))
    ).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
    search.hidden = false;
    render();
    openPermalink();
  } catch {
    status.textContent = '留言暂时无法加载，请稍后刷新。';
  }
}
load();
