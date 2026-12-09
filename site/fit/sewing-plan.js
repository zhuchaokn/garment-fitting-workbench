import pattern from './pattern-data.js';

const {marks,vertices,accessories,bandCut,facings}=pattern;
const xy=ids=>ids.map(i=>vertices[i].slice(0,2));
const attach=(part,...names)=>names.flatMap((name,i)=>xy(part[name]).slice(i===0?0:1));
const mirror=points=>points.map(([x,y])=>[-x,y]);
const reverse=points=>points.slice().reverse();
const shift=(points,dx,dy)=>points.map(([x,y])=>[x+dx,y+dy]);
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const piece=(points,tone='front')=>({points,tone});
const stitch=(points,action='sew')=>({points,action});
const guide=(points,tone='fold')=>({points,tone});
const board=(title,pieces,actions,guides=[])=>({title,pieces,actions,guides});
const front=marks.fronts[1],back=marks.back,sleeve=marks.sleeves[1],collar=marks.collars[1];
const frontOutline=attach(front,'neck','shoulder','arm','side','hem','zip');
const backOutline=attach(back,'neckL','shoulderL','armL','sideL','hemL','hemR','sideR','armR','shoulderR','neckR');
const sleeveOutline=attach(sleeve,'frontCap','frontEdge','cuff','backEdge','backCap');
const neckOutline=attach(collar,'base','point','outer');
const fullCollar=[...neckOutline,...mirror(reverse(neckOutline)).slice(1)];
const collarFree=attach(collar,'point','outer');
const freeEdge=[...mirror(collarFree),...reverse(collarFree).slice(1)];
const collarBase=[...reverse(mirror(xy(collar.base))),...xy(collar.base).slice(1)];
const pocket=accessories.find(item=>item.role==='pocket');
const flap=accessories.find(item=>item.role==='flap');
const outline=item=>item.outline.map(i=>item.points[i].slice(0,2));
const pocketOutline=outline(pocket),flapOutline=outline(flap);
const bagOpening=pocketOutline.slice(0,2);
const flapOpening=flapOutline.slice(0,2);
const pocketSeam=pocketOutline.slice(1);
const flapSeam=flapOutline.slice(1);
const cuff=xy(sleeve.cuff);
const band=pattern.bands;
const [cuffLeft,cuffY]=cuff[0],cuffRight=cuff.at(-1)[0];
const bodyHem=xy(back.hemL)[0];
const zipEdge=reverse(xy(front.zip));
const zipStart=zipEdge[0][1],zipEnd=zipEdge.at(-1)[1];
const shoulders=[stitch(xy(back.shoulderL)),stitch(reverse(xy(back.shoulderR)))];
const armholeFront=xy(front.arm);
const armholeBack=xy(back.armL);
const frontCrop=frontOutline.filter(([,y])=>y<=177);
const backCrop=backOutline.filter(([,y])=>y<=177);
const frontNeck=xy(front.neck),backNeck=xy(back.neckL);
const neckFrontMini=[[0,119],...[...frontNeck,...xy(front.shoulder).slice(1)], [165,119]];
const neckBackMini=[[0,119],...[...backNeck,...xy(back.shoulderL).slice(1)],[165,119]];
const shoulderGuides=[guide(frontNeck),guide(mirror(frontNeck))];

