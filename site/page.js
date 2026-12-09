function mountGallery(gallery){
  const slides=Array.from(gallery.querySelectorAll('[data-slide]'));
  const buttons=Array.from(gallery.querySelectorAll('[data-slide-to]'));
  if(slides.length<2)return;
  let active=0,startX=null;
  const select=index=>{
    active=(index+slides.length)%slides.length;
    slides.forEach((slide,i)=>{slide.hidden=i!==active;});
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===active)));
  };
  gallery.querySelector('.photo-controls').hidden=false;
  gallery.querySelector('[data-prev]').addEventListener('click',()=>select(active-1));
  gallery.querySelector('[data-next]').addEventListener('click',()=>select(active+1));
  buttons.forEach((button,i)=>button.addEventListener('click',()=>select(i)));
  gallery.addEventListener('keydown',event=>{
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    event.preventDefault();
    select(active+(event.key==='ArrowRight'?1:-1));
  });
  gallery.addEventListener('touchstart',event=>{startX=event.touches.length===1?event.touches[0].clientX:null;},{passive:true});
  gallery.addEventListener('touchend',event=>{
    if(startX===null)return;
    const distance=event.changedTouches[0].clientX-startX;
    startX=null;
    if(Math.abs(distance)>60)select(active+(distance<0?1:-1));
  },{passive:true});
}

document.querySelectorAll('[data-gallery]').forEach(mountGallery);

const pdfData=document.getElementById('pdf-data');
if(pdfData){
  const bytes=Uint8Array.from(atob(pdfData.textContent),character=>character.charCodeAt(0));
  const documentUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  for(const link of document.querySelectorAll('[data-pdf]'))link.href=documentUrl;
}

const imagePreview=document.getElementById('image-preview');
if(imagePreview&&typeof imagePreview.showModal==='function'){
  const image=imagePreview.querySelector('img');
  const close=imagePreview.querySelector('button');
  let source=null;
  for(const link of document.querySelectorAll('[data-image-preview]')){
    link.addEventListener('click',event=>{
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      source=link;
      image.alt=link.dataset.imagePreview;
      image.src=link.href;
      imagePreview.showModal();
    });
  }
  close.addEventListener('click',()=>imagePreview.close());
  imagePreview.addEventListener('click',event=>{
    if(event.target===imagePreview){
      const rect=imagePreview.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)imagePreview.close();
    }
  });
  imagePreview.addEventListener('close',()=>{
    image.removeAttribute('src');
    source?.focus({preventScroll:true});
    source=null;
  });
}
