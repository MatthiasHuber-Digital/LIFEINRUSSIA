(function(root) {
  'use strict';

  const preferenceKey = 'life-in-russia-language';
  const supported = code => code === 'ru' || code === 'en';

  function resolveLanguage(search, saved) {
    const requested = new URLSearchParams(search).get('lang');
    return supported(requested) ? requested : supported(saved) ? saved : 'ru';
  }

  function languageURL(href, language) {
    const url = new URL(href);
    url.searchParams.set('lang', language);
    // The switch is in the header. Drop the old scroll target when reloading.
    url.hash = '';
    return url.href;
  }

  // Match the published copy before using the translation, so edits appear immediately.
  function sourceKey({ title, description, body, venue, exercise }) {
    const source = JSON.stringify([title, description, body, venue || '', exercise?.answer || '']);
    let hash = 2166136261;
    for (let i = 0; i < source.length; i++) {
      hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function createLanguage(language, messages = {}, translations = {}) {
    const locale = language === 'en' ? 'en-GB' : 'ru-RU';
    function t(message, values) {
      const text = language === 'en' && Object.hasOwn(messages, message) ? messages[message] : message;
      return values ? text.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? values[name] : match) : text;
    }

    function article(published) {
      if (language === 'ru') return published;
      const translated = translations.articles?.[published.id];
      if (!translated || translated.source !== sourceKey(published)) {
        const usesRussian = /[А-Яа-яЁё]/u.test(`${published.title} ${published.description}`);
        return usesRussian ? { ...published, language: 'ru' } : published;
      }
      const { title, description, body, venue = '', answer } = translated;
      const photos = translations.photos || {};
      const picture = photo => ({
        imageAlt: Object.hasOwn(photos, photo.imageAlt) ? photos[photo.imageAlt] : photo.imageAlt,
        imageCaption: Object.hasOwn(photos, photo.imageCaption) ? photos[photo.imageCaption] : photo.imageCaption
      });
      return {
        ...published, title, description, body, venue, language: 'en', ...picture(published),
        exercise: published.exercise ? { ...published.exercise, answer } : published.exercise,
        images: published.images?.map(photo => ({ ...photo, ...picture(photo) }))
      };
    }

    function initialize(document) {
      document.documentElement.lang = language;
      if (language === 'en') {
        const walker = document.createTreeWalker(document.body, 4);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const message = node.data.trim();
          if (Object.hasOwn(messages, message)) node.data = node.data.replace(message, () => t(message));
        }
        const attributes = ['aria-label', 'aria-roledescription', 'title', 'placeholder', 'alt'];
        document.querySelectorAll(attributes.map(name => `[${name}]`).join(',')).forEach(element => {
          for (const name of attributes) {
            const message = element.getAttribute(name);
            if (message !== null && Object.hasOwn(messages, message)) element.setAttribute(name, t(message));
          }
        });
        const description = document.querySelector('meta[name="description"]');
        if (description) description.content = t(description.content);
      }
      document.querySelectorAll('[data-site-language]').forEach(button => {
        const code = button.dataset.siteLanguage;
        button.setAttribute('aria-pressed', String(code === language));
        button.addEventListener('click', () => {
          if (code !== language) root.location.assign(languageURL(root.location.href, code));
        });
      });
    }

    return { language, locale, t, article, initialize };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { createLanguage, resolveLanguage, languageURL, sourceKey };
  } else {
    let saved;
    try { saved = root.localStorage.getItem(preferenceKey); } catch { /* Storage is optional. */ }
    const language = resolveLanguage(root.location.search, saved);
    try { root.localStorage.setItem(preferenceKey, language); } catch { /* The URL still selects the language. */ }
    const messages = { ...root.SiteEnglish, ...root.SiteCommunityEnglish };
    root.SiteLanguage = createLanguage(language, messages, root.SiteEnglishArticles);
  }
})(typeof window === 'object' ? window : globalThis);
