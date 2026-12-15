/* Last Echo — FÍSICA (engine/physics.js): colisão AABB/círculo contra o
   grid espacial de paredes e raycasting de visão/tiro (segmento x retângulo).
   O grid (células de 100px) é construído uma vez por mapa em genMap; as
   consultas só varrem as células sob o retângulo/segmento pedido. */
import { game } from '../store.js';

/* Cache da lista de sólidos (paredes + caixas): solidAt/collide/losBlocked
   são chamados centenas de vezes por frame (IA, balas, patrulha) e faziam
   walls.concat(crates) — uma alocação nova por chamada — gerando coleta de
   lixo constante e microtravamentos. O mapa só muda no genMap: cacheia lá. */
game.solidsCache=null;
function solids(){ if(!game.solidsCache) game.solidsCache=game.walls.concat(game.crates); return game.solidsCache; }
/* ============ GRID ESPACIAL DE PAREDES (performance) ============
   Grade de células de 100px sobre os sólidos (paredes + caixas),
   construída junto com o mapa em genMap. losBlocked, solidAt, collide
   e a colisão contínua de projéteis consultam SÓ as células que
   intersectam o retângulo da consulta, em vez de varrer todas as
   paredes do mapa a cada teste (centenas de testes por frame). */
const GRID_CELL=100;
let wallGrid=null, wallGridCols=0, wallGridRows=0;
const _gridSeen=[]; let _gridStamp=0;
const _gridOut=[]; // array de trabalho reutilizado (não aninhar consultas)
/* Invalida o grid: chamado no início do genMap, quando walls/crates
   são zerados — sem isso, consultas durante a geração usam índices
   do mapa anterior sobre a lista nova e empurram undefined
   (TypeError intermitente na transição entre missões). */
function clearWallGrid(){ wallGrid=null; game.solidsCache=null; }
function buildWallGrid(){
  game.solidsCache=null;
  const all=solids();
  wallGridCols=Math.max(1,Math.ceil(game.WORLD.w/GRID_CELL)); wallGridRows=Math.max(1,Math.ceil(game.WORLD.h/GRID_CELL));
  wallGrid=new Map();
  for(let i=0;i<all.length;i++){
    const s=all[i];
    const gx0=clamp(Math.floor(s.x/GRID_CELL),0,wallGridCols-1), gx1=clamp(Math.floor((s.x+s.w-1)/GRID_CELL),0,wallGridCols-1);
    const gy0=clamp(Math.floor(s.y/GRID_CELL),0,wallGridRows-1), gy1=clamp(Math.floor((s.y+s.h-1)/GRID_CELL),0,wallGridRows-1);
    for(let gy=gy0;gy<=gy1;gy++) for(let gx=gx0;gx<=gx1;gx++){
      const k=gy*wallGridCols+gx; let arr=wallGrid.get(k); if(!arr){ arr=[]; wallGrid.set(k,arr); }
      arr.push(i);
    }
  }
  _gridSeen.length=all.length;
}
/* Preenche `out` (reutilizado) com os sólidos únicos das células que
   intersectam o retângulo (x0,y0)-(x1,y1). Sem grid (mapa ainda não
   gerado), cai para a lista completa — comportamento idêntico ao antigo. */
