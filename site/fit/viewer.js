import * as THREE from './three.module.js';
import {pattern,createSimulation} from './cloth.js';
import {arm,defaultForm,heightScale} from './body-form.js';
import {createMannequin} from './mannequin.js';
import {createPockets} from './pockets.js';
import {createCollarFinish} from './collar-finish.js';
import {bands as bandSpecs,paintPlaid,plaidUv} from './materials.js';
import {release,releases} from './release.js';
import {project} from '../project.js';

const get=id=>document.getElementById(id);
const viewport=get('viewport');
const status=get('status');
const thickness=get('thickness');
const stiffness=get('stiffness');
const pose=get('pose');
const defaultPose=Array.from(pose.options).find(option=>option.defaultSelected)??pose.options[0];
const showModel=get('model');
const support=get('shoulder');
const hemElastic=get('hem-elastic');
const cuffElastic=get('cuff-elastic');
const shoulderWidth=get('shoulder-width');
const chestSize=get('chest-size');
const neckSize=get('neck-size');
const waistSize=get('waist-size');
const hipSize=get('hip-size');
const formView=get('form-view');
const mannequinPreset=get('mannequin-preset');
const referencePreset={...defaultForm,id:'reference',label:'基准人台'};
const mannequins=new Map([referencePreset,...(project.mannequinPresets??[])].map(form=>[form.id,form]));
const selectedMannequin=()=>mannequins.get(mannequinPreset.value)??referencePreset;
const lightPreset=get('light-preset');
const collarView=get('collar-view');
const dimensions=[
  ['shoulderWidth','肩宽',shoulderWidth],['chestSize','胸围',chestSize],['waistSize','腰围',waistSize],
  ['hipSize','臀围',hipSize],['neckSize','颈围',neckSize]
];
const formValues=()=>Object.fromEntries(dimensions.map(([key,,input])=>[key,Number(input.value)]));
const shape=()=>({...selectedMannequin(),...Object.fromEntries(dimensions.map(([key,,input])=>[key,Number(input.value)*10]))});
function selectMannequin(id){
  const preset=mannequins.get(id)??referencePreset;
  mannequinPreset.value=preset.id;
  for(const [key,,input] of dimensions){
    const value=preset[key]/10;
    const margin=key==='neckSize'?3:key==='shoulderWidth'?5:7;
    input.min=String(Math.max(5,value-margin));
    input.max=String(value+margin);
    input.value=String(value);
  }
  get('form-height').textContent=(preset.height/10)+' cm';
}
let formOnly=false;
const palette=get('palette');
const mark=get('mark');
formView.disabled=true;
const notes=get('notes');
const mm=typeof navigator.language==='string'?new Intl.NumberFormat('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:1}):null;
const locale=x=>mm?mm.format(x):x.toFixed(1);
let yaw=.24,pitch=.09;
let zoom=1;
let setup,render,setFormOnly,focusCollar;
const prefix=project.id+'-fit-notes-v1-';
const storageKey=prefix+release.id;
const copyButton=get('copy-notes');
const copyStatus=get('copy-status');
const copyManual=get('copy-manual');
const copyField=get('copy-text');
get('fit-version').textContent=release.label;
get('review-version').textContent=release.label;
function readNotes(key){
  try{
    const items=JSON.parse(localStorage.getItem(key)||'[]');
    return Array.isArray(items)?items.filter(x=>x&&Array.isArray(x.vertices)&&Array.isArray(x.weights)&&typeof x.text==='string'):[];
  }catch{return [];}
}
const feedback=readNotes(storageKey);
function earlierNotes(){
  const history=new Map(releases.slice(1).map(version=>[version.id,{version,items:readNotes(prefix+version.id)}]));
  try{
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(!key?.startsWith(prefix)||key===storageKey)continue;
      const id=key.slice(prefix.length);
      if(!/^[0-9a-f]{12}$/.test(id)||history.has(id))continue;
      const items=readNotes(key);
      const label=items.find(item=>typeof item.version==='string')?.version??id;
      if(items.length)history.set(id,{version:{id,label},items});
    }
  }catch{}
  return [...history.values()];
}
const earlier=earlierNotes();
function saveNotes(){
  try{localStorage.setItem(storageKey,JSON.stringify(feedback));}catch{}
}
const pendingNotes=()=>feedback.filter(item=>item.copyState==='pending');
let copyBusy=false;
let manualBatch=null;
function noteRow(item,isCurrent){
  const row=document.createElement('li');
  const heading=document.createElement('b');
  heading.textContent=item.panel+' · '+(item.pose==='lift'?'轻抬臂':'自然垂臂')+' · '+locale(item.thickness)+' mm';
  if(isCurrent){
    const copyState=document.createElement('span');
    copyState.className='copy-state';
    copyState.textContent={pending:'待复制',copied:'已复制'}[item.copyState]||'旧记录 · 复制状态未知';
    heading.append(copyState);
  }
  const text=document.createElement('p');
  text.textContent=item.text;
  row.append(heading,text);
  if(!isCurrent)return row;
  const actions=document.createElement('div');
  actions.className='note-actions';
  const button=document.createElement('button');
  button.type='button';
  button.textContent='定位';
  button.addEventListener('click',()=>{
    setFormOnly?.(false);
    focusCollar?.(item.collarDetail===true);
    lightPreset.value=item.lighting==='collar'?'collar':'soft';
    lightPreset.dispatchEvent(new Event('change'));
    yaw=item.yaw;pitch=item.pitch;
    pose.value=item.pose;thickness.value=item.thickness;stiffness.value=item.stiffness;
    support.checked=item.shoulder!==false;hemElastic.value=item.hemRatio??hemElastic.defaultValue;cuffElastic.value=item.cuffRatio??cuffElastic.defaultValue;
    selectMannequin(item.mannequinId);
    for(const [key,,input] of dimensions)input.value=item[key]??input.value;
    setup?.();
  });
  actions.append(button);
  if(item.copyState!=='pending'){
    const queue=document.createElement('button');
    queue.type='button';
    queue.textContent=item.copyState==='copied'?'再次加入待复制':'加入待复制';
    queue.addEventListener('click',()=>{
      item.copyState='pending';saveNotes();populateNotes();
      copyStatus.textContent='已加入待复制。';
    });
    actions.append(queue);
  }
  row.append(actions);
  return row;
}
function populateNotes(){
  notes.replaceChildren(...feedback.map(item=>noteRow(item,true)));
  const count=pendingNotes().length;
  get('review-count').textContent=count+' 条待复制';
  get('notes-empty').hidden=feedback.length>0;
  copyButton.disabled=copyBusy||count===0;
}
function populateHistory(){
  const history=get('notes-history');
  let total=0;
  for(const {version,items} of earlier){
    if(!items.length)continue;
    total+=items.length;
    const group=document.createElement('section');
    const title=document.createElement('h3');title.textContent=version.label+' · '+items.length+' 条';
    const list=document.createElement('ul');list.append(...items.map(item=>noteRow(item,false)));
    group.append(title,list);get('history-list').append(group);
  }
  history.hidden=total===0;
  get('history-count').textContent=total+' 条';
}
populateNotes();
populateHistory();

