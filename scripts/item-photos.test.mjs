import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
import {botCenterFixture} from "./test-support/bot-center-fixture.mjs";
const load=async entry=>{const out=await build({entryPoints:[entry],bundle:true,write:false,platform:"node",format:"esm"});
 return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"))};
const {handleBusinessApiRoute}=await load("worker/http/business-api-routes.ts");
const {exportPortableBackup,restoreIntoEmptyDatabase}=await load("scripts/test-support/portable-backup.ts");
const photo=await load("shared/item-photo.ts");
const {itemPhotoInputError,remainingPhotoSlots,takePhotoFiles,movePhoto,photoMetaText}=await load("src/runtime/modules/item/item-photo-image.ts");
const {describePhotoChange}=await load("worker/item/item-photos.ts");

/** The smallest JPEG the server's strict reader accepts: SOI, SOF0 with the size, EOI. */
const jpeg=(w,h)=>Uint8Array.of(255,216,255,192,0,17,8,h>>8,h&255,w>>8,w&255,3,1,17,0,2,17,1,3,17,1,255,217);
const bucket=()=>{const objects=new Map();return {objects,
 async put(key,bytes){objects.set(key,new Uint8Array(bytes))},async get(key){const v=objects.get(key);return v?{body:new Blob([v]).stream()}:null},
 async delete(keys){for(const k of [keys].flat())objects.delete(k)}}};
const cookie="cyweb_identity_session=cyid_"+"a".repeat(64);
function setup(role="SUPER_ADMIN",{grant=false,files=bucket()}={}){
 const f=botCenterFixture(role);
 f.sql.exec("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES(1,'A001','合成商品','個','t','t')");
 if(grant)f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ITEMS',1,'t',1)").run();
 const env={...f.env,ITEM_FILES:files};
 const send=(path,init={})=>handleBusinessApiRoute(new Request("https://acceptance.test/api/business/items/1/photos"+path,{...init,headers:{cookie,...(init.headers??{})}}),env,"req-photo");
 const put=async(previous,slots,uploads={})=>{const form=new FormData();
  for(const [name,[w,h]] of Object.entries(uploads)){form.append(name,new Blob([jpeg(w,h)],{type:"image/jpeg"}),name+".jpg");form.append(name+"-thumb",new Blob([jpeg(Math.min(w,320),Math.min(h,320))],{type:"image/jpeg"}),name+"-t.jpg")}
  form.append("manifest",JSON.stringify({previous,slots}));return send("",{method:"PUT",body:form})};
 const ids=()=>f.sql.prepare("SELECT file_id FROM item_photos WHERE item_id=1 ORDER BY position").all().map(r=>r.file_id);
 return {...f,env,files,send,put,ids};
}

test("resize targets: long side 1080 for the photo, 320 for the thumbnail, never enlarged",()=>{
 assert.deepEqual(photo.photoTargetSize(4000,3000),{width:1080,height:810});
 assert.deepEqual(photo.photoTargetSize(3000,6000),{width:540,height:1080});
 assert.deepEqual(photo.photoThumbSize(4000,3000),{width:320,height:240});
 assert.deepEqual(photo.photoTargetSize(500,400),{width:500,height:400});
 assert.deepEqual(photo.photoThumbSize(200,100),{width:200,height:100});
 assert.equal(photo.ITEM_PHOTO_MAX,3);
 assert.match(itemPhotoInputError({type:"application/pdf",size:1}),/圖片/);
 assert.match(itemPhotoInputError({type:"image/png",size:21*1024*1024}),/20 MB/);
 assert.equal(itemPhotoInputError({type:"image/webp",size:1024}),null);
 assert.throws(()=>photo.fitLongSide(0,5,10));
});

test("permission: ITEMS read lists and serves photos, ITEMS also required to save; others get 403",async t=>{
 const denied=setup("USER");t.after(()=>denied.sql.close());
 assert.equal((await denied.send("")).status,403);
 assert.equal((await denied.put([],[])).status,403);
 const user=setup("USER",{grant:true});t.after(()=>user.sql.close());
 assert.equal((await user.send("")).status,200);
 const saved=await user.put([],[{upload:"u0"}],{u0:[1080,720]});
 assert.equal(saved.status,200);
 const [first]=(await saved.json()).data.photos;
 assert.equal(first.position,1);assert.equal(first.createdByName,"合成同事");
 assert.equal((await denied.send("/"+first.id)).status,403);
 assert.equal((await user.send("/"+first.id)).headers.get("content-type"),"image/jpeg");
 assert.equal((await user.send("/"+first.id+"/thumb")).status,200);
 assert.equal((await user.send("/"+"0".repeat(8)+"-0000-0000-0000-"+"0".repeat(12))).status,404);
});

test("one set per item: max 3, position uniqueness, cover is position 1, reorder, replace and remove clean up R2",async t=>{
 const f=setup();t.after(()=>f.sql.close());
 let r=await f.put([],[{upload:"u0"},{upload:"u1"},{upload:"u2"}],{u0:[1080,810],u1:[800,600],u2:[300,300]});
 assert.equal(r.status,200);
 let ids=f.ids();assert.equal(ids.length,3);
 assert.equal(f.files.objects.size,6);
 assert.ok(f.files.objects.has("items/1/"+ids[0]+".jpg")&&f.files.objects.has("items/1/"+ids[0]+"-thumb.jpg"));
 const row=f.sql.prepare("SELECT width,height FROM item_photos WHERE position=1").get();
 assert.deepEqual({...row},{width:1080,height:810});
 // a fourth photo is refused and nothing changes
 assert.equal((await f.put(ids,[{id:ids[0]},{id:ids[1]},{id:ids[2]},{upload:"u0"}],{u0:[10,10]})).status,400);
 assert.deepEqual(f.ids(),ids);assert.equal(f.files.objects.size,6);
 // the database itself keeps (item, position) unique and positions within 1-3
 assert.throws(()=>f.sql.prepare("INSERT INTO item_photos VALUES(1,1,?,1,1,1,1,'t',1,'')").run("f".repeat(36)));
 assert.throws(()=>f.sql.exec("INSERT INTO item_photos VALUES(1,4,'"+"e".repeat(36)+"',1,1,1,1,'t',1,'')"));
 // reorder: the third photo becomes the cover
 r=await f.put(ids,[{id:ids[2]},{id:ids[0]},{id:ids[1]}]);
 assert.equal(r.status,200);assert.deepEqual(f.ids(),[ids[2],ids[0],ids[1]]);assert.equal(f.files.objects.size,6);
 // replace the middle one, remove the last: the old objects go after the commit
 const before=f.ids();
 r=await f.put(before,[{id:before[0]},{upload:"u0"}],{u0:[640,480]});
 assert.equal(r.status,200);
 const after=f.ids();assert.equal(after.length,2);assert.equal(after[0],before[0]);assert.notEqual(after[1],before[1]);
 assert.deepEqual([...f.files.objects.keys()].sort(),after.flatMap(id=>["items/1/"+id+".jpg","items/1/"+id+"-thumb.jpg"]).sort());
 // remove all
 assert.equal((await f.put(after,[])).status,200);
 assert.equal(f.files.objects.size,0);assert.deepEqual(f.ids(),[]);
 // non JPEG body is refused and leaves no object behind
 const form=new FormData();form.append("u0",new Blob([Uint8Array.of(1,2,3)],{type:"image/jpeg"}),"x.jpg");form.append("u0-thumb",new Blob([Uint8Array.of(1)],{type:"image/jpeg"}),"y.jpg");
 form.append("manifest",JSON.stringify({previous:[],slots:[{upload:"u0"}]}));
 assert.equal((await f.send("",{method:"PUT",body:form})).status,400);assert.equal(f.files.objects.size,0);
});

test("previous-id conflict check and audit entries",async t=>{
 const f=setup();t.after(()=>f.sql.close());
 await f.put([],[{upload:"u0"}],{u0:[100,100]});
 const [first]=f.ids();
 // a stale editor still thinks the item has no photo
 assert.equal((await f.put([],[{upload:"u0"}],{u0:[100,100]})).status,409);
 assert.deepEqual(f.ids(),[first]);
 await f.put([first],[{upload:"u0"},{id:first}],{u0:[90,90]});
 const [cover,second]=f.ids();assert.equal(second,first);
 await f.put([cover,second],[{id:second},{id:cover}]);
 await f.put([second,cover],[{id:second}]);
 const actions=f.sql.prepare("SELECT after_json FROM audit_events WHERE action='item.photos_changed' ORDER BY id").all().map(r=>JSON.parse(r.after_json));
 assert.deepEqual(actions.map(a=>[a.added,a.replaced,a.removed,a.reordered,a.count]),[[1,0,0,false,1],[1,0,0,false,2],[0,0,0,true,2],[0,0,1,false,1]]);
 // an unchanged save writes nothing
 const count=f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='item.photos_changed'").get().n;
 await f.put([second],[{id:second}]);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='item.photos_changed'").get().n,count);
 assert.deepEqual({...describePhotoChange(["a","b"],[{upload:"u0"},{id:"b"}])},{added:0,replaced:1,removed:0,reordered:false,count:2});
});

test("backup carries photo metadata only and restores it; bytes stay in R2",async t=>{
 const f=setup();t.after(()=>f.sql.close());
 await f.put([],[{upload:"u0"},{upload:"u1"}],{u0:[1080,720],u1:[400,300]});
 const bundle=await exportPortableBackup(f.db,{workspaceScope:"synthetic",appVersion:"0.33.46"});
 const manifest=JSON.parse(new TextDecoder().decode(bundle.manifestBytes));
 assert.equal(manifest.schemaMigration,"0132_member_navigation_orders");
 const dump=JSON.stringify(manifest)+[...Object.values(bundle)].map(v=>v instanceof Uint8Array?"":JSON.stringify(v)).join("");
 assert.doesNotMatch(dump,/ffd8|JFIF/i);
 const restore=botCenterFixture("SUPER_ADMIN",false,{seedMember:false});t.after(()=>restore.sql.close());
 await restoreIntoEmptyDatabase(restore.db,bundle,"synthetic");
 const rows=restore.sql.prepare("SELECT position,file_id,width,height FROM item_photos ORDER BY position").all();
 assert.deepEqual(rows.map(r=>r.file_id),f.ids());assert.equal(rows[0].width,1080);
});

test("deploy wiring: separate ITEM_FILES binding, never HR_FILES; UI wiring for box, editor and dialog",()=>{
 const worker=readFileSync("worker/http/business-api-routes.ts","utf8");
 assert.match(worker,/env\.ITEM_FILES/);assert.doesNotMatch(readFileSync("worker/item/item-photos.ts","utf8"),/HR_FILES/);
 const sheet=readFileSync("src/runtime/modules/item/ItemSheet.tsx","utf8");
 assert.match(sheet,/label="商品照片" className="photo"/);
 assert.ok(sheet.indexOf('className="desc"')<sheet.indexOf('label="商品照片"'),"photo column comes after 商品描述");
 const css=readFileSync("src/runtime/modules/item/item-photo.css","utf8")+readFileSync("src/runtime/modules/item/item-sheet.css","utf8");
 assert.match(css,/\.cy-item-cell\.photo\{grid-column:6;grid-row:1\/span 5\}/);
 assert.match(css,/calc\(30em \+ 20px\)\) 166px/);
 assert.match(css,/width:146px;height:146px/);
 const ui=readFileSync("src/runtime/modules/item/ItemPhotos.tsx","utf8");
 assert.doesNotMatch(ui,/設為封面/);assert.match(ui,/刪除這張/);assert.match(ui,/上傳/);
 assert.match(ui,/\.jpg"\}>下載<|download=\{itemNo/);assert.match(ui,/title=\{itemNo \+ "｜" \+ name\}/);
 assert.match(ui,/上傳：/);assert.doesNotMatch(ui,/關閉/);
 const page=readFileSync("src/runtime/modules/ItemOperationalPage.tsx","utf8");
 assert.match(page,/photos\.commit\(selected\.id\)/);assert.match(page,/photos\.discard\(\)/);
 const image=readFileSync("src/runtime/modules/item/item-photo-image.ts","utf8");
 assert.match(image,/imageOrientation: "from-image"/);
});
test("photo box shows the whole photo (contain), never cropped",()=>{
 const css=readFileSync("src/runtime/modules/item/item-photo.css","utf8");
 assert.match(css,/\.cy-item-photo-box img\{[^}]*object-fit:contain/);
 assert.doesNotMatch(css,/\.cy-item-photo-box img\{[^}]*object-fit:cover/);
});

test("multi-select limit: 3 free slots with none, 2 with one, 1 with two, 0 when full; extra files are cut with a Chinese notice",()=>{
 assert.deepEqual([0,1,2,3,4].map(n=>remainingPhotoSlots(n)),[3,2,1,0,0]);
 const files=["a","b","c","d","e"];
 assert.deepEqual(takePhotoFiles(files,0),{accepted:["a","b","c"],notice:"最多 3 張，已加入前 3 張"});
 assert.deepEqual(takePhotoFiles(files,1),{accepted:["a","b"],notice:"最多 3 張，已加入前 2 張"});
 assert.deepEqual(takePhotoFiles(files,2),{accepted:["a"],notice:"最多 3 張，已加入前 1 張"});
 assert.deepEqual(takePhotoFiles(files,3),{accepted:[],notice:"最多 3 張，已加入前 0 張"});
 assert.deepEqual(takePhotoFiles(["a","b"],1),{accepted:["a","b"].slice(0,2),notice:null});
 assert.deepEqual(takePhotoFiles(["a","b"],2),{accepted:["a"],notice:"最多 3 張，已加入前 1 張"});
});
test("reorder: dragging a tile onto another moves it there, index 0 is the cover",()=>{
 assert.deepEqual(movePhoto(["a","b","c"],2,0),["c","a","b"]);
 assert.deepEqual(movePhoto(["a","b","c"],0,2),["b","c","a"]);
 assert.deepEqual(movePhoto(["a","b","c"],1,2),["a","c","b"]);
 assert.deepEqual(movePhoto(["a","b","c"],1,1),["a","b","c"]);
 assert.deepEqual(movePhoto(["a","b"],0,5),["a","b"]);
});
test("dialog footer meta uses ｜ and the position sits between ‹ › under the image",()=>{
 assert.equal(photoMetaText({width:306,height:171,bytes:7000},"2026/12/15 上傳：劉建昌"),"306×171｜7 KB｜2026/12/15 上傳：劉建昌");
 assert.equal(photoMetaText({width:10,height:10,bytes:1},"待儲存"),"10×10｜1 KB｜待儲存");
 const ui=readFileSync("src/runtime/modules/item/ItemPhotos.tsx","utf8");
 assert.match(ui,/photoMetaText\(view/);
 const nav=ui.slice(ui.indexOf('className="cy-item-photo-nav"'));
 assert.match(nav,/<Stepper label="切換照片" previousLabel="上一張" nextLabel="下一張"[\s\S]*?>\{index \+ 1\}\/\{views\.length\}<\/Stepper>/);
 assert.match(ui,/views\.length > 1 \? <div className="cy-item-photo-nav"/);
});
test("view layout: one large square plus the other photos as small squares; thumbnails open the dialog at their photo",()=>{
 const ui=readFileSync("src/runtime/modules/item/ItemPhotos.tsx","utf8");
 const css=readFileSync("src/runtime/modules/item/item-photo.css","utf8");
 assert.match(ui,/cy-item-photo-tile large/);assert.match(ui,/cy-item-photo-small-row/);
 assert.match(ui,/filter\(entry => entry\.index !== at\)/);
 assert.match(ui,/onClick=\{\(\) => setOpen\(at\)\}/);assert.match(ui,/onClick=\{\(\) => setOpen\(index\)\}/);
 assert.match(ui,/start=\{open\}/);assert.match(ui,/上一張/);assert.match(ui,/>—</);
 assert.match(css,/\.cy-item-photo-tile\.large\{width:146px;height:146px\}/);
 assert.match(css,/\.cy-item-photo-tile\.small \.cy-item-photo-box\{width:70px;height:70px/);
 assert.match(css,/\.cy-item-photo-small-row\{display:flex;gap:6px\}/);
});
test("edit wiring: delete icon on hover (always on touch), click replaces, drag reorders, multi upload limited to free slots",()=>{
 const ui=readFileSync("src/runtime/modules/item/ItemPhotos.tsx","utf8");
 const css=readFileSync("src/runtime/modules/item/item-photo.css","utf8");
 assert.match(ui,/tone="danger" icon=\{Icons\.remove\} label="刪除這張"/);
 assert.match(css,/\.cy-item-photo-tile:hover \.cy-item-photo-del/);assert.match(css,/@media\(hover:none\),\(max-width:820px\)\{\.cy-item-photo-del\{opacity:1\}\}/);
 assert.match(ui,/replaceInput\.current\?\.click\(\)/);assert.match(ui,/release\(next\[replaceAt\.current\]\)/);
 assert.match(ui,/draggable=\{!busy\}/);assert.match(ui,/movePhoto\(slots, dragFrom, i\)/);assert.doesNotMatch(ui,/>封面</);
 assert.match(ui,/type="file" accept="image\/\*" multiple/);assert.match(ui,/disabled=\{busy \|\| room === 0\}/);
 assert.match(ui,/takePhotoFiles\(files, slots\.length\)/);assert.match(ui,/event\.dataTransfer\.files/);
 assert.doesNotMatch(ui,/cy-item-photo-tools|setIndex\(at/);
});

/** 最小的 hook 執行環境：state、effect、ref 依順序記，直到沒有新的 state 為止。 */
async function photoHook(){
 const out=await build({entryPoints:["src/runtime/modules/item/useItemPhotos.ts"],bundle:true,write:false,platform:"node",format:"esm",plugins:[{name:"stub",setup(b){
  b.onResolve({filter:/^react$|item-photo-client$/},a=>({path:a.path,namespace:"stub"}));
  b.onLoad({filter:/.*/,namespace:"stub"},a=>({contents:a.path==="react"?"module.exports=globalThis.photoReact":"module.exports=globalThis.photoApi",loader:"js"}))}}]});
 const cells=[];let at=0,dirty=false,queue=[],args=[7,undefined],api;const puts=[];
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
 globalThis.photoReact={useState:init=>{const i=at++;cells[i]??={v:init};return [cells[i].v,n=>{const v=typeof n==="function"?n(cells[i].v):n;if(!Object.is(v,cells[i].v)){cells[i].v=v;dirty=true}}]},
  useRef:init=>cells[at++]??=({current:init}),useCallback:fn=>{at++;return fn},
  useEffect:(fn,deps)=>{const i=at++;if(!same(cells[i]?.deps,deps)){queue.push(()=>{cells[i]?.off?.();cells[i]={deps,off:fn()}})}}};
 globalThis.photoApi={saveItemPhotos:async(id,previous,slots)=>{puts.push({id,previous,slots});return slots.map((s,i)=>s.id?{id:s.id}:{id:"n"+i})}};
 const {useItemPhotos}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text+"\n//"+Math.random()).toString("base64"));
 const render=()=>{for(let n=0;n<20;n++){at=0;dirty=false;queue=[];api=useItemPhotos(...args);queue.forEach(run=>run());if(!dirty)return api}throw Error("loop")};
 return {puts,render,at:(...next)=>{args=next;return render()}};
}
const list=ids=>ids.map(id=>({id}));
test("saving before the photos arrive never touches them; only a real edit sends anything",async t=>{
 t.after(()=>{delete globalThis.photoReact;delete globalThis.photoApi});
 const h=await photoHook();let p=h.at(7,undefined);
 p.begin();p=h.render();assert.equal(p.slots,null,"還沒有清單就沒有可以改的照片");
 await p.commit(7);assert.deepEqual(h.puts,[],"清單來之前存檔不動照片");
 p=h.at(7,list(["a","b"]));assert.equal(p.slots.length,2,"有清單才開始編輯");assert.equal(p.changed,false);
 await p.commit(7);assert.deepEqual(h.puts,[],"沒改照片就不送");
 p.setSlots(p.slots.slice(1));p=h.render();await p.commit(7);assert.deepEqual(h.puts,[{id:7,previous:["a","b"],slots:[{id:"b"}]}]);
 p=h.render();assert.deepEqual(p.stored,[{id:"b"}],"商品重讀前先顯示剛存的照片");await p.commit(7);assert.equal(h.puts.length,1,"其他欄位存檔失敗後再存，不重送照片");
 // 編輯途中商品重讀，別人改過照片：沒改就不送，有改以開始編輯時為準，由伺服器擋下。
 p=h.at(7,list(["b","c"]));assert.equal(p.changed,false);assert.equal(p.stored.length,2);
 p.setSlots([]);p=h.render();await p.commit(7);assert.deepEqual(h.puts[1],{id:7,previous:["b"],slots:[]});
});
test("switching items never carries photos over",async t=>{
 t.after(()=>{delete globalThis.photoReact;delete globalThis.photoApi});
 const h=await photoHook();let p=h.at(8,list(["x"]));p.begin();p=h.render();assert.equal(p.slots.length,1);
 p=h.at(9,[]);assert.equal(p.slots,null);p.setSlots([]);p=h.render();await p.commit(9);assert.deepEqual(h.puts,[]);
});
test("the item detail carries its photo list, in order",async t=>{
 const f=setup("SUPER_ADMIN");t.after(()=>f.close?.());
 await f.put([],[{upload:"u0"},{upload:"u1"}],{u0:[40,30],u1:[30,40]});
 const res=await handleBusinessApiRoute(new Request("https://acceptance.test/api/business/items/1",{headers:{cookie}}),f.env,"req-d");
 assert.deepEqual((await res.json()).data.photos.map(x=>[x.id,x.position,x.width]),f.ids().map((id,i)=>[id,i+1,[40,30][i]]));
});
test("修改紀錄 lists photo changes in words",async t=>{
 const f=setup("SUPER_ADMIN");t.after(()=>f.close?.());
 await f.put([],[{upload:"u0"},{upload:"u1"}],{u0:[40,30],u1:[30,40]});await f.put(f.ids(),[]);
 const res=await handleBusinessApiRoute(new Request("https://acceptance.test/api/business/items/1/price-history",{headers:{cookie}}),f.env,"req-h");
 assert.deepEqual((await res.json()).data.map(r=>r.after),[{"商品照片":"移除 2 張，共 0 張"},{"商品照片":"新增 2 張，共 2 張"}]);
});
