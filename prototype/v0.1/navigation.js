const nav=q('nav'), viewport=q('#viewport'), mobile=matchMedia('(max-width:760px)')
nav.innerHTML='<i aria-hidden="true"></i>'+names.map((name,i)=>'<button onclick="go('+i+')">'+ic(i)+name+'</button>').join('')
let drag=null,blockUntil=0
function indicator(index,follow=false){
 nav.classList.toggle('follow',follow)
 nav.style.setProperty('--index',index)
}
function updateNav(){
 indicator(page)
 nav.querySelectorAll('button').forEach((b,i)=>{
  b.classList.toggle('on',page===i)
  if(page===i)b.setAttribute('aria-current','page')
  else b.removeAttribute('aria-current')
 })
}
function clearDrag(){
 if(!drag)return
 clearTimeout(drag.timer)
 drag.preview?.remove()
 main.style.transition=''
 main.style.transform=''
 drag=null
 indicator(page)
}
function complete(){
 const target=drag.commit?drag.target:null
 clearDrag()
 if(target!==null)go(target)
}
function move(g,dx){
 const dir=Math.sign(dx)||g.dir
 if(!dir)return
 if(dir!==g.dir){
  g.dir=dir
  g.target=(page-dir+names.length)%names.length
  g.preview?.remove()
  const pane=document.createElement('div')
  pane.className='preview'
  pane.inert=true
  pane.setAttribute('aria-hidden','true')
  pane.innerHTML=markup(g.target,0)
  if(!g.target)chart(pane)
  pane.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'))
  viewport.append(pane)
  g.preview=pane
 }
 const x=Math.max(-g.width,Math.min(g.width,dx))
 main.style.transform='translate3d('+x+'px,0,0)'
 g.preview.style.transform='translate3d('+(x-dir*g.width)+'px,0,0)'
 indicator(page+(g.target-page)*Math.abs(x)/g.width,!g.settling)
}
document.addEventListener('pointerdown',e=>{
 if(!e.isPrimary){clearDrag();return}
 if(drag?.settling)complete()
 else clearDrag()
 blockUntil=0
 if(!mobile.matches||box.open||!main.contains(e.target)||e.button!==0||
    e.target.closest('input,select,textarea,label,a,[contenteditable],button:not(.device):not(.action),.plot'))return
 drag={id:e.pointerId,x:e.clientX,y:e.clientY,last:e.clientX,time:performance.now(),v:0,width:viewport.clientWidth}
})
document.addEventListener('pointermove',e=>{
 const g=drag
 if(!g||g.id!==e.pointerId||g.settling)return
 const dx=e.clientX-g.x,ax=Math.abs(dx),ay=Math.abs(e.clientY-g.y)
 if(!g.active){
  if(Math.max(ax,ay)<12)return
  if(ax<=ay*1.4){if(ay>ax*1.4||Math.max(ax,ay)>30)clearDrag();return}
  g.active=true
  if(viewport.hasPointerCapture(e.pointerId)||e.isTrusted)viewport.setPointerCapture(e.pointerId)
 }
 const now=performance.now()
 if(now>g.time)g.v=(e.clientX-g.last)/(now-g.time)
 g.last=e.clientX;g.time=now
 move(g,dx)
 if(e.cancelable)e.preventDefault()
},{passive:false})
document.addEventListener('pointerup',e=>{
 const g=drag
 if(!g||g.id!==e.pointerId||g.settling)return
 if(!g.active||box.open){clearDrag();return}
 const dx=e.clientX-g.x,d=Math.abs(dx)
 move(g,dx)
 const fast=performance.now()-g.time<100&&Math.sign(g.v)===Math.sign(dx)&&Math.abs(g.v)>.45
 g.commit=d>Math.abs(e.clientY-g.y)*1.2&&(d>=Math.min(88,g.width*.28)||(d>=32&&fast))
 blockUntil=performance.now()+500
 g.settling=true
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){complete();return}
 void main.offsetWidth
 main.style.transition=g.preview.style.transition='transform 220ms cubic-bezier(.2,.75,.25,1)'
 move(g,g.commit?g.dir*g.width:0)
 g.timer=setTimeout(complete,225)
})
document.addEventListener('click',e=>{
 if(e.detail&&performance.now()<blockUntil&&viewport.contains(e.target)){e.preventDefault();e.stopImmediatePropagation()}
},true)
document.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId)clearDrag()})
window.addEventListener('blur',clearDrag)
window.addEventListener('resize',clearDrag)
render()
