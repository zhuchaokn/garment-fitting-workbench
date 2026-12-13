import {createClothStepper} from './cloth-solver.js';
import {createBodyCollision} from './body-collision.js';
import {createFormDistance} from './mannequin.js';

const key=(x,y)=>Math.round(x*10000)+':'+Math.round(y*10000);
const cell=12;
const cellKey=(x,y)=>x+':'+y;
const blend=value=>Math.max(0,Math.min(1,value));

function railStitches(a,b,panels,inverseMass){
  function bind([id,rail]){
    const panel=panels.get(id);
    return rail.map(([t,x,y])=>{
      const vertex=panel.vertices.get(key(x,y));
      if(vertex===undefined)throw new Error('Sewn vertex missing from '+id);
      return [t,vertex+panel.start];
    });
  }
  const left=bind(a),right=bind(b);
  const stops=[...new Set([...left,...right].map(([t])=>Math.round(t*1e7)/1e7))].sort((a,b)=>a-b);
  const at=(rail,t)=>{
    let i=1;
    while(i<rail.length-1 && rail[i][0]<t)i++;
    const [from,x]=rail[i-1], [to,y]=rail[i];
    const w=blend((t-from)/(to-from));
    return [[x,1-w],[y,w]];
  };
  return stops.flatMap(t=>{
    const weights=new Map();
    for(const [index,w] of at(left,t))weights.set(index,(weights.get(index)||0)-w);
    for(const [index,w] of at(right,t))weights.set(index,(weights.get(index)||0)+w);
    const terms=[...weights].filter(([,w])=>Math.abs(w)>1e-7);
    const mass=terms.reduce((sum,[i,w])=>sum+w*w*inverseMass[i],0);
    if(!mass)return [];
    return [terms.map(([i,w])=>[i*3,w,w*inverseMass[i]/mass])];
  });
}

function preparePanel(mesh,start){
  const geometry=mesh.geometry;
  const paper=geometry.attributes.paper;
  const index=geometry.index.array;
  const vertices=new Map();
  const cells=new Map();
  for(let i=0;i<paper.count;i++)vertices.set(key(paper.getX(i),paper.getY(i)),i);
  for(let i=0;i<index.length;i+=3){
    const triangle=[index[i],index[i+1],index[i+2]];
    const xs=triangle.map(j=>paper.getX(j)),ys=triangle.map(j=>paper.getY(j));
    for(let x=Math.floor(Math.min(...xs)/cell);x<=Math.floor(Math.max(...xs)/cell);x++){
      for(let y=Math.floor(Math.min(...ys)/cell);y<=Math.floor(Math.max(...ys)/cell);y++){
        const k=cellKey(x,y);
        if(!cells.has(k))cells.set(k,[]);
        cells.get(k).push(triangle);
      }
    }
  }
  return {geometry,paper,index,vertices,cells,start};
}

