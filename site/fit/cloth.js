import pattern from './pattern-data.js';
import {bands,woven} from './materials.js';
import {arm,armRadius,defaultForm,heightScale,createTorso,shoulderHeight} from './body-form.js';

const clamp = (x, lo=0, hi=1) => Math.min(hi, Math.max(lo,x));
const mix = (a,b,t) => a+(b-a)*t;
const hipY=420*heightScale;
const shoulderY=792*heightScale;
const pi=Math.PI;
const marks=pattern.marks;
const clothCount=pattern.vertices.length;
const count=clothCount+bands.reduce((sum,b)=>sum+b.indices.length,0);
const parents=Array.from({length:count},(_,i)=>i);
function root(i){
  while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
  return i;
}
for(const [a,b] of pattern.seams)parents[root(b)]=root(a);
const sewn=new Map();
for(const [a,b] of pattern.seams){
  const id=root(a);
  if(!sewn.has(id))sewn.set(id,new Set());
  sewn.get(id).add(a).add(b);
}
const seamGroups=Array.from(sewn.values(),group=>[...group]);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

const pointAt=(points,t)=>{
  const n=points.length-1;
  const i=Math.min(n-1,Math.floor(clamp(t)*n));
  const f=clamp(t)*n-i;
  return points[i].map((value,k)=>mix(value,points[i+1][k],f));
};
function lookup(points,axis,target){
  let i=1;
  const increasing=points.at(-1)[axis]>points[0][axis];
  while(i<points.length-1 && (increasing?target>points[i][axis]:target<points[i][axis]))i++;
  const t=clamp((target-points[i-1][axis])/(points[i][axis]-points[i-1][axis]||1));
  return (i-1+t)/(points.length-1);
}
const necks=[marks.fronts[1].neck,marks.back.neckL]
  .map(ids=>ids.map(i=>pattern.vertices[i].slice(0,2)));
const neckWidth=necks[0].at(-1)[0];
function body(x,y,which,side){
  const back=which===1;
  const armline=back?marks.backArm:marks.frontArm;
  const [hemWidth,hemY]=pattern.vertices[marks.fronts[1].hem[0]];
  const hem=clamp((y-(hemY-42))/42);
  const [armX,armTop]=armline[0];
  const [sideX,underarm]=armline.at(-1);
  const w=y>=armTop&&y<=underarm?pointAt(armline,lookup(armline,1,y))[0]:y>underarm?mix(sideX,hemWidth,clamp((y-underarm)/(hemY-underarm))):armX;
  const radial=clamp(x/w);
  const xx=side*x*.785*(1-.09*hem);
  const dept=(back?84:92)*heightScale;
  const sign=back?-1:1;
  const shoulder=clamp((y-13)/78);
  const angle=radial*pi/2;
  const armDepth=y>armTop&&y<underarm?Math.sin(pi*(y-armTop)/(underarm-armTop))*36*radial**3:0;
  let depth=dept*(.51+.49*shoulder)*Math.cos(angle)*(1-.09*hem)+armDepth;
  const neckY=pointAt(necks[which],lookup(necks[which],0,x))[1];
  const neckDepth=(back?39:55)*Math.sqrt(Math.max(0,1-(x/neckWidth)**2));
  const nearNeck=clamp(1-(y-neckY)/62)*clamp(1-Math.max(0,x-neckWidth)/59);
  depth=mix(depth,neckDepth,nearNeck);
  const z=sign*depth;
  const outerShoulder=clamp((x-72)/92)*clamp(1-y/108);
  const yy=shoulderY-y-7*outerShoulder;
  return [xx,yy,z];
}
function sleeve(x,y,armModel,shoulderLift){
  const {side}=armModel;
  const front=x<=0;
  const cap=front?marks.frontCap:marks.backCap;
  const boundary=front?marks.frontArm:marks.backArm;
  const capT=lookup(cap,0,x);
  const capY=pointAt(cap,capT)[1];
  const [bx,by]=pointAt(boundary,capT);
  const sewn=body(bx,by,front?0:1,side);
  sewn[1]+=shoulderLift;
  const cuff=marks.sleeves[1].cuff;
  const [cuffX,cuffY]=pattern.vertices[front?cuff[0]:cuff.at(-1)];
  const end=Math.abs(cuffX);
  const underarm=cap.at(-1)[1];
  const max=mix(Math.abs(cap.at(-1)[0]),end,clamp((y-underarm)/(cuffY-underarm)));
  const theta=clamp(Math.abs(x)/max)*pi*(front?1:-1);
  const progress=clamp((y-capY)/(cuffY-capY));
  const axial=mix((34+capT*76)*heightScale,cuffY-1,progress);
  const bulge=clamp((progress-.78)/.22);
  const radius=mix(37,35,progress) + 4.5*Math.sin(progress*pi)-5*bulge;
  const circle=Math.cos(theta)*radius;
  const sleeveEase=side*18*(1-progress)**1.6;
  const regular=[armModel.shoulder[0]+armModel.dx*axial+armModel.rx*circle+sleeveEase,
    armModel.shoulder[1]+armModel.dy*axial+armModel.ry*circle,Math.sin(theta)*radius];
  const w=Math.exp(-progress*8.5);
  return regular.map((value,k)=>mix(value,sewn[k],w));
}
const collarSeam=marks.back.neckL.map(i=>[i,1]).concat(
  marks.fronts[1].neck.slice().reverse().slice(1).map(i=>[i,0])
).map(([i,kind])=>{
  const [x,y]=pattern.vertices[i];
  return body(x,y,kind,1);
});