function copyComplete(batch){
  manualBatch=null;
  for(const item of batch)item.copyState='copied';
  saveNotes();copyManual.hidden=true;copyField.value='';
  copyStatus.textContent='已复制 '+release.label+' 的 '+batch.length+' 条反馈，可直接粘贴。';
  populateNotes();
}
copyField.addEventListener('copy',()=>{
  if(!manualBatch||copyField.selectionStart!==0||copyField.selectionEnd!==copyField.value.length)return;
  const batch=manualBatch;
  setTimeout(()=>{if(manualBatch===batch)copyComplete(batch);},0);
});
function feedbackContext(item){
  const context=[];
  const add=(label,value,input,unit)=>{
    if(Number.isFinite(value)&&value!==Number(input.defaultValue))context.push(label+value+unit);
  };
  if(item.pose&&item.pose!==defaultPose.value)context.push(item.pose==='lift'?'轻抬臂':'自然垂臂');
  if(item.collarDetail===true)context.push('领口近看');
  if(item.lighting==='collar')context.push('领口侧光');
  if(item.shoulder===false&&support.defaultChecked)context.push('关闭肩部支撑');
  add('厚度',item.thickness,thickness,' mm');
  add('挺度',item.stiffness,stiffness,'/100');
  add('下摆松紧',item.hemRatio,hemElastic,'%');
  add('袖口松紧',item.cuffRatio,cuffElastic,'%');
  const preset=mannequins.get(item.mannequinId)??referencePreset;
  if(preset.id!=='reference')context.push('人台 '+preset.label+' · '+preset.height/10+' cm');
  for(const [key,label] of dimensions){
    if(Number.isFinite(item[key]) && item[key]!==preset[key]/10)context.push(label+item[key]+' cm');
  }
  if(Number.isFinite(item.yaw)&&Number.isFinite(item.pitch)){
    const yawDegrees=item.yaw*180/Math.PI;
    const heading=((yawDegrees%360+540)%360)-180;
    const angle=value=>String(Math.round(value*10)/10);
    context.push('视角 '+angle(heading)+'°/'+angle(item.pitch*180/Math.PI)+'°');
  }
  return context;
}

