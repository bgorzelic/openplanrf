// The standalone Import build does not receive planner transfers.
export function connectPlanner({S, openFile, mpp, record, syncControls, update, applyWalls, runRooms, serializeProject, projectState}) {
  window.addEventListener('message',function connect(e) {
    if (window.parent===window || e.source!==window.parent || e.data!=='openplan-drawing-v1' || !e.ports[0]) return;
    window.removeEventListener('message',connect);
    const port=e.ports[0];
    let sheet, assigned, found;
    port.onmessage=async ({data})=>{
      try {
        if(data.file){
          await openFile(data.file);
          sheet=S.img;
          if(!S.img) throw Error('Cannot open this file. Check the drawing format and try again.');
          port.postMessage({ready:true,cad:!!S.cad,scaled:!!mpp(),count:S.walls.length || S.preview?.walls?.length || 0});
        } else if(data.review){
          if(!S.img) throw Error('Open a drawing first.');
          if(S.cad?.unitAssumed && !data.acceptUnits){port.postMessage({assumed:true});return;}
          if(!mpp() || S.scale===assigned){
            if(sheet!==S.img){
              sheet=S.img;
              port.postMessage({error:'Drawing changed. Confirm the new sheet width or set the scale on the drawing.',reset:true});
              return;
            }
            const d=Number(data.width);
            if(!Number.isFinite(d)||d<=0||d>500) throw Error('Set scale in the drawing or enter the full sheet width in metres.');
            record();
            assigned=S.scale={metresPerPixel:d/S.img.width,points:[[0,0],[S.img.width,0]],distance:d,unit:'m'};
            syncControls(); update();
          }
          if(data.detect && !S.cad && !S.walls.length) applyWalls();
          if(data.detect && (!S.rooms.length || (S.rooms===found && S.scale===assigned)) && S.walls.length) {
            runRooms(); found=S.rooms;
          }
          if(!S.walls.length) throw Error('Trace vector walls or apply a wall layer before review.');
          if(!S.rooms.length) throw Error('Draw a room or detect enclosed rooms before review.');
          const keep=S.embed;
          try {
            S.embed=false;
            port.postMessage({raw:serializeProject(projectState())});
          } finally { S.embed=keep; }
        }
      } catch(err) {port.postMessage({error:err.message});}
    };
  });
}
