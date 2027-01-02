// The same two-room floor on a 20 × 12 m sheet. No site or customer data.
const edges = [[12,12,488,12],[488,12,488,288],[488,288,12,288],[12,288,12,12],[280,12,280,288]];
export function pdf() {
  const stream = '0 G 4 w\n' + edges.map(([x,y,a,b])=>[x,y,'m',a,b,'l S'].join(' ')).join('\n')+'\n';
  let out = '%PDF-1.4\n', refs = '0000000000 65535 f \n';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 500 300] /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];
  objs.forEach((o,i)=>{ refs+=String(out.length).padStart(10,'0')+' 00000 n \n';out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'; });
  return out+'xref\n0 5\n'+refs+'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+out.length+'\n%%EOF\n';
}
export function dxf() {
  const lines=edges.map(([x,y,a,b])=>[0,'LINE',8,'A-WALL',10,x*40,20,y*40,11,a*40,21,b*40]);
  return [0,'SECTION',2,'HEADER',9,'$INSUNITS',70,4,0,'ENDSEC',0,'SECTION',2,'ENTITIES',
    ...lines.flat(),0,'ENDSEC',0,'EOF',''].join('\n');
}
