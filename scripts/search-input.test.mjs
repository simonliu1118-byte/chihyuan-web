import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("every search box is the shared SearchInput, so each one can be cleared",()=>{
 const raw=readdirSync(new URL("../src",import.meta.url),{recursive:true}).filter(f=>f.endsWith(".tsx")&&/type="search"/.test(read("src/"+f))).map(f=>f.replaceAll("\\","/")).sort();
 assert.deepEqual(raw,["ui/OrderingSourcePicker.tsx","ui/forms/SearchInput.tsx"]);
});

test("the clear button shows only with text, empties the box and keeps focus; the browser's own X is hidden",()=>{
 const source=read("src/ui/forms/SearchInput.tsx");
 assert.match(source,/\{value && !input\.disabled \? <button type="button" className="cy-search-clear" aria-label="清空搜尋"/);
 assert.match(source,/onChange\(""\); box\.current\?\.focus\(\)/);
 assert.match(read("src/ui/forms/search-input.css"),/::-webkit-search-cancel-button \{ display: none; \}/);
});
