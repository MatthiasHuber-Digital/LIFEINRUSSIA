const test = require('node:test');
const assert = require('node:assert/strict');
const { profileCard, messageList, guestView, photoEditor, validatePhotoFile } = require('../assets/dating.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const member = {
  id: 'member-1', name: 'Анна', age: 28, city: 'Москва',
  bio: 'Люблю прогулки и музыку.', interests: ['Музыка'],
  photo: null, demo: false, liked: false, matched: false,
};

test('profile cards escape participant content and never expose private account fields', () => {
  const html = profileCard({
    ...member,
    id: 'member-1" onclick="alert(1)',
    name: '<img src=x onerror=alert(1)>',
    city: '<script>alert(2)</script>',
    bio: '<a href="javascript:alert(3)">text</a>',
    interests: ['<svg onload=alert(4)>'],
    email: 'private@example.test', password: 'private-password',
  });
  assert.doesNotMatch(html, /<script|<svg|<img|<a href| onclick="/);
  assert.match(html, /&lt;img/);
  assert.match(html, /&lt;script/);
  assert.match(html, /&lt;svg/);
  assert.doesNotMatch(html, /private@example\.test|private-password/);
});

test('demo cards disclose fictional identity and never offer chat, even with an inconsistent match flag', () => {
  const html = profileCard({ ...member, demo: true, matched: true, photo: 'assets/dating/anna.png' });
  assert.match(html, /Демо · вымышленная анкета/);
  assert.match(html, /Вымышленный персонаж: Анна/);
  assert.match(html, /Попробовать симпатию/);
  assert.doesNotMatch(html, /data-dating-action="chat"/);
  assert.doesNotMatch(html, /подтверждена|онлайн|verified/i);
});

test('real participants get a chat action only after a mutual match', () => {
  assert.doesNotMatch(profileCard(member), /data-dating-action="chat"/);
  const html = profileCard({ ...member, liked: true, matched: true });
  assert.match(html, /data-dating-action="chat"/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /Убрать симпатию/);
  assert.doesNotMatch(html, /Демо|Вымышленный/);
});

test('members without an uploaded portrait use initials and do not borrow a demo face', () => {
  const html = profileCard({ ...member, name: 'Анна Иванова' });
  assert.match(html, />АИ<\/span>/);
  assert.doesNotMatch(html, /<img|assets\/dating/);
});

test('private chat renders message text as text and keeps multiline content', () => {
  const html = messageList([{
    id: 'message-1', from: 'member-2', to: 'member-1',
    text: '<img src=x onerror=alert(1)>\nПривет & добро пожаловать!',
    createdAt: '2026-11-14T10:00:00.000Z',
  }]);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;\nПривет &amp; добро пожаловать!/);
  assert.match(html, /datetime="2026-11-14T10:00:00\.000Z"/);
});

test('anonymous dating introduction offers login and registration while explaining member browsing', () => {
  const html = guestView();
  assert.match(html, /data-dating-action="auth-login"/);
  assert.match(html, /data-dating-action="auth-register"/);
  assert.match(html, /Войдите или создайте анкету/);
  assert.doesNotMatch(html, /dating-card|dating-grid|<img|data-profile-id/);
});

test('the photo editor accepts exactly one file and clearly replaces or removes the current image', () => {
  const html = photoEditor({ ...member, photo: '/api/dating/photo/photo-1.png' });
  assert.equal((html.match(/type="file"/g) || []).length, 1);
  assert.equal((html.match(/<img /g) || []).length, 1);
  assert.doesNotMatch(html, /\bmultiple\b|gallery|carousel/);
  assert.match(html, /Новое фото заменит предыдущее/);
  assert.match(html, /data-dating-action="photo-remove"/);
});

test('photo selection rejects missing, unsupported, and oversized files before uploading', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp'])
    assert.doesNotThrow(() => validatePhotoFile({ type, size: 3 * 1024 * 1024 }));
  assert.throws(() => validatePhotoFile(null), /Выберите одно фото/);
  assert.throws(() => validatePhotoFile({ type: 'image/svg+xml', size: 100 }), /JPEG, PNG или WebP/);
  assert.throws(() => validatePhotoFile({ type: 'image/png', size: 3 * 1024 * 1024 + 1 }), /не больше 3 МБ/);
});

async function browserHarness(authenticated) {
  const requests = [], listeners = {}, container = { hidden: false, innerHTML: '', addEventListener(type, callback) { listeners[type] = callback; } };
  let modal = '';
  const document = { hidden: false, querySelector() { return { addEventListener() {}, querySelector() { return null; } }; } };
  const window = {};
  const context = vm.createContext({ window, document, AbortController, setInterval() { return 1; }, clearInterval() {}, fetch: async url => {
    requests.push(url);
    if (url.endsWith('/logout')) authenticated = false;
    const data = url.endsWith('/session') ? { authenticated, user: authenticated ? member : null }
      : url.endsWith('/matches') ? { matches: [] }
      : url.includes('/profiles?') ? { profiles: [{ ...member, id: 'member-2', name: 'Михаил', liked: authenticated }], total: 1, page: 0, hasMore: false }
      : { authenticated: false, user: null };
    return { ok: true, json: async () => data };
  } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../assets/dating.js'), 'utf8'), context);
  window.Dating.init({ container, openModal(html) { modal = html; }, closeModal() {}, onUserChange() {} });
  await new Promise(resolve => setImmediate(resolve));
  return { requests, listeners, container, dating: window.Dating, get modal() { return modal; } };
}

test('anonymous rendering displays sign-in without fetching profiles', async () => {
  const page = await browserHarness(false);
  page.dating.render();
  assert.ok(page.requests.some(url => url.endsWith('/session')));
  assert.ok(!page.requests.some(url => url.includes('/profiles')));
  assert.match(page.container.innerHTML, /dating-grid/);
  assert.doesNotMatch(page.container.innerHTML, /Михаил/);
  assert.match(page.container.innerHTML, /data-dating-action="auth-login"/);
});

test('logout clears profiles and private liked state', async () => {
  const page = await browserHarness(true);
  assert.match(page.container.innerHTML, /dating-card/);
  const previousProfileRequests = page.requests.filter(url => url.includes('/profiles')).length;
  await page.listeners.click({ target: { closest() { return { disabled: false, dataset: { datingAction: 'logout' } }; } } });
  await new Promise(resolve => setImmediate(resolve));
  page.dating.render();
  assert.match(page.container.innerHTML, /Войдите или создайте анкету/);
  assert.doesNotMatch(page.container.innerHTML, /Михаил/);
  assert.doesNotMatch(page.container.innerHTML, /is-liked|data-dating-action="matches"|data-dating-action="chat"/);
  assert.equal(page.requests.filter(url => url.includes('/profiles')).length, previousProfileRequests);
});

test('guest account action opens sign-in without fetching profiles', async () => {
  const page = await browserHarness(false);
  page.dating.openAccount();
  assert.match(page.modal, /data-dating-form="login"/);
  assert.ok(page.requests.every(url => !url.includes('/likes/')));
});
