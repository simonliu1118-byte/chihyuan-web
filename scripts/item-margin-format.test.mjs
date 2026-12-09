import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
async function compiled(path){const r=await build({entryPoints:[path],bundle:true,write:false,platform:'node',format:'esm'});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {formatMargin,formatMoney,formatPercent,isNegativeAmount}=await compiled('src/runtime/modules/item/margin-format.ts');

test('a margin value is 「$1.53（1.16%）」: amount then full-width parentheses, no spaces',()=>{
 assert.equal(formatMargin('1.53','1.16'),'$1.53（1.16%）');
 assert.equal(formatMargin('1234567.5','10'),'$1,234,567.5（10%）');
 assert.equal(formatMargin('0.00','0.00'),'$0.00（0.00%）');
});
test('negative values use the minus sign on both amount and rate',()=>{
 assert.equal(formatMargin('-1.12','-0.85'),'−$1.12（−0.85%）');
 assert.equal(formatMoney('-1443'),'−$1,443');
 assert.equal(formatPercent('-4.20'),'−4.20%');
 assert.equal(isNegativeAmount('-0.00'),false);assert.equal(isNegativeAmount('-0.01'),true);assert.equal(isNegativeAmount('5'),false);
});
test('missing data renders as a dash; a missing rate keeps the amount',()=>{
 assert.equal(formatMargin(null,null),'—');assert.equal(formatMargin('',' '),'—');
 assert.equal(formatMargin('3.00',null),'$3.00（—）');assert.equal(formatMoney(null),'—');assert.equal(formatPercent(undefined),'—');
});
