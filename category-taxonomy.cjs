'use strict';

const {topics:cultureTopics}=require('./assets/culture-topics.js');
const {readDictionary}=require('./site-dictionaries.cjs');
const englishLabels=readDictionary('site-english.js','SiteEnglish');
const BACKUP_CATEGORY='category-backup';
const CATEGORIES={news:'Новости',social:'Общественные события',parties:'Вечеринки',culture:'Культура',interviews:'Интервью',christianity:'Религия',russian:'Изучение русского',science:'Наука и образование',health:'Здоровье',cuisine:'Кухня',travel:'Путешествия','travel-top10':'Топ-10 направлений по России','historical-figures':'Топ-10 исторических личностей',sports:'Спорт',family:'Семья',gatherings:'Встречи',podcast:'Подкасты',education:'Образование',dating:'Дружба',games:'Игры',cartoons:'Мультфильмы',blog:'Блог'};
const ROOT_ORDER=['news','social','culture','interviews','christianity','science','health','cuisine','travel','travel-top10','historical-figures','sports','family','podcast','education','blog','dating','russian','games','cartoons','parties','gatherings'];
const SYSTEM_SECTIONS=['headlines','calendar'];
const MEMBER_CATEGORIES=new Set(['dating','parties','gatherings']);
const RESERVED=new Set(['all',...SYSTEM_SECTIONS,'friendships','economy',BACKUP_CATEGORY]);
const DEFAULT_TAXONOMY=prefillEnglish({revision:0,categories:[
  ...ROOT_ORDER.map(id=>({id,label:CATEGORIES[id],parent:null})),
  ...cultureTopics.map(({id,title})=>({id:`culture-${id}`,label:title,parent:'culture'}))
],sectionOrder:[...SYSTEM_SECTIONS,...ROOT_ORDER]});

function prefillEnglish(taxonomy){
  const categories=taxonomy.categories.map(category=>{
    if(Object.hasOwn(category,'english')||!Object.hasOwn(englishLabels,category.label))return category;
    return {...category,english:englishLabels[category.label]};
  });
  return {...taxonomy,categories};
}

function invalid(message,status=400){const error=new Error(message);error.status=status;throw error;}

function defaultSectionOrder(categories){
  return [...SYSTEM_SECTIONS,...categories.filter(row=>row.parent===null).map(row=>row.id)];
}

function normalizeSectionOrder(input,categories,previous){
  const expected=defaultSectionOrder(categories);
  if(input===undefined){
    // Older clients submit main categories in order and omit homepage sections.
    const order=expected.slice(SYSTEM_SECTIONS.length);
    previous.forEach((id,index)=>{
      if(SYSTEM_SECTIONS.includes(id))order.splice(index,0,id);
    });
    return order;
  }
  if(!Array.isArray(input)||input.length!==expected.length||new Set(input).size!==expected.length||!expected.every(id=>input.includes(id))){
    invalid('Include each main category, Headlines and Calendar once in the homepage order.');
  }
  return [...input];
}

function normalizeTaxonomy(input,protectedIds=ROOT_ORDER){
  if(!Array.isArray(input))invalid('Provide an ordered list of categories.');
  const ids=new Map();
  for(const entry of input){
    if(!entry||typeof entry.id!=='string'||!/^[a-z][a-z0-9-]{0,62}$/.test(entry.id)||RESERVED.has(entry.id)||ids.has(entry.id)){
      invalid('Each category must have a unique valid ID.');
    }
    const label=typeof entry.label==='string'?entry.label.trim():'';
    const english=typeof entry.english==='string'?entry.english.trim():'';
    if(!label||label.length>80||english.length>80)invalid('Category names must contain 1–80 characters.');
    const parent=entry.parent??null;
    if(parent!==null&&typeof parent!=='string')invalid('Choose a valid parent category.');
    ids.set(entry.id,{id:entry.id,label,parent,...(Object.hasOwn(entry,'english')?{english}:{})});
  }
  for(const id of protectedIds){
    if(!ids.has(id))invalid('Protected categories must be unprotected before deleting them.');
  }
  for(const id of ROOT_ORDER){
    if(ids.has(id)&&ids.get(id).parent!==null)invalid('Original main categories must remain top-level when present.');
  }
  for(const item of ids.values()){
    if(item.parent!==null&&ids.get(item.parent)?.parent!==null)invalid('A subcategory must belong to a main category.');
  }
  return [...ids.values()];
}

function legacySubcategory(article){
  if(!(article.categories??[article.category]).includes('culture'))return null;
  const topic=cultureTopics.find(item=>item.articles.includes(article.id));
  return topic?`culture-${topic.id}`:null;
}

function memberCategory(categories,id){
  return MEMBER_CATEGORIES.has(id)||MEMBER_CATEGORIES.has(categories.find(item=>item.id===id)?.parent);
}

module.exports={BACKUP_CATEGORY,CATEGORIES,DEFAULT_TAXONOMY,ROOT_ORDER,prefillEnglish,defaultSectionOrder,normalizeSectionOrder,MEMBER_CATEGORIES,normalizeTaxonomy,legacySubcategory,memberCategory};
