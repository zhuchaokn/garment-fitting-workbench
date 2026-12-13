import {arm,armRadius,createTorso} from './body-form.js';

const clamp=(value,low=0,high=1)=>Math.max(low,Math.min(high,value));
const mix=(a,b,t)=>a+(b-a)*t;

export function createBodyCollision(form,pose,gap){
  const scale=form.height/980;
  const {shoulderWidth}=form;
  const torso=createTorso(form);
  const armModels=[arm(1,pose,shoulderWidth,scale),arm(-1,pose,shoulderWidth,scale)];
  const bodyRadii=new Float32Array(230*2);
  for(let i=0;i<230;i++)bodyRadii.set(torso((400+i*2)*scale),2*i);
  return function collide(position,i,includeArms=true){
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
    if(includeArms)for(const a of armModels){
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
  };
}
