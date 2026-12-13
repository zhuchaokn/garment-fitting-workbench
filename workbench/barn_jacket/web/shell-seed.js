import data from './barn-data.js';
import {arm,armRadius,defaultForm,createShoulderContour,createTorso} from './body-form.js';

const clamp = (value, low=0, high=1) => Math.max(low, Math.min(high,value));
const lerp = (a,b,t) => a+(b-a)*t;
const smooth = t => { const u=clamp(t); return u*u*(3-2*u); };
const between = (a,b,t) => a.map((v,i)=>lerp(v,b[i],t));
const { edges, style } = data;
const frontCap = [...edges.sleeve.cap_front].reverse();
const backCap = edges.sleeve.cap_back;
const [shoulderNeck,shoulderTip] = edges.front.shoulder;
const underarmY = edges.front.arm.at(-1)[1];
let activeForm=defaultForm, scale=activeForm.height/980, heightOffset=0;
let torso=createTorso(activeForm), shoulderArm=arm(1,'lift');
let shoulderContour=createShoulderContour(activeForm);
let waistDepth=torso(555*scale)[1], hipDepth=torso(458*scale)[1];

export function setSeedForm(form,pose){
  activeForm=form;
  scale=form.height/980;
  heightOffset=792*(form.height-defaultForm.height)/980;
  torso=createTorso(form);
  shoulderContour=createShoulderContour(form);
  waistDepth=torso(555*scale)[1];
  hipDepth=torso(458*scale)[1];
  shoulderArm=arm(1,pose,form.shoulderWidth,scale);
}

export function sample(points,t) {
  const p=clamp(t)*(points.length-1), i=Math.min(points.length-2,Math.floor(p));
  return between(points[i],points[i+1],p-i);
}

function fraction(points, axis, value) {
  const sign=points.at(-1)[axis]>=points[0][axis]?1:-1;
  let i=1;
  while (i<points.length-1 && sign*points[i][axis]<sign*value) i++;
  return (i-1+clamp((value-points[i-1][axis])/(points[i][axis]-points[i-1][axis]||1)))/(points.length-1);
}

function smoothSupport(surfaceDepth, supportDepth, width) {
  if(width===0)return Math.max(surfaceDepth,supportDepth);
  const blend = Math.max(0,width-Math.abs(surfaceDepth-supportDepth))/width;
  return Math.max(surfaceDepth,supportDepth)+width*blend*blend/4;
}

export function body(x,y,side,isBack=false) {
  const armEdge=isBack?edges.back.arm:edges.front.arm;
  const sideEdge=isBack?edges.back.side:edges.front.side;
  const neck=isBack?edges.back.neck:edges.front.neck;
  const width=y<shoulderTip[1]?shoulderTip[0]:y<underarmY?sample(armEdge,fraction(armEdge,1,y))[0]
    :sample(sideEdge,fraction(sideEdge,1,y))[0];
  const radial=clamp(x/width);
  const radius=lerp(144,143,clamp((y-underarmY)/(style.bodyLengthMm-underarmY)))*style.chestMm/720;
  const shoulderDepth=smooth((y-shoulderTip[1])/65);
  const across=lerp(x*.98,radius*Math.sin(radial*Math.PI/2),shoulderDepth);
  // Spread the open fronts across the chest and keep the shoulder neck point fixed.
  const openingWidth = 71 + 45*smooth(y/60);
  const opening = isBack?0:(28 + 13*(1-smooth((y-52)/140)))*(1-smooth((x+14)/openingWidth));
  const surfaceX=(x<0?x:across)+opening;

  const shoulderT=clamp((x-shoulderNeck[0])/(shoulderTip[0]-shoulderNeck[0]));
  const shoulderY=lerp(shoulderNeck[1],shoulderTip[1],shoulderT);
  const shoulderX=lerp(shoulderNeck[0],shoulderTip[0],shoulderT)*.98;
  // Match the assembled shoulder to the form roof, leaving room for the quilt.
  // Carry the same offset into both panels and fade it below the shoulder.
  const roofClearance=7+4*smooth((y-shoulderY)/16);
  const roofGap=Math.max(0,802-shoulderY+heightOffset-shoulderContour(shoulderX,0)-roofClearance);
  const shoulderContact=smooth(shoulderT/.27)*(1-smooth((y-shoulderY)/76));
  const worldY=802-y+heightOffset-roofGap*shoulderContact;
  const belowShoulder=y-shoulderY;
  // Both sides leave the shoulder along the same rounded roof.
  // Height falls quadratically with depth there, instead of pinching into a ridge.
  const neckRun = 57-x;
  const smoothRun = neckRun*smooth(neckRun/13);
  const roofDepth=clamp((belowShoulder+smoothRun*.85)/71);
  const seamFlare=Math.sqrt(roofDepth*(2-roofDepth));
  const [formWidth,formDepth]=torso(worldY);
  const torsoRadius=Math.max(radius,formWidth+4);
  // Carry the hip depth down to the hem so the coat doesn't follow the form's leg profile.
  const belowWaist=smooth((555*scale-worldY)/(97*scale));
  const drapeFormDepth=Math.max(formDepth,lerp(waistDepth,hipDepth,belowWaist));
  const drapeDepth=(drapeFormDepth+6)*Math.sqrt(Math.max(0,1-(surfaceX/torsoRadius)**2));
  const drapeWeight=smooth((y-29)/47)*(1-.85*smooth((radial-.56)/.4));
  const hemi=lerp((isBack?81:96)*Math.cos(radial*Math.PI/2),drapeDepth,drapeWeight);
  const neckY=sample(neck,fraction(neck,0,Math.max(0,x)))[1];
  const throat=(isBack?46:61)*Math.sqrt(Math.max(0,1-(Math.max(0,x)/57)**2));
  const closeToNeck=1-smooth((x-41)/16);
  const neckBlendDepth=22+20*(1-smooth((x-24)/33));
  const throatWeight=(1-smooth((y-neckY)/neckBlendDepth))*closeToNeck;
  const armDepth=radial**4*29*Math.sin(Math.PI*clamp((y-shoulderTip[1])/(underarmY-shoulderTip[1])));
  let z=lerp(hemi*seamFlare+armDepth,throat,throatWeight);
  const formX=surfaceX/(formWidth+4);
  const shoulderWeight=smooth(belowShoulder/22);
  const clearanceWeight=lerp(1,shoulderWeight,smooth((x-28)/29));
  const bodyClearance=clearanceWeight*(formDepth+8)*Math.sqrt(Math.max(0,1-formX*formX));
  const blendWidth=8*smooth(roofDepth/.35)*(1-smooth((y-109)/52));
  z=smoothSupport(z,bodyClearance,blendWidth);
  const armWeight=smooth((x-48)/44)*shoulderWeight*(1-smooth((y-145)/40));
  if(armWeight>0){
    const dx=surfaceX-shoulderArm.shoulder[0], dy=worldY-shoulderArm.shoulder[1];
    const along=dx*shoulderArm.dx+dy*shoulderArm.dy;
    const radial=dx*shoulderArm.rx+dy*shoulderArm.ry;
    const before=Math.max(0,shoulderArm.start-along);
    const clearance=armRadius(Math.max(shoulderArm.start,along),scale)+12;
    const armClearance=armWeight*Math.sqrt(Math.max(0,clearance*clearance-radial*radial-before*before));
    z=smoothSupport(z,armClearance,blendWidth*armWeight);
  }
  const turn = isBack?0:7*(1-smooth((x+14)/37))*(1-smooth((y-52)/112));
  return [side*surfaceX,worldY,isBack?-z:z-turn];
}

