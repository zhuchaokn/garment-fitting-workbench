import * as THREE from './three.module.js';
import {arm,armRadius,createTorso,createShoulderContour,makeProfile} from './body-form.js';
import {buildFormSurface,createFormGrid,sampleFormGrid} from './form-surface.js';

const headProfile=makeProfile([
  [833,8,13,14],[839,27,31,16],[850,40,42,12],[864,49,49,8],[882,55,54,4],
  [907,58,55,0],[930,54,51,-3],[951,45,42,-3],[965,31,29,-2],[976,14,14,-2],[980,.2,.2,-2]
]);
const handProfile=makeProfile([[365,19,19],[374,16,14],[386,16,12],[397,12,9],[405,7,6],[408,.2,.2]]);
const legProfile=makeProfile([
  [6,45,22,30,24],[14,45,23,36,25],[30,45,19,34,17],[50,45,16,17,0],
  [79,45,17,19,-4],[122,44,19,22,-4],[180,43,22,25,-5],[232,42,25,27,-4],
  [284,42,29,33,-3],[333,41,33,37,-2],[379,40,37,42,0],[419,39,42,48,0],[454,38,42,50,-1]
]);

function smoothUnion(a,b,blend){
  const contact=Math.max(0,blend-Math.abs(a-b))/blend;
  return Math.min(a,b)-contact*contact*blend*.25;
}

function ovalDistance(x,z,rx,rz){
  return (Math.sqrt((x/rx)**2+(z/rz)**2)-1)*Math.min(rx,rz);
}

function armDistance(x,y,z,shape){
  const dx=x-shape.shoulder[0],dy=y-shape.shoulder[1];
  const axial=dx*shape.dx+dy*shape.dy;
  const sample=Math.max(shape.start,Math.min(shape.end,axial));
  const radial=dx*shape.rx+dy*shape.ry;
  const r=Math.max(.15,armRadius(sample,shape.scale));
  const [rx,rz]=sample>shape.wrist?handProfile(sample/shape.scale).map(radius=>radius*shape.scale):[r,r];
  return Math.max(ovalDistance(radial,z,rx,rz),shape.start-axial,axial-shape.end);
}

export function createFormDistance(form,pose){
  const scale=form.height/980;
  const torso=createTorso(form);
  const shoulderContour=createShoulderContour(form);
  const arms=[arm(1,pose,form.shoulderWidth,scale),arm(-1,pose,form.shoulderWidth,scale)];
  const hipScale=form.hipSize/530;
  return y=>{
    const [tx,tz]=torso(y);
    const relative=y/scale;
    const bodyCap=Math.max(410*scale-y,y-852*scale);
    const legY=relative;
    const headY=relative;
    const [lx,lrx,lrz,lz]=legProfile(legY);
    const [hx,hz,hDepth]=headProfile(headY);
    return (x,z)=>{
      let distance=Math.max(ovalDistance(x,z,tx,tz),bodyCap);
      if(relative>826){
        const head=Math.max(ovalDistance(x,z-hDepth*scale,hx*scale,hz*scale),833-headY,headY-980);
        distance=smoothUnion(distance,head,9);
      }
      if(legY<456){
        const leg=Math.max(ovalDistance(Math.abs(x)-lx*hipScale,z-lz,lrx*hipScale,lrz*hipScale),6-legY,legY-454);
        distance=smoothUnion(distance,leg,Math.min(18,456-legY));
      }
      if(relative<775&&relative>333){
        const model=x>=0?arms[0]:arms[1];
        distance=smoothUnion(distance,armDistance(x,y,z,model),15);
      }
      // The shoulder roof shapes the torso and the upper arm as one outer contour.
      if(relative>713&&relative<810&&Math.abs(x)>45){
        const above=y-shoulderContour(x,z);
        const blend=12;
        if(above>distance-blend)distance=-smoothUnion(-distance,-above,blend);
      }
      return distance;
    };
  };
}

function formBounds(form,pose){
  const scale=form.height/980;
  const a=arm(1,pose,form.shoulderWidth,scale);
  const span=Math.max(form.shoulderWidth/2+Math.abs(a.dx)*a.end+20,form.hipSize*.22);
  const depth=Math.max(form.hipSize,form.chestSize)*.175+13;
  return [[-span,span],[6*scale-9,form.height+8],[-depth,depth]];
}

export function createFormSurfaceDistance(form,pose){
  return sampleFormGrid(createFormGrid(createFormDistance(form,pose),formBounds(form,pose)));
}

export function createMannequin(scene){
  const group=new THREE.Group();
  scene.add(group);
  const cotton=new THREE.MeshStandardMaterial({color:0xe1d9bf,roughness:1});
  const metal=new THREE.MeshStandardMaterial({color:0xb1b2b1,metalness:.25,roughness:.72});

  let signature=null;
  function rebuild(form,pose){
    const next=[pose,form.height,form.shoulderWidth,form.chestSize,form.waistSize,form.hipSize,form.neckSize].join('/');
    if(signature===next)return;
    const geometry=buildFormSurface(createFormDistance(form,pose),formBounds(form,pose));
    signature=next;
    for(const child of group.children)child.geometry.dispose();
    group.clear();
    group.add(new THREE.Mesh(geometry,cotton));
    const platform=new THREE.Mesh(new THREE.BoxGeometry(155*form.hipSize/530,5,115),metal);
    platform.position.set(0,3*form.height/980,12);
    group.add(platform);
  }

  return {group,rebuild};
}
