import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectPlanner } from '../src/planner-bridge.js';

test('embedded importer trusts only its parent port and resubmits the corrected sheet scale', async t=>{
  const parent={}, port={postMessage:m=>messages.push(m)}, messages=[];
  let listener;
  globalThis.window={parent,addEventListener:(kind,fn)=>{listener=fn;},removeEventListener:()=>{}};
  t.after(()=>{delete globalThis.window;});
  const S={img:{width:1000},walls:[{}],rooms:[{}],scale:{},embed:true};
  const noop=()=>{};
  connectPlanner({S,openFile:noop,record:noop,syncControls:noop,update:noop,mpp:()=>S.scale.metresPerPixel,
    serializeProject:o=>o,projectState:()=>({scale:S.scale.metresPerPixel,embed:S.embed})});
  const ev={source:{},ports:[port],data:'openplan-drawing-v1'};
  listener(ev); assert.equal(port.onmessage,undefined);
  listener({...ev,source:parent});
  await port.onmessage({data:{file:{}}});
  for(const width of [450,20]) {
    await port.onmessage({data:{review:true,width}});
    assert.deepEqual(messages.at(-1).raw,{scale:width/1000,embed:false});
    assert.equal(S.embed,true);
  }
  S.img={width:700}; S.scale={};
  await port.onmessage({data:{review:true,width:20}});
  assert.equal(messages.at(-1).reset,true);
});
