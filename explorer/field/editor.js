import { parseDrawing, makeProject, reopenDrawing, applyDrawing, editWall, MATERIALS } from './drawing/index.js';
import { segmentLossDb } from '../../engine/src/rf.mjs';
import { metalGroups, useAssumptions } from './drawing/substitute.js';
import { pdf, dxf } from './samples.mjs';

const $ = (node,sel) => node.querySelector(sel);
function action(parent,text,fn,style='act'){
  const b=document.createElement('button');
  b.type='button'; b.textContent=text; b.className=style; b.onclick=fn; parent.append(b);
  return b;
}
function sheet() {
  const d=document.createElement('dialog');
  d.className='wf'; d.setAttribute('aria-label','OpenplanRF drawing review');
  d.addEventListener('keydown',e=>e.stopPropagation());
  d.addEventListener('cancel',e=>{e.preventDefault();$(d,'.wf-close')?.click()});
  d.onclose=()=>d.remove();
  document.body.append(d);
  return d;
}
function top(d,step,body,quit){
  d.innerHTML='<div class="wf-top"><div><small>OPENPLANRF  /  FLOOR PLAN</small><strong></strong></div><div class="wf-tools"></div></div><div class="wf-msg" role="status"></div>'+body;
  $(d,'strong').textContent=step;
  action($(d,'.wf-tools'),'Cancel',quit,'wf-close');
  return $(d,'.wf-msg');
}
export function mountIntake(save){
  for(const id of ['pimport','himport']){
    const ref=document.getElementById(id);
    if(!ref) continue;
    ref.textContent='Import floor plan'; ref.title='PNG or JPEG';
    const b=action(ref.parentNode,'Import PDF / CAD',()=>intake(save),'pbtn');
    b.id='wf-'+id; ref.before(b);
  }
}
function intake(save){
  const d=sheet();
  d.classList.add('wf-compact');
  const msg=top(d,'Bring in a floor plan',`
    <div class="wf-start">
      <p>Choose one PDF page, DXF drawing or IFC storey. You can also open saved Import geometry. Convert DWG to DXF first.</p>
      <label class="wf-file">Local drawing
        <input type="file" accept=".pdf,.ifc,.dxf,.json">
      </label>
      <p>Try the two-room clinic with a 20 m sheet width.</p>
      <div class="wf-examples"></div>
      <p>Check the scale and walls before placing APs. The planner saves geometry locally, without the source image.</p>
    </div>`,()=>d.close());
  async function load(file,sample=false){
    if(!file) return;
    try{
      if(file.size>64*1024*1024) throw Error('Use a drawing under 64 MiB.');
      if(/\.json$/i.test(file.name)) return review(d,parseDrawing(await file.text()),save);
      if(!/\.(pdf|ifc|dxf)$/i.test(file.name)) throw Error('Choose a PDF, DXF, IFC or saved Import JSON.');
      msg.textContent='Opening the offline drawing tools…';
      for(const a of d.querySelectorAll('input,.wf-examples button')) a.disabled=true;
      let html;
      const payload=document.getElementById('wf-bundle').textContent;
      if(payload){
        if(!globalThis.DecompressionStream)throw Error('Use a current browser to open offline drawings.');
        const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));
        html=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      }else{
        const res=await fetch('./drawing-tools.txt',{mode:'same-origin',redirect:'error'});
        if(!res.ok)throw Error('Drawing tools are unavailable. Reload the planner and try again.');
        html=await res.text();
        if(!html.includes('openplan-drawing-v1'))throw Error('The drawing tools could not load. Sign in again or use the offline planner.');
      }
      if(!d.open) return;
      d.classList.remove('wf-compact');
      const status=top(d,'01   Check the drawing',`
        <div class="wf-settings"><label>Full sheet width (m) <input type="number" min="0.01" max="500" step="any" placeholder="If unscaled"></label>
          <label><input type="checkbox" checked> Detect missing walls and rooms</label>
          <button class="wf-go" disabled>Review walls →</button></div>
        <iframe sandbox="allow-scripts allow-downloads allow-modals" title="Offline floor plan importer"></iframe>`,
        ()=>{if(confirm('Discard this drawing and any unsaved edits?'))d.close();});
      const frame=$(d,'iframe'),go=$(d,'.wf-go'),width=$(d,'input'),{port1,port2}=new MessageChannel();
      d.addEventListener('close',()=>port1.close(),{once:true});
      status.textContent='Reading '+file.name+'…';
      if(sample && file.name.endsWith('.pdf'))width.value='20';
      frame.onload=()=>{
        frame.onload=null;
        frame.contentWindow.postMessage('openplan-drawing-v1','*',[port2]);
        port1.postMessage({file});
      };
      port1.onmessage=({data})=>{
        go.disabled=false;
        if(data.error){if(data.reset){width.value='';width.parentElement.hidden=false;}status.textContent=data.error;return;}
        if(data.assumed){
          if(confirm('No units were found in the DXF. Use millimetres? Cancel to change the units in the layer panel.')){
            go.disabled=true;port1.postMessage({review:true,acceptUnits:true,detect:$(d,'input[type=checkbox]').checked});
          }
          return;
        }
        if(data.ready){
          width.parentElement.hidden=data.scaled;
          status.textContent=file.name+'  ·  '+data.count+' wall candidates. '+(data.cad?'Check units, layers and storey.':'Set scale with two points below or use the full sheet width.');
        } else if(data.raw){
          try {
            const groups=metalGroups(data.raw);
            const finish=draft=>{review(d,draft,save);port1.close();};
            if(!groups.size){finish(parseDrawing(data.raw));return;}
            const resolver=document.createElement('dialog');
            resolver.className='wf wf-compact';
            const note=top(resolver,'Check metal assemblies','<div class="wf-edit"></div>',()=>resolver.close());
            resolver.onclose=()=>resolver.remove();
            resolver.onkeydown=e=>e.stopPropagation();
            note.textContent='Continuous metal layers have no supported loss estimate. Choose an assumed material for each entire assembly, retaining total thickness. No changes are made to your source.';
            const panel=$(resolver,'.wf-edit'),inputs=new Map();
            for(const [key,group] of groups){
              const label=document.createElement('label'),sel=document.createElement('select');
              label.textContent=group.length+' segments · '+key;
              sel.add(new Option('Choose material…',''));
              for(const m of MATERIALS)sel.add(new Option(m.label,m.id));
              inputs.set(key,sel);label.append(sel);panel.append(label);
            }
            action(panel,'Use assumptions',()=>{
              try{
                const draft=useAssumptions(data.raw,new Map([...inputs].map(([key,s])=>[key,s.value])));
                resolver.close();finish(draft);
              }catch(e){note.textContent=e.message;}
            },'wf-go');
            document.body.append(resolver);resolver.showModal();
          }catch(e){status.textContent=e.message;}
        }
      };
      go.onclick=()=>{ go.disabled=true;port1.postMessage({review:true,width:width.value,detect:$(d,'input[type=checkbox]').checked}); };
      frame.srcdoc=html;
    }catch(e){msg.textContent=e.message; for(const a of d.querySelectorAll('input,.wf-examples button')) a.disabled=false;}
  }
  $(d,'input').onchange=e=>load(e.target.files[0]);
  for(const [ext,fn] of [['PDF',pdf],['DXF',dxf]]) action($(d,'.wf-examples'),'Sample '+ext,()=>load(new File([fn()],'Clinic.'+ext.toLowerCase()),true),'');
  d.showModal();
}
export function mountWalls({getModel,commit,survey}){
  const bar=document.createElement('div');
  bar.className='wf-links';
  document.getElementById('flrlist').before(bar);
  if(getModel().import?.drawing)action(bar,'Edit walls',()=>{
    try{
      const m=getModel(),draft=reopenDrawing(m),d=sheet();
      review(d,draft,v=>{
        if(m!==getModel())throw Error('The model changed. Reopen the wall editor.');
        commit(applyDrawing(m,v),'Edit imported walls');
        const state=document.getElementById('hsave');
        if(state?.dataset.ok==='0')alert('Walls applied in memory only. '+state.title);
      },true);
      d.showModal();
    } catch(e){alert(e.message);}
  });
  action(bar,'Import site survey →',survey);
}