function solidsInRect(x0,y0,x1,y1,out){
  out.length=0;
  const all=solids();
  if(!wallGrid){ for(const s of all) out.push(s); return out; }
  _gridStamp++;
  const gx0=clamp(Math.floor(Math.min(x0,x1)/GRID_CELL),0,wallGridCols-1), gx1=clamp(Math.floor(Math.max(x0,x1)/GRID_CELL),0,wallGridCols-1);
  const gy0=clamp(Math.floor(Math.min(y0,y1)/GRID_CELL),0,wallGridRows-1), gy1=clamp(Math.floor(Math.max(y0,y1)/GRID_CELL),0,wallGridRows-1);
  for(let gy=gy0;gy<=gy1;gy++) for(let gx=gx0;gx<=gx1;gx++){
    const arr=wallGrid.get(gy*wallGridCols+gx); if(!arr) continue;
    for(const i of arr){ if(_gridSeen[i]!==_gridStamp){ _gridSeen[i]=_gridStamp; if(all[i]) out.push(all[i]); } }
  }
  return out;
}
function solidAt(x,y,r){
  const near=solidsInRect(x-r,y-r,x+r,y+r,_gridOut);
  for(const s of near){ if(x+r>s.x && x-r<s.x+s.w && y+r>s.y && y-r<s.y+s.h) return s; }
  return null;
}
function collide(e){
  // Margem de 1 raio extra na consulta: o empurrão de um sólido pode
  // encostar a entidade num vizinho — ele precisa estar na lista.
  const m=e.r+2;
  const near=solidsInRect(e.x-m-e.r,e.y-m-e.r,e.x+m+e.r,e.y+m+e.r,_gridOut);
  for(const s of near){
    const nx=clamp(e.x,s.x,s.x+s.w), ny=clamp(e.y,s.y,s.y+s.h);
    const dx=e.x-nx, dy=e.y-ny, d2=dx*dx+dy*dy;
    if(d2 < e.r*e.r){
      if(d2===0){ e.y=s.y-e.r-0.1; continue; }
      const d=Math.sqrt(d2); e.x=nx+dx/d*e.r; e.y=ny+dy/d*e.r;
    }
  }
  e.x=clamp(e.x,e.r,game.WORLD.w-e.r); e.y=clamp(e.y,e.r,game.WORLD.h-e.r);
}
/* Movimento com substeps: um frame longo (FPS baixo, dt no teto de
   0,05s) move o rolar 620*0,05 = 31px de uma vez — mais que a
   espessura da parede (26px). O collide() discreto então empurrava o
   jogador para o OUTRO lado (tunelamento: rolar atravessava parede).
   Fatiar o deslocamento em passos de no máximo ~6px e colidir a cada
   passo mantém o centro sempre do lado certo, sem mudar distância nem
   sensação em FPS normal (lá o passo já é menor que isso). */
function moveWithCollision(e,dx,dy,maxStep){
  const step=maxStep||6;
  const d=Math.hypot(dx,dy);
  const n=Math.max(1,Math.ceil(d/step));
  const sx=dx/n, sy=dy/n;
  for(let i=0;i<n;i++){ e.x+=sx; e.y+=sy; collide(e); }
}
function losBlocked(x1,y1,x2,y2){
  // Só os sólidos das células sob a caixa do segmento podem cruzá-lo.
  const near=solidsInRect(x1,y1,x2,y2,_gridOut);
  for(const s of near){
    // segmento vs retângulo (amostragem fina é suficiente p/ paredes grossas + teste de interseção)
    if(segRect(x1,y1,x2,y2,s)) return true;
  }
  return false;
}
function segRect(x1,y1,x2,y2,r){
  if(x1>r.x&&x1<r.x+r.w&&y1>r.y&&y1<r.y+r.h) return true;
  if(x2>r.x&&x2<r.x+r.w&&y2>r.y&&y2<r.y+r.h) return true;
  return segSeg(x1,y1,x2,y2,r.x,r.y,r.x+r.w,r.y)||segSeg(x1,y1,x2,y2,r.x+r.w,r.y,r.x+r.w,r.y+r.h)||
         segSeg(x1,y1,x2,y2,r.x+r.w,r.y+r.h,r.x,r.y+r.h)||segSeg(x1,y1,x2,y2,r.x,r.y+r.h,r.x,r.y);
}
function segSeg(x1,y1,x2,y2,x3,y3,x4,y4){
  const d=(x2-x1)*(y4-y3)-(y2-y1)*(x4-x3); if(d===0)return false;
  const t=((x3-x1)*(y4-y3)-(y3-y1)*(x4-x3))/d, u=((x3-x1)*(y2-y1)-(y3-y1)*(x2-x1))/d;
  return t>=0&&t<=1&&u>=0&&u<=1;
}
/* Nuvem de vapor: bloqueia a linha de visão dos DOIS lados enquanto
   durar (8s). Distância do centro da nuvem ao segmento < raio efetivo
   = bloqueado. steamClouds vive em mapa.js (global). */
