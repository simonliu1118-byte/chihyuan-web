import test from 'node:test';import assert from 'node:assert/strict';
import {splitItemNameTag} from '../shared/item-name-tag.ts';
test('only whitelisted leading <tags> become tags; data text is untouched',()=>{
 assert.deepEqual(splitItemNameTag('<停售>勤達 PVC無粉手套(M)'),{tag:'停售',kind:'ended',rest:'勤達 PVC無粉手套(M)'});
 assert.equal(splitItemNameTag('<最後1支/暫缺>艾條').kind,'lastFew');
 assert.equal(splitItemNameTag('<最後一批>精油').kind,'lastFew');
 assert.equal(splitItemNameTag('<改版>經絡圖').kind,'changed');
 assert.equal(splitItemNameTag('<特訂>針灸針').kind,'special');
 // a book title, not a tag
 assert.deepEqual(splitItemNameTag('<輔行訣五臟用藥法要>解讀'),{tag:null,kind:null,rest:'<輔行訣五臟用藥法要>解讀'});
 // only at the very start; nothing after the tag keeps the original
 assert.equal(splitItemNameTag('手套<停售>').tag,null);
 assert.equal(splitItemNameTag('<停售>').tag,null);
 assert.equal(splitItemNameTag(null).rest,'');
});
import {readFileSync} from 'node:fs';
test('立即更新 refreshes the item detail in the background without blanking',()=>{
 const s=readFileSync('src/runtime/modules/ItemOperationalPage.tsx','utf8');
 assert.match(s,/loadingDetail && selected\?\.id !== selectedId \? \(/);
 assert.match(s,/setSelected\(current => current\?\.id === selectedId \? current : null\)/);
});
