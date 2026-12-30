'use strict';

async function boardData(key) {
  if (typeof initialData !== 'undefined') return initialData[key];
  const response = await fetch(key + '.json', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Guestbook data unavailable');
  return response.json();
}

const settingsPromise = boardData('settings').then(settings => {
  if (!settings?.endpoint || !settings.turnstileSiteKey) return null;
  const endpoint = new URL(settings.endpoint);
  if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'jiawanfan-guestbook-elomgc.pages.dev' ||
      endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return null;
  return { ...settings, messages: new URL('/messages', endpoint) };
}).catch(() => null);

let stickers = typeof initialData === 'undefined' ? {} : initialData.stickers;
const stickersPromise = boardData('stickers')
  .then(data => { stickers = data; }).catch(() => {});

function stickerImage(code) {
  const sticker = stickers[code];
  const src = imageUrl(sticker?.src);
  if (!src) return null;
  const graphic = image(src, 'sticker', sticker.name);
  graphic.addEventListener('error', () => graphic.replaceWith(document.createTextNode('✨')), { once: true });
  return graphic;
}

function markedMessage(text) {
  const body = node('p', 'message');
  for (const part of text.split(/(\[:[a-z0-9]+:\])/g)) {
    const graphic = /^\[:[a-z0-9]+:\]$/.test(part) && stickerImage(part.slice(2, -2));
    body.append(graphic || document.createTextNode(part));
  }
  return body;
}

async function readLivePage(page) {
  const response = await fetch(page, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Live messages unavailable');
  return response.json();
}

async function listLive(settings) {
  const result = [];
  let before = null;
  do {
    const page = new URL(settings.messages);
    if (before) page.searchParams.set('before', before);
    const data = await readLivePage(page).catch(() => readLivePage(page));
    result.push(...data.items);
    if (data.next && (!Number.isSafeInteger(data.next) || (before && data.next >= before))) {
      throw new Error('Invalid message cursor');
    }
    before = data.next;
  } while (before);
  return result;
}

function mergeEntries(records) {
  const unique = new Map(entries.map(entry => [entry.id, entry]));
  for (const entry of records) {
    if (entry && /^[a-z]+-\d+$/.test(entry.id) && typeof entry.name === 'string' &&
        typeof entry.text === 'string' && Number.isFinite(Date.parse(entry.time))) unique.set(entry.id, entry);
  }
  entries = [...unique.values()].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

function showServiceUnavailable() {
  document.querySelector('#service-status').hidden = false;
}

async function initComposer() {
  const settings = await settingsPromise;
  if (!settings) {
    showServiceUnavailable();
    return;
  }
  const form = document.querySelector('#composer');
  const name = document.querySelector('#nickname');
  const draft = document.querySelector('#draft');
  const submit = document.querySelector('#send-message');
  const checkIn = document.querySelector('#check-in');
  const feedback = document.querySelector('#submit-status');
  form.hidden = false;
  stickersPromise.then(setupPicker);

  function setupPicker() {
    const picker = document.querySelector('#stickers');
    for (const [code, sticker] of Object.entries(stickers)) {
      const graphic = stickerImage(code);
      if (!graphic) continue;
      const button = node('button');
      button.type = 'button';
      button.title = sticker.name;
      button.setAttribute('aria-label', sticker.name);
      button.append(graphic);
      button.addEventListener('click', () => {
        const token = '[:' + code + ':]';
        if (draft.value.length - (draft.selectionEnd - draft.selectionStart) + token.length > draft.maxLength) return;
        draft.setRangeText(token, draft.selectionStart, draft.selectionEnd, 'end');
        draft.focus();
      });
      picker.append(button);
    }
    document.querySelector('#sticker-picker').hidden = !picker.children.length;
  }

  let pending = null;
  let widget;
  function finish(message) {
    feedback.textContent = message;
    pending = null;
    submit.disabled = checkIn.disabled = false;
    window.turnstile.reset(widget);
  }

  async function publish(token) {
    if (!pending) return;
    const payload = pending;
    feedback.textContent = '正在提交…';
    try {
      const response = await fetch(settings.messages, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, token }),
        signal: AbortSignal.timeout(25000),
      });
      const result = await response.json();
      if (!response.ok) return finish(result.error || '提交失败，请稍后再试。');
      if (payload.kind === 'comment' && draft.value.trim() === payload.text) draft.value = '';
      if (!result.item) return finish('已提交，等待站长审核。');
      document.querySelector('#service-status').hidden = true;
      mergeEntries([result.item]);
      search.value = '';
      render();
      finish(payload.kind === 'checkin' ? result.item.text : '留言已发布。');
    } catch {
      finish('提交失败，请稍后刷新确认。');
    }
  }

  function begin(kind) {
    if (pending || widget === undefined) return;
    const text = kind === 'checkin' ? '' : draft.value.trim();
    if (kind === 'comment' && !text) {
      feedback.textContent = '请先输入留言。';
      draft.focus();
      return;
    }
    pending = { kind, name: name.value, text };
    submit.disabled = checkIn.disabled = true;
    feedback.textContent = '正在验证…';
    try {
      window.turnstile.execute(widget);
    } catch {
      finish('验证未能启动，请重试。');
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); begin('comment'); });
  checkIn.addEventListener('click', () => begin('checkin'));
  const script = node('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload = () => {
    try {
      widget = window.turnstile.render('#challenge', {
        sitekey: settings.turnstileSiteKey, execution: 'execute', appearance: 'interaction-only',
        action: 'guestbook', retry: 'never', callback: publish,
        'error-callback': () => { if (pending) finish('验证失败，请重试。'); },
        'expired-callback': () => { if (pending) finish('验证已过期，请重试。'); },
        'timeout-callback': () => { if (pending) finish('验证超时，请重试。'); },
      });
      submit.disabled = checkIn.disabled = false;
    } catch {
      feedback.textContent = '人机验证暂时不可用，请稍后刷新。';
      showServiceUnavailable();
    }
  };
  let retried = false;
  script.onerror = () => {
    if (!retried) {
      retried = true;
      const retry = document.createElement('script');
      retry.src = script.src;
      retry.onload = script.onload;
      retry.onerror = script.onerror;
      setTimeout(() => script.replaceWith(retry), 1200);
      return;
    }
    feedback.textContent = '人机验证暂时不可用，请稍后刷新。';
    showServiceUnavailable();
  };
  document.head.append(script);
}

async function startBoard() {
  const archive = load();
  const settings = await settingsPromise;
  if (!settings) return;
  try {
    mergeEntries(await listLive(settings));
    await archive;
    search.hidden = false;
    render(Math.max(shown, pageSize));
    openPermalink();
  } catch {
    await archive;
    showServiceUnavailable();
  }
}

initComposer();
startBoard();