function steamBlocksSegment(x1,y1,x2,y2){
  const clouds=(typeof game.steamClouds!=='undefined')?game.steamClouds:null;
  if(!clouds || !clouds.length) return false;
  const dx=x2-x1, dy=y2-y1, len2=dx*dx+dy*dy||1;
  for(const c of clouds){
    let t=((c.x-x1)*dx+(c.y-y1)*dy)/len2; t=t<0?0:t>1?1:t;
    const px=x1+dx*t, py=y1+dy*t;
    if(Math.hypot(c.x-px,c.y-py) < c.r*0.88) return true;
  }
  return false;
}
function losBlockedFull(x1,y1,x2,y2){ return losBlocked(x1,y1,x2,y2) || steamBlocksSegment(x1,y1,x2,y2); }

/* ============ POLÍGONO DE VISIBILIDADE (oclusão da luz) ============
   A luz do cone atravessava paredes/caixotes: o sprite difuso era
   apagado da escuridão sem recorte nenhum. Agora cada cone (e o
   brilho curto ao redor do agente) é recortado por este polígono:
   raios do agente aos vértices dos sólidos próximos (± epsilon,
   para enxergar "ao redor" da quina) + raios regulares pelo setor;
   cada raio para na face da FRENTE do sólido mais próximo, com
   penetração mínima (~1,5px) só para a superfície receber luz
   suave — o interior da parede/caixote NÃO acende como se fosse
   chão, e a sombra começa atrás do objeto.
   Buffers reutilizados: zero alocação por chamada além do `out`
   do chamador (pool nos renderers). half>=PI = círculo completo
   (brilho ao redor); senão setor [angle-half, angle+half] com a
   origem como primeiro vértice. Pontos em coordenadas de mundo,
   lista plana [x0,y0,x1,y1,...]. */
const _visSolids=[], _visNear=[], _visAngles=[];
function visibilityPolygon(x,y,range,angle,half,out){
  out.length=0;
  const full=half>=Math.PI;
  const cand=solidsInRect(x-range,y-range,x+range,y+range,_visSolids);
  _visNear.length=0;
  for(const s of cand){
    const nx=clamp(x,s.x,s.x+s.w), ny=clamp(y,s.y,s.y+s.h);
    const dcx=nx-x, dcy=ny-y;
    if(dcx*dcx+dcy*dcy>range*range) continue; // nem o ponto mais próximo alcança a luz
    if(!full){
      const cx=s.x+s.w/2-x, cy=s.y+s.h/2-y, cd=Math.hypot(cx,cy);
      const diag=Math.hypot(s.w,s.h)/2;
      let da=Math.atan2(cy,cx)-angle;
      while(da>Math.PI)da-=Math.PI*2; while(da<-Math.PI)da+=Math.PI*2;
      if(Math.abs(da)>half+Math.asin(Math.min(1,diag/Math.max(cd,1)))) continue;
    }
    _visNear.push(s);
  }
  const angs=_visAngles; angs.length=0;
  const span=full?Math.PI*2:half*2;
  const steps=full?72:Math.max(16,Math.ceil(span/0.045));
  for(let i=0;i<=steps;i++) angs.push(-span/2+span*i/steps);
  const EPS=0.0007;
  for(const s of _visNear){
    for(let c=0;c<4;c++){
      const px=(c&1)?s.x+s.w:s.x, py=(c&2)?s.y+s.h:s.y;
      const dx=px-x, dy=py-y;
      if(dx*dx+dy*dy>(range+80)*(range+80)) continue;
      let da=Math.atan2(dy,dx)-angle;
      while(da>Math.PI)da-=Math.PI*2; while(da<-Math.PI)da+=Math.PI*2;
      if(!full && Math.abs(da)>half+0.02) continue;
      angs.push(da-EPS,da,da+EPS);
    }
  }
  angs.sort((a,b)=>a-b);
  if(!full) out.push(x,y);
  for(let i=0;i<angs.length;i++){
    let rel=angs[i];
    if(!full) rel=clamp(rel,-half,half);
    const a=angle+rel, dx=Math.cos(a), dy=Math.sin(a);
    const idx=dx!==0?1/dx:1e9, idy=dy!==0?1/dy:1e9;
    let bestIn=range, best=range;
    for(const s of _visNear){
      // ray x AABB (slab): tIn = entrada, tOut = saída
      let t1=(s.x-x)*idx, t2=(s.x+s.w-x)*idx;
      let tIn=Math.min(t1,t2), tOut=Math.max(t1,t2);
      t1=(s.y-y)*idy; t2=(s.y+s.h-y)*idy;
      tIn=Math.max(tIn,Math.min(t1,t2)); tOut=Math.min(tOut,Math.max(t1,t2));
      if(tOut<tIn || tIn<0 || tIn>=bestIn) continue;
      bestIn=tIn; best=Math.min(range,tIn+1.5); // só a superfície: interior fica escuro
    }
    out.push(x+dx*best,y+dy*best);
  }
  return out;
}

