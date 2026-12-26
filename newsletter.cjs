'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash, createHmac, randomBytes, randomUUID, timingSafeEqual} = require('node:crypto');

const CONFIRMATION_LIFETIME = 24 * 60 * 60 * 1000;
const RESEND_DELAY = 15 * 60 * 1000;
const TOKEN_FORMAT = /^[a-f0-9]{64}$/;
const hash = value => createHash('sha256').update(value).digest('hex');
const failure = (status, message) => Object.assign(new Error(message), {status});

function createLocalStore(dataDirectory) {
  // The old collection is kept out of this store because its addresses were never confirmed.
  const file = path.join(dataDirectory, 'newsletter-opt-ins.json');
  function read() {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  function write(rows) {
    fs.mkdirSync(dataDirectory, {recursive:true, mode:0o700});
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(rows), {mode:0o600});
      fs.renameSync(temporary, file);
    } finally { fs.rmSync(temporary, {force:true}); }
  }
  return {
    add(record, cutoff) {
      const current = read();
      if (current.some(row => row.email === record.email && (row.confirmedAt || row.subscribedAt > cutoff))) return false;
      write([...current.filter(row => row.email !== record.email), record]);
      return true;
    },
    confirm(digest, now) {
      const rows = read();
      const record = rows.find(row => row.confirmationHash === digest && row.expiresAt > now);
      if (!record) return false;
      Object.assign(record, {confirmedAt:now, confirmationHash:null, expiresAt:null});
      write(rows);
      return true;
    },
    remove(id) {
      const rows = read();
      const remaining = rows.filter(row => row.id !== id);
      if (remaining.length !== rows.length) write(remaining);
    },
    purge(now) {
      const rows = read();
      const remaining = rows.filter(row => row.confirmedAt || row.expiresAt > now);
      if (remaining.length !== rows.length) write(remaining);
    },
    list() { return read().filter(row => row.confirmedAt); }
  };
}

function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const [local, domain] = email.split('@');
  if (email.length > 254 || local.length > 64 || !domain ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email) ||
      domain.split('.').some(label => label.length > 63) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    throw failure(400, 'Enter a valid email address.');
  }
  return email;
}

