'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createLanguage, languageURL, resolveLanguage } = require('../assets/site-language.js');

test('switching languages from the header clears old scroll targets', () => {
  assert.equal(
    languageURL('http://localhost:5173/?lang=ru&view=row#section-culture', 'en'),
    'http://localhost:5173/?lang=en&view=row'
  );
  assert.equal(
    languageURL('http://localhost:5173/?lang=en#partnerships', 'ru'),
    'http://localhost:5173/?lang=ru'
  );
  assert.equal(languageURL('http://localhost:5173/', 'en'), 'http://localhost:5173/?lang=en');
});

test('a URL language overrides the saved preference and Russian is the initial default', () => {
  assert.equal(resolveLanguage('', undefined), 'ru');
  assert.equal(resolveLanguage('', 'en'), 'en');
  assert.equal(resolveLanguage('?lang=ru', 'en'), 'ru');
  assert.equal(resolveLanguage('?lang=fr', 'en'), 'en');
});

test('both editions use the same articles and links, with Russian fallback for edited articles', () => {
  const context = { window: {} };
  for (const script of ['articles', 'articles-en', 'site-english']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets', script + '.js'), 'utf8'), context);
  }
  const { siteArticles, SiteEnglish, SiteEnglishArticles } = context.window;
  const english = createLanguage('en', SiteEnglish, SiteEnglishArticles);
  const russian = createLanguage('ru', SiteEnglish, SiteEnglishArticles);
  for (const published of siteArticles) {
    const translated = english.article(published);
    assert.equal(translated.language, 'en', published.id);
    assert.equal(translated.id, published.id);
    assert.equal(translated.sources, published.sources);
    assert.equal(translated.body.length, published.body.length);
    assert.notEqual(translated.description, published.description);
    assert.equal(russian.article(published), published);
  }
  const edited = { ...siteArticles[0], body: ['Обновлённый текст.'] };
  assert.deepEqual(english.article(edited), { ...edited, language: 'ru' });
  assert.equal(english.t('Дружба'), 'Friendships');
  assert.equal(english.t('Читать: {title}', { title: 'New story' }), 'Read: New story');
  assert.equal(russian.t('Общий чат'), 'Общий чат');
});
