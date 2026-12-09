import pattern from './pattern-data.js';
import {project} from '../project.js';

const ms=pattern.marks;
const casing=(side,key,indices)=>{
  const {widthMm,openingMm,cutMm}=pattern.bands[key];
  return {side,width:widthMm,net:openingMm,cut:cutMm,indices};
};
export const bands=[
  casing(0,'hem',ms.fronts[1].hem.slice().reverse().concat(ms.back.hemL.slice(1),ms.back.hemR.slice(1),ms.fronts[-1].hem.slice(1))),
  ...[1,-1].map(side=>casing(side,'cuff',ms.sleeves[side].cuff.slice(0,-1)))
];

export function woven(stiffness,thickness){
  const {warp,weft,bias,bendMin,bendMax,clearanceMm,collarSupport}=project.material;
  return {warp,weft,bias,collarSupport,fold:bendMin+(bendMax-bendMin)*stiffness,clearance:clearanceMm+thickness*.5};
}

const plaid=project.plaid;
const rgb=hex=>[1,3,5].map(i=>Number.parseInt(hex.slice(i,i+2),16));

export function plaidUv(x,y){
  return [(x-plaid.firstX)/plaid.width+.5,.5-(y-plaid.firstY)/plaid.height];
}

export function paintPlaid(canvas){
  const resolution=256;
  canvas.width=canvas.height=resolution;
  const context=canvas.getContext('2d');
  const image=context.createImageData(resolution,resolution);
  const profile=(offset,spacing,width)=>{
    const distance=Math.abs(Math.abs(offset)-spacing/2);
    const line=Math.max(0,Math.min(1,(width/2+.5-distance)/.9));
    return Math.max(line,Math.abs(offset)<spacing/2?.13:0);
  };
  const warp=Array.from({length:resolution},(_,i)=>profile(((i+.5)/resolution-.5)*plaid.width,plaid.warpGapMm,plaid.warpWidthMm));
  const weft=Array.from({length:resolution},(_,i)=>profile(((i+.5)/resolution-.5)*plaid.height,plaid.weftGapMm,plaid.weftWidthMm));
  const base=rgb(plaid.baseColor), line=rgb(plaid.lineColor);
  for(let y=0;y<resolution;y++){
    for(let x=0;x<resolution;x++){
      const shift=(x+y)%4<2 ? 1.5 : -1.5;
      const threads=plaid.style==='solid'?0:warp[x]*.86+weft[y]*.74-warp[x]*weft[y]*.52;
      const color=base.map((value,i)=>value+threads*(line[i]-value)+shift);
      image.data.set([...color,255],(y*resolution+x)*4);
    }
  }
  context.putImageData(image,0,0);
}
