import {sewingSteps} from './sewing-plan.js';

const openButton=document.getElementById('assembly-open');
const workspace=document.getElementById('sewing-workspace');
const fitScene=document.querySelector('.workbench .stage-scene');
const tabs=document.getElementById('sewing-steps');
const diagrams=document.getElementById('sewing-diagrams');
const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
const colors={front:'#dce7f2',back:'#c2d0e2',sleeve:'#d3e5e2',facing:'#eedfcc',zip:'#818fa1'};
const thread='#ac451c';
let selected=0,boards=[],request=0,progress=1;
let visible=false;

function bounds(board){
  const points=[...board.pieces,...board.guides,...board.actions].flatMap(item=>item.points);
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const [x,y] of points){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
  return {l,r,t,b};
}

function measure(points){
  let total=0;
  const distances=[0];
  for(let i=1;i<points.length;i++){
    total+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
    distances.push(total);
  }
  return {total,distances};
}

function trace(ctx,points,close=false){
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for(const point of points.slice(1))ctx.lineTo(...point);
  if(close)ctx.closePath();
}

function atDistance(points,distances,length){
  if(length>=distances.at(-1))return points.at(-1);
  let i=1;
  while(distances[i]<length)i++;
  const t=(length-distances[i-1])/(distances[i]-distances[i-1]||1);
  return points[i-1].map((value,k)=>value+(points[i][k]-value)*t);
}

function draw(view,t){
  const {canvas,board,box,actions}=view;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  const dx=box.r-box.l,dy=box.b-box.t;
  const scale=Math.min((w-34)/Math.max(1,dx),(h-34)/Math.max(1,dy));
  const transform=points=>points.map(([x,y])=>[(w-scale*dx)/2+(x-box.l)*scale,(h-scale*dy)/2+(y-box.t)*scale]);
  ctx.lineJoin=ctx.lineCap='round';

  for(const {points,tone} of board.pieces){
    trace(ctx,transform(points),true);
    ctx.fillStyle=colors[tone];ctx.strokeStyle='#4d6881';ctx.lineWidth=1.1;
    ctx.fill();ctx.stroke();
  }
  for(const {points,tone} of board.guides){
    trace(ctx,transform(points));
    ctx.setLineDash([4,4]);ctx.lineWidth=1.25;
    ctx.strokeStyle=tone==='trim'?'#98482d':'#53738c';
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for(const [index,{points,action,distances,total}] of actions.entries()){
    const amount=Math.max(0,Math.min(1,t*actions.length-index));
    if(action==='press'){
      if(amount===0)continue;
      const [x,y]=transform([atDistance(points,distances,total*amount)])[0];
      ctx.fillStyle='#465c71';
      trace(ctx,[[x-12,y+6],[x-5,y-5],[x+9,y-5],[x+13,y+6]],true);ctx.fill();
      ctx.strokeStyle='#63798c';ctx.lineWidth=1;
      trace(ctx,[[x-22,y-3],[x-17,y-7]]);ctx.stroke();
      continue;
    }
    trace(ctx,transform(points));
    ctx.setLineDash([3,4]);ctx.strokeStyle='#9d7766';ctx.lineWidth=1.65;ctx.stroke();
    ctx.setLineDash([]);
    if(amount===0)continue;
    const length=total*amount,tip=atDistance(points,distances,length);
    let i=1;
    while(i<distances.length&&distances[i]<length)i++;
    trace(ctx,transform([...points.slice(0,i),tip]));
    ctx.strokeStyle=thread;ctx.lineWidth=2.8;ctx.stroke();
    if(amount<1){
      const [x,y]=transform([tip])[0];
      trace(ctx,[[x+9,y-12],[x,y]]);ctx.strokeStyle='#263a50';ctx.lineWidth=1.9;ctx.stroke();
      ctx.beginPath();ctx.arc(x,y,2.6,0,Math.PI*2);ctx.fillStyle=thread;ctx.fill();
    }
  }
}

function repaint(){
  for(const board of boards)draw(board,progress);
}

function playStep(){
  cancelAnimationFrame(request);
  if(reduced.matches){progress=1;repaint();return;}
  progress=0;
  const start=performance.now();
  const animate=now=>{
    progress=Math.min(1,(now-start)/2250);
    repaint();
    if(progress<1&&visible)request=requestAnimationFrame(animate);
  };
  request=requestAnimationFrame(animate);
}

function chooseStep(index){
  selected=index;
  const step=sewingSteps[index];
  document.getElementById('sewing-title').textContent=step.title;
  document.getElementById('sewing-detail').textContent=step.detail;
  for(const [i,button] of Array.from(tabs.children).entries())button.setAttribute('aria-pressed',String(i===index));
  boards=step.boards.map(board=>{
    const figure=document.createElement('figure');
    const caption=document.createElement('figcaption');
    const canvas=document.createElement('canvas');
    caption.textContent=board.title;
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',board.title);
    figure.append(caption,canvas);
    const box=bounds(board);
    const ratio=(box.r-box.l)/Math.max(1,box.b-box.t);
    canvas.style.aspectRatio=String(Math.max(1.15,Math.min(3.1,ratio)));
    return {board,box,actions:board.actions.map(action=>({...action,...measure(action.points)})),figure,canvas};
  });
  diagrams.replaceChildren(...boards.map(view=>view.figure));
  playStep();
}

for(const [i,step] of sewingSteps.entries()){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=(i+1)+' '+step.title;
  button.addEventListener('click',()=>chooseStep(i));
  tabs.append(button);
}

openButton.addEventListener('click',()=>{
  visible=!visible;
  openButton.setAttribute('aria-expanded',String(visible));
  openButton.textContent=visible?'返回 3D 试穿':'查看缝制步骤';
  fitScene.hidden=visible;
  fitScene.closest('.workbench').classList.toggle('sewing-open',visible);
  workspace.hidden=!visible;
  if(visible){
    chooseStep(selected);
    openButton.scrollIntoView({block:'nearest'});
  }else cancelAnimationFrame(request);
});
document.getElementById('sewing-repeat').addEventListener('click',playStep);
new ResizeObserver(()=>{if(visible)repaint();}).observe(diagrams);
