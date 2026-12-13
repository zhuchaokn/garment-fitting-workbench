import {project} from '../project.js';

const clamp=x=>Math.max(0,Math.min(1,x));
const mix=(a,b,t)=>a+(b-a)*t;
export const defaultForm=project.mannequin;
export const heightScale=defaultForm.height/980;
const armStations={start:-17,wrist:365,end:408};
export const wrist=armStations.wrist*heightScale;
export const armEnd=armStations.end*heightScale;
export const armStart=armStations.start*heightScale;
const stations={hip:458,waist:555,chest:646,neck:822};
export const measurementHeights=Object.fromEntries(Object.entries(stations).map(([key,height])=>[key,height*heightScale]));

function oval(girth,ratio){
  const x=girth/(Math.PI*(3*(1+ratio)-Math.sqrt((3+ratio)*(1+3*ratio))));
  return [x,x*ratio];
}

export function arm(side,pose,shoulderWidth=defaultForm.shoulderWidth,scale=heightScale){
  const angle=pose==='lift'?.68:.17;
  // The shoulder width is measured across the outer form, outside the joint centers.
  const jointX=shoulderWidth/2-29*scale;
  return {side,scale,shoulder:[side*jointX,747*scale,0],dx:side*Math.sin(angle),dy:-Math.cos(angle),
    rx:side*Math.cos(angle),ry:Math.sin(angle),start:armStations.start*scale,
    wrist:armStations.wrist*scale,end:armStations.end*scale};
}

export function armRadius(t,scale=heightScale){
  const relative=t/scale;
  if(t<0)return 29*scale*Math.sqrt(Math.max(0,1-(relative/armStations.start)**2));
  return scale*(relative<=154?mix(29,27,clamp(relative/154)):mix(27,19,clamp((relative-154)/211)));
}

export function neckRadii(y,neckSize=defaultForm.neckSize,scale=heightScale){
  const baseFlare=1+.12*clamp((stations.neck-y/scale)/34);
  const upperTaper=1-.06*clamp((y/scale-stations.neck)/33);
  return oval(neckSize*baseFlare*upperTaper,.93);
}

export function shoulderHeight(x,z,form){
  const scale=form.height/980;
  const span=form.shoulderWidth/2;
  const neckEdge=neckRadii(792*scale,form.neckSize,scale)[0];
  const across=Math.max(0,(Math.abs(x)-neckEdge)/(span-neckEdge));
  return (783-25*across)*scale-.0018*z*z/scale;
}

export function createShoulderContour(form){
  const scale=form.height/980;
  const neckEdge=neckRadii(794*scale,form.neckSize,scale)[0];
  const span=form.shoulderWidth/2-neckEdge;
  return (x,z)=>{
    const across=Math.min(1.12,Math.max(0,(Math.abs(x)-neckEdge)/span));
    const neckClearance=48*(1-clamp((Math.abs(x)-neckEdge)/12))**2;
    return (794-43*across-7*across*across+neckClearance)*scale-.004*z*z/scale;
  };
}

export function makeProfile(samples){
  const slopes=samples.map((point,i)=>point.slice(1).map((value,k)=>{
    const axis=k+1;
    const slope=(a,b)=>(b[axis]-a[axis])/(b[0]-a[0]);
    if(i===0)return slope(point,samples[1]);
    if(i===samples.length-1)return slope(samples[i-1],point);
    const left=slope(samples[i-1],point),right=slope(point,samples[i+1]);
    return left*right>0?2*left*right/(left+right):0;
  }));
  return position=>{
    if(position<=samples[0][0])return samples[0].slice(1);
    if(position>=samples.at(-1)[0])return samples.at(-1).slice(1);
    let i=1;
    while(position>samples[i][0])i++;
    const a=samples[i-1],b=samples[i],span=b[0]-a[0];
    const t=(position-a[0])/span,t2=t*t,t3=t2*t;
    return a.slice(1).map((x,k)=>(2*t3-3*t2+1)*x+(t3-2*t2+t)*span*slopes[i-1][k]+
      (-2*t3+3*t2)*b[k+1]+(t3-t2)*span*slopes[i][k]);
  };
}

export function createTorso(form=defaultForm){
  const scale=form.height/980;
  const [hipX,hipZ]=oval(form.hipSize,.82);
  const [waistX,waistZ]=oval(form.waistSize,.78);
  const [chestX,chestZ]=oval(form.chestSize,.76);
  const [neckX,neckZ]=neckRadii(796*scale,form.neckSize,scale);
  const halfShoulder=form.shoulderWidth/2;
  const profile=[
    [410,hipX*.71,hipZ*.67],[stations.hip,hipX,hipZ],
    [stations.waist,waistX,waistZ],[stations.chest,chestX,chestZ],
    [709,chestX*.98,chestZ*.94],[735,Math.max(chestX*.98,halfShoulder*.80),chestZ*.81],
    [752,halfShoulder*.84,chestZ*.73],[769,halfShoulder*.71,chestZ*.63],
    [784,neckX*1.36,neckZ*1.16],[796,neckX,neckZ],
    [822,...neckRadii(822*scale,form.neckSize,scale)],[852,...neckRadii(852*scale,form.neckSize,scale)]
  ];
  const radius=makeProfile(profile);
  return y=>radius(y/scale);
}
