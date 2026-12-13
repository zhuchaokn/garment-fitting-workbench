import * as THREE from './three.module.js';
import {project} from '../project.js';
import {createFormDistance,createMannequin} from './mannequin.js';
import {body,makeSleeve,setSeedForm,openJacketGuide} from './shell-seed.js';
import {simulateShell} from './shell-drape.js';
import data from './barn-data.js';

const key=(x,y)=>Math.round(x*1e4)+':'+Math.round(y*1e4);

function selectForm(formId,pose){
  const form=formId==='reference'?project.mannequin:project.mannequinPresets.find(item=>item.id===formId);
  if(!form||!['rest','lift'].includes(pose))throw new Error('Unknown mannequin or pose');
  return form;
}

export function sceneInput(formId,pose){
  const form=selectForm(formId,pose);
  setSeedForm(form,pose);
  const panels={}, nodes=new Map(), seams=[];
  let start=0;
  for(const side of [-1,1]){
    const sleeve=makeSleeve(side,pose);
    for(const part of ['front','back','sleeve']){
      const id=side+':'+part;
      const coords=data.mesh[part], index=[], positions=[], paper=[], members=new Map();
      for(let i=0;i<coords.length;i+=2){
        const x=coords[i],y=coords[i+1],k=key(x,y);
        if(!members.has(k)){
          members.set(k,positions.length/3);
          positions.push(...(part==='sleeve'?sleeve(x,y):body(x,y,side,part==='back')));
          paper.push(x,y);
        }
        index.push(members.get(k));
      }
      panels[id]={positions,index,paper};
      nodes.set(id,{start,members});
      start+=members.size;
    }
  }
  // Use the same assembled, settled shell as the starting point for the
  // second solver. Both views retain identical panel topology and paper UVs.
  const shell=new Map();
  for(const [id,panel] of Object.entries(panels)){
    const geometry=new THREE.BufferGeometry();
    geometry.setIndex(panel.index);
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(panel.positions,3));
    geometry.setAttribute('paper',new THREE.Float32BufferAttribute(panel.paper,2));
    shell.set(id,{mesh:new THREE.Mesh(geometry)});
  }
  const drape=simulateShell(shell,data.shellSeams,form,pose,openJacketGuide);
  for(let step=0;step<72;step++)drape.step();
  drape.closeSeams();
  drape.update();
  for(const [id,{mesh}] of shell){
    panels[id].positions=Array.from(mesh.geometry.attributes.position.array);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  // Join existing boundary vertices for Blender. Match both ways
  // by normalized seam distance when the two panels have different sampling.
  const seen=new Set();
  for(const [a,b] of data.shellSeams){
    for(const [[id,rail],[mateId,mates]] of [[a,b],[b,a]]){
      const left=nodes.get(id),right=nodes.get(mateId);
      for(const [t,x,y] of rail){
        const [,mx,my]=mates.reduce((best,current)=>Math.abs(current[0]-t)<Math.abs(best[0]-t)?current:best);
        const li=left.members.get(key(x,y)),ri=right.members.get(key(mx,my));
        if(li===undefined||ri===undefined)throw new Error('Missing stitch vertex');
        const i=left.start+li,j=right.start+ri;
        const edge=Math.min(i,j)+':'+Math.max(i,j);
        if(i!==j&&!seen.has(edge)){seen.add(edge);seams.push([i,j]);}
      }
    }
  }
  const formMesh=createMannequin(new THREE.Scene());
  formMesh.rebuild(form,pose);
  const geometry=formMesh.group.children[0].geometry;
  return {panels,seams,collider:{
    positions:Array.from(geometry.attributes.position.array),index:Array.from(geometry.index.array)
  }};
}


export function inspectFit(formId,pose,mesh,snapshot){
  const bodyDistance=createFormDistance(selectForm(formId,pose),pose);
  function inspect(positions,index){
    let inside=0,count=0,depth=0;
    function sample(x,y,z){
      const d=bodyDistance(y)(x,z);
      if(d < -2)inside++;
      depth=Math.max(depth,-d);
      count++;
    }
    for(let i=0;i<positions.length;i+=3)sample(...positions.slice(i,i+3));
    for(let i=0;i<index.length;i+=3){
      const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3;
      sample((positions[a]+positions[b]+positions[c])/3,
             (positions[a+1]+positions[b+1]+positions[c+1])/3,
             (positions[a+2]+positions[b+2]+positions[c+2])/3);
    }
    return {penetrationRate:inside/count,maxPenetrationMm:depth,samples:count};
  }
  const rows=[];
  for(const [id,panel] of Object.entries(mesh)){
    const positions=snapshot?.[id];
    if(!Array.isArray(positions)||positions.length!==panel.positions.length||!positions.every(Number.isFinite)){
      throw new Error('Offline pose does not match '+id);
    }
    rows.push({id,baseline:inspect(panel.positions,panel.index),offline:inspect(positions,panel.index)});
  }
  return rows;
}