function review(d,draft,save,existing=false){
  d.classList.remove('wf-compact');
  let index=0, start=null, tracing=false, dirty=false, history=[];
  const msg=top(d,existing?'Edit floor geometry':'02   Review walls',`
    <div class="wf-layout">
      <div class="wf-plot"><div class="wf-toolbar"><button>Add wall</button><button>Undo</button><span></span></div>
        <svg xmlns="http://www.w3.org/2000/svg" aria-label="Wall segments in metres" role="img"></svg>
        <p>Tap a wall to edit it. Dimensions use metres from the top left. Room outlines stay fixed.</p>
      </div>
      <div class="wf-edit">
        <label>Project name<input name="project" maxlength="80" required></label>
        <label>Segment<select name="segment"></select></label>
        <form>
          <label>Material<select name="material"></select></label>
          <div class="wf-pair">
            <label>Type<select name="role"></select></label>
            <label>Thickness (m)<input name="thicknessM" type="number" required min="0.000001" max="3" step="any"></label>
          </div>
          <div class="wf-pair wf-pos"></div>
          <output></output>
          <div class="wf-pair"><button type="button">Delete</button><button type="submit">Apply edit</button></div>
        </form>
        <p class="wf-notes"></p>
        <button class="wf-go"></button>
      </div>
    </div>`,()=>{if(!dirty||confirm('Discard these edits?'))d.close();});
  const svg=$(d,'svg'),f=$(d,'form'),name=$(d,'[name=project]'),pick=$(d,'[name=segment]'),go=$(d,'.wf-go');
  const [add,undo]=d.querySelectorAll('.wf-toolbar button');
  const field=k=>f.elements.namedItem(k);
  name.value=draft.source.name.replace(/\.(ifc|pdf|dxf|json)$/i,'');
  name.parentElement.hidden=existing;
  go.textContent=existing?'Apply walls':'Create design →';
  $(d,'.wf-notes').textContent=draft.notes.join(' ');
  for(const {label,id} of MATERIALS)field('material').add(new Option(label,id));
  for(const role of ['wall','door','window','column'])field('role').add(new Option(role,role));
  const keys=['ax','ay','bx','by'];
  keys.forEach((key,i)=>{
    const l=document.createElement('label'),input=document.createElement('input');
    l.textContent=['Start X','Start Y','End X','End Y'][i];
    Object.assign(input,{type:'number',name:key,required:true,min:'0',step:'any',max:String(i%2?draft.height:draft.width)});
    l.append(input);$(f,'.wf-pos').append(l);
  });
  const extent=Math.max(draft.width,draft.height),pad=extent*0.04;
  svg.setAttribute('viewBox',[-pad,-pad,draft.width+2*pad,draft.height+2*pad].join(' '));
  function shape(tag,attrs){
    const node=document.createElementNS(svg.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    svg.append(node);return node;
  }
  function paint(){
    svg.replaceChildren();
    for(const [i,r] of draft.rooms.entries()){
      shape('polygon',{points:r.polygon.map(p=>p.join(',')).join(' '),fill:i%2?'#dcebed':'#e6efea',stroke:'#adc4c9','stroke-width':extent/700});
      const [x,,y,w,,h]=r.box;
      if(Math.min(w,h)>extent*.095){
        const t=shape('text',{x:x+w/2,y:y+h/2,'text-anchor':'middle','font-size':Math.min(extent/40,w/Math.max(4,r.name.length)),fill:'#1f5262'});
        t.textContent=r.name;
      }
    }
    const lines=draft.walls.map(({a,b})=>({x1:a[0],y1:a[1],x2:b[0],y2:b[1],'stroke-linecap':'round'}));
    lines.forEach((line,i)=>shape('line',{...line,stroke:'#263e50','stroke-width':Math.max(extent/220,draft.walls[i].thicknessM)}));
    shape('line',{...lines[index],stroke:'#b84311','stroke-width':extent/73});
    for(const [cx,cy] of [draft.walls[index].a,draft.walls[index].b])
      shape('circle',{cx,cy,r:extent/78,fill:'white',stroke:'#b84311','stroke-width':extent/230});
    lines.forEach((line,i)=>{
      const hit=shape('line',{...line,stroke:'transparent','stroke-width':extent/28,cursor:'pointer'});
      hit.onclick=()=>{if(!tracing && apply())select(i);};
    });
    if(start)shape('circle',{cx:start[0],cy:start[1],r:extent/58,fill:'#066579'});
  }
  const status=()=>{msg.textContent=draft.source.name+'   ·   '+draft.width.toFixed(2)+' × '+draft.height.toFixed(2)+' m   ·   '+draft.rooms.length+' rooms   ·   '+draft.walls.length+' segments';};
  function select(i){
    index=i;tracing=false;start=null;add.textContent='Add wall';undo.disabled=!history.length;
    pick.replaceChildren(...draft.walls.map((a,j)=>new Option((j+1)+' · '+a.role+'   '+(a.layer||a.material),String(j))));
    pick.value=String(index);
    const w=draft.walls[index];
    for(const key of ['material','role'])field(key).value=w[key];
    [...keys,'thicknessM'].forEach((key,j)=>{
      const input=field(key),raw=[...w.a,...w.b,w.thicknessM][j];
      input.value=Math.min(+input.max,Number(raw.toFixed(4))||raw);
      input.title=String(raw);
      input.dataset.display=input.value;
    });
    $(f,'output').textContent='Estimated loss (dB)\n'+['2.4','5','6'].map(b=>b+' GHz   '+segmentLossDb(w,b,{}).toFixed(1)+(w.lossDb[b]==null?' · scaled from 5 GHz':'')).join('\n');
    $(d,'.wf-toolbar span').textContent='Wall '+(index+1)+' / '+draft.walls.length;
    $(f,'button').disabled=draft.walls.length===1;
    status();paint();
  }
  function remember(){history.push(draft.walls.slice());if(history.length>30)history.shift();dirty=true;}
  function apply(){
    if(!f.reportValidity())return false;
    try{
      const w=draft.walls[index];
      const precise=k=>field(k).value===field(k).dataset.display ? Number(field(k).title) : field(k).valueAsNumber;
      const [ax,ay,bx,by]=keys.map(precise);
      const next=editWall(w,{a:[ax,ay],b:[bx,by],material:field('material').value,
        role:field('role').value,thicknessM:precise('thicknessM')});
      if(JSON.stringify(next)!==JSON.stringify(w)){remember();draft.walls[index]=next;}
      select(index);return true;
    }catch(e){msg.textContent=e.message;return false;}
  }
  f.onsubmit=e=>{e.preventDefault();apply();};
  f.oninput=()=>{dirty=true;$(f,'output').textContent='Apply edit to update loss.';};
  pick.onchange=()=>{const i=+pick.value;if(apply())select(i);else pick.value=String(index);};
  $(f,'button').onclick=()=>{remember();draft.walls.splice(index,1);select(Math.max(0,index-1));};
  undo.onclick=()=>{draft.walls=history.pop();select(Math.min(index,draft.walls.length-1));};
  add.onclick=()=>{
    if(tracing)return select(index);
    if(!apply())return;
    tracing=true; add.textContent='Stop drawing';msg.textContent='Tap the first endpoint on the plan.';
  };
  svg.onclick=e=>{
    if(!tracing)return;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    if(p.x<0||p.y<0||p.x>draft.width||p.y>draft.height){msg.textContent='Choose a point within the sheet.';return;}
    const end=[p.x,p.y];
    if(!start){start=end;msg.textContent='Tap the second endpoint.';paint();return;}
    try{
      const w=editWall({}, {id:'added-'+crypto.getRandomValues(new Uint32Array(2)).join('-'),a:start,b:end});
      remember();draft.walls.push(w);select(draft.walls.length-1);
    }catch(err){msg.textContent=err.message;}
  };
  go.onclick=()=>{
    if(tracing){msg.textContent='Finish the new wall or stop drawing before saving.';return;}
    if(!existing && !name.reportValidity() || !apply())return;
    try{if(save(existing?draft:makeProject(draft,name.value))!==false)d.close();}
    catch(e){msg.textContent=e.message;}
  };
  select(0);
}
