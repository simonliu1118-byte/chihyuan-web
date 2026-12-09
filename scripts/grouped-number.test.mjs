import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const entry=`import {renderToStaticMarkup} from 'react-dom/server';import {createElement as h} from 'react';import {GroupedNumber,GroupedText,digitGroups} from './src/ui/primitives/GroupedNumber.tsx';
export const number=(value,prefix)=>renderToStaticMarkup(h(GroupedNumber,{value,prefix}));export const text=value=>renderToStaticMarkup(h(GroupedText,{text:value}));export {digitGroups};`;
const folder=mkdtempSync('node_modules/.grouped-number-');let api;
try{
 await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,outfile:folder+'/api.mjs',platform:'node',format:'esm',packages:'external',loader:{'.css':'empty'}});
 api=await import(pathToFileURL(process.cwd()+'/'+folder+'/api.mjs'));
}finally{rmSync(folder,{recursive:true,force:true})}
const {number,text,digitGroups}=api;
// Copy keeps real text only: ::before content is not part of textContent.
const plain=html=>html.replace(/<[^>]+>/g,'');
const g=n=>'<span class="cy-gn-g">'+n+'</span>';

test('integer part is split into 3-digit groups; only groups after the first carry the CSS comma',()=>{
 assert.deepEqual(digitGroups('1234567'),['1','234','567']);assert.deepEqual(digitGroups('12'),['12']);assert.deepEqual(digitGroups('1000'),['1','000']);
 assert.equal(number('1234567.5'),'<span class="cy-gn"><span>1</span>'+g('234')+g('567')+'.5</span>');
 assert.equal(plain(number('1234567.50','$')),'$1234567.50','copied text has no commas');
 assert.equal(number('-1234'),'<span class="cy-gn">-<span>1</span>'+g('234')+'</span>');
 assert.equal(number('999'),'<span class="cy-gn"><span>999</span></span>');
});
test('non-numeric input is untouched',()=>{
 for(const v of ['','—','12a','1,234','$5','0123 4']) assert.equal(number(v),v);
 assert.equal(number(null),'');
});
test('free text groups every number and leaves the rest, including the minus and parentheses, as real text',()=>{
 assert.equal(plain(text('−$1,234.50（5.20%）')),'−$1234.50（5.20%）');
 assert.ok(text('−$1,234.50（5.20%）').includes(g('234')+'.50'));
 assert.equal(text('滿 $600 折 $20'),'滿 $<span class="cy-gn"><span>600</span></span> 折 $<span class="cy-gn"><span>20</span></span>');
});
