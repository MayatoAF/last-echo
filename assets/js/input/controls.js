/* Last Echo — INPUT (input/controls.js): abstração unificada de entrada —
   teclado/mouse e os dois joysticks touch — exposta como uma intenção
   normalizada: getIntent() devolve { moveVec, aimAngle, aiming, actions }.
   Os listeners discretos (rolar, habilidade, recarregar, pausar, Enter)
   continuam aqui, como sempre estiveram no bloco de input do jogo. */
/* ============ INPUT ============ */
globalThis.keys={}; globalThis.mouse={x:W/2,y:H/3,down:false};
addEventListener('keydown',e=>{
  const k=(e.key||'').toLowerCase(), code=(e.code||'').toLowerCase();
  const typing = document.activeElement && document.activeElement.tagName==='INPUT';
  if(typing){ if(k==='enter' && state==='complete'){ document.activeElement.blur(); } return; }
  keys[k]=true; if(code) keys[code]=true;
  if(k.startsWith('arrow')||k===' ') e.preventDefault();
  if(e.repeat) return;
  if(k==='enter' && state==='complete'){ goNextMission(); return; }
  if(k==='enter' && state==='over'){ if(gameMode==='survival') startSurvivalGame(); else startGame(); return; }
  if(k==='enter' && state==='menu'){ const ng=document.getElementById('newGameScreen'); if(ng && ng.style.display!=='none' && !ng.classList.contains('hidden')) startGame(); else if(typeof openScreen==='function') openScreen('newgame'); return; }
  if(state==='play'){
    if(k===' '||code==='space'){ doRoll(); }
    if(k==='q'||code==='keyq'){ useAbility(); }
    if(k==='r') startReload(player);
    if(k==='p'||e.key==='Escape') pauseGame();
  } else if(state==='pause' && (k==='p'||e.key==='Escape')) resumeGame();
});
addEventListener('keyup',e=>{ const k=(e.key||'').toLowerCase(), code=(e.code||'').toLowerCase(); keys[k]=false; if(code) keys[code]=false; });
addEventListener('blur',()=>{ for(const k in keys) keys[k]=false; mouse.down=false; });
addEventListener('pointermove',e=>{ if(e.pointerType==='mouse'||!e.pointerType){ mouse.x=e.clientX; mouse.y=e.clientY; } });
cv.addEventListener('pointerdown',e=>{ if(e.pointerType==='mouse'){ mouse.down=true; mouse.x=e.clientX; mouse.y=e.clientY; audio(); } });
document.getElementById('stage').addEventListener('pointerdown',e=>{ if(e.pointerType==='mouse'){ mouse.down=true; mouse.x=e.clientX; mouse.y=e.clientY; audio(); } });
addEventListener('pointerup',e=>{ if(e.pointerType==='mouse') mouse.down=false; });
cv.addEventListener('contextmenu',e=>e.preventDefault());

