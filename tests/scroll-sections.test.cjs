'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {CATEGORIES}=require('../articles.cjs');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function fixture(){
 const jumps=[],locations=[],nodes=new Map();
 const state={category:'all',friendshipView:'',query:'музей',format:'Статья',limit:14};
 const scope={state,activeArticle:null,categoryNames:{all:'Все материалы',...CATEGORIES},taxonomyParents:new Map(),friendshipCategories:new Set(['dating','parties','gatherings']),friendshipMember:null,history:{replaceState(a,b,url){locations.push(url);}},window:{scrollTo(options){jumps.push(['home',options]);}},document:{getElementById(id){if(!nodes.has(id))nodes.set(id,{scrollIntoView(options){jumps.push([id,options]);}});return nodes.get(id);}},render(){},$:()=>({value:''})};
 vm.createContext(scope);vm.runInContext(source.slice(source.indexOf('function categorySectionId('),source.indexOf('\nfunction renderFavorites(){')),scope);
 return {scope,state,jumps,locations};
}
test('public categories have dedicated anchors and Friendship categories share a hub and selecting it jumps without changing search',()=>{
 const {scope,state,jumps,locations}=fixture(),ids=new Set();
 for(const category of Object.keys(CATEGORIES)){
  const id=scope.categorySectionId(category);if(ids.has(id))assert.equal(id,'friendships-section');ids.add(id);
  scope.setCategory(category);assert.equal(jumps.at(-1)[0],id);assert.equal(locations.at(-1),`#${id}`);
  assert.equal(state.query,'музей');assert.equal(state.format,'Статья');
 }
 scope.setCategory('friendships');assert.equal(state.category,'dating');assert.equal(locations.at(-1),'#friendships-section');
 scope.setCategory('all');assert.equal(jumps.at(-1)[0],'home');
});
test('category and legacy links resolve to permanent sections without replacing the page',()=>{
 const {scope}=fixture(),calls=[];
 scope.categories=Object.keys(CATEGORIES);scope.location={hash:'#section-science'};scope.$=()=>({open:false});scope.setCategory=id=>calls.push(id);
 vm.runInContext(source.slice(source.indexOf('function openHashArticle(){'),source.indexOf("window.addEventListener('hashchange'")),scope);
 for(const [hash,expected]of [['#section-science','science'],['#calendar-section','calendar'],['#friendships-section','dating'],['#category/culture','culture'],['#category/friendships','friendships'],['#home','all']]){scope.location.hash=hash;scope.openHashArticle();assert.equal(calls.at(-1),expected);}
 const length=calls.length;scope.location.hash='#category/nonexistent';scope.openHashArticle();assert.equal(calls.length,length);
});