function feedbackText(batch){
  const contexts=batch.map(feedbackContext);
  const common=contexts[0].filter(value=>contexts.every(context=>context.includes(value)));
  const header=[
    project.feedbackTitle+' · '+release.label+' 试穿反馈',
    '纸样坐标 mm，视角为水平角/俯角（正面 0°）。默认'+defaultPose.textContent+'，未列出的试穿参数用默认值。'
  ];
  if(common.length)header.push('共用：'+common.join('，'));
  const lines=batch.map((item,index)=>{
    const location=Array.isArray(item.paper)&&item.paper.length===2&&item.paper.every(Number.isFinite)
      ? ' ('+item.paper.join(', ')+')':'';
    const details=contexts[index].filter(value=>!common.includes(value));
    const extra=details.length?' ['+details.join('，')+']':'';
    const note=item.text.replace(/\r?\n/g,'\n   ');
    return (index+1)+'. '+item.panel+location+extra+'：'+note;
  });
  return header.join('\n')+'\n\n'+lines.join('\n');
}

copyButton.addEventListener('click',async()=>{
  const batch=pendingNotes();
  if(copyBusy||!batch.length)return;
  copyBusy=true;copyButton.disabled=true;
  const text=feedbackText(batch);
  try{
    await navigator.clipboard.writeText(text);
    copyComplete(batch);
  }catch{
    manualBatch=batch;
    copyField.value=text;copyManual.hidden=false;
    copyField.focus();copyField.select();copyField.setSelectionRange(0,text.length);
    try{
      if(document.execCommand('copy')){copyComplete(batch);return;}
    }catch{}
    copyStatus.textContent='本版反馈已选中，可以手动复制。';
  }finally{
    copyBusy=false;populateNotes();
  }
});
function texture(){
  const canvas=document.createElement('canvas');
  paintPlaid(canvas);
  const t=new THREE.CanvasTexture(canvas);
  t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.anisotropy=8;
  return t;
}
function start(){
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.setClearColor(0xeff4fa,0);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.32;
  const canvas=renderer.domElement;
  canvas.tabIndex=0;canvas.setAttribute('aria-label','三维试穿。拖动或按方向键旋转，滚轮缩放。');
  viewport.append(canvas);
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera();
  const fill=new THREE.HemisphereLight(0xf5f8ff,0xb1bed1,2.0);
  scene.add(fill);
  const key=new THREE.DirectionalLight(0xfff4df,2.4);
  key.position.set(450,1000,600);
  key.target.position.set(0,753,30);
  scene.add(key,key.target);
  key.castShadow=true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-245,right:245,top:235,bottom:-235,near:5,far:1450});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias=-.00015;
  key.shadow.normalBias=.8;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const rim=new THREE.DirectionalLight(0xcfddfe,1.6);
  scene.add(rim,rim.target);
  const collarKeyOffset=new THREE.Vector3(-475,216,325);
  const collarRimOffset=new THREE.Vector3(-650,880,-440);
  const mannequin=createMannequin(scene);
  const clothGroup=new THREE.Group();scene.add(clothGroup);
  const marksGroup=new THREE.Group();scene.add(marksGroup);
  const fabricTexture=texture();
  const ribCanvas=document.createElement('canvas');
  ribCanvas.width=256;ribCanvas.height=4;
  const rib=ribCanvas.getContext('2d');
  for(let i=0;i<256;i++){
    const value=Math.round(128+84*Math.cos(i/256*20*Math.PI));
    rib.fillStyle='rgb('+value+','+value+','+value+')';
    rib.fillRect(i,0,1,4);
  }
  const ribTexture=new THREE.CanvasTexture(ribCanvas);
  ribTexture.wrapS=THREE.RepeatWrapping;
  const plainBand=new THREE.MeshStandardMaterial({map:fabricTexture,bumpMap:ribTexture,bumpScale:1.3,side:THREE.DoubleSide,roughness:.9});
  const bandsColor=new THREE.MeshStandardMaterial({color:0x857cac,side:THREE.DoubleSide,roughness:.9});
  const gold=new THREE.MeshBasicMaterial({color:0xb6c7ea});
  const seamColor=new THREE.LineBasicMaterial({color:0xf1d7a7,transparent:true,opacity:.75});
  const strainColor=new THREE.Color(), strainL=new THREE.Color('#5fb1cb'), strainM=new THREE.Color('#e2bc65'), strainH=new THREE.Color('#c64040');
  const pockets=createPockets(clothGroup,fabricTexture);
  const collarFinish=createCollarFinish(clothGroup,fabricTexture);
  const geom=new THREE.BufferGeometry();
  const points=new Float32Array(pattern.vertices.length*3);
  const uvs=new Float32Array(pattern.vertices.length*2);
  for(let i=0;i<pattern.vertices.length;i++){
    const [x,y]=pattern.vertices[i];
    uvs.set(plaidUv(x,y),2*i);
  }
  geom.setAttribute('position',new THREE.BufferAttribute(points,3).setUsage(THREE.DynamicDrawUsage));
  geom.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
  const colors=new Float32Array(points.length);
  geom.setAttribute('color',new THREE.BufferAttribute(colors,3).setUsage(THREE.DynamicDrawUsage));
  const groups=[];
  const triangles=[];
  for(const [id,panel] of pattern.panels.entries()){
    const first=triangles.length;
    triangles.push(...panel.tri);
    geom.addGroup(first,panel.tri.length,id);
    groups.push({first:first/3,end:triangles.length/3,panel:panel.name});
  }
  geom.setIndex(triangles);
  const paint=[0x6995be,0x9986b7,0x8ab2a2,0x6995be,0x9986b7,0xe0ae7e,0xc69b87];
  const fabricMats=paint.map(()=>new THREE.MeshStandardMaterial({map:fabricTexture,side:THREE.DoubleSide,roughness:.87}));
  const hiddenCollar=new THREE.MeshBasicMaterial({visible:false,side:THREE.DoubleSide});
  const finishedFabricMats=fabricMats.map((material,i)=>pattern.vertices[pattern.panels[i].tri[0]][2]===3?hiddenCollar:material);
  const panelMats=paint.map(color=>new THREE.MeshStandardMaterial({color,side:THREE.DoubleSide,roughness:.9}));
  const strainMat=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.85});
  const strainMats=pattern.panels.map(()=>strainMat);
  const fabric=new THREE.Mesh(geom,fabricMats);fabric.frustumCulled=false;
  fabric.castShadow=fabric.receiveShadow=true;clothGroup.add(fabric);
  const seamGeom=new THREE.BufferGeometry();
  const seamPoints=new Float32Array(pattern.outline.length*6);
  seamGeom.setAttribute('position',new THREE.BufferAttribute(seamPoints,3).setUsage(THREE.DynamicDrawUsage));
  const seams=new THREE.LineSegments(seamGeom,seamColor);seams.frustumCulled=false;clothGroup.add(seams);

  const ringRows=[0,.13,.64,.92,1,1];
  function makeBand(spec){
    const g=new THREE.BufferGeometry();
    const {indices,side,cut,width}=spec;
    const n=indices.length, columns=n+(side?1:0), rows=ringRows.length;
    const buf=new Float32Array(columns*rows*3);
    const uv=new Float32Array(columns*rows*2);
    const idx=[];
    for(let i=0;i<columns;i++){
      const x=i*cut/(columns-1);
      const y=pattern.vertices[indices[0]][1];
      for(let row=0;row<rows;row++)uv.set(plaidUv(x,y+ringRows[row]*width),(i*rows+row)*2);
      if(i>0)for(let row=0;row<rows-1;row++){
        const k=(i-1)*rows+row,j=i*rows+row;
        idx.push(k,j,k+1,k+1,j,j+1);
      }
    }
    g.setAttribute('position',new THREE.BufferAttribute(buf,3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setIndex(idx);
    const part=new THREE.Mesh(g,plainBand);
    part.frustumCulled=false;clothGroup.add(part);
    return {...spec,g,buf,columns,part};
  }
  const ms=pattern.marks;
  const bands=bandSpecs.map(makeBand);
  const zipGeometry=new THREE.BufferGeometry();
  const zipperIndices=ms.fronts[1].zip;
  const zipPoints=new Float32Array((zipperIndices.length+1)*6);
  zipGeometry.setAttribute('position',new THREE.BufferAttribute(zipPoints,3).setUsage(THREE.DynamicDrawUsage));
  const teeth=new THREE.LineSegments(zipGeometry,new THREE.LineBasicMaterial({color:0xcbd7e9}));
  teeth.frustumCulled=false;clothGroup.add(teeth);
  const slider=new THREE.Mesh(new THREE.BoxGeometry(7,11,3),gold);clothGroup.add(slider);

  let simulation,ready=false,dirty=true,drawn=false,work=0;
  let collarCamera=null;
  function applyLighting(){
    const side=lightPreset.value==='collar';
    fill.intensity=side?1.26:2.04;
    key.intensity=side?4.8:2.75;
    rim.intensity=side?1.5:1.64;
    key.target.position.set(0,753*heightScale,side?0:30);
    rim.target.position.set(0,side?753*heightScale:0,0);
    if(!side){
      key.position.set(420,1040,620);
      rim.position.set(-650,880,-440);
    }
    renderer.shadowMap.enabled=side;
    renderer.toneMappingExposure=side?1.58:1.42;
    dirty=true;
  }
  lightPreset.addEventListener('change',applyLighting);
  focusCollar=active=>{
    if(active===Boolean(collarCamera))return;
    if(active){
      collarCamera={yaw,pitch,zoom};
      yaw=.34;pitch=.24;zoom=1;
      lightPreset.value='collar';
      applyLighting();
    }else{
      ({yaw,pitch,zoom}=collarCamera);
      collarCamera=null;
    }
    collarView.setAttribute('aria-pressed',String(active));
    collarView.textContent=active?'回到全衣':'领口近看';
    dirty=true;
  };
  const angleButtons=Array.from(document.querySelectorAll('[data-angle]'));
  const zoomButtons=Array.from(document.querySelectorAll('[data-zoom]'));

  const contactSum=new Float32Array(pattern.vertices.length),contactCount=new Uint16Array(pattern.vertices.length);
  function deriveStrain(){
    contactSum.fill(0);contactCount.fill(0);
    for(const [a,b,rest] of pattern.edges){
      const ka=a*3,kb=b*3;
      const edge=Math.hypot(points[ka]-points[kb],points[ka+1]-points[kb+1],points[ka+2]-points[kb+2]);
      const strain=Math.max(0,edge/rest-1);
      contactSum[a]+=strain;contactSum[b]+=strain;contactCount[a]++;contactCount[b]++;
    }
    for(let i=0;i<contactCount.length;i++){
      const value=contactSum[i]/Math.max(contactCount[i],1);
      if(value<.08) strainColor.copy(strainL).lerp(strainM,value/.08);
      else strainColor.copy(strainM).lerp(strainH,Math.min(1,(value-.08)/.11));
      colors.set([strainColor.r,strainColor.g,strainColor.b],i*3);
    }
    geom.attributes.color.needsUpdate=true;
  }
  function updateBands(){
    const thicknessMm=Number(thickness.value);
    const form=shape();
    for(const [bandIndex,b] of bands.entries()){
      if(!b.part.visible)continue;
      const armModel=b.side?arm(b.side,pose.value,form.shoulderWidth,form.height/980):null;
      const positions=simulation.bandPoints[bandIndex];
      for(let i=0;i<b.columns;i++){
        const k=i%b.indices.length,j=b.indices[k]*3;
        const x=points[j],y=points[j+1],z=points[j+2];
        const lower=positions[k];
        let nx=lower[0],ny=0,nz=lower[2];
        if(armModel){
          const px=lower[0]-armModel.shoulder[0],py=lower[1]-armModel.shoulder[1];
          const axial=px*armModel.dx+py*armModel.dy;
          nx=px-axial*armModel.dx;ny=py-axial*armModel.dy;
        }
        const norm=Math.hypot(nx,ny,nz)||1;
        const c=Math.cos(k*Math.PI*2/3);
        for(const [row,t] of ringRows.entries()){
          const inner=row===ringRows.length-1;
          const relief=inner?-Math.max(1.2,thicknessMm*.65):Math.sin(t*Math.PI)*(.95+.48*thicknessMm+.75*c);
          b.buf.set([THREE.MathUtils.lerp(x,lower[0],t)+nx/norm*relief,
            THREE.MathUtils.lerp(y,lower[1],t)+ny/norm*relief,
            THREE.MathUtils.lerp(z,lower[2],t)+nz/norm*relief],(i*ringRows.length+row)*3);
        }
      }
      b.g.attributes.position.needsUpdate=true;b.g.computeVertexNormals();
    }
  }
  function updateZipper(){
    const coords=zipperIndices.map(i=>[points[i*3],points[i*3+1],points[i*3+2]+2]);
    const hem=simulation.bandPoints[0][0];
    coords.unshift([hem[0],hem[1],hem[2]+2]);

    let a=coords[0];
    for(let i=1;i<coords.length;i++){
      const b=coords[i];zipPoints.set([...a,...b],6*(i-1));a=b;
    }
    zipPoints.set([...a,...a],6*(coords.length-1));
    zipGeometry.attributes.position.needsUpdate=true;
    slider.position.set(a[0],a[1]-5,a[2]+1);
  }
  function updateMarkers(){
    marksGroup.clear();
    for(let i=0;i<feedback.length;i++){
      const item=feedback[i];
      if(!item.vertices.every(v=>Number.isInteger(v)&&v>=0&&v<pattern.vertices.length))continue;
      const point=new THREE.Vector3();
      for(let k=0;k<3;k++){
        const index=item.vertices[k]*3;
        point.addScaledVector(new THREE.Vector3(points[index],points[index+1],points[index+2]),item.weights[k]);
      }
      const m=new THREE.Mesh(markerShape,markerMaterial);
      m.position.copy(point);marksGroup.add(m);
    }
  }
  const markerShape=new THREE.SphereGeometry(5,12,10);
  const markerMaterial=new THREE.MeshBasicMaterial({color:0xfe8b36,depthTest:false});
  function sync(){
    points.set(simulation.position);
    clothGroup.visible=!formOnly;
    mannequin.group.visible=ready&&(formOnly||showModel.checked);
    marksGroup.visible=!formOnly;
    const display=palette.value;
    for(const b of bands)b.part.material=display==='panels'?bandsColor:plainBand;
    seams.visible=display==='panels';
    get('strain-key').hidden=display!=='strain';
    pockets.update(points,Number(thickness.value),display);
    geom.attributes.position.needsUpdate=true;geom.computeVertexNormals();
    const finished=display==='fabric';
    fabric.material=display==='panels'?panelMats:display==='strain'?strainMats:finishedFabricMats;
    collarFinish.update(points,geom.attributes.normal.array,Number(thickness.value),finished&&!formOnly);
    for(let i=0;i<pattern.outline.length;i++){
      const [a,b]=pattern.outline[i];
      seamPoints.set(points.subarray(a*3,a*3+3),i*6);
      seamPoints.set(points.subarray(b*3,b*3+3),i*6+3);
    }
    seamGeom.attributes.position.needsUpdate=true;
    if(display==='strain')deriveStrain();
    updateBands();updateZipper();updateMarkers();dirty=true;
  }
  function showParameters(){
    get('thickness-value').value=locale(Number(thickness.value))+' mm';
    get('stiffness-value').value=stiffness.value+' / 100';
    get('hem-elastic-value').value=hemElastic.value+'%';
    get('cuff-elastic-value').value=cuffElastic.value+'%';
    for(const [,,input] of dimensions)get(input.id+'-value').value=locale(Number(input.value))+' cm';
  }
  function showBandPerimeters(){
    const circumference=simulation.bandPoints.map((ring,index)=>{
      let total=0;
      for(let i=index===0?1:0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+ring.length-1)%ring.length];
        total+=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      }
      return total;
    });
    get('opening').textContent='模拟开口 · 下摆 '+locale(circumference[0]/10)+' cm，袖口约 '+locale((circumference[1]+circumference[2])/20)+' cm';
  }
  setup=()=>{
    clearTimeout(adjust);
    const form=shape();
    showParameters();
    get('opening').textContent='计算模拟开口…';
    simulation=createSimulation({pose:pose.value,thickness:Number(thickness.value),stiffness:Number(stiffness.value)/100,shoulder:support.checked,hemRatio:Number(hemElastic.value)/100,cuffRatio:Number(cuffElastic.value)/100,...form});
    work=0;ready=false;formView.disabled=collarView.disabled=true;
    mannequin.rebuild(form,pose.value);
    status.textContent='布料正在落稳…';
    sync();
  };
  function cameraUpdate(){
    const w=Math.max(viewport.clientWidth,1),h=Math.max(viewport.clientHeight,1),aspect=w/h;
    const formHeight=selectedMannequin().height;
    const scale=formHeight/980;
    const width=(pose.value==='lift'?770:620)*scale;
    const fitHeight=Math.max(675*scale,width/aspect);
    const height=(formOnly?Math.max(formHeight*1.11,width/aspect):collarCamera?Math.max(214*scale,285*scale/aspect):fitHeight)/zoom;
    camera.left=-height*aspect/2;camera.right=height*aspect/2;
    camera.top=height/2;camera.bottom=-height/2;camera.near=1;camera.far=3100;
    const center=formOnly?formHeight*.5:collarCamera?768*scale:693*scale;
    camera.position.set(1250*Math.sin(yaw)*Math.cos(pitch),center+1250*Math.sin(pitch),1250*Math.cos(yaw)*Math.cos(pitch));
    camera.lookAt(0,center,0);camera.updateProjectionMatrix();
  }
  let oldSize='';
  render=()=>{
    if(!viewport.clientWidth||!viewport.clientHeight){dirty=false;return;}
    const next=viewport.clientWidth+'×'+viewport.clientHeight;
    if(next!==oldSize){renderer.setSize(viewport.clientWidth,viewport.clientHeight,false);oldSize=next;}
    cameraUpdate();
    if(lightPreset.value==='collar'){
      // Keep the light direction fixed in the viewer's frame as the collar turns on screen.
      key.position.copy(collarKeyOffset).applyQuaternion(camera.quaternion).add(key.target.position);
      rim.position.copy(collarRimOffset).applyQuaternion(camera.quaternion).add(rim.target.position);
    }
    renderer.render(scene,camera);dirty=false;
  };
  const observer=new ResizeObserver(()=>{dirty=true;});observer.observe(viewport);
  setFormOnly=active=>{
    if(active===formOnly)return;
    if(active)focusCollar(false);
    formOnly=active;
    zoom=1;
    formView.setAttribute('aria-pressed',String(active));
    formView.textContent=active?'返回试穿':'单看人台';
    mark.disabled=active;
    if(active){mark.setAttribute('aria-pressed','false');canvas.classList.remove('marking');}
  };
  showModel.addEventListener('change',()=>{if(formOnly)setFormOnly(false);sync();});
  formView.addEventListener('click',()=>{
    if(!ready)return;
    setFormOnly(!formOnly);
    sync();
  });
  collarView.addEventListener('click',()=>{
    if(!ready)return;
    setFormOnly(false);
    focusCollar(!collarCamera);
    sync();
  });
  support.addEventListener('change',setup);
  palette.addEventListener('change',sync);
  let adjust;
  for(const input of [thickness,stiffness,hemElastic,cuffElastic,...dimensions.map(([,,input])=>input)]){
    input.addEventListener('input',()=>{
      showParameters();
      clearTimeout(adjust);adjust=setTimeout(setup,100);
    });
  }
  mannequinPreset.addEventListener('change',()=>{
    selectMannequin(mannequinPreset.value);
    setup();
  });
  pose.addEventListener('change',setup);
  for(const b of angleButtons){
    b.addEventListener('click',()=>{yaw=Number(b.dataset.angle)*Math.PI/180;pitch=.05;dirty=true;});
  }
  get('reset').addEventListener('click',()=>{
    setFormOnly(false);
    focusCollar(false);
    lightPreset.value='soft';applyLighting();
    pose.value=defaultPose.value;
    for(const input of [thickness,stiffness,hemElastic,cuffElastic])input.value=input.defaultValue;
    selectMannequin(referencePreset.id);
    showModel.checked=true;support.checked=true;
    palette.value='fabric';yaw=.24;pitch=.09;zoom=1;mark.setAttribute('aria-pressed','false');setup();
  });
  mark.addEventListener('click',()=>{
    const on=mark.getAttribute('aria-pressed')!=='true';mark.setAttribute('aria-pressed',String(on));
    canvas.classList.toggle('marking',on);
    if(on) canvas.focus();
  });

  for(const button of zoomButtons){
    button.addEventListener('click',()=>{
      zoom=THREE.MathUtils.clamp(zoom+Number(button.dataset.zoom),.7,1.9);
      dirty=true;
    });
  }

  const picker=new THREE.Raycaster();
  const tmp=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
  function pick(event){
    if(!ready||mark.getAttribute('aria-pressed')!=='true')return;
    const rect=canvas.getBoundingClientRect();
    picker.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1),camera);
    geom.computeBoundingSphere();
    const accessory=picker.intersectObjects(pockets.meshes)[0];
    const hit=picker.intersectObject(fabric)[0];
    if(!hit||!hit.face)return;
    const vertices=[hit.face.a,hit.face.b,hit.face.c];
    for(let k=0;k<3;k++) tmp[k].fromArray(points,vertices[k]*3);
    const weights=new THREE.Vector3();
    THREE.Triangle.getBarycoord(hit.point,...tmp,weights);
    const paper=[0,0];
    for(let i=0;i<3;i++){
      const v=pattern.vertices[vertices[i]],w=weights.getComponent(i);
      paper[0]+=v[0]*w;paper[1]+=v[1]*w;
    }
    const panel=accessory&&accessory.distance<hit.distance?accessory.object.userData.name:
      groups.find(row=>hit.faceIndex>=row.first&&hit.faceIndex<row.end)?.panel||'衣片';
    const dialog=get('note-dialog'),field=get('note-text');
    get('note-title').textContent=panel+' · 试穿标注';
    field.value='';
    const snapshot={panel,version:release.label,revision:release.id,patternRevision:pattern.version,vertices,weights:weights.toArray(),paper:paper.map(v=>Math.round(v*10)/10),pose:pose.value,
      thickness:Number(thickness.value),stiffness:Number(stiffness.value),shoulder:support.checked,hemRatio:Number(hemElastic.value),cuffRatio:Number(cuffElastic.value),...formValues(),mannequinId:mannequinPreset.value,yaw,pitch,lighting:lightPreset.value,collarDetail:Boolean(collarCamera)};
    dialog.showModal();field.focus();
    get('note-save').onclick=()=>{
      const text=field.value.trim();if(!text){field.focus();return;}
      feedback.push({...snapshot,text,copyState:'pending'});saveNotes();populateNotes();updateMarkers();dirty=true;
      mark.setAttribute('aria-pressed','false');canvas.classList.remove('marking');dialog.close();
    };
  }
  get('note-cancel').onclick=()=>get('note-dialog').close();
  let drag;
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    canvas.setPointerCapture(event.pointerId);
    drag={x:event.clientX,y:event.clientY,yaw,pitch,moved:false};
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(Math.hypot(dx,dy)>4)drag.moved=true;
    if(!drag.moved)return;
    yaw=drag.yaw-dx*.010;
    pitch=THREE.MathUtils.clamp(drag.pitch+dy*.008,-.65,.92);
    dirty=true;
  });
  canvas.addEventListener('pointerup',event=>{if(drag&&!drag.moved)pick(event);drag=null;});
  canvas.addEventListener('pointercancel',()=>{drag=null;});
  canvas.addEventListener('wheel',event=>{
    if(document.activeElement!==canvas)return;
    event.preventDefault();
    zoom=THREE.MathUtils.clamp(zoom*Math.exp(-event.deltaY*.001),.7,1.9);dirty=true;
  },{passive:false});
  canvas.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='ArrowLeft')yaw+=.17;
    if(event.key==='ArrowRight')yaw-=.17;
    if(event.key==='ArrowUp')pitch=Math.min(.92,pitch+.13);
    if(event.key==='ArrowDown')pitch=Math.max(-.65,pitch-.13);
    if(event.key==='+')zoom=Math.min(1.9,zoom+.1);
    if(event.key==='-')zoom=Math.max(.7,zoom-.1);
    dirty=true;
  });
  function frame(time){
    requestAnimationFrame(frame);
    if(!ready){
      const end=performance.now()+10;
      do {simulation.step();work++;}while(work<68&&performance.now()<end);
      sync();
      if(work>=68){
        ready=true;sync();showBandPerimeters();formView.disabled=collarView.disabled=false;status.textContent='模拟完成 · '+locale(Number(thickness.value))+' mm';
      }
    }
    if(dirty)render();
    if(!drawn){drawn=true;get('fallback').hidden=true;}
  }
  applyLighting();setup();requestAnimationFrame(frame);
}
try{start();}catch(error){
  status.textContent='当前浏览器无法启动 3D 预览';
  get('fallback').hidden=false;
  get('fallback-note').textContent='三维试穿需要支持 WebGL 的浏览器。可继续查看纸样和线稿。';
  console.error(error);
}
