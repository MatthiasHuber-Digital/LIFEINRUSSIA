'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function clickFixture(){
 const calls=[];let click;
 const scope={document:{addEventListener(type,handler){if(type==='click')click=handler;}},openEvent:id=>calls.push(['article',id]),setCategory:id=>calls.push(['category',id])};
 vm.createContext(scope);vm.runInContext(source.slice(source.indexOf("document.addEventListener('click',async event=>{"),source.indexOf("document.addEventListener('keydown',event=>")),scope);
 return {calls,async dispatch({tagName='A',dataset={event:'test-article'},...modifiers}={}){let prevented=false;const target={tagName,dataset};await click({target:{closest:()=>target},button:0,preventDefault(){prevented=true;},...modifiers});return prevented;}};
}
test('article image hyperlinks open the popup on a plain click, while modified and middle clicks keep native link navigation',async()=>{
 const f=clickFixture();assert.equal(await f.dispatch(),true);assert.deepEqual(f.calls,[['article','test-article']]);
 for(const modifier of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1}]){f.calls.length=0;assert.equal(await f.dispatch(modifier),false);assert.deepEqual(f.calls,[]);}
 assert.equal(await f.dispatch({tagName:'BUTTON'}),true);assert.deepEqual(f.calls,[['article','test-article']]);
});
test('section image links retain native hash navigation while existing category buttons still filter immediately',async()=>{
 const f=clickFixture();assert.equal(await f.dispatch({dataset:{category:'culture'}}),false);assert.deepEqual(f.calls,[]);
 assert.equal(await f.dispatch({tagName:'BUTTON',dataset:{category:'culture'}}),false);assert.deepEqual(f.calls,[['category','culture']]);
});
test('article and section hyperlinks resolve their destinations when opened directly in a new tab',()=>{
 const calls=[];const scope={location:{hash:'#category/culture'},categoryNames:{culture:'Культура'},$:()=>({open:false}),openEvent:id=>calls.push(['article',id]),setCategory:id=>calls.push(['category',id])};vm.createContext(scope);
 vm.runInContext(source.slice(source.indexOf('function openHashArticle(){'),source.indexOf("window.addEventListener('hashchange'")),scope);
 scope.openHashArticle();assert.deepEqual(calls,[['category','culture']]);scope.location.hash='#article/travel-top10-moscow';scope.openHashArticle();assert.deepEqual(calls[1],['article','travel-top10-moscow']);
 calls.length=0;scope.location.hash='#category/nonexistent';scope.openHashArticle();assert.deepEqual(calls,[]);
});
test('popup gallery photographs link to their own article permalink and preserve carousel controls',()=>{
 const {render}=require('../assets/article-gallery.js');
 const html=render({id:'travel-top10-moscow',title:'Moscow',images:[{image:'assets/travel/moscow.jpg'},{image:'assets/travel/moscow-basil.jpg'}]});
 assert.ok(html.includes('class="article-gallery-link" href="#article/travel-top10-moscow"'));assert.ok(html.includes('data-gallery-step="1"'));assert.ok(html.includes('data-gallery-index="1"'));
});
