import data from './barn-data.js';

const {pieces,edges}=data;
const palette={cloth:'#e8caa6',contrast:'#bb9474',cut:'#654832',mark:'#8e7764',sew:'#bd4f23'};
const moved=(points,dx,dy)=>points.map(([x,y])=>[x+dx,y+dy]);
const lines=(...rails)=>rails.flatMap((rail,i)=>rail.slice(i===0?0:1));
const close=points=>[...points,points[0]];
const item=(key,paths,offset=[0,0])=>{
  const [dx,dy]=offset;
  return {shape:moved(close(pieces[key].net),dx,dy),
    guides:pieces[key].placement.map(path=>moved(path,dx,dy)),
    stitches:paths.map(path=>moved(path,dx,dy)),
    fill:['05','06','09','10','11','12'].includes(key)?palette.contrast:palette.cloth};
};
const steps=[
  {title:'做贴袋和袋盖',detail:'先翻折贴袋口，再缝袋底与两侧。袋盖侧边和下缘合缝翻出，用咖色窄条包直上口，沿包边下缘压缝，把袋盖固定在前片定位线上。',
   diagrams:[['贴袋缝两侧和底边',item('01',[moved(pieces['07'].net.slice(1).concat([pieces['07'].net[0]]),...data.pocketOrigin)])],
             ['袋盖侧边与下缘',item('08',[pieces['08'].net.slice(1).concat([pieces['08'].net[0]])])],
             ['袋盖直上口包边',item('08',[pieces['08'].net.slice(0,2)])]]},
  {title:'合肩缝',detail:'前后片正面相对，肩颈点和肩外点对齐后车缝。',
   diagrams:[['前肩缝',item('01',[edges.front.shoulder])],['后肩缝',item('02',[edges.back.shoulder])]]},
  {title:'平装袖山',detail:'袖山顶对肩点，单点对前袖窿，双点对后袖窿，沿净缝线平装。',
   diagrams:[['前袖窿',item('01',[edges.front.arm])],['袖山',item('03',[lines(edges.sleeve.cap_front,edges.sleeve.cap_back)])],
             ['后袖窿',item('02',[edges.back.arm])]]},
  {title:'连缝袖底和侧缝',detail:'袖片对折后从袖口开始，经腋下连续车缝到下摆，再处理内侧毛边。',
   diagrams:[['袖底缝两边对齐',item('03',[edges.sleeve.under_front,edges.sleeve.under_back])],
             ['衣身侧缝',item('01',[edges.front.side])]]},
  {title:'做双层立领',detail:'咖色内领反面加薄机织衬。两层正面相对车合领顶和前领角，领根留口，修薄领角缝份后翻出。顺着外张领型整烫领顶。',
   diagrams:[['浅棕绗棉外领 · 合领顶和前领角',item('04',[lines(edges.collar.end,edges.collar.top)])],
             ['咖色无绗线内领 · 虚线为领根', {...item('05',[]),guides:[lines(edges.collar.neck_back,edges.collar.neck_front)]}]]},
  {title:'上立领与门襟贴边',detail:'把咖色前贴边和外布沿直襟、前领口一起疏缝。绗棉外领领根对齐后中、肩点、前后领口中点，前端一直车到对襟净边，咖色内领折入覆盖领根缝。',
   diagrams:[['绗棉外领领根',item('04',[lines(edges.collar.neck_back,edges.collar.neck_front)])],
             ['咖色前贴边沿对襟和前领口疏缝',item('06',[lines(edges.facing.opening,edges.facing.neck)])],
             ['衣身前领口',item('01',[edges.front.neck])]]},
  {title:'包边与装按扣',detail:'两侧对襟各用一条咖色窄斜条包合外布与贴边，正面净露约 3 mm。包袖口和下摆，再按前中标记装四组按扣。',
   diagrams:[['对襟包边',item('01',[edges.front.opening])],
             ['袖口包边',item('03',[edges.sleeve.cuff])],
             ['前下摆与圆角',item('01',[lines(edges.front.hem,edges.front.corner)])],
             ['后下摆',item('02',[edges.back.hem])]]},
];

