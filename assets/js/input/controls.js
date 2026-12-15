/* Last Echo — INPUT (input/controls.js): abstração unificada de entrada —
   teclado/mouse e os dois joysticks touch — exposta como uma intenção
   normalizada: getIntent() devolve { moveVec, aimAngle, aiming }.
   Os listeners discretos (rolar, habilidade, recarregar, pausar, Enter)
   continuam aqui, como sempre estiveram no bloco de input do jogo. */
import { game } from '../store.js';
import { pollGamepad } from './gamepad.js';

/* ============ INPUT ============ */
game.keys={}; game.mouse={x:game.W/2,y:game.H/3};
addEventListener('keydown',e=>{
  const k=(e.key||'').toLowerCase(), code=(e.code||'').toLowerCase();
  const typing = document.activeElement && document.activeElement.tagName==='INPUT';
  if(typing){ if(k==='enter' && game.state==='complete'){ document.activeElement.blur(); } return; }
  game.keys[k]=true; if(code) game.keys[code]=true;
  if(k.startsWith('arrow')||k===' ') e.preventDefault();
  if(e.repeat) return;
  if(k==='enter' && game.state==='complete'){ goNextMission(); return; }
  if(k==='enter' && game.state==='over'){ if(game.gameMode==='survival') startSurvivalGame(); else startGame(); return; }
  if(k==='enter' && game.state==='menu'){ const ng=document.getElementById('newGameScreen'); if(ng && ng.style.display!=='none' && !ng.classList.contains('hidden')) startGame(); else if(typeof openScreen==='function') openScreen('newgame'); return; }
  if(game.state==='play'){
    if(k===' '||code==='space'){ doRoll(); }
    if(k==='q'||code==='keyq'){ useAbility(); }
    if(k==='e'||code==='keye'){ throwDecoy(); }
    if(k==='r') startReload(game.player);
    if(k==='p'||e.key==='Escape') pauseGame();
  } else if(game.state==='pause' && (k==='p'||e.key==='Escape')) resumeGame();
});
addEventListener('keyup',e=>{ const k=(e.key||'').toLowerCase(), code=(e.code||'').toLowerCase(); game.keys[k]=false; if(code) game.keys[code]=false; });
addEventListener('blur',()=>{ for(const k in game.keys) game.keys[k]=false; });
addEventListener('pointermove',e=>{ if(e.pointerType==='mouse'||!e.pointerType){ game.mouse.x=e.clientX; game.mouse.y=e.clientY; } });
// Um só listener de clique do mouse: #stage é o pai direto do canvas e o
// canvas ocupa 100% dele — o evento borbulha e chegava duas vezes.
document.getElementById('stage').addEventListener('pointerdown',e=>{ if(e.pointerType==='mouse'){ game.mouse.x=e.clientX; game.mouse.y=e.clientY; audio(); } });
game.cv.addEventListener('contextmenu',e=>e.preventDefault());

/* Touch joysticks */
game.isTouch = matchMedia('(pointer:coarse)').matches;
if(game.isTouch) document.body.classList.add('touch');
game.joy={L:{x:0,y:0,id:null},R:{x:0,y:0,id:null}};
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
    game.joy[key].x=dx/m; game.joy[key].y=dy/m;
    nub.style.transform='translate(calc(-50% + '+dx+'px), calc(-50% + '+dy+'px))';
  }
  function clear(){
    game.joy[key].id=null; game.joy[key].x=0; game.joy[key].y=0;
    nub.style.transform='translate(-50%,-50%)';
  }
  el.addEventListener('pointerdown',e=>{
    e.preventDefault(); e.stopPropagation();
    if(game.joy[key].id!==null) return; // já tem um dedo nesta alavanca
    game.joy[key].id=e.pointerId;
    try{ el.setPointerCapture(e.pointerId); }catch(err){}
    audio(); apply(e.clientX,e.clientY);
  },{passive:false});
  el.addEventListener('pointermove',e=>{
    if(game.joy[key].id!==e.pointerId) return;
    e.preventDefault(); apply(e.clientX,e.clientY);
  },{passive:false});
  // Rede de segurança na janela: mesmo que o dedo deslize para fora da
  // alavanca (ou a captura falhe no webview), o movimento continua sendo
  // lido enquanto o MESMO pointer estiver ativo, sem afetar o outro stick.
  addEventListener('pointermove',e=>{
    if(game.joy[key].id===e.pointerId) apply(e.clientX,e.clientY);
  },{passive:true});
  let touchId=null;
  const end=e=>{ if(game.joy[key].id===e.pointerId){ game.joy[key].id=null; if(touchId===null) clear(); else game.joy[key].id=null; } };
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
      if(t.identifier===touchId){ touchId=null; if(game.joy[key].id===null) clear(); }
    }
  };
  el.addEventListener('touchend',tend);
  el.addEventListener('touchcancel',tend);
}
bindStick('stickL','L'); bindStick('stickR','R');
document.getElementById('btnReload').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); if(game.player) startReload(game.player); },{passive:false});
document.getElementById('btnRoll').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); doRoll(); },{passive:false});
document.getElementById('btnDecoy').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); throwDecoy(); },{passive:false});
document.getElementById('btnAbility').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); useAbility(); },{passive:false});
document.getElementById('btnSwap').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); swapWeapon(); },{passive:false});


function inputVec(){
  let x=0,y=0;
  if(game.keys['w']||game.keys['arrowup']||game.keys['keyw'])y-=1; if(game.keys['s']||game.keys['arrowdown']||game.keys['keys'])y+=1;
  if(game.keys['a']||game.keys['arrowleft']||game.keys['keya'])x-=1; if(game.keys['d']||game.keys['arrowright']||game.keys['keyd'])x+=1;
  if(Math.abs(game.joy.L.x)>.12||Math.abs(game.joy.L.y)>.12){ x=game.joy.L.x; y=game.joy.L.y; }
  const l=Math.hypot(x,y); if(l>1){x/=l;y/=l;}
  return {x,y};
}

/* Intenção unificada: vetor de movimento normalizado, ângulo de mira já
   resolvido (joystick direito ou mouse, conforme o aparelho) e o estado
   das ações. É a ÚNICA porta de entrada do input para a simulação. */
export function getIntent(origin, camPos){
  pollGamepad(game, {
    roll:()=>{ if(game.state==='play') doRoll(); },
    decoy:()=>{ if(game.state==='play') throwDecoy(); },
    reload:()=>{ if(game.state==='play'&&game.player) startReload(game.player); },
    swap:()=>{ if(game.state==='play') swapWeapon(); },
    ability:()=>{ if(game.state==='play') useAbility(); },
    pause:()=>{ if(game.state==='play') pauseGame(); else if(game.state==='pause') resumeGame(); },
  });
  const moveVec=inputVec();
  const rMag=Math.hypot(game.joy.R.x,game.joy.R.y);
  const aiming=!!game.keys['shift'] || !!game.padAim || (rMag>.25 && rMag<.75);
  let aimAngle=null;
  if(origin){
    if(rMag>.2) aimAngle=Math.atan2(game.joy.R.y,game.joy.R.x);
    else if(!game.isTouch && camPos) aimAngle=Math.atan2(game.mouse.y-(origin.y-camPos.y), game.mouse.x-(origin.x-camPos.x));
  }
  return { moveVec:moveVec, aimAngle:aimAngle, aiming:aiming };
}
export { inputVec };
Object.assign(globalThis,{inputVec,getIntent});
