import * as THREE from './three.module.js';
import pattern from './pattern-data.js';
import {plaidUv} from './materials.js';

const point=(array,id)=>array.subarray(id*3,id*3+3);

export function createCollarFinish(parent,texture){
  const group=new THREE.Group();
  parent.add(group);
  const fabric=new THREE.MeshStandardMaterial({map:texture,roughness:.78,side:THREE.DoubleSide});
  const lining=new THREE.MeshStandardMaterial({map:texture,color:0xc6c8d4,roughness:.92,side:THREE.DoubleSide});
  const edge=new THREE.MeshStandardMaterial({map:texture,color:0xdae0ec,roughness:.7,side:THREE.DoubleSide});
  const center=pattern.marks.collars;
  const opposite=new Map();
  for(const [i,id] of center[1].middle.entries()){
    const pair=center[-1].middle[i];
    opposite.set(id,pair);opposite.set(pair,id);
  }

  const parts=[1,-1].map(side=>{
    const marks=center[side];
    const panel=pattern.panels.find(panel=>panel.side===side&&pattern.vertices[panel.tri[0]][2]===3);
    const ids=[...new Set(panel.tri)];
    const index=new Map(ids.map((id,i)=>[id,i]));
    const rim=marks.point.concat(marks.outer.slice(1));
    const attached=new Set(marks.base);
    const count=ids.length;
    const positions=new Float32Array((count*2+rim.length)*3);
    const uv=new Float32Array((count*2+rim.length)*2);
    const thicknessMap=ids.map((id,i)=>{
      const [x,y]=pattern.vertices[id];
      uv.set(plaidUv(x,y),2*i);uv.set(plaidUv(x,y),2*(i+count));
      if(attached.has(id))return {base:id,amount:0};
      let base=marks.base[0],nearest=Infinity;
      for(const other of marks.base){
        const [bx,by]=pattern.vertices[other];
        const distance=Math.hypot(bx-x,by-y);
        if(distance<nearest){nearest=distance;base=other;}
      }
      return {base,amount:Math.min(1,nearest/18)};
    });
    const geometry=new THREE.BufferGeometry();
    const triangles=[];
    for(let layer=0;layer<2;layer++){
      const start=triangles.length;
      for(let i=0;i<panel.tri.length;i+=3){
        const [a,b,c]=panel.tri.slice(i,i+3).map(id=>index.get(id)+layer*count);
        triangles.push(a,(layer===0)===(side===1)?c:b,(layer===0)===(side===1)?b:c);
      }
      geometry.addGroup(start,triangles.length-start,layer);
    }
    const start=triangles.length;
    for(const [i,id] of rim.entries()){
      uv.set(plaidUv(...pattern.vertices[id].slice(0,2)),(count*2+i)*2);
      if(i===0)continue;
      const a=index.get(rim[i-1]),b=index.get(id);
      const c=count*2+i-1,d=c+1;
      triangles.push(a,c,b,b,c,d,c,a+count,d,d,a+count,b+count);
    }
    geometry.addGroup(start,triangles.length-start,2);
    geometry.setIndex(triangles);
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    const mesh=new THREE.Mesh(geometry,[fabric,lining,edge]);
    mesh.frustumCulled=false;
    mesh.castShadow=mesh.receiveShadow=true;
    group.add(mesh);
    return {side,ids,index,positions,thicknessMap,rim,mesh};
  });
  const normal=new THREE.Vector3(),other=new THREE.Vector3(),centerPoint=new THREE.Vector3(),bevel=new THREE.Vector3();
  function update(points,normals,thickness,visible){
    group.visible=visible;
    if(!visible)return;
    const half=Math.min(4.2,.82*thickness+.28);
    for(const part of parts){
      const {side,ids,index,positions,thicknessMap,rim,mesh}=part;
      const count=ids.length;
      for(const [i,id] of ids.entries()){
        normal.fromArray(normals,id*3).multiplyScalar(-side);
        if(opposite.has(id))normal.sub(other.fromArray(normals,opposite.get(id)*3).multiplyScalar(-side));
        normal.normalize();
        const [x,y,z]=point(points,id);
        const distance=half*thicknessMap[i].amount;
        positions.set([x+normal.x*distance,y+normal.y*distance,z+normal.z*distance],i*3);
        positions.set([x-normal.x*distance,y-normal.y*distance,z-normal.z*distance],(i+count)*3);
      }
      for(const [i,id] of rim.entries()){
        const at=index.get(id),{base,amount}=thicknessMap[at];
        centerPoint.fromArray(points,id*3);
        normal.fromArray(positions,at*3).sub(other.fromArray(positions,(at+count)*3)).normalize();
        bevel.copy(centerPoint).sub(other.fromArray(points,base*3));
        bevel.addScaledVector(normal,-bevel.dot(normal)).normalize();
        if(opposite.has(id))bevel.x=0;
        centerPoint.addScaledVector(bevel,half*.55*amount).toArray(positions,(2*count+i)*3);
      }
      mesh.geometry.attributes.position.needsUpdate=true;
      mesh.geometry.computeVertexNormals();
    }
  }
  return {update};
}
