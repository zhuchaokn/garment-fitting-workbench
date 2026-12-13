import * as THREE from './three.module.js';

const tetrahedra=[[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];

export function createFormGrid(sampleRow,bounds,step=5.5){
  const [[minX,maxX],[minY,maxY],[minZ,maxZ]]=bounds;
  const nx=Math.ceil((maxX-minX)/step)+1;
  const ny=Math.ceil((maxY-minY)/step)+1;
  const nz=Math.ceil((maxZ-minZ)/step)+1;
  const stride=nx*nz;
  const field=new Float32Array(ny*stride);
  for(let y=0;y<ny;y++){
    const sample=sampleRow(minY+y*step);
    for(let z=0;z<nz;z++){
      const depth=minZ+z*step;
      for(let x=0;x<nx;x++)field[y*stride+z*nx+x]=sample(minX+x*step,depth);
    }
  }
  return {field,step,nx,ny,nz,stride,minX,minY,minZ};
}

// Match the linear field inside the same six tetrahedra used by the mesh.
export function sampleFormGrid(grid){
  const {field,step,nx,ny,nz,stride,minX,minY,minZ}=grid;
  return (x,y,z)=>{
    const gx=(x-minX)/step, gy=(y-minY)/step, gz=(z-minZ)/step;
    const ix=Math.floor(gx), iy=Math.floor(gy), iz=Math.floor(gz);
    if(ix<0||iy<0||iz<0||ix>=nx-1||iy>=ny-1||iz>=nz-1)return Infinity;
    const axes=[[gx-ix,1],[gy-iy,stride],[gz-iz,nx]].sort((a,b)=>b[0]-a[0]);
    const [[a,first],[b,second],[c,third]]=axes;
    const origin=iy*stride+iz*nx+ix;
    return (1-a)*field[origin]+(a-b)*field[origin+first]+
      (b-c)*field[origin+first+second]+c*field[origin+first+second+third];
  };
}

export function buildFormSurface(sampleRow,bounds,step=5.5){
  const {field,nx,ny,nz,stride,minX,minY,minZ}=createFormGrid(sampleRow,bounds,step);
  const sampleCoordinates=index=>[
    minX+(index%nx)*step,
    minY+Math.floor(index/stride)*step,
    minZ+(Math.floor(index/nx)%nz)*step
  ];
  const vertices=[],normals=[],faces=[],edgeIndex=new Map();
  const gradient=index=>[
    field[index+1]-field[index-1],
    field[index+stride]-field[index-stride],
    field[index+nx]-field[index-nx]
  ];
  function edge(a,b){
    const key=Math.min(a,b)*field.length+Math.max(a,b);
    if(edgeIndex.has(key))return edgeIndex.get(key);
    const p=sampleCoordinates(a),q=sampleCoordinates(b);
    const t=field[a]/(field[a]-field[b]);
    const id=vertices.length/3;
    vertices.push(...p.map((value,k)=>value+(q[k]-value)*t));
    const first=gradient(a),last=gradient(b);
    const normal=first.map((value,k)=>value+(last[k]-value)*t);
    const magnitude=Math.hypot(...normal)||1;
    normals.push(...normal.map(value=>value/magnitude));
    edgeIndex.set(key,id);
    return id;
  }
  function triangle(a,b,c,outside){
    const i=a*3,j=b*3,k=c*3;
    const x1=vertices[j]-vertices[i],y1=vertices[j+1]-vertices[i+1],z1=vertices[j+2]-vertices[i+2];
    const x2=vertices[k]-vertices[i],y2=vertices[k+1]-vertices[i+1],z2=vertices[k+2]-vertices[i+2];
    const orientation=(y1*z2-z1*y2)*(outside[0]-vertices[i])+
      (z1*x2-x1*z2)*(outside[1]-vertices[i+1])+(x1*y2-y1*x2)*(outside[2]-vertices[i+2]);
    if(orientation>=0)faces.push(a,b,c);
    else faces.push(a,c,b);
  }

  const delta=[0,1,nx,nx+1,stride,stride+1,stride+nx,stride+nx+1];
  const corners=new Array(8);
  for(let y=0;y<ny-1;y++){
    for(let z=0;z<nz-1;z++){
      for(let x=0;x<nx-1;x++){
        const base=y*stride+z*nx+x;
        let inside=0;
        for(let i=0;i<8;i++){
          corners[i]=base+delta[i];
          if(field[corners[i]]<0)inside++;
        }
        if(inside===0||inside===8)continue;
        for(const tet of tetrahedra){
          const inner=[],outer=[];
          for(const local of tet){
            const i=corners[local];
            (field[i]<0?inner:outer).push(i);
          }
          if(inner.length===0||outer.length===0)continue;
          const outward=sampleCoordinates(outer[0]);
          if(inner.length===2){
            const a=edge(inner[0],outer[0]),b=edge(inner[0],outer[1]);
            const c=edge(inner[1],outer[0]),d=edge(inner[1],outer[1]);
            triangle(a,b,d,outward);
            triangle(a,d,c,outward);
          }else{
            const a=inner.length===1?inner[0]:outer[0];
            const region=inner.length===1?outer:inner;
            triangle(edge(a,region[0]),edge(a,region[1]),edge(a,region[2]),outward);
          }
        }
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setIndex(faces);
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  return geometry;
}