function createNewsletter({dataDirectory, persistence, now, config}) {
  const store = persistence ?? createLocalStore(dataDirectory);
  const enabled = Boolean(config?.send);

  function settings(language) {
    if (!enabled) return {enabled:false};
    const {operator, contact, policyURL, version} = config;
    const consent = language === 'en'
      ? `I consent to ${operator} processing my email address, language, and signup records to confirm and manage my subscription and send editorial newsletters. I can withdraw this consent using the unsubscribe link or by contacting ${contact}.`
      : `Я даю согласие оператору «${operator}» на обработку моей электронной почты, языка и сведений о подписке для её подтверждения, управления подпиской и отправки редакционной рассылки. Я могу отозвать согласие по ссылке для отписки или по адресу ${contact}.`;
    const advertising = language === 'en'
      ? `I agree to receive newsletters from ${operator} that include advertising and paid sponsorships. I can unsubscribe at any time.`
      : `Я согласен получать от оператора «${operator}» рассылку с рекламой и платными спонсорскими материалами. Я могу отписаться в любой момент.`;
    return {enabled:true, consent, advertising, policyURL, version};
  }

  function unsubscribeSignature(id) {
    return createHmac('sha256', config.tokenSecret).update('newsletter-unsubscribe:' + id).digest('hex');
  }

  function link(action, language, token) {
    return `${config.origin}/newsletter.html?lang=${language}&action=${action}#${token}`;
  }

  async function subscribe(input, client) {
    if (!enabled) throw failure(503, 'Newsletter signup is temporarily unavailable.');
    const email = normalizeEmail(input.email);
    const language = input.language === 'en' ? 'en' : 'ru';
    const consent = settings(language);
    if (input.consent !== true || input.advertising !== true || input.version !== consent.version) throw failure(400, 'Consent is required.');
    const time = now();
    // Bound traffic before handing a request to the mail provider.
    const expiry = attempts.get(client);
    if (expiry && expiry.count >= 8 && expiry.until > +time) throw failure(429, 'Too many requests.');
    if (attempts.size >= 10000) {
      for (const [key, value] of attempts) if (value.until <= +time) attempts.delete(key);
      if (attempts.size >= 10000 && !attempts.has(client)) throw failure(429, 'Too many requests.');
    }
    attempts.set(client, expiry?.until > +time ? {until:expiry.until, count:expiry.count+1} : {until:+time+RESEND_DELAY,count:1});
    const token = randomBytes(32).toString('hex');
    const id = randomUUID();
    const record = {
      id, email, language, subscribedAt:time.toISOString(), confirmedAt:null,
      confirmationHash:hash(token), expiresAt:new Date(+time + CONFIRMATION_LIFETIME).toISOString(),
      consent:consent.consent, advertisingConsent:consent.advertising, consentVersion:consent.version, policyURL:consent.policyURL
    };
    if (!await store.add(record, new Date(+time - RESEND_DELAY).toISOString())) return;
    try {
      await config.send({email, language, url:link('confirm', language, token)});
    } catch {
      await store.remove(id);
      throw failure(503, 'Newsletter signup is temporarily unavailable.');
    }
  }

  async function confirm(token) {
    if (!enabled || typeof token !== 'string' || !TOKEN_FORMAT.test(token) || !await store.confirm(hash(token), now().toISOString())) {
      throw failure(400, 'The confirmation link is invalid or expired.');
    }
  }

  async function unsubscribe(token) {
    const [id, signature] = typeof token === 'string' ? token.split('.') : [];
    if (!config?.tokenSecret || !/^[a-f0-9-]{36}$/.test(id ?? '') || !TOKEN_FORMAT.test(signature ?? '') ||
        !timingSafeEqual(Buffer.from(signature), Buffer.from(unsubscribeSignature(id)))) throw failure(400, 'The unsubscribe link is invalid.');
    await store.remove(id);
  }

  async function exportCSV() {
    const subscribers = config?.tokenSecret && config.origin ? await store.list() : [];
    const cell = value => '"' + (/^[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
    const rows = subscribers.map(({id,email,language,confirmedAt}) =>
      [email, language, confirmedAt, link('unsubscribe', language, id + '.' + unsubscribeSignature(id))].map(cell).join(','));
    return ['email,language,confirmed_at,unsubscribe_url', ...rows, ''].join('\r\n');
  }

  const attempts = new Map();
  return {settings, subscribe, confirm, unsubscribe, exportCSV, purge:() => store.purge(now().toISOString())};
}

function configuredNewsletter(env, origin) {
  const {NEWSLETTER_SMTP_URL, NEWSLETTER_FROM, NEWSLETTER_OPERATOR, NEWSLETTER_PRIVACY_CONTACT,
    NEWSLETTER_POLICY_URL, NEWSLETTER_CONSENT_VERSION, NEWSLETTER_TOKEN_SECRET}=env;
  const publicConfig = origin && TOKEN_FORMAT.test(NEWSLETTER_TOKEN_SECRET ?? '')
    ? {origin, tokenSecret:NEWSLETTER_TOKEN_SECRET} : undefined;
  if (!publicConfig || ![NEWSLETTER_SMTP_URL, NEWSLETTER_FROM, NEWSLETTER_OPERATOR, NEWSLETTER_PRIVACY_CONTACT,
    NEWSLETTER_POLICY_URL, NEWSLETTER_CONSENT_VERSION].every(Boolean)) return publicConfig;
  const smtp = new URL(NEWSLETTER_SMTP_URL);
  const policyURL = new URL(NEWSLETTER_POLICY_URL, origin);
  if (!['smtp:', 'smtps:'].includes(smtp.protocol) || policyURL.protocol !== 'https:') throw new Error('Invalid newsletter configuration.');
  const secure = smtp.protocol === 'smtps:';
  const transport = require('nodemailer').createTransport({
    host:smtp.hostname, port:Number(smtp.port) || (secure ? 465 : 587), secure, requireTLS:!secure,
    auth:smtp.username ? {user:decodeURIComponent(smtp.username), pass:decodeURIComponent(smtp.password)} : undefined,
    connectionTimeout:10000, greetingTimeout:10000, socketTimeout:20000,
    disableFileAccess:true, disableUrlAccess:true
  });
  return {
    ...publicConfig, operator:NEWSLETTER_OPERATOR, contact:NEWSLETTER_PRIVACY_CONTACT, policyURL:policyURL.href,
    version:NEWSLETTER_CONSENT_VERSION,
    send:({email,language,url})=>transport.sendMail({
      from:NEWSLETTER_FROM, to:email,
      subject:language === 'en' ? 'Confirm your Life in Russia newsletter subscription' : 'Подтвердите подписку на рассылку Life in Russia',
      text:language === 'en'
        ? `Confirm your subscription within 24 hours: ${url}\n\nIf you did not request this, you can ignore this message.`
        : `Подтвердите подписку в течение 24 часов: ${url}\n\nЕсли вы не оформляли подписку, проигнорируйте это письмо.`
    })
  };
}

module.exports = {createNewsletter, configuredNewsletter};