export function makeSleeve(side,pose) {
  const a=arm(side,pose,activeForm.shoulderWidth,scale);
  const [backCuff,frontCuff]=edges.sleeve.cuff;
  const frontUnderarm=frontCap.at(-1), backUnderarm=backCap.at(-1);
  const capBaseY=frontUnderarm[1], cuffY=frontCuff[1];
  const crown=body(...shoulderTip,side);
  return (x,y)=>{
    const along=(y-capBaseY)/(cuffY-capBaseY);
    const u=clamp(along);
    const frontEdge=lerp(frontUnderarm[0],frontCuff[0],u);
    const backEdge=lerp(backUnderarm[0],backCuff[0],u);
    const center=lerp(0,(frontCuff[0]+backCuff[0])/2,u);
    const isFront=x<=center;
    const cap=isFront?frontCap:backCap;
    const armEdge=isFront?edges.front.arm:edges.back.arm;
    const capX=cap.at(-1)[0];
    const capRatio=clamp((x-center)/((isFront?frontEdge:backEdge)-center));
    const paperT=fraction(cap,0,capX*capRatio);
    const capY=sample(cap,paperT)[1];
    const [bx,by]=sample(armEdge,paperT);
    const seam=body(bx,by,side,!isFront);
    const progress=clamp((y-capY)/(cuffY-capY));
    const angle=capRatio*Math.PI*(isFront?1:-1);
    const section=smooth(2*u);
    const capAxis=lerp(49+capRatio*52,cuffY+12,progress);
    const axial=lerp(capAxis,lerp(101,cuffY+12,along),section);
    // Both underarm rails are net sewing lines. Their section width becomes
    // the circumference when they meet on the same side of the arm.
    const radius=(backEdge-frontEdge)/(2*Math.PI);
    const capRadius=Math.max(radius,armRadius(axial,scale)+14);
    const tubeRadius=lerp(capRadius,radius,section);
    const circular=tubeRadius*Math.cos(angle);
    const tube=[a.shoulder[0]+a.dx*axial+a.rx*circular,
                a.shoulder[1]+a.dy*axial+a.ry*circular,tubeRadius*Math.sin(angle)];
    const blend=smooth(progress/.38);
    if (x===0&&y===0) return crown;
    return between(seam,tube,blend);
  };
}

export function openJacketGuide(id,x,y){
  const sleeve=id.endsWith(':sleeve');
  const support=clamp(1-y/(sleeve?145:73));
  const underarm=sleeve?0:clamp((x-110)/65)*clamp(1-(y-110)/95);
  const opening=id.endsWith(':front')?clamp(1-(x+14)/28):0;
  return .012+.18*support+.12*underarm+.055*opening;
}