/* Touch joysticks */
globalThis.isTouch = matchMedia('(pointer:coarse)').matches;
if(isTouch) document.body.classList.add('touch');
globalThis.joy={L:{x:0,y:0,id:null},R:{x:0,y:0,id:null}};
function bindStick(id,key){
  const el=document.getElementById(id), nub=el.querySelector('.nub');
  // Cada alavanca guarda o SEU pointerId: o fim/cancelamento de um dedo
  // nunca apaga o outro, e segurar uma direção mantém o valor até soltar.
  // touch-action:none (no CSS) + preventDefault impedem o navegador de
  // roubar o gesto (scroll/zoom) e disparar pointercancel — era isso que
  // fazia "segurar esquerda" virar um toque só e o 2º toque ser ignorado.
  function apply(clientX,clientY){
    const r=el.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2;
    let dx=clientX-cx, dy=clientY-cy; const d=Math.hypot(dx,dy), m=r.width/2-8;
    if(d>m){ dx*=m/d; dy*=m/d; }
    joy[key].x=dx/m; joy[key].y=dy/m;
    nub.style.transform='translate(calc(-50% + '+dx+'px), calc(-50% + '+dy+'px))';
  }
  function clear(){
    joy[key].id=null; joy[key].x=0; joy[key].y=0;
    nub.style.transform='translate(-50%,-50%)';
  }
  el.addEventListener('pointerdown',e=>{
    e.preventDefault(); e.stopPropagation();
    if(joy[key].id!==null) return; // já tem um dedo nesta alavanca
    joy[key].id=e.pointerId;
    try{ el.setPointerCapture(e.pointerId); }catch(err){}
    audio(); apply(e.clientX,e.clientY);
  },{passive:false});
  el.addEventListener('pointermove',e=>{
    if(joy[key].id!==e.pointerId) return;
    e.preventDefault(); apply(e.clientX,e.clientY);
  },{passive:false});
  // Rede de segurança na janela: mesmo que o dedo deslize para fora da
  // alavanca (ou a captura falhe no webview), o movimento continua sendo
  // lido enquanto o MESMO pointer estiver ativo, sem afetar o outro stick.
  addEventListener('pointermove',e=>{
    if(joy[key].id===e.pointerId) apply(e.clientX,e.clientY);
  },{passive:true});
  let touchId=null;
  const end=e=>{ if(joy[key].id===e.pointerId){ joy[key].id=null; if(touchId===null) clear(); else joy[key].id=null; } };
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
  addEventListener('pointerup',end);
  addEventListener('pointercancel',end);
  // Fallback por Touch Events (identificador próprio por dedo) para
  // webviews que não entregam o 2º Pointer Event de forma confiável.
  el.addEventListener('touchstart',e=>{
    e.preventDefault(); e.stopPropagation();
    if(touchId!==null) return;
    const t=e.changedTouches[0]; if(!t) return;
    touchId=t.identifier; audio(); apply(t.clientX,t.clientY);
  },{passive:false});
  el.addEventListener('touchmove',e=>{
    e.preventDefault();
    for(const t of e.changedTouches){ if(t.identifier===touchId) apply(t.clientX,t.clientY); }
  },{passive:false});
  const tend=e=>{
    for(const t of e.changedTouches){
      if(t.identifier===touchId){ touchId=null; if(joy[key].id===null) clear(); }
    }
  };
  el.addEventListener('touchend',tend);
  el.addEventListener('touchcancel',tend);
}
bindStick('stickL','L'); bindStick('stickR','R');
document.getElementById('btnReload').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); if(player) startReload(player); },{passive:false});
document.getElementById('btnRoll').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); doRoll(); },{passive:false});
document.getElementById('btnAbility').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); useAbility(); },{passive:false});


function inputVec(){
  let x=0,y=0;
  if(keys['w']||keys['arrowup']||keys['keyw'])y-=1; if(keys['s']||keys['arrowdown']||keys['keys'])y+=1;
  if(keys['a']||keys['arrowleft']||keys['keya'])x-=1; if(keys['d']||keys['arrowright']||keys['keyd'])x+=1;
  if(Math.abs(joy.L.x)>.12||Math.abs(joy.L.y)>.12){ x=joy.L.x; y=joy.L.y; }
  const l=Math.hypot(x,y); if(l>1){x/=l;y/=l;}
  return {x,y};
}

/* Intenção unificada: vetor de movimento normalizado, ângulo de mira já
   resolvido (joystick direito ou mouse, conforme o aparelho) e o estado
   das ações. É a ÚNICA porta de entrada do input para a simulação. */
export function getIntent(origin, camPos){
  const moveVec=inputVec();
  const rMag=Math.hypot(joy.R.x,joy.R.y);
  const aiming=!!keys['shift'] || (rMag>.25 && rMag<.75);
  let aimAngle=null;
  if(origin){
    if(rMag>.2) aimAngle=Math.atan2(joy.R.y,joy.R.x);
    else if(!isTouch && camPos) aimAngle=Math.atan2(mouse.y-(origin.y-camPos.y), mouse.x-(origin.x-camPos.x));
  }
  return { moveVec:moveVec, aimAngle:aimAngle, aiming:aiming,
    actions:{ roll:!!(keys[' ']||keys['space']), ability:!!(keys['q']||keys['keyq']), reload:!!keys['r'], pause:!!(keys['p']||keys['escape']),
      moveTouch:{x:joy.L.x,y:joy.L.y}, aimTouch:{x:joy.R.x,y:joy.R.y} } };
}
export { inputVec };
Object.assign(globalThis,{inputVec,getIntent});