/* ============ GRID TRANSITÓRIO DE ENTIDADES DINÂMICAS ============
   O grid de paredes é estático (montado no genMap), mas bots e
   mapProps se movem — o loop de balas varria TODOS eles por bala.
   Este grid é remontado uma vez por frame em updateBullets e cada
   bala consulta só as células ao redor dela (mesmo tamanho de
   célula do grid de paredes). Em Sobrevivência, com muitas ondas,
   é o que impede o custo de crescer com balas × bots. */
const dynBots=new Map(), dynProps=new Map(); // grids do frame: bots e mapProps (ver dynBuild)
const _dynOut=[]; // array de trabalho reutilizado (não aninhar consultas)
function _dynFill(map,items){
  map.clear();
  for(let i=0;i<items.length;i++){
    const it=items[i];
    const k=(Math.floor(it.y/GRID_CELL)+64)*8192+(Math.floor(it.x/GRID_CELL)+64);
    let arr=map.get(k); if(!arr){ arr=[]; map.set(k,arr); }
    arr.push(it);
  }
}
/* Monta os dois grids do frame (bots e mapProps separados: a bala
   testa props táticos e bots com regras diferentes). */
function dynBuild(bots,props){
  _dynFill(dynBots,bots||[]);
  _dynFill(dynProps,props||[]);
}
/* Preenche `out` com as entidades do grid `map` nas células que
   intersectam o círculo (x,y,rad). O teste exato de distância fica
   com quem chama — aqui é só a pré-seleção por proximidade. */
function dynNear(map,x,y,rad,out){
  out.length=0;
  const gx0=Math.floor((x-rad)/GRID_CELL), gx1=Math.floor((x+rad)/GRID_CELL);
  const gy0=Math.floor((y-rad)/GRID_CELL), gy1=Math.floor((y+rad)/GRID_CELL);
  for(let gy=gy0;gy<=gy1;gy++) for(let gx=gx0;gx<=gx1;gx++){
    const arr=map.get((gy+64)*8192+(gx+64)); if(!arr) continue;
    for(const it of arr) out.push(it);
  }
  return out;
}
export { solids, buildWallGrid, clearWallGrid, solidsInRect, solidAt, collide, moveWithCollision, losBlocked, losBlockedFull, visibilityPolygon, steamBlocksSegment, segRect, segSeg, GRID_CELL, dynBuild, dynNear, dynBots, dynProps, _dynOut };
Object.assign(globalThis,{solids,buildWallGrid,clearWallGrid,solidAt,collide,moveWithCollision,losBlocked,losBlockedFull,visibilityPolygon,steamBlocksSegment,dynBuild,dynNear,dynBots,dynProps,_dynOut});