function collar(x,y,side){
  const baseT=lookup(marks.collarBase,0,x);
  const base=pointAt(marks.collarBase,baseT);
  const p=pointAt(collarSeam,baseT);
  const width=Math.max(0,base[1]-y);
  const turn=clamp((width-19)/6);
  const leaf=width>25?width-22:3*turn*turn;
  const roll=width-leaf;
  const front=clamp((baseT-.43)/.57);
  const angle=pi*baseT;
  const outX=Math.sin(angle),outZ=-Math.cos(angle);
  const tip=Math.max(0,x-base[0]);
  const naturalX=p[0]+outX*(roll*.13+leaf*.43)+leaf*front*.80+tip*1.02;
  const end=marks.collarBase.at(-1)[0];
  const wing=clamp((x-end*.62)/(end*.22))*clamp((width-11)/18);
  const edgeX=mix(48,35,clamp((x-end*.80)/(end*.31)));
  const wingX=mix(p[0],edgeX,clamp(width/(base[1]-5))**1.15);
  const xx=mix(naturalX,wingX,wing);
  const yy=p[1]+roll*mix(1.02,.70,front)-leaf*mix(.98,1.17,front)-tip*.78;
  const zz=p[2]+outZ*(roll*.22+leaf*mix(.61,.49,front));
  return [side*xx,yy,zz];
}

function upperTriangles(panel){
  const triangles=[];
  for(let i=0;i<panel.tri.length;i+=3){
    const ids=panel.tri.slice(i,i+3);
    if(ids.every(id=>Math.abs(pattern.vertices[id][0])<113&&pattern.vertices[id][1]<113)){
      triangles.push(ids.map(id=>id*3));
    }
  }
  return triangles;
}
const upperFront=Object.fromEntries(pattern.panels.filter(panel=>panel.role==='front')
  .map(panel=>[panel.side,upperTriangles(panel)]));
const upperBack=upperTriangles(pattern.panels.find(panel=>panel.role==='back'));

function clothSurface(position,triangles,u,y,nx,nz){
  let depth=-Infinity;
  for(const [a,b,c] of triangles){
    const ay=position[a+1],by=position[b+1],cy=position[c+1];
    if(y<Math.min(ay,by,cy)||y>Math.max(ay,by,cy))continue;
    const ax=nz*position[a]-nx*position[a+2];
    const bx=nz*position[b]-nx*position[b+2];
    const cx=nz*position[c]-nx*position[c+2];
    if(u<Math.min(ax,bx,cx)||u>Math.max(ax,bx,cx))continue;
    const area=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
    if(Math.abs(area)<.001)continue;
    const w1=((by-cy)*(u-cx)+(cx-bx)*(y-cy))/area;
    const w2=((cy-ay)*(u-cx)+(ax-cx)*(y-cy))/area;
    const w3=1-w1-w2;
    if(Math.min(w1,w2,w3)>=0){
      const x=w1*position[a]+w2*position[b]+w3*position[c];
      const z=w1*position[a+2]+w2*position[b+2]+w3*position[c+2];
      depth=Math.max(depth,nx*x+nz*z);
    }
  }
  return depth;
}

