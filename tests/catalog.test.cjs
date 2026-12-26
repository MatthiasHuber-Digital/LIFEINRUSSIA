'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildArticleIndex, localizePublicArticle } = require('../catalog.cjs');

const seed = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../assets/articles.js'), 'utf8').match(/window\.siteArticles\s*=\s*(\[[\s\S]*\]);?\s*$/)[1]
);

test('the index keeps event, carousel, and cover metadata while removing detail fields and drafts', () => {
  const draft = { ...seed[0], id:'draft', title:'Private article', status:'draft' };
  const {articles} = buildArticleIndex([...seed, draft]);
  assert.equal(articles.length, seed.length);
  const byId = new Map(articles.map(article=>[article.id, article]));
  for (const article of seed) {
    const summary = byId.get(article.id);
    for (const field of ['body', 'exercise', 'images', 'sources']) assert.equal(Object.hasOwn(summary, field), false, field);
    assert.equal(summary.showInCalendar, article.showInCalendar);
    assert.equal(summary.eventStart, article.eventStart);
    assert.equal(summary.topTenRank, article.topTenRank);
    assert.equal(summary.publishedAt, article.publishedAt);
  }
  const cathedral = byId.get('christmas-calendar');
  assert.equal(cathedral.image, 'assets/editorial/illustrations/christmas-calendar.webp');
  assert.deepEqual(cathedral.variants.map(variant=>variant.width), [480,960]);
  for(const variant of cathedral.variants)assert.ok(fs.existsSync(path.join(__dirname,'..',variant.image)));
  assert.ok(JSON.stringify(articles).length < JSON.stringify(seed).length/3);
});

test('localized full detail keeps source links and pictures, and search checks full article text', () => {
  const english = localizePublicArticle(seed[0], 'en');
  assert.equal(english.language, 'en');
  assert.deepEqual(english.sources, seed[0].sources);
  const bodyOnlyTerm = 'exchange of professional experience';
  assert.equal(english.title.includes(bodyOnlyTerm), false);
  assert.deepEqual(buildArticleIndex(seed, {language:'en',query:bodyOnlyTerm}).articles.map(article=>article.id), [seed[0].id]);
  const detail = localizePublicArticle(seed.find(article=>article.images?.length>1), 'ru');
  assert.ok(detail.body.length>1);
  assert.ok(detail.images.length>1);
});
