// Writes every floor of the hospital campus sample and its predicted 5 GHz field for campus.py: node kit/export-campus.mjs OUT_DIR
import {createProject} from '../src/projects.js';
import {heatmap,floorsOf} from '../src/heatmap.js';
import {smoothField,paintRequirement} from '../src/looks.js';
import {cutOpenings,isOutdoorRoom,roomMarks} from '../src/building.js';
import {furnish} from '../src/furnish.js';
import fs from 'fs';
const dir=process.argv[2]??'.',m=createProject({name:'c',scenario:'hospital-campus',now:1,id:'c'}).model;fs.mkdirSync(dir,{recursive:true});
const floors=floorsOf(m).map(f=>{const r=heatmap(m,undefined,f,{cell:.5}),k=12,w=r.nx*k/2,h=r.nz*k/2,{px}=paintRequirement('dark',smoothField(r,r.bands['5'].primary,w,h),w,h,-67,2);
  fs.writeFileSync(`${dir}/heat${f.floor}.rgba`,px);return{f:f.floor,w,h,x0:r.x0,z0:r.z0,W:r.nx*r.cell,D:r.nz*r.cell}});
const {floor_h}=m.campuses.N.buildings.A,own=(x)=>x.floor;
fs.writeFileSync(`${dir}/scene.json`,JSON.stringify({floorH:floor_h,floors,...floors[0],
  rooms:m.rooms.map(q=>({name:q.name,a:q.archetype,f:q.fixture,floor:own(q),box:q.box,out:isOutdoorRoom(q),lines:roomMarks(q).filter(x=>x.line).map(x=>x.line),items:furnish(q)})),
  walls:cutOpenings(m.walls,m.doors),aps:m.devices.filter(d=>d.type==='ap').map(d=>({id:d.id,pos:d.pos,floor:d.floor,out:isOutdoorRoom(m.rooms.find(q=>q.name===d.room)??{})}))}));
console.log(floors.map(f=>`${f.f}: ${f.w}x${f.h}`).join('  '));