export function createSimulation(parameters) {
  const {pose,thickness,stiffness,shoulder=true,hemRatio=.83,cuffRatio=.79,height=defaultForm.height,shoulderWidth=defaultForm.shoulderWidth,chestSize=defaultForm.chestSize,waistSize=defaultForm.waistSize,hipSize=defaultForm.hipSize,neckSize=defaultForm.neckSize}=parameters;
  const material=woven(stiffness,thickness);
  const form={...defaultForm,height,shoulderWidth,chestSize,waistSize,hipSize,neckSize};
  const scale=height/980;
  const shoulderLift=792*(scale-heightScale);
  const torso=createTorso(form);
  const initial=new Float32Array(count*3);
  const inverseMass=new Float32Array(count);
  const armModels=[arm(1,pose,shoulderWidth,scale),arm(-1,pose,shoulderWidth,scale)];
  const bodyRadii=new Float32Array(230*2);
  for(let i=0;i<230;i++)bodyRadii.set(torso((400+i*2)*scale),2*i);
  for(let i=0;i<clothCount;i++){
    const [x,y,kind,side]=pattern.vertices[i];
    const xy=kind===0?body(x,y,kind,side):kind===1?body(Math.abs(x),y,kind,x>=0?1:-1):
      kind===2?sleeve(x,y,armModels[side===1?0:1],shoulderLift):collar(x,y,side);
    if(kind!==2)xy[1]+=shoulderLift;
    initial.set(xy,3*i);
    inverseMass[i]=kind===3?.75:1;
    if(kind<2)inverseMass[i]=mix(1,.36,clamp(1-y/52)*clamp(1-Math.max(0,Math.abs(x)-64)/95));
  }
  let next=clothCount;
  const elastic=bands.map(spec=>{
    const {side,indices,width,net,cut}=spec;
    const cutRatio=cut/net;
    const ratio=Math.min(cutRatio,side?cuffRatio:hemRatio);
    const casingRatio=Math.min(cutRatio,.34+.66*ratio);
    const model=side?armModels[side===1?0:1]:null;
    const lower=[];
    const flat=side?0:4;
    const lengthPerStitch=net/(side?indices.length:indices.length-1);
    const casingLinks=[];
    for(let i=flat;i+3<=indices.length-1-flat;i+=3){
      casingLinks.push([indices[i],indices[i+3],lengthPerStitch*3*casingRatio]);
    }
    if(side)casingLinks.push([indices.at(-3),indices[0],lengthPerStitch*3*casingRatio]);
    for(const [i,top] of indices.entries()){
      const at=top*3,p=initial.subarray(at,at+3),id=next++;
      const [x,y,z]=p;
      if(model){
        const t=(x-model.shoulder[0])*model.dx+(y-model.shoulder[1])*model.dy;
        const cx=model.shoulder[0]+t*model.dx,cy=model.shoulder[1]+t*model.dy;
        initial.set([cx+(x-cx)*ratio+model.dx*width,cy+(y-cy)*ratio+model.dy*width,z*ratio],id*3);
      }else{
        initial.set([x*ratio,y-width,z*(.55+.45*ratio)],id*3);
      }
      // Give the surplus between gathering stitches an outward fold to settle into.
      const gather=clamp((i-flat)/3)*clamp((indices.length-1-flat-i)/3);
      const fold=Math.sin((i-flat)*Math.PI*2/3)*(1-casingRatio)*lengthPerStitch*3.4*gather;
      let nx=x,ny=0;
      if(model){
        const ax=x-model.shoulder[0],ay=y-model.shoulder[1];
        const radial=ax*model.rx+ay*model.ry;
        nx=radial*model.rx;ny=radial*model.ry;
      }
      const radius=Math.hypot(nx,ny,z)||1;
      for(const [axis,offset] of [nx,ny,z].entries()){
        initial[at+axis]+=offset/radius*fold;
        initial[id*3+axis]+=offset/radius*fold*.76;
      }
      inverseMass[id]=1.1;
      lower.push(id);
    }
    const flatLength=2*flat*lengthPerStitch;
    const target=(net*ratio-flatLength)/(side?lower.length:lower.length-1-2*flat);
    return {...spec,lower,target,flat,lengthPerStitch,casingLinks};
  });
  const stretch=pattern.edges.map(([a,b,rest])=>{
    const [x,y]=pattern.vertices[a], [u,v]=pattern.vertices[b];
    const along=Math.min(1,Math.abs(y-v)/rest), across=Math.min(1,Math.abs(x-u)/rest);
    const strength=material.bias+(material.warp-material.bias)*along**4+(material.weft-material.bias)*across**4;
    if(pattern.vertices[a][2]===3&&Math.min(x,u)>marks.collarBase.at(-1)[0]*.75){
      const laid=dist(initial.subarray(a*3,a*3+3),initial.subarray(b*3,b*3+3));
      return [a,b,mix(rest,laid,.56),.87];
    }
    return [a,b,rest,pattern.vertices[a][2]===3?.87:strength];
  });
  const collarGuides=[];
  const upperShell={1:[...upperFront[1],...upperBack],'-1':[...upperFront[-1],...upperBack]};
  const collarBase=marks.collarBase;
  for(const [id,[x,y,kind,side]] of pattern.vertices.entries()){
    if(kind!==3)continue;
    const base=marks.collars[side].base;
    if(base.includes(id))continue;
    const t=lookup(collarBase,0,x);
    const along=t*(base.length-1);
    const i=Math.min(base.length-2,Math.floor(along));
    const fraction=along-i;
    const a=base[i]*3,b=base[i+1]*3,j=id*3;
    const width=mix(collarBase[i][1],collarBase[i+1][1],fraction)-y;
    const offset=[0,1,2].map(k=>initial[j+k]-mix(initial[a+k],initial[b+k],fraction));
    collarGuides.push({
      j,a,b,fraction,offset,nx:side*Math.sin(pi*t),nz:-Math.cos(pi*t),triangles:upperShell[side],
      strength:(.14+.21*material.collarSupport)*clamp((width-2)/19),contact:clamp((width-27)/16)
    });
  }
  const position=initial.slice();
  const history=initial.slice();
  const bends=pattern.bend.map(([a,b,rest])=>{
    const start=dist(initial.subarray(a*3,a*3+3),initial.subarray(b*3,b*3+3));
    if(pattern.vertices[a][2]===3)return [a,b,start,material.collarSupport];
    return [a,b,mix(Math.min(start,rest),rest,.40+stiffness*.43),material.fold];
  });
  function enforce(a,b,target,amount){
    const i=a*3,j=b*3;
    const x=position[j]-position[i],y=position[j+1]-position[i+1],z=position[j+2]-position[i+2];
    const d=Math.hypot(x,y,z);
    if(d<.00001)return;
    const w1=inverseMass[a],w2=inverseMass[b];
    const f=amount*(1-target/d)/(w1+w2);
    position[i]+=x*f*w1;position[i+1]+=y*f*w1;position[i+2]+=z*f*w1;
    position[j]-=x*f*w2;position[j+1]-=y*f*w2;position[j+2]-=z*f*w2;
  }
  function sew(){
    for(const group of seamGroups){
      let x=0,y=0,z=0,sum=0;
      for(const i of group){
        const weight=1/inverseMass[i], j=i*3;
        x+=position[j]*weight; y+=position[j+1]*weight; z+=position[j+2]*weight;
        sum+=weight;
      }
      for(const i of group){
        const j=i*3;
        position[j]=x/sum;position[j+1]=y/sum;position[j+2]=z/sum;
      }
    }
  }
  const gap=material.clearance;
  function collide(i){
    const j=i*3;
    let x=position[j],y=position[j+1],z=position[j+2];
    const modelHeight=y/scale;
    if(modelHeight>410&&modelHeight<855){
      const index=2*clamp(Math.floor((modelHeight-400)/2),0,229);
      // A small shoulder allowance covers the curvature between cloth vertices.
      const shoulderGap=5*clamp((modelHeight-715)/28)*clamp((795-modelHeight)/24);
      const rx=bodyRadii[index]+gap+shoulderGap, rz=bodyRadii[index+1]+gap+shoulderGap;
      const d=Math.hypot(x/rx,z/rz);
      if(d>.001&&d<1){
        const w=clamp((modelHeight-410)/10)*clamp((855-modelHeight)/7);
        x=mix(x,x/d,w);z=mix(z,z/d,w);
      }
    }
    for(const a of armModels){
      if(x*a.side<shoulderWidth*.33||modelHeight>786)continue;
      const x0=x-a.shoulder[0],y0=y-a.shoulder[1];
      const t=clamp(x0*a.dx+y0*a.dy,4,a.wrist);
      const cx=a.shoulder[0]+t*a.dx,cy=a.shoulder[1]+t*a.dy;
      const dx=x-cx,dy=y-cy;
      const d=Math.hypot(dx,dy,z);
      const radius=armRadius(t,scale)+gap+3;
      if(d>.001&&d<radius){
        const blend=clamp((784-modelHeight)/23)*clamp((x*a.side-shoulderWidth*.33)/24);
        const correction=1+(radius/d-1)*blend;
        x=cx+dx*correction;y=cy+dy*correction;z*=correction;
      }
    }
    position[j]=x;position[j+1]=y;position[j+2]=z;
  }
  const shoulderGuides=[];
  const shoulderEdge=marks.fronts[1].shoulder;
  const [neckX,neckY]=pattern.vertices[shoulderEdge[0]];
  const [armX,armY]=pattern.vertices[shoulderEdge.at(-1)];
  for(const [i,[x,y,kind]] of pattern.vertices.entries()){
    if(kind>1)continue;
    const span=clamp((Math.abs(x)-neckX)/(armX-neckX));
    const below=y-mix(neckY,armY,span);
    const blend=clamp((Math.abs(x)-67)/28)*clamp(1-Math.abs(below)/29);
    if(blend>0)shoulderGuides.push([i*3,below,blend]);
  }
  function settleShoulders(){
    if(!shoulder)return;
    for(const [j,below,blend] of shoulderGuides){
      const line=shoulderHeight(position[j],0,form)+gap+3-below*.48;
      position[j+1]+=clamp(line-position[j+1],-10,8)*blend*.52;
    }
  }
  let steps=0;
  function step(){
    for(let i=0;i<count;i++){
      const j=i*3;
      const y=pattern.vertices[i]?.[1]??309,kind=pattern.vertices[i]?.[2]??4;
      const nearNeck=kind<2&&Math.abs(pattern.vertices[i][0])<65&&y<50;
      const hold=kind===3?.42:nearNeck?.29:kind<2&&y<37?.084:kind===4?.026:.014;
      for(let k=0;k<3;k++){
        const at=j+k,current=position[at];
        const gravity=k===1?-.29*inverseMass[i]:0;
        position[at]=current+(current-history[at])*.76+(initial[at]-current)*hold+gravity;
        history[at]=current;
      }
    }
    for(let iter=0;iter<4;iter++){
      for(const [a,b,r,strength] of stretch)enforce(a,b,r,strength);
      for(const [a,b,r,strength] of bends)enforce(a,b,r,strength);
      for(const {side,indices,lower,target,width,flat,lengthPerStitch,casingLinks} of elastic){
        for(const [a,b,length] of casingLinks)enforce(a,b,length,.68);
        for(let i=0;i<indices.length;i++){
          enforce(indices[i],lower[i],width,.82);
          const length=i<=flat||i>=lower.length-flat?lengthPerStitch:target;
          if(i>0||side)enforce(lower[(i+lower.length-1)%lower.length],lower[i],side?target:length,.62);
        }
        if(!side)enforce(lower[0],lower.at(-1),0,.96);
      }
      for(let i=0;i<count;i++)collide(i);
      settleShoulders();
      sew();
      for(const {j,a,b,fraction,offset,nx,nz,triangles,strength,contact} of collarGuides){
        // The interlined fold follows the sewn neckline, including when raising the arms.
        for(let k=0;k<3;k++){
          const target=mix(position[a+k],position[b+k],fraction)+offset[k];
          position[j+k]=mix(position[j+k],target,strength);
        }
        if(contact===0)continue;
        const u=nz*position[j]-nx*position[j+2];
        const depth=clothSurface(position,triangles,u,position[j+1],nx,nz);
        const radial=nx*position[j]+nz*position[j+2];
        const correction=clamp(depth+(thickness+2)*contact-radial,0,12)*contact*.70;
        position[j]+=nx*correction;
        position[j+2]+=nz*correction;
      }
    }
    steps++;
  }
  return {
    position:position.subarray(0,clothCount*3),
    initial:initial.subarray(0,clothCount*3),
    bandPoints:elastic.map(b=>b.lower.map(i=>position.subarray(i*3,i*3+3))),
    step,get steps(){return steps;}
  };
}

export {pattern,hipY};
