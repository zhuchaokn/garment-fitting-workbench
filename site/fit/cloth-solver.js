export function createClothStepper({position, initial, inverseMass, hold, stretch, bends, projectConstraints}) {
  const history=position.slice();
  const guides=Array.from(inverseMass,(_,i)=>hold(i));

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

  return function step(){
    for(let i=0;i<inverseMass.length;i++){
      const j=i*3;
      for(let k=0;k<3;k++){
        const at=j+k,current=position[at];
        const gravity=k===1?-.29*inverseMass[i]:0;
        position[at]=current+(current-history[at])*.76+(initial[at]-current)*guides[i]+gravity;
        history[at]=current;
      }
    }
    for(let iter=0;iter<4;iter++){
      for(const [a,b,r,strength] of stretch)enforce(a,b,r,strength);
      for(const [a,b,r,strength] of bends)enforce(a,b,r,strength);
      projectConstraints(enforce);
    }
  };
}