export function simulateShell(shells,seams,form,pose,guide){
  const panels=new Map();
  let count=0;
  for(const [id,{mesh}] of shells){
    const panel=preparePanel(mesh,count);
    panels.set(id,panel);
    count+=panel.paper.count;
  }
  const initial=new Float32Array(count*3);
  const inverseMass=new Float32Array(count);
  const guidance=new Float64Array(count);
  const sleeveVertices=new Uint8Array(count);
  const stretch=[],bends=[];
  for(const [id,panel] of panels){
    const {geometry,paper,index,start}=panel;
    initial.set(geometry.attributes.position.array,start*3);
    const sleeve=id.endsWith(':sleeve');
    for(let i=0;i<paper.count;i++){
      const y=paper.getY(i),x=paper.getX(i);
      inverseMass[start+i]=sleeve?.85:1;
      sleeveVertices[start+i]=Number(sleeve);
      guidance[start+i]=guide(id,x,y);
    }
    const pairs=new Map();
    const distance=(a,b)=>Math.hypot(paper.getX(a)-paper.getX(b),paper.getY(a)-paper.getY(b));
    for(let k=0;k<index.length;k+=3){
      const face=[index[k],index[k+1],index[k+2]];
      for(let edge=0;edge<3;edge++){
        const a=face[edge],b=face[(edge+1)%3],opposite=face[(edge+2)%3];
        const k=Math.min(a,b)+':'+Math.max(a,b);
        if(pairs.has(k)){
          const other=pairs.get(k);
          const rest=distance(other,opposite);
          if(rest>.1)bends.push([start+other,start+opposite,rest,.23]);
        }else{
          pairs.set(k,opposite);
          const rest=distance(a,b);
          if(rest>.0001){
            const along=Math.abs(paper.getY(a)-paper.getY(b))/rest;
            const across=Math.abs(paper.getX(a)-paper.getX(b))/rest;
            stretch.push([start+a,start+b,rest,.70+.21*along**4+.17*across**4]);
          }
        }
      }
    }
  }
  const stitches=seams.flatMap(([a,b])=>railStitches(a,b,panels,inverseMass));
  const position=initial.slice();
  const collide=createBodyCollision(form,pose,3.2);
  const scale=form.height/980;
  const surfaceDistance=createFormDistance(form,pose);
  function clearShoulders(){
    for(let i=0;i<count;i++){
      const at=i*3;
      const x=position[at],y=position[at+1],z=position[at+2];
      if(y<705*scale||y>817*scale)continue;
      const plane=surfaceDistance(y);
      const gap=3.5-plane(x,z);
      if(gap<=0)continue;
      const nx=plane(x+.5,z)-plane(x-.5,z);
      const ny=surfaceDistance(y+.5)(x,z)-surfaceDistance(y-.5)(x,z);
      const nz=plane(x,z+.5)-plane(x,z-.5);
      const normal=Math.hypot(nx,ny,nz);
      if(normal<.0001)continue;
      const correction=Math.min(7,gap)/normal;
      position[at]+=nx*correction;
      position[at+1]+=ny*correction;
      position[at+2]+=nz*correction;
    }
  }

  function sew(reverse=false){
    for(let n=0;n<stitches.length;n++){
      const terms=stitches[reverse?stitches.length-1-n:n];
      for(let axis=0;axis<3;axis++){
        let delta=0;
        for(const [i,w] of terms)delta+=position[i+axis]*w;
        for(const [i,,w] of terms)position[i+axis]-=delta*w*.93;
      }
    }
  }

  const step=createClothStepper({position,initial,inverseMass,stretch,bends,
    hold:i=>guidance[i],
    projectConstraints(){
      for(let i=0;i<count;i++)collide(position,i,Boolean(sleeveVertices[i]));
      clearShoulders();
      sew();
      sew(true);
    }
  });

  function closeSeams(){
    // Match the sampled stitch lines after settling, including rails with
    // different vertex spacing on the two sides of the same seam.
    for(let i=0;i<32;i++){
      if(i<20)clearShoulders();
      sew(i%2===1);
    }
  }

  function sample(id,x,y,seed){
    const {vertices,start,cells,paper}=panels.get(id);
    const vertex=vertices.get(key(x,y));
    if(vertex!==undefined)return Array.from(position.subarray((start+vertex)*3,(start+vertex+1)*3));
    const candidates=cells.get(cellKey(Math.floor(x/cell),Math.floor(y/cell)))??[];
    for(const [a,b,c] of candidates){
      const ax=paper.getX(a),ay=paper.getY(a);
      const bx=paper.getX(b)-ax,by=paper.getY(b)-ay,cx=paper.getX(c)-ax,cy=paper.getY(c)-ay;
      const area=bx*cy-by*cx;
      if(Math.abs(area)<1e-8)continue;
      const u=((x-ax)*cy-(y-ay)*cx)/area;
      const v=(bx*(y-ay)-by*(x-ax))/area;
      if(Math.min(u,v,1-u-v)<-.0001)continue;
      return [0,1,2].map(i=>position[(start+a)*3+i]*(1-u-v)+position[(start+b)*3+i]*u+position[(start+c)*3+i]*v);
    }
    let nearest=0;
    let best=Infinity;
    for(let i=0;i<paper.count;i++){
      const distance=(x-paper.getX(i))**2+(y-paper.getY(i))**2;
      if(distance<best){best=distance;nearest=i;}
    }
    return seed.map((value,axis)=>value+position[(start+nearest)*3+axis]-initial[(start+nearest)*3+axis]);
  }

  function update(){
    for(const {geometry,start,paper} of panels.values()){
      const attribute=geometry.attributes.position;
      attribute.array.set(position.subarray(start*3,(start+paper.count)*3));
      attribute.needsUpdate=true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
  }
  function useSnapshot(snapshot){
    for(const [id,{paper}] of panels){
      const values=snapshot?.[id];
      if(!Array.isArray(values)||values.length!==paper.count*3||!values.every(Number.isFinite)){
        throw new Error('Offline shell does not match the paper mesh: '+id);
      }
    }
    for(const [id,{start}] of panels)position.set(snapshot[id],start*3);
    update();
  }

  return {step,sample,update,closeSeams,useSnapshot};
}
