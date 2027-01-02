// A steel stud cavity must not be calculated as a continuous metal slab.
import { MATERIALS, parseDrawing } from './index.js';

export function metalGroups(raw) {
  const groups = new Map();
  if(raw?.source?.kind !== 'ifc' || !Array.isArray(raw.walls) || raw.walls.length>1000)return groups;
  for(const wall of raw.walls){
    if(wall?.material!=='metal' && !(Array.isArray(wall?.layers)&&wall.layers.some(l=>l?.material==='metal')))continue;
    const key=wall.layers?.length ? wall.layers.map(l=>l.material+' '+Math.round(l.thicknessM*1000)+' mm').join(' / ') : 'metal';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(wall);
  }
  return groups;
}

export function useAssumptions(raw, choices) {
  const changed=structuredClone(raw), notes=[];
  for(const [key,group] of metalGroups(changed)){
    const material=choices.get(key);
    if(!MATERIALS.some(m=>m.id===material))throw Error('Choose a replacement material for each flagged assembly.');
    for(const wall of group){
      delete wall.layers;
      delete wall.lossModel;
      wall.material=material;
    }
    notes.push('IFC assumption for '+group.length+' segments. Replaced '+key+' with '+material+'.');
  }
  const draft=parseDrawing(changed);
  draft.notes.push(...notes);
  return draft;
}
