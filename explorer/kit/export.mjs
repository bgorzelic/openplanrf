// Writes one sample site and its predicted 5 GHz field for hero.py: node kit/export.mjs clinic-campus OUT_DIR
import {createProject} from '../src/projects.js';
import {heatmap,floorsOf} from '../src/heatmap.js';
import {smoothField,paintRequirement,reqColor} from '../src/looks.js';
import {cutOpenings,isOutdoorRoom,roomMarks} from '../src/building.js';
import {furnish} from '../src/furnish.js';
import fs from 'fs';
const [scenario='clinic-campus',dir='.']=process.argv.slice(2);
const m=createProject({name:'c',scenario,floors:1,now:1,id:'c'}).model;
const f=floorsOf(m)[0];const r=heatmap(m,undefined,f,{cell:0.5});const k=16,w=r.nx*k/2,h=r.nz*k/2;
const F=smoothField(r,r.bands['5'].primary,w,h);const {px}=paintRequirement('dark',F,w,h,-67,2);
fs.writeFileSync(`${dir}/heat.rgba`,px);
const ap=m.devices.filter(d=>d.type==='ap');
fs.writeFileSync(`${dir}/scene.json`,JSON.stringify({w,h,x0:r.x0,z0:r.z0,W:r.nx*r.cell,D:r.nz*r.cell,rooms:m.rooms.map(q=>({name:q.name,a:q.archetype,f:q.fixture,box:q.box,out:isOutdoorRoom(q),lines:roomMarks(q).filter(x=>x.line).map(x=>x.line),items:furnish(q)})),walls:cutOpenings(m.walls,m.doors),doors:m.doors,aps:ap.map(d=>({id:d.id,pos:d.pos,out:isOutdoorRoom(m.rooms.find(q=>q.name===d.room)??{}),model:d.model})),devs:m.devices.filter(d=>d.type!=='ap').map(d=>({t:d.type,pos:d.pos}))}));
const H=[];for(let y=0.1;y<=3.9;y+=0.38)H.push(+y.toFixed(2));
const vol=new Float32Array(H.length*r.nc);H.forEach((y,i)=>{const q=heatmap(m,undefined,f,{cell:0.5,clientH:y,bands:['5']});vol.set(q.bands['5'].primary,i*r.nc)});
fs.writeFileSync(`${dir}/vol.f32`,Buffer.from(vol.buffer));fs.writeFileSync(`${dir}/vol.json`,JSON.stringify({H,nx:r.nx,nz:r.nz,cell:.5,x0:r.x0,z0:r.z0}));
