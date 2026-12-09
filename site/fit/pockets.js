import * as THREE from './three.module.js';
import data from './pattern-data.js';
import {plaidUv} from './materials.js';

export function createPockets(group, texture) {
  const parts=[];
  const outlineMat=new THREE.LineBasicMaterial({color:0xf1d7a7,transparent:true,opacity:.8});
  const edgeMat=new THREE.LineBasicMaterial({color:0x223352,transparent:true,opacity:.62});
  const snapMat=new THREE.MeshStandardMaterial({color:0x426fcb,roughness:.49,metalness:.15});
  const snapGeometry=new THREE.SphereGeometry(1,18,12);
  const normal=new THREE.Vector3();
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  const markPosition=new THREE.Vector3(),markNormal=new THREE.Vector3();
  const samplePosition=new THREE.Vector3();
  const fabrics=[0xd9e0ee,0xcdd9ec,0x9daccc].map(color=>new THREE.MeshStandardMaterial({
    color,map:texture,roughness:.92,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1
  }));
  const solids=[0x779887,0xe1b079,0x7fa8d2].map(color=>new THREE.MeshStandardMaterial({color,roughness:.9,side:THREE.DoubleSide}));

  function template(source,x,y){
    for(let i=0;i<source.length;i+=3){
      const ids=source.slice(i,i+3);
      const [[ax,ay],[bx,by],[cx,cy]]=ids.map(id=>data.vertices[id]);
      const denom=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(Math.abs(denom)<.001)continue;
      const u=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/denom;
      const v=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/denom;
      const w=1-u-v;
      if(Math.min(u,v,w)>-.0001)return {ids,weights:[u,v,w]};
    }
    // Reference points never exceed their front pattern outline.
    throw new Error('Accessory lies outside front pattern: '+x+', '+y);
  }
  function follow(host,positions,point,outward){
    const {ids,weights}=host;
    a.fromArray(positions,ids[0]*3);b.fromArray(positions,ids[1]*3);c.fromArray(positions,ids[2]*3);
    point.copy(a).multiplyScalar(weights[0]).addScaledVector(b,weights[1]).addScaledVector(c,weights[2]);
    outward.subVectors(b,a).cross(c.sub(a)).normalize();
    if(outward.z<0)outward.negate();
  }

  for(const side of [1,-1]){
    const front=data.panels.find(p=>p.side===side&&p.role==='front');
    for(const [kind,source] of data.accessories.entries()){
      if(source.role==='chest'&&side<0)continue;
      const frontHosts=source.points.map(([x,y])=>template(front.tri,x,y));
      const geometry=new THREE.BufferGeometry();
      const positions=new Float32Array(source.points.length*3);
      const uv=new Float32Array(source.points.length*2);
      source.points.forEach(([x,y],i)=>{
        if(source.role==='chest'){
          const dx=x-source.snap[0],dy=y-source.snap[1];
          // Align the plaid with the slanted chest tab's grain.
          x=source.snap[0]+dx*.92-dy*.39;
          y=source.snap[1]+dx*.39+dy*.92;
        }
        uv.set(plaidUv(x,y),i*2);
      });
      geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
      geometry.setIndex(source.tri);
      const piece=new THREE.Mesh(geometry,fabrics[kind]);
      piece.userData.name=(side===1?'左':'右')+source.name;
      piece.frustumCulled=false;
      group.add(piece);
      const edgeGeometry=new THREE.BufferGeometry();
      const edgePositions=new Float32Array(source.outline.length*3);
      edgeGeometry.setAttribute('position',new THREE.BufferAttribute(edgePositions,3).setUsage(THREE.DynamicDrawUsage));
      const edge=new THREE.Line(edgeGeometry,edgeMat);
      edge.frustumCulled=false;
      group.add(edge);
      let snap=null;
      if(kind>0){
        snap=new THREE.Mesh(snapGeometry,snapMat);snap.scale.set(5.4,5.4,2.5);group.add(snap);
      }
      parts.push({source,frontHosts,positions,piece,edge,edgePositions,snap,support:source.snap?template(front.tri,...source.snap):null,kind});
    }
  }
  const engage=new THREE.Vector3(0,0,1);
  function update(frontPositions,thickness,mode){
    for(const item of parts){
      const {positions,source,kind,piece,edge,edgePositions,snap}=item;
      for(let i=0;i<item.frontHosts.length;i++){
        follow(item.frontHosts[i],frontPositions,samplePosition,normal);
        const [,,distance]=source.points[i];
        const bulge=kind===0?Math.min(distance*.12,3.8):kind===1?Math.min(2.2+distance*.10,5):Math.min(distance*.09,1.2);
        samplePosition.addScaledVector(normal,1.0+thickness*(kind===1?.74:.36)+bulge);
        if(kind===2)samplePosition.z+=3;
        samplePosition.toArray(positions,i*3);
      }
      piece.geometry.attributes.position.needsUpdate=true;
      piece.geometry.computeVertexNormals();
      piece.geometry.computeBoundingSphere();
      piece.material=mode==='fabric'?fabrics[kind]:solids[kind];
      source.outline.forEach((id,i)=>edgePositions.set(positions.subarray(id*3,id*3+3),i*3));
      edge.geometry.attributes.position.needsUpdate=true;
      edge.material=mode==='fabric'?edgeMat:outlineMat;
      if(snap){
        follow(item.support,frontPositions,markPosition,markNormal);
        snap.position.copy(markPosition).addScaledVector(markNormal,(kind===1?5.3:2.8)+thickness*.74);
        if(kind===2)snap.position.z+=5;
        snap.quaternion.setFromUnitVectors(engage,markNormal);
      }
    }
  }
  return {update,meshes:parts.map(item=>item.piece)};
}
