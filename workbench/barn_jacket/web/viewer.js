import { attachNotes } from './notes.js';
import { simulateShell } from './shell-drape.js';
import { project } from '../project.js';
import {release} from './release.js';
import * as THREE from './three.module.js';
import data from './barn-data.js';
import {defaultForm} from './body-form.js';
import {body,makeSleeve,sample,setSeedForm,openJacketGuide} from './shell-seed.js';
import { createMannequin } from './mannequin.js';

const clamp = (value, low=0, high=1) => Math.max(low, Math.min(high,value));
const lerp = (a,b,t) => a+(b-a)*t;
const smooth = t => { const u=clamp(t); return u*u*(3-2*u); };
const between = (a,b,t) => a.map((v,i)=>lerp(v,b[i],t));
const { edges, mesh } = data;
const modelEl = document.querySelector('#model');
const viewport = document.querySelector('#viewport');
const fallback = document.querySelector('#fallback');
const poseEl = document.querySelector('#pose');
const lightEl = document.querySelector('#light');
const collarButton = document.querySelector('#collar-view');
const formSelect=document.querySelector('#mannequin-preset');
const fitSource=document.querySelector('#fit-source');
const offlineIndexUrl=new URL('./offline-index.json',import.meta.url);
let snapshots={};
function updateFitSource(){
  const entry=snapshots[formSelect.value+'/'+poseEl.value];
  fitSource.options[1].disabled=!entry;
  if(!entry)fitSource.value='browser';
  return entry;
}
const fitStatus=document.querySelector('#fit-status');
const formSummary=document.querySelector('#form-summary');
const forms=new Map([['reference',defaultForm],...project.mannequinPresets.map(form=>[form.id,form])]);
let activeForm=defaultForm, heightOffset=0;
let settledDrape;

const standTop = [...edges.collar.top].reverse();
const standBack = edges.collar.neck_back;
const standFront = edges.collar.neck_front;

function standSection(t) {
  const [x,rootY] = sample(t<=.5 ? standBack : standFront,t<=.5 ? 2*t : 2*t-1);
  const [topX,topY] = sample(standTop,t);
  const lead = data.collarFrontLeadMm*smooth(2*t-1);
  const depth = Math.sqrt(Math.max(0,(topX-x)**2+(topY-rootY)**2-lead**2));
  return {x,rootY,topX,topY,lead,depth};
}

function assembledBody(x,y,side,isBack=false){
  const seed=body(x,y,side,isBack);
  return settledDrape?.sample(side+(isBack?':back':':front'),x,y,seed)??seed;
}

function sewnNeckline(t,side){
  const isBack=t<=.5;
  const rail=isBack?data.necklineMesh.back:data.necklineMesh.front;
  const progress=isBack?2*t:2*(1-t);
  let next=1;
  while(next<rail.length-1 && rail[next][0]<progress)next++;
  const [start,x1,y1]=rail[next-1];
  const [end,x2,y2]=rail[next];
  return between(assembledBody(x1,y1,side,isBack),assembledBody(x2,y2,side,isBack),clamp((progress-start)/(end-start)));
}

export function collar(t, rise, side, layer=0) {
  const {lead,depth} = standSection(t);
  const [rootX,rootY,rootZ] = sewnNeckline(t,side);
  const radius = Math.hypot(rootX,rootZ) || 1;
  const nx = rootX/radius, nz = rootZ/radius;
  const front = smooth(2*t-1);

  // Bend from an upright root into an outward roll. Integrate the turn over
  // the paper depth so that opening out the collar does not stretch the cloth.
  const start = THREE.MathUtils.degToRad(lerp(7,16,front));
  const turn = THREE.MathUtils.degToRad(lerp(29,68,front));
  const angle = start+turn*rise;
  const thickness = layer*smooth(rise/.18);
  const flare = depth*(Math.cos(start)-Math.cos(angle))/turn+thickness*Math.cos(angle);
  const height = depth*(Math.sin(angle)-Math.sin(start))/turn-thickness*Math.sin(angle);
  const corner = lead*rise*side;
  return [rootX+nx*flare-nz*corner,rootY+height,rootZ+nz*flare+nx*corner];
}

