'use strict';

const params = new URLSearchParams(location.search);
const language = params.get('lang') === 'ru' ? 'ru' : 'en';
const action = params.get('action');
const token = location.hash.slice(1);
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

const labels = {
  en:{
    confirm:'Confirm subscription', unsubscribe:'Unsubscribe', newsletter:'Newsletter',
    confirmed:'Your subscription is confirmed.', unsubscribed:'You have unsubscribed.',
    invalid:'This link is invalid or has expired.', error:'Something went wrong. Please try again.'
  },
  ru:{
    confirm:'Подтвердить подписку', unsubscribe:'Отписаться', newsletter:'Рассылка',
    confirmed:'Подписка подтверждена.', unsubscribed:'Вы отписались от рассылки.',
    invalid:'Ссылка недействительна или срок её действия истёк.', error:'Произошла ошибка. Попробуйте ещё раз.'
  }
}[language];

document.documentElement.lang = language;
document.querySelector('#newsletter-home').href = '/?lang=' + language;
const title = document.querySelector('#newsletter-action-title');
const status = document.querySelector('#newsletter-action-status');
const button = document.querySelector('#newsletter-action-button');
const validAction = action === 'confirm' || action === 'unsubscribe';
title.textContent = validAction ? labels[action] : labels.newsletter;
if (!validAction || !token) {
  status.textContent = labels.invalid;
} else {
  button.textContent = labels[action];
  button.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await fetch('/api/newsletter/' + action, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token})
      });
      if (result.status === 400) {
        status.textContent = labels.invalid;
        button.hidden = true;
        return;
      }
      if (!result.ok) throw new Error('Newsletter request failed');
      status.textContent = action === 'confirm' ? labels.confirmed : labels.unsubscribed;
      button.hidden = true;
    } catch {
      status.textContent = labels.error;
    } finally { button.disabled = false; }
  });
}
