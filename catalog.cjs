'use strict';

const { CATEGORIES } = require('./articles.cjs');
const { readDictionary } = require('./site-dictionaries.cjs');
const { createLanguage } = require('./assets/site-language.js');

const english = createLanguage('en', readDictionary('site-english.js', 'SiteEnglish'), readDictionary('articles-en.js', 'SiteEnglishArticles'));
const russian = createLanguage('ru');

const summaryFields = [
  'id','title','description','category','categories','format','date','publishedAt','publishedTimestamp','updatedAt',
  'eventStart','eventEnd','venue','showInCalendar','memberOnly','topTenRank','historicalRank','readingMinutes','language',
  'image','imageAlt','imageFit','variants','width','height','video'
];
const optimized = new Map(['christmas-calendar','blini-regional'].map(id=>{
  const base = `assets/editorial/illustrations/${id}`;
  return [`${base}.webp`, [
    { image:`${base}-480.webp`, width:480, height:300 },
    { image:`${base}.webp`, width:960, height:600 }
  ]];
}));
function webPhoto(photo) {
  const variants = optimized.get(photo.image);
  return variants ? { ...photo, ...variants.at(-1), variants } : photo;
}

function localizePublicArticle(article, language = 'ru') {
  const localized = (language === 'en' ? english : russian).article(article);
  const optimizedCover = webPhoto(localized);
  return localized.images ? { ...optimizedCover, images:localized.images.map(webPhoto) } : optimizedCover;
}

function buildArticleIndex(articles, { language = 'ru', query = '', taxonomy } = {}) {
  const messages = language === 'en' ? english : russian;
  const term = query.trim().toLocaleLowerCase(messages.locale);
  const summaries = [];
  const labels = new Map(taxonomy?.categories.map(({id,label,english})=>[id,language==='en'?english||messages.t(label):label]));
  for (const article of articles) {
    if (article.status !== undefined && article.status !== 'published') continue;
    const localized = localizePublicArticle(article, language);
    if (term) {
      const categoryLabels = (localized.categories??[localized.category]).map(category=>labels.get(category)||messages.t(CATEGORIES[category]||category));
      const searchable = [localized.title, localized.description, ...localized.body, ...categoryLabels,
        ...localized.sources.map(source=>source.publisher)].join(' ').toLocaleLowerCase(messages.locale);
      if (!searchable.includes(term)) continue;
    }
    summaries.push(Object.fromEntries(summaryFields.filter(key=>localized[key]!==undefined).map(key=>[key,localized[key]])));
  }
  return { articles:summaries };
}

module.exports = { buildArticleIndex, localizePublicArticle };