// Include the bodice boundary vertices in the collar mesh, so both sewn edges
// share the same 3D line even where the body mesh adds a triangle between draft points.
const collarRows = [
  ...Array.from({length:49},(_,i)=>i/48),
  ...data.necklineMesh.back.map(([t])=>t/2),
  ...data.necklineMesh.front.map(([t])=>1-t/2)
].sort((a,b)=>a-b).filter((value,i,rows)=>i===0||value-rows[i-1]>1e-8);
const collarSurface = [];
for(let along=0;along<collarRows.length-1;along++)for(let across=0;across<12;across++){
  const t=collarRows[along], u=across/12, nextT=collarRows[along+1], nextU=(across+1)/12;
  collarSurface.push(t,u,nextT,u,nextT,nextU,t,u,nextT,nextU,t,nextU);
}

// The folded binding lies flat on the shell and lining, wrapping their shared cut edge.
const bindingFold = [[3,.85],[-.25,.65],[-.25,-1.85],[3,-2.45]];
const [openingBottom,openingTop] = edges.front.opening;
const frontBinding = [];
for(let row=0;row<70;row++){
  const y=lerp(openingTop[1],openingBottom[1],row/70);
  const nextY=lerp(openingTop[1],openingBottom[1],(row+1)/70);
  for(let fold=0;fold<bindingFold.length-1;fold++){
    frontBinding.push(fold,y,fold+1,y,fold+1,nextY,fold,y,fold+1,nextY,fold,nextY);
  }
}

function quiltMaps({fabricColor,threadColor}) {
  const color=document.createElement('canvas'), bump=document.createElement('canvas');
  const tile=256;
  color.width=bump.width=tile; color.height=bump.height=tile;
  const ink=color.getContext('2d'), height=bump.getContext('2d');
  ink.fillStyle=fabricColor; ink.fillRect(0,0,tile,tile);
  height.fillStyle='#dedede'; height.fillRect(0,0,tile,tile);

  function drawStitches(ctx,style,width,dashes=[]){
    ctx.beginPath();
    for(const direction of [-1,1]){
      // Both diagonals continue at the opposite edge of the texture tile.
      for(const index of [-2,-1,0,1,2]){
        ctx.moveTo(-tile,(index-direction)*tile);
        ctx.lineTo(2*tile,(index+2*direction)*tile);
      }
    }
    ctx.setLineDash(dashes);ctx.strokeStyle=style;ctx.lineWidth=width;ctx.stroke();
  }
  drawStitches(ink,'#85613a24',5.5);
  drawStitches(ink,threadColor,1.9);
  const stitchLength=2, stitchGap=tile*Math.SQRT2/80-stitchLength;
  drawStitches(ink,'#f5d6a685',1.0,[stitchLength,stitchGap]);
  drawStitches(height,'#bababa',7);
  drawStitches(height,'#a3a3a3',3.5);
  const textures=[color,bump].map(canvas=>{
    const tex=new THREE.CanvasTexture(canvas); tex.wrapS=tex.wrapT=THREE.RepeatWrapping; tex.anisotropy=4;
    return tex;
  });
  textures[0].colorSpace=THREE.SRGBColorSpace;
  return textures;
}

function surface(points, transform, material, uvTransform = (x,y) => [x,y], reverse = false, paperTransform = (x,y) => [x,y]) {
  const vertices=[], uv=[], paper=[], index=[], known=new Map();
  const repeatX=data.quilting.diamondWidthMm;
  const repeatY=repeatX*Math.tan(THREE.MathUtils.degToRad(data.quilting.angleDeg));
  for(let i=0;i<points.length;i+=2){
    const x=points[i], y=points[i+1], key=x+' '+y;
    if(!known.has(key)){
      known.set(key,vertices.length/3);
      vertices.push(...transform(x,y));
      const [textureX,textureY] = uvTransform(x,y);
      uv.push(textureX/repeatX,1-textureY/repeatY);
      paper.push(...paperTransform(x,y));
    }
    index.push(known.get(key));
  }
  const geo=new THREE.BufferGeometry();
  geo.setIndex(reverse ? index.reverse() : index);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('paper',new THREE.Float32BufferAttribute(paper,2));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo,material);
}