export const sewingSteps=[
  {
    title:'做贴袋和袋盖',
    detail:'先折烫并车袋口，再沿袋身两侧和底边缝到前片。袋盖正面相对，车外圈后翻出，最后沿上口装到袋身上方。',
    boards:[
      board('贴袋 · 袋口折缝，再车三边',[piece(pocketOutline,'front')],
        [stitch(shift(bagOpening,0,8)),stitch(pocketSeam)],[guide(shift(bagOpening,0,10))]),
      board('袋盖 · 缝外缘，留上口翻出',[piece(shift(flapOutline,0,4),'back'),piece(flapOutline,'facing')],
        [stitch(flapSeam)],[guide(flapOpening)])
    ]
  },
  {
    title:'合肩缝',
    detail:'前片与后片正面相对，分别对齐左右肩边。沿肩缝各车一遍，再把衣身摊开，准备装袖。',
    boards:[
      board('前后片叠放 · 从领口缝向袖窿',
        [piece(backOutline,'back'),piece(frontOutline),piece(mirror(frontOutline))],
        shoulders,shoulderGuides)
    ]
  },
  {
    title:'平装袖山',
    detail:'袖山最高点对肩缝。前袖山对前袖窿，后袖山对后袖窿。先对记号，再从一侧腋下车过袖山，缝到另一侧腋下。',
    boards:[
      board('衣身 · 对齐前后袖窿边',
        [piece(frontCrop),piece(shift(backCrop,0,190),'back')],
        [stitch(armholeFront),stitch(shift(armholeBack,0,190))]),
      board('袖片 · 一道缝从腋下过肩点到另一端',[piece(sleeveOutline,'sleeve')],
        [stitch([...reverse(xy(sleeve.frontCap)),...reverse(xy(sleeve.backCap)).slice(1)])])
    ]
  },
  {
    title:'合袖底与侧缝',
    detail:'袖片正面相对沿袖长对折。先对准腋下交点，每侧从袖口沿袖底缝到腋下，再接着车到衣身下摆。',
    boards:[
      board('袖片对折 · 从袖口车向腋下',
        [piece([[0,0],...reverse(xy(sleeve.backCap)).slice(1),[cuffRight,cuffY],[0,cuffY]],'sleeve')],
        [stitch(xy(sleeve.backEdge))],[guide([[0,0],[0,cuffY]])]),
      board('衣身侧缝 · 过腋下继续车到下摆',
        [piece(shift(frontOutline,-5,0),'back'),piece(frontOutline)],
        [stitch(xy(front.side))])
    ]
  },
  {
    title:'做双层翻领',
    detail:'面领按布料选薄衬。面领、底领正面相对，车领尖和外缘，领根留开。修薄领尖缝份后，从领根翻出并整烫。',
    boards:[
      board('面领与底领 · 缝外缘，领根留开',
        [piece(shift(fullCollar,0,4),'back'),piece(fullCollar,'facing')],
        [stitch(freeEdge)],[guide(collarBase)]),
      board('翻出整烫 · 修薄两端领尖',
        [piece(fullCollar)],
        [stitch([[-110,25],[0,26],[110,25]],'press')],
        [guide([[-151,8],[-139,11]],'trim'),guide([[151,8],[139,11]],'trim')])
    ]
  },
  {
    title:'上领与贴边',
    detail:'先对好后中、左右肩点和前中。把领根顺着领口缝上，最后合上前后贴边，把领根缝份收进去。',
    boards:[
      board('上领 · 沿后领口和前领口车缝',
        [piece(neckBackMini,'back'),piece(mirror(neckBackMini),'back'),
          piece(shift(neckFrontMini,0,130)),piece(shift(mirror(neckFrontMini),0,130))],
        [stitch([...reverse(mirror(backNeck)),...backNeck.slice(1)]),
          stitch(shift(frontNeck,0,130)),stitch(shift(mirror(frontNeck),0,130))]),
      board('贴边 · 前后贴边分别覆在领根缝份上',
        [piece(neckBackMini,'back'),piece(mirror(neckBackMini),'back'),piece(facings.back,'facing'),piece(mirror(facings.back),'facing'),
          piece(shift(neckFrontMini,0,130)),piece(shift(mirror(neckFrontMini),0,130)),
          piece(shift(facings.front,0,130),'facing'),piece(shift(mirror(facings.front),0,130),'facing')],
        [stitch([...reverse(mirror(backNeck)),...backNeck.slice(1)]),
          stitch(shift(frontNeck,0,130)),stitch(shift(mirror(frontNeck),0,130))])
    ]
  },
  {
    title:'装拉链',
    detail:'用前中净长核对拉链。左右门襟先对齐格线和上下止位，再分别沿拉链布带车缝。',
    boards:[
      board('对齐前中 · 分别车左右拉链布带',
        [piece(shift(frontOutline,6,0)),piece(shift(mirror(frontOutline),-6,0),'back'),
          piece(rect(-6,zipStart,12,zipEnd-zipStart),'zip')],
        [stitch(shift(zipEdge,11,0)),stitch(shift(zipEdge,-11,0))],
        [guide([[-16,zipStart],[16,zipStart]]),guide([[-16,zipEnd],[16,zipEnd]])])
    ]
  },
  {
    title:'装袖口与下摆',
    detail:`袖口套管净长 ${bandCut.cuff} mm，下摆套管净长 ${bandCut.hem} mm。按对位记号分段拉齐，沿接缝车缝，放手后让松紧回缩。拉链附近留平顺。`,
    boards:[
      board('袖口 · 套管对折，分段拉齐',
        [piece([[cuffLeft,cuffY-50],[cuffRight,cuffY-50],...reverse(cuff)],'sleeve'),
          piece(rect(-bandCut.cuff/2,cuffY,bandCut.cuff,band.cuff.widthMm),'facing')],
        [stitch([[-bandCut.cuff/2,cuffY],[bandCut.cuff/2,cuffY]])],
        [guide([[-bandCut.cuff/2,cuffY+band.cuff.widthMm/2],[bandCut.cuff/2,cuffY+band.cuff.widthMm/2]]),
          guide([[0,cuffY-7],[0,cuffY+8]])]),
      board('下摆 · 按后中、侧缝分段收褶',
        [piece(rect(-bodyHem[0],51,2*bodyHem[0],50),'back'),piece(rect(-bandCut.hem/4,101,bandCut.hem/2,band.hem.widthMm),'facing')],
        [stitch([[-bandCut.hem/4,101],[bandCut.hem/4,101]])],
        [guide([[-bandCut.hem/4,121],[bandCut.hem/4,121]]),guide([[0,95],[0,111]])])
    ]
  }
];