function painter(canvas,points,padding){
  const ctx=canvas.getContext('2d');
  const [w,h]=[canvas.width,canvas.height];
  ctx.clearRect(0,0,w,h);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const [l,r,t,b]=[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
  const scale=Math.min((w-padding*2)/Math.max(1,r-l),(h-padding*2)/Math.max(1,b-t));
  const coord=([x,y])=>[w/2+(x-(l+r)/2)*scale,h/2+(y-(t+b)/2)*scale];
  function stroke(path, {color=palette.cut,width=2,dash=[],fill}={}){
    if(path.length<2)return;
    ctx.beginPath();ctx.moveTo(...coord(path[0]));
    for(const point of path.slice(1))ctx.lineTo(...coord(point));
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function dot(point,radius,color){
    ctx.beginPath();ctx.arc(...coord(point),radius,0,Math.PI*2);
    ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.setLineDash([]);ctx.stroke();
  }
  return {stroke,dot};
}

function partial(path,progress){
  const lengths=path.slice(1).map(([x,y],i)=>Math.hypot(x-path[i][0],y-path[i][1]));
  let remaining=lengths.reduce((a,b)=>a+b,0)*progress;
  const result=[path[0]];
  for(let i=0;i<lengths.length&&remaining>0;i++){
    const t=Math.min(1,remaining/lengths[i]);
    const [x,y]=path[i], [toX,toY]=path[i+1];
    result.push([x+(toX-x)*t,y+(toY-y)*t]);remaining-=lengths[i];
  }
  return result;
}

function drawStep(canvas,diagram,progress){
  const {stroke}=painter(canvas,diagram.shape,13);
  stroke(diagram.shape,{fill:diagram.fill});
  for(const path of diagram.guides)stroke(path,{color:palette.mark,width:1,dash:[5,4]});
  for(const path of diagram.stitches){
    stroke(path,{color:palette.mark,width:1.7,dash:[5,4]});
    stroke(partial(path,progress),{color:palette.sew,width:3.2});
  }
}

const navigation=document.querySelector('#sewing-steps');
const rack=document.querySelector('#sewing-diagrams');
let active=0,frame=0,current=[];
const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
function play(){
  cancelAnimationFrame(frame);
  const start=performance.now();
  function draw(now){
    const progress=motion.matches?1:Math.min(1,(now-start)/1250);
    for(const [canvas,diagram] of current)drawStep(canvas,diagram,progress);
    if(progress<1)frame=requestAnimationFrame(draw);
  }
  draw(start);
}
function select(index){
  active=index;
  const step=steps[index];
  for(const [i,button] of [...navigation.children].entries())button.setAttribute('aria-pressed',String(i===active));
  document.querySelector('#sewing-title').textContent=step.title;
  document.querySelector('#sewing-detail').textContent=step.detail;
  const figures=step.diagrams.map(([label,diagram])=>{
    const figure=document.createElement('figure'), caption=document.createElement('figcaption'), canvas=document.createElement('canvas');
    caption.textContent=label;canvas.width=400;canvas.height=250;
    canvas.setAttribute('aria-label',label);figure.append(caption,canvas);
    return {figure,canvas,diagram};
  });
  rack.replaceChildren(...figures.map(x=>x.figure));
  current=figures.map(({canvas,diagram})=>[canvas,diagram]);
  play();
}
for(const [i,step] of steps.entries()){
  const button=document.createElement('button');
  button.type='button';button.textContent=(i+1)+' '+step.title;
  button.addEventListener('click',()=>select(i));navigation.append(button);
}
document.querySelector('#sewing-repeat').addEventListener('click',play);
select(0);

function drawPiece(canvas,piece,padding){
  const {stroke,dot}=painter(canvas,piece.cut,padding);
  stroke(piece.cut,{fill:palette.cloth});
  stroke(close(piece.net),{color:palette.mark,width:1.7,dash:[6,4]});
  stroke(piece.grain,{color:palette.mark,width:1.3});
  for(const path of piece.placement)stroke(path,{color:palette.mark,width:1.2,dash:[3,3]});
  for(const point of [...piece.match,...piece.snaps])dot(point,2,palette.cut);
}
const dialog=document.querySelector('#piece-preview');
for(const button of document.querySelectorAll('[data-piece]')){
  const piece=pieces[button.dataset.piece];
  drawPiece(button.querySelector('canvas'),piece,11);
  button.addEventListener('click',()=>{
    dialog.querySelector('h3').textContent=button.querySelector('strong').textContent;
    drawPiece(dialog.querySelector('canvas'),piece,23);
    dialog.showModal();
  });
}
dialog.querySelector('button').addEventListener('click',()=>dialog.close());