function piping(points,radius,material) {
  const group=new THREE.Group();
  for(let i=1;i<points.length;i++){
    const a=new THREE.Vector3(...points[i-1]),b=new THREE.Vector3(...points[i]);
    const distance=a.distanceTo(b);
    if(distance<.001)continue;
    const edge=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,distance+radius*.6,7),material);
    edge.position.copy(a).lerp(b,.5);
    edge.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.sub(a).normalize());
    group.add(edge);
  }
  return group;
}

function boot() {
  let renderer;
  try { renderer=new THREE.WebGLRenderer({alpha:true,antialias:true}); }
  catch { fallback.textContent='当前浏览器无法开启 WebGL。仍可查看下方缝制步骤和原寸纸样。'; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  viewport.append(renderer.domElement);
  renderer.domElement.tabIndex=0;
  renderer.domElement.setAttribute('aria-label','可拖动旋转的外套模型');
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,1,2600);
  const scene=new THREE.Scene(), form=createMannequin(scene), clothing=new THREE.Group();
  const markers = new THREE.Group();
  scene.add(clothing,markers);
  const targets = new Map();
  const ambient=new THREE.HemisphereLight(0xfff5e7,0x746458,1.22);
  const key=new THREE.DirectionalLight(0xfff5e6,2.1), rim=new THREE.DirectionalLight(0xffffff,.8);
  key.castShadow=true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-245,right:245,top:215,bottom:-215,near:1,far:1150});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.7;
  key.shadow.bias=-.00015;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  scene.add(ambient,key,key.target,rim,rim.target);
  const [map,bumpMap]=quiltMaps(data.quilting);
  const quilt=new THREE.MeshStandardMaterial({map,bumpMap,bumpScale:.62,roughness:.93,side:THREE.DoubleSide});
  const trim=new THREE.MeshStandardMaterial({color:0x654025,roughness:.85,side:THREE.DoubleSide});
  const standShell = quilt.clone();
  standShell.side = THREE.FrontSide;
  standShell.roughness = 1;
  standShell.bumpScale = .25;
  const standLining = new THREE.MeshStandardMaterial({color:0x795033,roughness:.95,side:THREE.BackSide});
  const facingCloth = new THREE.MeshStandardMaterial({color:0x795033,roughness:.95,side:THREE.DoubleSide});
  const metal=new THREE.MeshStandardMaterial({color:0x9e7040,metalness:.5,roughness:.47});
  const thread=new THREE.MeshStandardMaterial({color:0x795835,roughness:1});
  const pocketQuilt=quilt.clone(); pocketQuilt.color.set(0xf6e5cb);
  const flapCloth=new THREE.MeshStandardMaterial({color:0xb99061,roughness:.93,side:THREE.DoubleSide});
  const buttonGeometry=new THREE.SphereGeometry(4.6,14,10);
  buttonGeometry.scale(1,1,.39);
  const snaps=data.snaps;
  const clothPos=(x,y,side,z=0)=>{const p=assembledBody(x,y,side); p[2]+=z; return p;};
  const [flapX,flapY]=data.flapOrigin;
  const [pocketX,pocketY]=data.pocketOrigin;
  const flapPos=(x,y,side,offset=0)=>clothPos(x,y,side,lerp(1.7,8,smooth((y-flapY)/12))+offset);
  const flapPaper=(x,y)=>[x-flapX,y-flapY];
  let yaw=-.24,pitch=.055,zoom=1,detail=false,drag=null;
  function addTarget(side, part, label, mesh){
    const key = side + ':' + part;
    mesh.userData.noteKey = key;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    targets.set(key,{mesh,label:(side===1?'穿着者左侧':'穿着者右侧')+' '+label});
    clothing.add(mesh);
  }
  let simulationRun=0;
  function buildClothing(){
    for(const child of clothing.children){
      child.traverse(item=>{if(item.geometry&&item.geometry!==buttonGeometry)item.geometry.dispose();});
    }
    clothing.clear();
    targets.clear();
    markers.clear();
    settledDrape=undefined;
    const run=++simulationRun;
    activeForm=forms.get(formSelect.value)??defaultForm;
    heightOffset=792*(activeForm.height-defaultForm.height)/980;
    setSeedForm(activeForm,poseEl.value);
    formSummary.textContent=(activeForm.height/10)+' cm 人台 · 胸围 '+(activeForm.chestSize/10)+' cm · 胸松量 '+((data.style.chestMm-activeForm.chestSize)/10)+' cm';
    fitStatus.textContent='布料正在落稳…';
    document.querySelector('#mark').disabled=true;
    notes.reset();
    form.rebuild(activeForm,poseEl.value);
    form.group.traverse(part=>{if(part.isMesh)part.castShadow=true;});
    renderer.shadowMap.needsUpdate=true;
    for(const side of [-1,1]){
      const sleeve=makeSleeve(side,poseEl.value);
      const front=surface(mesh.front,(x,y)=>body(x,y,side),quilt);
      const back=surface(mesh.back,(x,y)=>body(x,y,side,true),quilt);
      addTarget(side,'front','前片',front);
      addTarget(side,'back','后片',back);
      addTarget(side,'sleeve','袖片',surface(mesh.sleeve,sleeve,quilt));
    }
    const drape=simulateShell(targets,data.shellSeams,activeForm,poseEl.value,openJacketGuide);
    function complete(message){
      settledDrape=drape;
      finishClothing();
      document.querySelector('#mark').disabled=false;
      fitStatus.textContent=message;
      renderer.shadowMap.needsUpdate=true;
      render();
    }
    let steps=0;
    function settle(){
      if(run!==simulationRun)return;
      for(let i=0;i<8;i++)drape.step();
      steps+=8;
      if(steps===72)drape.closeSeams();
      drape.update();
      renderer.shadowMap.needsUpdate=true;
      if(steps<72){
        render();
        requestAnimationFrame(settle);
        return;
      }
      complete('布料已落稳');
    }

    const offline=updateFitSource();
    if(fitSource.value==='blender'&&offline){
      fitStatus.textContent='正在读取 Blender 结果…';
      fetch(new URL(offline.path,offlineIndexUrl))
        .then(response=>{
          if(!response.ok)throw new Error('Offline result could not be read');
          return response.json();
        })
        .then(snapshot=>{
          if(run!==simulationRun)return;
          drape.useSnapshot(snapshot.panels);
          complete('Blender 离线结果 · '+offline.frames+' 帧');
        })
        .catch(()=>{
          if(run!==simulationRun)return;
          fitSource.value='browser';
          fitStatus.textContent='离线结果读取失败，正在用浏览器求解…';
          requestAnimationFrame(settle);
        });
    }else{
      requestAnimationFrame(settle);
    }
  }

  function finishClothing(){
    for(const side of [-1,1]){
      const sleeve=makeSleeve(side,poseEl.value);
      addTarget(side,'facing','门襟贴边',surface(mesh.facing,(x,y)=>clothPos(x,y,side,-1.4),facingCloth));
      addTarget(side,'front-binding','对襟包边',surface(frontBinding,(fold,y)=>{
        const [width,depth]=bindingFold[fold];
        return clothPos(openingTop[0]+width,y,side,depth);
      },trim,undefined,false,(fold,y)=>[bindingFold[fold][0],y-openingTop[1]]));
      addTarget(side,'pocket','贴袋',surface(mesh.pocket,(x,y)=>clothPos(x,y,side,3.8),pocketQuilt,
        undefined,false,(x,y)=>[x-pocketX,y-pocketY]));
      addTarget(side,'flap','袋盖',surface(mesh.flap,(x,y)=>flapPos(x,y,side),flapCloth,
        undefined,false,flapPaper));
      addTarget(side,'flap-binding','袋盖上口包边',surface(mesh.flapBinding,(x,y)=>flapPos(x,y,side),trim,
        undefined,false,flapPaper));
      const hemBack=Array.from({length:25},(_,i)=>sample(edges.back.hem,i/24));
      const hemFront=Array.from({length:24},(_,i)=>sample(edges.front.hem,i/23));
      const frontHemBinding=[...hemFront,...edges.front.corner.slice(1)];
      clothing.add(piping(frontHemBinding.map(([x,y])=>clothPos(x,y,side,1)),2.5,trim),
        piping(hemBack.map(([x,y])=>assembledBody(x,y,side,true)),2.5,trim),
        piping(Array.from({length:49},(_,i)=>{
          const [x,y]=sample(edges.sleeve.cuff,i/48);
          return settledDrape.sample(side+':sleeve',x,y,sleeve(x,y));
        }),2.6,trim));
      const pocket=data.pieces['07'].net.map(([x,y])=>clothPos(x+pocketX,y+pocketY,side,4.4));
      const flap=data.pieces['08'].net.map(([x,y])=>flapPos(x+flapX,y+flapY,side,.8));
      clothing.add(piping([...pocket,pocket[0]],1.05,thread),piping([...flap.slice(1),flap[0]],1.1,thread));
      for(const [x,y,z] of [[flapX+58,flapY+27,11],...(side===1?snaps.map(y=>[0,y,4]):[])]){
        const snap=new THREE.Mesh(buttonGeometry,metal);
        snap.position.set(...clothPos(x,y,side,z));
        clothing.add(snap);
      }
    }
    const standUv = (t,rise) => {
      const {x,rootY,topX,topY} = standSection(t);
      return [lerp(x,topX,rise),lerp(rootY,topY,rise)];
    };
    const shellRay = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    for(const side of [-1,1]){
      const reversed = side===1;
      const frontShell = targets.get(side+':front').mesh;
      const fittedCollar = (t,rise,layer=0) => {
        const point = collar(t,rise,side,layer);
        if(t<=.5||rise===0)return point;
        // Keep the roll above the quilted shoulder while leaving the sewn root on the neckline.
        shellRay.ray.origin.set(point[0],900+heightOffset,point[2]);
        const contact = shellRay.intersectObject(frontShell,false)[0];
        if(contact) point[1]+=Math.max(0,contact.point.y+3.2-point[1])*smooth(rise/.18);
        return point;
      };
      addTarget(side,'collar-shell','立领外片',surface(collarSurface,(t,rise)=>fittedCollar(t,rise,.65),standShell,(t,rise)=>{
        const [x,y] = standUv(t,rise);
        return [side*x,y];
      },reversed,standUv));
      addTarget(side,'collar-lining','立领内片',surface(collarSurface,(t,rise)=>fittedCollar(t,rise,-.65),
        standLining,standUv,reversed,standUv));
      const leadingEdge=Array.from({length:13},(_,i)=>fittedCollar(1,i/12));
      const topEdge=collarRows.map(t=>fittedCollar(t,1));
      clothing.add(piping(topEdge,.65,thread),piping(leadingEdge,.65,thread));
    }
    notes.refresh();
  }

  function render() {
    const width=viewport.clientWidth,height=viewport.clientHeight;
    if(!width||!height)return;
    renderer.setSize(width,height,false);
    const aspect=width/height;
    const span=(detail?Math.max(123,170/aspect):Math.max(331,376/aspect))/zoom;
    camera.top=span; camera.bottom=-span; camera.right=span*aspect; camera.left=-span*aspect;
    camera.updateProjectionMatrix();
    const center=new THREE.Vector3(0,(detail?793:677)+heightOffset,detail?25:0);
    camera.position.set(center.x+930*Math.sin(yaw)*Math.cos(pitch),center.y+930*Math.sin(pitch),
      center.z+930*Math.cos(yaw)*Math.cos(pitch));
    camera.lookAt(center);
    renderer.render(scene,camera);
  }

  function setView(name){
    yaw={front:0,side:Math.PI/2,back:Math.PI}[name]; pitch=.04;
    for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed',String(button.dataset.view===name));
    render();
  }
  for(const button of document.querySelectorAll('[data-view]'))button.addEventListener('click',()=>setView(button.dataset.view));
  for(const button of document.querySelectorAll('[data-zoom]'))button.addEventListener('click',()=>{
    zoom=clamp(zoom+Number(button.dataset.zoom)*.15,.73,2.1); render();
  });
  poseEl.addEventListener('change',()=>{buildClothing(); render();});
  fitSource.addEventListener('change',()=>{buildClothing();render();});
  formSelect.addEventListener('change',()=>{buildClothing(); applyLighting(); render();});
  function applyLighting(){
    const side=lightEl.value==='collar';
    // The key and rim lights aim at scene coordinates. Orbiting the camera cannot move either light.
    key.position.set(side?560:-350,side?955:1020,side?220:625);
    key.target.position.set(0,side?793+heightOffset:0,0);
    rim.position.set(400,850,-600);
    rim.target.position.set(0,side?793+heightOffset:0,0);
    ambient.intensity=side?.94:1.22;
    key.intensity=side?2.65:2.1;
    rim.intensity=side?.52:.8;
    renderer.shadowMap.enabled=side;
    renderer.shadowMap.needsUpdate=true;
  }
  lightEl.addEventListener('change',()=>{applyLighting(); render();});
  modelEl.addEventListener('change',()=>{
    form.group.visible=modelEl.checked;
    renderer.shadowMap.needsUpdate=true;
    render();
  });
  const toggleDetail=(active, selectSideLight=true)=>{
    detail=active; zoom=1;
    if(active){
      if(selectSideLight){lightEl.value='collar'; applyLighting();}
      yaw=.37; pitch=.32;
      for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed','false');
    }
    collarButton.setAttribute('aria-pressed',String(detail));
    collarButton.textContent=detail?'回到全衣':'领口近看';
    render();
  };
  collarButton.addEventListener('click',()=>toggleDetail(!detail));
  const canvas=renderer.domElement;
  const notes=attachNotes({
    canvas,camera,markers,targets,render,
    saveView:()=>({yaw,pitch,zoom,detail,pose:poseEl.value,light:lightEl.value,model:modelEl.checked,source:fitSource.value,mannequin:formSelect.value,mannequinLabel:formSelect.selectedOptions[0].textContent}),
    restoreView(view){
      toggleDetail(view.detail,false);
      yaw=view.yaw; pitch=view.pitch; zoom=view.zoom;
      poseEl.value=view.pose; lightEl.value=view.light; modelEl.checked=view.model;
      formSelect.value=forms.has(view.mannequin)?view.mannequin:'reference';
      fitSource.value=view.source==='blender'?'blender':'browser';
      form.group.visible=modelEl.checked;
      for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed','false');
      buildClothing();
      lightEl.dispatchEvent(new Event('change'));
    }
  });
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    drag={x:e.clientX,y:e.clientY,yaw,pitch,pointerId:e.pointerId,moved:false};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.pointerId)return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if(Math.hypot(dx,dy)>4)drag.moved=true;
    if(!drag.moved)return;
    yaw=drag.yaw-dx*.010;
    pitch=clamp(drag.pitch+dy*.008,-.55,1.0);
    for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed','false');
    render();
  });
  canvas.addEventListener('pointerup',e=>{
    if(drag?.pointerId===e.pointerId&&!drag.moved)notes.pick(e);
    drag=null;
  });
  for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>drag=null);
  canvas.addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault(); yaw+=e.key==='ArrowLeft'?.17:-.17;
      for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed','false');
      render();
    }
  });
  document.querySelector('#reset').addEventListener('click',()=>{
    notes.reset();
    poseEl.value='lift'; formSelect.value='reference'; fitSource.value='browser'; lightEl.value='soft'; modelEl.checked=true; form.group.visible=true;
    yaw=-.24; pitch=.055;
    for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed','false');
    toggleDetail(false); buildClothing(); lightEl.dispatchEvent(new Event('change'));
  });
  buildClothing();
  applyLighting();
  fallback.hidden=true;
  new ResizeObserver(render).observe(viewport);
  fetch(offlineIndexUrl).then(response=>response.ok?response.json():null).then(index=>{
    if(index?.schemaVersion!==1||index.revision!==release.id)return;
    snapshots=Object.fromEntries(Object.entries(index.snapshots??{}).filter(([,entry])=>entry.quality?.status==='passed'));
    if(!Object.keys(snapshots).length)return;
    document.querySelector('#fit-source-field').hidden=false;
    updateFitSource();
  }).catch(()=>{});
  render();
}
boot();
