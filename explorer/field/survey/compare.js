import { metrics } from '../../../engine/src/calibrate.mjs';

export function groupedErrors(points) {
  const worst = new Map();
  for (const p of points) {
    const key = p.x + ',' + p.y;
    if (!worst.has(key) || Math.abs(p.error)>Math.abs(worst.get(key).error)) worst.set(key,p);
  }
  return [...worst.values()];
}

export function compareWalk(data,scope,floor) {
  const dlg=document.createElement('dialog');
  dlg.className='wf walk-comparison';
  dlg.setAttribute('aria-label','Survey error by location');
  dlg.innerHTML=`<div class="wf-top"><div><small>OPENPLANRF  /  SITE SURVEY</small><strong>Predicted vs measured</strong></div><button type="button">Close</button></div>
  <div class="wf-msg"></div><div class="wc-grid">
  <div class="wc-map"><svg role="img" aria-label="Largest signal error at each measured position"></svg>
  <p>Each position shows its largest absolute error. Dark diamonds mark access points.</p></div>
  <div class="wf-edit"><label>Access point<select></select></label>
  <label>Frequency<select><option value="">All bands</option></select></label>
  <div class="wc-stats" aria-live="polite"></div>
  <div class="wc-legend"><span>● Within 5 dB</span><span>▲ Over by &gt; 5 dB</span><span>▼ Under by &gt; 5 dB</span></div>
  <p>Bias is prediction minus reading. A negative value means the model underestimated signal strength on average.</p>
  <p>These filters affect the chart only. Review fit uses the full set of matched readings.</p></div></div>`;
  dlg.onkeydown=e=>e.stopPropagation();
  dlg.querySelector('button').onclick=()=>dlg.close();
  dlg.onclose=()=>dlg.remove();
  const [ap,band]=dlg.querySelectorAll('select');
  ap.add(new Option('All mapped APs',''));
  for(const id of new Set(data.points.map(p=>p.ap)))ap.add(new Option(id,id));
  for(const b of new Set(data.points.map(p=>p.band)))band.add(new Option(b+' GHz',b));
  const {x0,y0,x1,y1,rooms,aps}=scope,svg=dlg.querySelector('svg');
  const unit=Math.max(x1-x0,y1-y0)/100;
  svg.setAttribute('viewBox',[x0-4*unit,y0-4*unit,x1-x0+8*unit,y1-y0+8*unit].join(' '));
  function add(tag,attrs,caption){
    const node=document.createElementNS(svg.namespaceURI,tag);
    for(const [key,v] of Object.entries(attrs))node.setAttribute(key,v);
    if(caption){ const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=caption;node.append(title); }
    svg.append(node);
  }
  function render(){
    const rows=data.points.filter(p=>(!ap.value||p.ap===ap.value)&&(!band.value||p.band===band.value));
    const spots=groupedErrors(rows),stats=metrics(rows.map(p=>p.predicted),rows.map(p=>p.rssi));
    dlg.querySelector('.wf-msg').textContent=(data.simulated?'Simulation':'Field data')+' · Uncalibrated baseline · '+rows.length.toLocaleString('en-US')+' readings · '+spots.length+' positions';
    svg.replaceChildren();
    for(const r of rooms){
      const [x,,z,w,,h]=r.box;
      add('polygon',{points:(r.polygon||[[x,z],[x+w,z],[x+w,z+h],[x,z+h]]).map(v=>v.join(',')).join(' '),fill:'#fafbf7',stroke:'#54737e','stroke-width':unit*.28});
    }
    const size=unit*Math.max(.38,Math.min(1.55,17/Math.sqrt(spots.length||1)));
    for(const p of spots){
      const {x,y,error}=p,sign=Math.sign(error),msg=p.ap+' · '+p.band+' GHz · '+error.toFixed(1)+' dB';
      if(Math.abs(error)<=5)add('circle',{cx:x,cy:y,r:size*.68,fill:'#13756e'},msg);
      else add('polygon',{points:[[x,y-sign*size],[x-size,y+sign*size*.8],[x+size,y+sign*size*.8]].map(v=>v.join(',')).join(' '),fill:error>0?'#b04117':'#5245a2'},msg);
    }
    for(const a of aps)if(a.floor===floor.floor&&(!ap.value||ap.value===a.id)){
      const [x,,y]=a.pos;
      add('rect',{x:x-1.2*unit,y:y-1.2*unit,width:unit*2.4,height:unit*2.4,fill:'#102836',stroke:'#fff','stroke-width':unit*.35,transform:'rotate(45 '+x+' '+y+')'},a.id);
    }
    const out=dlg.querySelector('.wc-stats');out.replaceChildren();
    if(!stats.n){out.textContent='No readings for this combination.';return;}
    for(const [label,v] of [['RMSE',stats.rmse],['Mean absolute error',stats.mae],['Bias',stats.bias],['Within 5 dB',null]]){
      const row=document.createElement('div'),value=document.createElement('b');
      value.textContent=v===null?Math.round(stats.within5*100)+'%':v.toFixed(2)+' dB';
      row.append(label,value);out.append(row);
    }
  }
  ap.onchange=band.onchange=render;
  render();document.body.append(dlg);dlg.showModal();return dlg;
}
