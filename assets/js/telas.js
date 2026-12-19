/* Last Echo — TELAS (módulo): navegação entre telas, recompensas, seleção
   de herói, novo jogo, ligações dos botões e inicialização. A gravação dos
   saves passa por systems/save.js (createSaveRecord: schema v: 2 +
   validação) e a leitura por loadSaves/persistSaves do mesmo módulo. */
import { game } from './store.js';
import { pauseUiTimers, resumeUiTimers, resetUiTimers } from './engine/ui-timers.js';

/* ============ NAVEGAÇÃO ENTRE TELAS ============ */
const OVERLAY_IDS=['menuScreen','newGameScreen','survivalScreen','dailyScreen','savesScreen','settingsScreen','aboutScreen','rewardsScreen','completeScreen','overScreen','pauseScreen'];
/* keepUiTimers=true só na ida/volta da PAUSA: banner, killfeed e
   indicadores de dano são segurados com o tempo restante
   (engine/ui-timers.js) em vez de limpos, para
   o feedback continuar de onde parou ao retomar. Em qualquer outra
   troca de tela, resetUiTimers limpa banner/feed como antes e
   desfaz o estado segurado. */
function hideAllOverlays(keepUiTimers){ for(const id of OVERLAY_IDS){ const el=$(id); if(el){ el.style.display='none'; el.classList.add('hidden'); } } if(!keepUiTimers) resetUiTimers(); }
function showOverlay(id,keepUiTimers){ hideAllOverlays(keepUiTimers); const el=$(id); if(el){ el.classList.remove('hidden'); el.style.display='flex'; el.scrollTop=0; if(el.scrollTo) el.scrollTo(0,0); } }
function refreshMenuMeta(){
  const saves=loadSaves();
  const badge=$('savesBadge'), sub=$('continueSub'), btn=$('btnContinue');
  if(badge){ if(saves.length){ badge.textContent=saves.length; badge.classList.remove('hidden'); } else badge.classList.add('hidden'); }
  if(sub) sub.textContent = saves.length ? (saves.length===1?'1 progresso salvo — toque para carregar ou apagar': saves.length+' progressos salvos — toque para carregar ou apagar') : 'Nenhum save ainda — termine uma missão para salvar';
  if(btn) btn.disabled=false;
  const sBadge=$('survivalBadge'), sSub=$('survivalSub');
  if(sBadge){ if(game.survivalRecord.wave>0){ sBadge.textContent='Onda '+game.survivalRecord.wave; sBadge.classList.remove('hidden'); } else sBadge.classList.add('hidden'); }
  if(sSub) sSub.textContent = game.survivalRecord.wave>0 ? ('Recorde: onda '+game.survivalRecord.wave+' · '+game.survivalRecord.kills+' abates · '+game.survivalRecord.score+' pontos') : 'Ondas infinitas de bots — quanto você aguenta?';
  const dBadge=$('dailyBadge'), dSub=$('dailySub');
  const dRec=(typeof dailyRecordFor==='function')?dailyRecordFor(dailyDateStr()):null;
  if(dBadge){ if(dRec && dRec.completed){ dBadge.textContent='✓ HOJE'; dBadge.classList.remove('hidden'); } else if(dRec && dRec.attempts>0){ dBadge.textContent=dRec.attempts+' tentativa(s)'; dBadge.classList.remove('hidden'); } else { dBadge.textContent='HOJE'; dBadge.classList.remove('hidden'); } }
  if(dSub) dSub.textContent = (dRec && dRec.completed) ? ('Contrato de hoje cumprido · '+fmtMissionTime(dRec.bestTime)+' · '+dRec.bestScore+' pts — jogue de novo para melhorar') : 'Uma missão única por dia — mesmo mapa, herói, arma, loot e inimigos para todos';
  const rBadge=$('rewardsBadge'), rSub=$('rewardsSub');
  const achCount=ACHIEVEMENTS.filter(a=>game.achievements[a.id]).length;
  if(rBadge){ if(achCount>0){ rBadge.textContent=achCount+'/'+ACHIEVEMENTS.length; rBadge.classList.remove('hidden'); } else rBadge.classList.add('hidden'); }
  if(rSub) rSub.textContent='Skins por missões e conquistas'+(game.bestMission>0?(' · melhor missão concluída: '+game.bestMission):'');
}
/* ============ TELA DE RECOMPENSAS ============ */
function renderRewards(){
  if($('rwBestMission')) $('rwBestMission').textContent= game.bestMission>0 ? ('você já concluiu até a Missão '+game.bestMission+'. Novas skins liberam ao concluir as Missões 2, 3, 4, 5, 6, 7, 8, 9 e 10.') : 'você ainda não concluiu nenhuma missão — a primeira skin nova libera ao concluir a Missão 2.';
  renderHeroSkinGrid(); renderWeaponSkinGrid(); renderAchievementsList();
}
function renderHeroSkinGrid(){
  const el=$('heroSkinGrid'); if(!el) return; el.replaceChildren();
  for(const s of HERO_SKINS){
    const locked=game.bestMission<s.unlock;
    const b=document.createElement('button'); b.className='ab-card'+(s.id===game.selectedHeroSkin?' sel':'')+(locked?' locked':''); b.disabled=locked;
    /* DOM em vez de HTML concatenado (o save vem do
       localStorage e é editável — o mesmo padrão do nome do save). */
    const nm=document.createElement('b'); nm.textContent=s.name; b.appendChild(nm);
    const sw=document.createElement('span'); sw.className='skin-swatches';
    for(const col of [s.torso,s.inner,s.helm,s.visor]){ const i=document.createElement('i'); i.style.background=col; sw.appendChild(i); }
    b.appendChild(sw);
    const ds=document.createElement('span'); ds.textContent=s.desc; b.appendChild(ds);
    const sm=document.createElement('small'); sm.textContent=locked?('🔒 Complete a Missão '+s.unlock):(s.id===game.selectedHeroSkin?'Equipada ✓':'Toque para equipar'); b.appendChild(sm);
    b.addEventListener('click',()=>{ if(game.bestMission<s.unlock) return; game.selectedHeroSkin=s.id; persistRewards(); renderHeroSkinGrid(); if(!sfx.play('select',{volume:.6})) beep(760,.07,.1,'sine'); });
    el.appendChild(b);
  }
}
function renderWeaponSkinGrid(){
  const el=$('weaponSkinGrid'); if(!el) return; el.replaceChildren();
  for(const s of WEAPON_SKINS){
    const locked=game.bestMission<s.unlock;
    const b=document.createElement('button'); b.className='ab-card'+(s.id===game.selectedWeaponSkin?' sel':'')+(locked?' locked':''); b.disabled=locked;
    const top=document.createElement('b'); top.textContent=s.name; b.appendChild(top);
    const thumb=document.createElement('canvas'); thumb.width=220; thumb.height=76; thumb.style.cssText='width:100%;height:38px;display:block;margin-top:4px';
    drawWeaponThumb(thumb,'rifle',s); b.appendChild(thumb);
    const sp=document.createElement('span'); sp.textContent=s.desc; b.appendChild(sp);
    const sm=document.createElement('small'); sm.textContent= locked?('🔒 Complete a Missão '+s.unlock):(s.id===game.selectedWeaponSkin?'Equipada ✓':'Toque para equipar'); b.appendChild(sm);
    b.addEventListener('click',()=>{ if(game.bestMission<s.unlock) return; game.selectedWeaponSkin=s.id; persistRewards(); renderWeaponSkinGrid(); if(game.player) updateHUD(); if(!sfx.play('select',{volume:.6})) beep(760,.07,.1,'sine'); });
    el.appendChild(b);
  }
}
function renderAchievementsList(){
  const el=$('achList'); if(!el) return; el.replaceChildren();
  let n=0;
  for(const a of ACHIEVEMENTS){
    const un=!!game.achievements[a.id]; if(un) n++;
    const row=document.createElement('div'); row.className='sum-row'; if(!un) row.style.opacity='.55';
    const sic=document.createElement('div'); sic.className='sic'; sic.textContent=a.icon;
    const stx=document.createElement('div'); stx.className='stxt';
    const bb=document.createElement('b'); bb.textContent=a.name;
    const ss=document.createElement('span'); ss.textContent=a.desc;
    stx.appendChild(bb); stx.appendChild(ss);
    const st=document.createElement('span'); st.style.cssText='flex:0 0 auto;font-weight:700;font-size:12px;color:'+(un?'#7bf0a8':'#8b9bb0'); st.textContent=un?'✓ Desbloqueada':'🔒 Bloqueada';
    row.appendChild(sic); row.appendChild(stx); row.appendChild(st);
    el.appendChild(row);
  }
  if($('achSummary')) $('achSummary').textContent=n+' de '+ACHIEVEMENTS.length+' conquistas desbloqueadas. As novas aparecem na hora, em campo, e na tela de Missão Cumprida.';
}
function refreshDailyScreen(){
  const cfg=dailyConfigFor(dailyDateStr());
  const rec=dailyRecordFor(cfg.date);
  if($('dailyDate')) $('dailyDate').textContent=cfg.date.split('-').reverse().join('/');
  if($('dailyBestTime')) $('dailyBestTime').textContent=(rec && rec.bestTime>0)?fmtMissionTime(rec.bestTime):'—';
  if($('dailyBestScore')) $('dailyBestScore').textContent=(rec && rec.bestScore>0)?rec.bestScore:'—';
  const box=$('dailyConfigBox');
  if(box){
    box.replaceChildren();
    const hero=HEROES[cfg.hero]||HEROES.operador, ab=ABILITIES[heroAbilityKey(cfg.hero)]||ABILITIES.grenade;
    const rows=[
      {icon:hero.icon,title:'Herói — '+hero.name+' · '+ab.icon+' '+ab.name},
      {icon:'🔫',title:'Arma inicial — '+WEAPONS[cfg.weapon].name+' · Comum'},
      {icon:'🗺️',title:'Mapa — '+(MAP_THEMES[cfg.theme]?MAP_THEMES[cfg.theme].icon+' ':'')+(MAP_THEMES[cfg.theme]?MAP_THEMES[cfg.theme].name:cfg.theme)},
      {icon:cfg.modifier?cfg.modifier.icon:'🎲',title:'Modificador — '+(cfg.modifier?cfg.modifier.name:'Sem modificador')}
    ];
    for(const r of rows){
      const row=document.createElement('div'); row.className='sum-row';
      const sic=document.createElement('div'); sic.className='sic'; sic.textContent=r.icon;
      const stx=document.createElement('div'); stx.className='stxt';
      const b=document.createElement('b'); b.textContent=r.title;
      stx.appendChild(b); row.appendChild(sic); row.appendChild(stx); box.appendChild(row);
    }
  }
}
function refreshSurvivalScreen(){
  if($('survRecWave')) $('survRecWave').textContent=game.survivalRecord.wave;
  if($('survRecKills')) $('survRecKills').textContent=game.survivalRecord.kills;
  if($('survRecScore')) $('survRecScore').textContent=game.survivalRecord.score;
  if($('survHeroName')) $('survHeroName').textContent=(HEROES[game.selectedHero]||HEROES.operador).name;
  if($('survAbilityName')) $('survAbilityName').textContent=(ABILITIES[game.selectedAbility]||ABILITIES.grenade).name;
  document.querySelectorAll('#survivalDiffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===game.diffIdx));
}
function fmtDate(ts){ try{ return new Date(ts).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } }
/* Timer do "Confirmar exclusão?" (guardado para cancelar na troca
   de tela) e aviso de erro de save na lista (mostrado quando o
   storage recusa a gravação — ex.: cheio ou bloqueado). */
let _delConfirmTimer=null;
function showSavesError(msg){
  const list=$('savesList'); if(!list) return;
  const old=list.querySelector('.save-error'); if(old) old.remove();
  const d=document.createElement('div'); d.className='save-error'; d.textContent=msg;
  list.prepend(d);
}
function renderSaves(){
  const list=$('savesList'); if(!list) return;
  /* Troca de tela/re-render cancela o timer de confirmação de
     exclusão pendente (o botão some junto com a lista). */
  if(_delConfirmTimer){ clearTimeout(_delConfirmTimer); _delConfirmTimer=null; }
  const saves=loadSaves().slice().sort((a,b)=>b.savedAt-a.savedAt);
  list.replaceChildren();
  if(!saves.length){
    const d=document.createElement('div'); d.className='empty-box';
    const b=document.createElement('b'); b.textContent='Nenhum save por aqui'; d.appendChild(b);
    d.appendChild(document.createTextNode('Termine uma missão e use “Salvar progresso” na tela de missão cumprida.'));
    d.appendChild(document.createElement('br'));
    d.appendChild(document.createTextNode('Depois ele aparece aqui para carregar ou apagar.'));
    list.appendChild(d); return;
  }
  for(const s of saves){
    const item=document.createElement('div'); item.className='save-item';
    const diffName=(DIFFS[s.diffIdx]&&DIFFS[s.diffIdx].name)||'Operador';
    const abName=(s.hero&&HERO_ABILITY[s.hero]&&ABILITIES[HERO_ABILITY[s.hero]])?ABILITIES[HERO_ABILITY[s.hero]].name:(s.ability&&ABILITIES[s.ability]?ABILITIES[s.ability].name:'Granada Frag');
    const heroName=s.hero&&HEROES[s.hero]?HEROES[s.hero].name:'Operador';
    const upLvl=s.upgrades?Object.values(s.upgrades).reduce((a,b)=>a+(b||0),0):0;
    const saveLo=decodeCarriedLoadout(s.carriedWeapon)||decodeCarriedLoadout(s.weapon?{weapon:s.weapon,rarity:s.weaponRarity}:null);
    const weaponName=saveLo?WEAPONS[saveLo.weapon].name+((saveLo.rarity&&saveLo.rarity!=='comum')?' ★ '+(RARITIES[saveLo.rarity]?RARITIES[saveLo.rarity].name:saveLo.rarity):'')+((saveLo.attachment&&saveLo.attachment!=='none'&&ATTACHMENTS[saveLo.attachment])?(' · '+ATTACHMENTS[saveLo.attachment].name):''):'Pistola P9';
    /* Item do save montado com DOM/textContent (nunca HTML com
       dados — o save vem do localStorage e é editável). */
    const top=document.createElement('div'); top.className='save-item-top';
    const col=document.createElement('div');
    const b=document.createElement('b'); b.textContent=s.name||('Missão '+s.mission); col.appendChild(b);
    const meta=document.createElement('div'); meta.className='meta';
    meta.appendChild(document.createTextNode('Próxima: '));
    const st1=document.createElement('strong'); st1.textContent='Missão '+s.mission; meta.appendChild(st1);
    meta.appendChild(document.createTextNode(' · '+diffName+' · Boss: '));
    const st2=document.createElement('strong'); st2.textContent=(typeof bossEncounterFor==='function'?bossEncounterFor('campaign',Math.max(1,(s.mission||1))).displayName:bossForMission(Math.max(1,(s.mission||1))).name); meta.appendChild(st2);
    meta.appendChild(document.createElement('br'));
    meta.appendChild(document.createTextNode(Math.round(s.score||0)+' pontos · '+(s.totalKills||0)+' abates · Nv. '+(s.level||1)+' · Herói: '+heroName+' · Hab.: '+abName+' · '+upLvl+' aprimoramento(s)'));
    meta.appendChild(document.createElement('br'));
    meta.appendChild(document.createTextNode('Arma inicial: '));
    const st3=document.createElement('strong'); st3.textContent=weaponName; meta.appendChild(st3);
    meta.appendChild(document.createElement('br'));
    meta.appendChild(document.createTextNode('Salvo em '+fmtDate(s.savedAt)));
    col.appendChild(meta); top.appendChild(col); item.appendChild(top);
    const acts=document.createElement('div'); acts.className='save-actions';
    const loadBtn=document.createElement('button'); loadBtn.className='btn-load'; loadBtn.textContent='▶ Carregar';
    loadBtn.addEventListener('click',()=>loadSave(s.id));
    const delBtn=document.createElement('button'); delBtn.className='btn-del'; delBtn.textContent='🗑 Deletar';
    delBtn.addEventListener('click',()=>{
      if(!delBtn.classList.contains('confirm')){ delBtn.classList.add('confirm'); delBtn.textContent='Confirmar exclusão?'; if(_delConfirmTimer) clearTimeout(_delConfirmTimer); _delConfirmTimer=setTimeout(()=>{ _delConfirmTimer=null; delBtn.classList.remove('confirm'); delBtn.textContent='🗑 Deletar'; },2600); return; }
      if(_delConfirmTimer){ clearTimeout(_delConfirmTimer); _delConfirmTimer=null; }
      if(!persistSaves(loadSaves().filter(x=>x.id!==s.id))){ showSavesError('⚠ Não foi possível apagar o save — o armazenamento recusou a gravação.'); return; }
      renderSaves(); refreshMenuMeta();
    });
    acts.appendChild(loadBtn); acts.appendChild(delBtn); item.appendChild(acts); list.appendChild(item);
  }
}
function syncDiffUI(){
  document.querySelectorAll('#settingsDiffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===game.settings.difficulty));
  document.querySelectorAll('#survivalDiffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===game.diffIdx));
}
function applyA11ySettings(){
  // Escalas e modo daltonismo das Configurações, aplicados via variáveis
  // CSS e classe no body (o canvas lê settings.colorblind direto).
  document.documentElement.style.setProperty('--hud-scale', game.settings.hudScale||1);
  document.documentElement.style.setProperty('--stick-scale', game.settings.stickScale||1);
  document.body.classList.toggle('colorblind', !!game.settings.colorblind);
}
function syncSettingsUI(){
  const setT=(id,on)=>{ const el=$(id); if(!el)return; el.classList.toggle('on',!!on); el.textContent=on?'Ligado':'Desligado'; };
  setT('setSound',game.settings.sound!==false); setT('setShake',game.settings.shake!==false);
  { const mo=Math.round((typeof game.settings.motion==='number'?game.settings.motion:1)*100); const mEl=$('motionRange'); if(mEl) mEl.value=mo; const mp=$('motionPct'); if(mp) mp.textContent=mo+'%'; }
  setT('setVibration',game.settings.vibration!==false); setT('setColorblind',!!game.settings.colorblind);
  setT('setMinimap',game.settings.minimap!==false);
  setT('setEvolvedBots',!!game.settings.evolvedBots);
  { const gl=$('evoGenLabel');
    if(gl && typeof getLineage==='function'){ const g=getLineage().generation;
      gl.textContent = g>0 ? ('Geração '+g+' — evoluída contra você neste aparelho')
                           : 'Geração 0 — personalidades base'; } }
  { const mv=Math.round((typeof game.settings.musicVolume==='number'?game.settings.musicVolume:.75)*100);
    const sv=Math.round((typeof game.settings.sfxVolume==='number'?game.settings.sfxVolume:.8)*100);
    const mEl=$('musicVol'), sEl=$('sfxVol');
    if(mEl) mEl.value=mv; if(sEl) sEl.value=sv;
    const mp=$('musicVolPct'), sp=$('sfxVolPct');
    if(mp) mp.textContent=mv+'%'; if(sp) sp.textContent=sv+'%'; }
  document.querySelectorAll('#hudScaleRow .diff').forEach(d=>d.classList.toggle('sel',Math.abs(+d.dataset.hs-(game.settings.hudScale||1))<0.01));
  document.querySelectorAll('#coneOpacityRow .diff').forEach(d=>d.classList.toggle('sel',Math.abs(+d.dataset.co-(typeof game.settings.coneOpacity==='number'?game.settings.coneOpacity:.55))<0.01));
  document.querySelectorAll('#stickScaleRow .diff').forEach(d=>d.classList.toggle('sel',Math.abs(+d.dataset.ss-(game.settings.stickScale||1))<0.01));
  applyA11ySettings();
  syncDiffUI();
}
/* As grades de herói/habilidade aparecem em dois lugares (abas do Novo
   Jogo e abas da Missão Cumprida) — escolher num lugar atualiza todos,
   para nunca divergirem. */
function renderAllHeroGrids(){ renderHeroCarousels(); }
function renderAllAbilityGrids(){ renderHeroCarousels(); }
/* === Miniatura top-down do herói (carrossel) ===
   Usa o MESMO corpo assado da missão (heroSprite, em heroes.js): a
   miniatura e o jogo nunca mais divergem. Só as botas (quadro parado),
   os braços e a pistola são desenhados aqui, por cima do sprite. */
function drawHeroThumb(canvas, heroKey){
  if(!canvas) return; const g=canvas.getContext('2d'); const Wc=canvas.width, Hc=canvas.height;
  g.clearRect(0,0,Wc,Hc);
  const col=effectiveHeroPalette(heroKey); const h=HEROES[heroKey]||HEROES.operador;
  g.save(); g.translate(Wc/2,Hc/2+6);
  g.fillStyle='rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(6,12,col.r+10,col.r-4,0,0,TAU); g.fill();
  const R=col.r;
  // botas paradas (quadro neutro, sob o corpo)
  g.fillStyle='#0d1512'; g.beginPath(); g.ellipse(-8,-R+2,10,7,0,0,TAU); g.fill(); g.beginPath(); g.ellipse(-8,R-2,10,7,0,0,TAU); g.fill();
  // corpo assado — o mesmo desenho de dentro da missão
  const spr=heroSprite(heroKey);
  g.drawImage(spr.img,-48,-48,96,96);
  // braços + arma (pistola)
  g.strokeStyle=col.torso; g.lineWidth=11; g.lineCap='round'; g.beginPath(); g.moveTo(10,-20); g.lineTo(28,-8); g.stroke(); g.beginPath(); g.moveTo(10,20); g.lineTo(34,7); g.stroke();
  g.save(); g.translate(28,0); if(typeof paintWeapon==='function') paintWeapon(g,'pistol',1.15,weaponSkinPalette()); g.restore();
  g.restore();
  // ícone do herói no canto
  g.font='28px Inter'; g.textAlign='right'; g.fillText(h.icon,Wc-10,34);
}
/* Estatísticas do herói como fragmento DOM (antes era string HTML
   concatenada em heroStatsHTML e injetada como HTML). */
function heroStatsFragment(key){
  const frag=document.createDocumentFragment();
  const h=HEROES[key]; if(!h) return frag;
  const maxhp=100+(h.hp||0)+Math.max(0,game.playerLevel-1)*4;
  const spd=Math.round(235*(h.speedMult||1));
  const rollS=(Math.round(2200*((h&&h.rollMult)||1))/1000).toFixed(1);
  const conePct=Math.round(((h.coneMult||1)*(h.coneHalfMult||1)-1)*100);
  const bar=(v)=>Math.max(6,Math.min(100,Math.round(v)));
  const row=(label,val,pct)=>{
    const r=document.createElement('div'); r.className='hstat';
    const b=document.createElement('b'); b.textContent=label; r.appendChild(b);
    const barEl=document.createElement('div'); barEl.className='bar';
    const i=document.createElement('i'); i.style.width=bar(pct)+'%'; barEl.appendChild(i); r.appendChild(barEl);
    const sp=document.createElement('span'); sp.textContent=String(val); r.appendChild(sp);
    return r;
  };
  frag.appendChild(row('Vida', maxhp, maxhp/160*100));
  frag.appendChild(row('Velocidade', spd, (h.speedMult||1)/1.2*100));
  frag.appendChild(row('Colete', (h.armor||0), (h.armor||0)));
  frag.appendChild(row('Rolamento', rollS+'s', (2.2/parseFloat(rollS))*70));
  frag.appendChild(row('Cone', conePct>=0?('+'+conePct+'%'):(conePct+'%'), 50+conePct));
  return frag;
}
function renderHeroDetailInto(el, key){
  if(!el) return; const h=HEROES[key]; if(!h) return;
  const locked=game.playerLevel<h.unlock;
  const abKey=heroAbilityKey(key), ab=ABILITIES[abKey];
  const isNewGameDetail = el.id==='heroDetail';
  /* Montado com DOM/textContent (antes era HTML com dados). */
  el.replaceChildren();
  const h4=document.createElement('h4'); h4.textContent=h.icon+' '+h.name+(locked?' 🔒':''); el.appendChild(h4);
  const ps=document.createElement('p'); ps.className='hero-passive'; ps.textContent=h.desc; el.appendChild(ps);
  el.appendChild(heroStatsFragment(key));
  const hab=document.createElement('div'); hab.className='hero-ability';
  const sm=document.createElement('small'); sm.textContent='Habilidade fixa deste herói'; hab.appendChild(sm);
  const bb=document.createElement('b'); bb.textContent=ab.icon+' '+ab.name+' · recarga '+(abilityCdTotal(abKey)/1000)+'s'+(abilityUpgradeLvl()>0?' (com aprimoramento)':''); hab.appendChild(bb);
  const sp=document.createElement('span'); sp.textContent=ab.desc; hab.appendChild(sp);
  el.appendChild(hab);
  /* Estatísticas locais deste herói (medição): missões jogadas,
     concluídas, mortes e tempo — contadas em jogo.js/telas.js e
     guardadas no aparelho (ver systems/hero-rules.js). */
  const hs=(game.heroStats&&game.heroStats[key])||{played:0,completed:0,deaths:0,timeSec:0};
  const stLine=document.createElement('p'); stLine.className='step-hint'; stLine.style.marginTop='6px';
  stLine.textContent='📊 Neste aparelho: '+hs.played+' missão(ões) jogada(s) · '+hs.completed+' concluída(s) · '+hs.deaths+' morte(s) · '+fmtHeroTime(hs.timeSec)+' jogado';
  el.appendChild(stLine);
  const hint=document.createElement('p'); hint.className='step-hint'; hint.style.marginTop='8px';
  hint.textContent=locked?('🔒 Desbloqueia no Nível '+h.unlock+' — você pode ver as estatísticas, mas ainda não pode jogar com ele.'): isNewGameDetail ? '✓ É com ele que você entra na missão — toque em Iniciar para começar.' : (key===game.selectedHero?'✓ Herói selecionado — é com ele que você entra na missão.':'Toque em Selecionar para jogar com ele.');
  el.appendChild(hint);
  if(!locked && !isNewGameDetail){
    const btn=document.createElement('button'); btn.className='cta'; btn.style.cssText='margin-top:2px;padding:9px;font-size:13px';
    btn.textContent=(key===game.selectedHero?'✓ Selecionado':'Selecionar '+h.name);
    btn.addEventListener('click',()=>{ selectHero(key); });
    el.appendChild(btn);
  }
}
function selectHero(key){
  if(!HEROES[key] || game.playerLevel<HEROES[key].unlock) return;
  game.selectedHero=key; game.heroBrowseKey=key; syncAbilityToHero();
  try{ game.settings.hero=key; }catch(e){}
  persistProgression(); renderHeroCarousels(); syncCooldownButtons();
  try{ if(!sfx.play('clickSoft',{volume:.6})) beep(760,.07,.1,'sine'); }catch(e){}
}
function cycleHero(dir){
  const keys=Object.keys(HEROES); let idx=keys.indexOf(game.heroBrowseKey); if(idx<0) idx=keys.indexOf(game.selectedHero);
  idx=(idx+dir+keys.length)%keys.length; game.heroBrowseKey=keys[idx];
  // Trocar pelas setas JÁ seleciona, se o herói estiver liberado
  if(game.playerLevel>=HEROES[game.heroBrowseKey].unlock){ game.selectedHero=game.heroBrowseKey; syncAbilityToHero(); try{ game.settings.hero=game.selectedHero; }catch(e){} persistProgression(); }
  renderHeroCarousels(); syncCooldownButtons();
  try{ if(!sfx.play('clickSoft',{volume:.5,rate:.9})) beep(520,.05,.08,'sine'); }catch(e){}
}
function renderHeroCarousels(){
  if(!HEROES[game.heroBrowseKey]) game.heroBrowseKey=game.selectedHero;
  // Mantém o herói em exibição no carrossel (pode ser um bloqueado, só para ver as stats).
  const keys=Object.keys(HEROES); const idx=keys.indexOf(game.heroBrowseKey);
  for(const cfg of [{thumb:'heroThumb',detail:'heroDetail',dots:'heroDots'},{thumb:'compHeroThumb',detail:'compHeroDetail',dots:'compHeroDots'}]){
    drawHeroThumb(document.getElementById(cfg.thumb), game.heroBrowseKey);
    renderHeroDetailInto(document.getElementById(cfg.detail), game.heroBrowseKey);
    const d=document.getElementById(cfg.dots); if(d){ d.replaceChildren(); keys.forEach((k,i)=>{ const it=document.createElement('i'); if(i===idx) it.className='on'; d.appendChild(it); }); }
  }
  // Survival screen text follows selected hero + its fixed ability
  const sh=document.getElementById('survHeroName'); if(sh) sh.textContent=(HEROES[game.selectedHero]||HEROES.operador).name;
  const sa=document.getElementById('survAbilityName'); if(sa) sa.textContent=(ABILITIES[heroAbilityKey(game.selectedHero)]||ABILITIES.grenade).name;
}
function renderUpgradeList(elId){
  const el=document.getElementById(elId); if(!el) return; el.replaceChildren();
  for(const def of UPGRADE_DEFS){ const lvl=game.upgrades[def.key]||0; const row=document.createElement('div'); row.className='up-row';
    /* Linha montada com DOM (antes era HTML com dados). */
    const info=document.createElement('div'); info.className='up-info';
    const b=document.createElement('b'); b.textContent=def.name+' — Nv. '+lvl+'/'+def.max; info.appendChild(b);
    const ds=document.createElement('span'); ds.textContent=def.desc; info.appendChild(ds);
    const pips=document.createElement('div'); pips.className='up-pips';
    for(let i=0;i<def.max;i++){ const pi=document.createElement('i'); if(i<lvl) pi.className='on'; pips.appendChild(pi); }
    info.appendChild(pips); row.appendChild(info);
    const upLocked=game.playerLevel<(def.unlock||1);
    const btn=document.createElement('button'); btn.className='up-btn'; btn.textContent=upLocked?('🔒 Nv. '+(def.unlock||1)):(lvl>=def.max?'MAX ✓':'⬆ 1 ponto'); btn.disabled=(upLocked||lvl>=def.max||game.upgradePoints<1);
    btn.addEventListener('click',()=>{ if(game.upgradePoints<1|| (game.upgrades[def.key]||0)>=def.max) return; game.upgrades[def.key]++; game.upgradePoints--; if(!sfx.play('confirm',{volume:.7})) beep(760,.08,.12,'sine'); renderAllUpgradeUI(); if(game.player){ const ew=getEffWeapon(game.player.weapon); if(game.player.mag>ew.mag) game.player.mag=ew.mag; updateHUD(); } });
    row.appendChild(btn); el.appendChild(row); }
}
function renderAllUpgradeUI(){
  persistProgression();
  renderUpgradeList('newGameUpgrades'); renderUpgradeList('compUpgrades'); renderUpgradeList('pauseUpgrades');
  const a=document.getElementById('newGamePoints'); if(a) a.textContent=game.upgradePoints+' ponto'+(game.upgradePoints===1?'':'s')+' disponível'+(game.upgradePoints===1?'':'is');
  const c=document.getElementById('compPoints'); if(c) c.textContent=game.upgradePoints+' ponto'+(game.upgradePoints===1?'':'s')+' disponível'+(game.upgradePoints===1?'':'is')+' — cada aprimoramento custa 1';
  const p=document.getElementById('pausePoints'); if(p) p.textContent=game.upgradePoints+' ponto'+(game.upgradePoints===1?'':'s')+' disponível'+(game.upgradePoints===1?'':'is')+' — gaste agora';
  const box=document.getElementById('pauseUpgradeBox'); if(box) box.classList.toggle('hidden', game.upgradePoints<1);
}
/* Preview do Novo Jogo: a tela mostra campanha zerada, mas só ABRIR e
   voltar não pode apagar a progressão salva. Guardamos snapshot,
   suprimimos a gravação durante o preview (persistProgression) e
   restauramos ao voltar ao menu; iniciar de verdade descarta o
   snapshot e reseta valendo. Fechar o app no preview também não
   apaga: nada foi gravado. */
let _newGameSnapshot=null;
function beginNewGamePreview(){
  _newGameSnapshot={upgrades:Object.assign({},game.upgrades),upgradePoints:game.upgradePoints,playerLevel:game.playerLevel,playerXp:game.playerXp,selectedHero:game.selectedHero,heroBrowseKey:game.heroBrowseKey,settingsHero:game.settings.hero,settingsAbility:game.settings.ability};
  game._newGamePreview=true;
  resetCampaignProgression();
}
function endNewGamePreview(restore){
  const snap=_newGameSnapshot; _newGameSnapshot=null; game._newGamePreview=false;
  if(!restore || !snap) return;
  game.upgrades=Object.assign({},snap.upgrades); game.upgradePoints=snap.upgradePoints; game.playerLevel=snap.playerLevel; game.playerXp=snap.playerXp; game.selectedHero=snap.selectedHero; game.heroBrowseKey=snap.heroBrowseKey;
  if(snap.settingsHero) game.settings.hero=snap.settingsHero; if(snap.settingsAbility) game.settings.ability=snap.settingsAbility;
  syncAbilityToHero(); persistProgression();
}
function openScreen(name){
  if(name==='menu'){ endNewGamePreview(true); game.state='menu'; showOverlay('menuScreen'); refreshMenuMeta(); }
  else if(name==='newgame'){ beginNewGamePreview(); showOverlay('newGameScreen'); syncDiffUI(); renderAllHeroGrids(); renderAllAbilityGrids(); renderAllUpgradeUI(); }
  else if(name==='survival'){ refreshSurvivalScreen(); showOverlay('survivalScreen'); }
  else if(name==='daily'){ refreshDailyScreen(); showOverlay('dailyScreen'); }
  else if(name==='saves'){ renderSaves(); showOverlay('savesScreen'); }
  else if(name==='rewards'){ renderRewards(); showOverlay('rewardsScreen'); }
  else if(name==='settings'){ syncSettingsUI(); showOverlay('settingsScreen'); }
  else if(name==='about'){ bindPixButton(); showOverlay('aboutScreen');
    try{ const d=JSON.parse(localStorage.getItem('le_diag')||'null'); const el=document.getElementById('diagLine');
      if(el&&d) el.textContent='Diagnóstico ('+d.version+', '+d.n+' frames): p50 '+d.p50+'ms · p95 '+d.p95+'ms · p99 '+d.p99+'ms · pior '+d.worst+'ms'+(d.hitches&&d.hitches.length?' · travadas: '+d.hitches.map(h=>h.ms+'ms (missão '+h.mission+', '+h.bots+' bots)').join(', '):'');
    }catch(e){} }
  drawMenuBg();
}
/* Abas compactas genéricas: clicar numa aba mostra SÓ o painel dela. */
function bindTabBar(barEl,panelScope,btnAttr,panelAttr){
  if(!barEl) return;
  const btns=barEl.querySelectorAll('['+btnAttr+']');
  btns.forEach(btn=>btn.addEventListener('click',()=>{
    const key=btn.getAttribute(btnAttr);
    btns.forEach(b=>{ b.classList.toggle('sel',b===btn); if(b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', b===btn?'true':'false'); });
    panelScope.querySelectorAll('['+panelAttr+']').forEach(p=>p.classList.toggle('hidden',p.getAttribute(panelAttr)!==key));
  }));
}
function startGame(){
  endNewGamePreview(false); /* iniciar vale: snapshot descartado, reset abaixo grava */
  audio();
  game.isDailyRun=false; game.dailyConfig=null;
  // A dificuldade do jogo novo é a das Configurações (não há seletor nesta tela)
  if(typeof game.settings.difficulty==='number') game.diffIdx=game.settings.difficulty;
  game.gameMode='campaign'; game.mission=1; game.totalKills=0; game.score=0; game.pendingNextMission=null; game.pendingSaved=false;
  game.carriedLoadout=null; // campanha nova começa com a Pistola P9 — nada carregado de outra campanha
  game.campaignMapSeed=Math.floor(Math.random()*99991); // nova campanha = nova ordem procedural de mapas
  const chosenHero=game.selectedHero;
  resetCampaignProgression(); // jogo novo nunca herda upgrades/pontos de um save
  // Preserva a escolha do carrossel se ela estiver liberada no Nível 1 (na prática, o Operador)
  if(HEROES[chosenHero] && game.playerLevel>=HEROES[chosenHero].unlock){ game.selectedHero=chosenHero; game.heroBrowseKey=chosenHero; syncAbilityToHero(); persistProgression(); }
  hideAllOverlays();
  $('hud').classList.add('on'); document.body.classList.add('playing'); game.state='play'; spawnMission(1);
}
function loadSave(id){
  const s=loadSaves().find(x=>x.id===id); if(!s) { renderSaves(); return; }
  audio(); game.isDailyRun=false; game.dailyConfig=null; game.gameMode='campaign'; game.diffIdx=(typeof s.diffIdx==='number')?s.diffIdx:game.diffIdx;
  game.campaignMapSeed=Math.floor(Math.random()*99991);
  if(s.upgrades) game.upgrades=Object.assign({dmg:0,rof:0,mag:0,reload:0,ability:0},s.upgrades); // save antigo sem 'ability' abre com 0
  if(typeof s.upgradePoints==='number') game.upgradePoints=s.upgradePoints;
  if(s.hero && HEROES[s.hero]){ game.selectedHero=s.hero; game.settings.hero=s.hero; }
  game.heroBrowseKey=game.selectedHero; syncAbilityToHero(); // habilidade é a fixa do herói do save, não a gravada separada
  if(typeof s.level==='number') game.playerLevel=clamp(Math.round(s.level),1,MAX_LEVEL);
  if(typeof s.xp==='number') game.playerXp=Math.max(0,Math.round(s.xp));
  // Arma carregada gravada no save (saves antigos, sem o campo, começam de pistola)
  game.carriedLoadout=decodeCarriedLoadout(s.carriedWeapon)||decodeCarriedLoadout(s.weapon?{weapon:s.weapon,rarity:s.weaponRarity}:null);
  game.mission=Math.max(1,s.mission||1); game.totalKills=s.totalKills||0; game.score=s.score||0;
  game.pendingNextMission=null; game.pendingSaved=false;
  hideAllOverlays(); $('hud').classList.add('on'); document.body.classList.add('playing'); game.state='play'; spawnMission(game.mission);
  showBanner('Save carregado','Retomando na Missão '+game.mission);
}
function missionComplete(){
  /* Evolução contínua: fim de missão (campanha ou Contrato) gera a
     próxima geração da linhagem — settings do aparelho, nunca save
     de campanha. Desligado, evolveBotsFromMatch não faz nada. */
  if(typeof evolveBotsFromMatch==='function') evolveBotsFromMatch();
  if(typeof musicStop==='function') musicStop();
  heroStatEvent('completed'); // estatística por herói: extraiu = concluída
  sfx.extract();
  // A arma em mãos na extração é a arma de entrada da próxima missão
  // (é aqui que o drop do boss passa a valer a pena).
  game.carriedLoadout=snapshotCarriedLoadout();
  const completedMission=game.mission;
  game.upgradePoints+=2;
  gainXp(80);
  game.score+=250+Math.max(0,Math.round(game.player?game.player.hp:0));
  // Contrato Diário cumprido: grava tempo/pontuação no histórico do dia
  if(game.isDailyRun && game.dailyConfig && game.missionStats) recordDailyResult(game.dailyConfig.date, game.missionStats.time, game.score, true);
  game.pendingNextMission=completedMission+1; game.pendingSaved=false;
  // REPLAY TÁTICO: anota onde foi a extração antes de limpar o marcador.
  if(game.missionReplay && game.extract) game.missionReplay.extract={x:Math.round(game.extract.x),y:Math.round(game.extract.y)};
  game.extract=null; $('objective').style.display='none';
  game.state='complete';
  $('compMisTitle').textContent=completedMission;
  if($('compObjective')){
    const td=MISSION_TYPES[game.missionType]||MISSION_TYPES.elim;
    $('compObjective').replaceChildren();
    $('compObjective').appendChild(document.createTextNode(td.icon+' Objetivo cumprido: '+td.name+(game.activeModifier?(' · Modificador: '+game.activeModifier.icon+' '+game.activeModifier.name):' · Sem modificador')+(game.isDailyRun?'.':' — próxima missão: '+(MISSION_TYPES[missionTypeFor(game.pendingNextMission)]||{}).name+'.')));
  }
  if($('compRewardTxt')){
    /* Texto estático montado com DOM (antes era HTML concatenado). */
    const cr=$('compRewardTxt'); cr.replaceChildren();
    cr.appendChild(document.createTextNode(game.missionType==='elim'?'👑 Boss derrotado! Você ganhou ':'🎯 Objetivo cumprido! Você ganhou '));
    const st=document.createElement('strong'); st.style.color='var(--amber)'; st.textContent='+2 Pontos de Aprimoramento'; cr.appendChild(st);
    cr.appendChild(document.createTextNode(game.isDailyRun?'. Gaste agora — o efeito vale nas suas próximas partidas.':'. Gaste agora — o efeito vale já na próxima missão e fica no save.'));
  }
  $('compKills').textContent=game.totalKills;
  $('compScore').textContent=Math.round(game.score);
  $('compNext').textContent=game.pendingNextMission;
  // === Estatísticas da missão + recompensas (conquistas e skins) ===
  if(game.missionStats){
    if($('compAcc')) $('compAcc').textContent=(game.missionStats.shots>0?Math.round(game.missionStats.hits/game.missionStats.shots*100):0)+'%';
    if($('compDmg')) $('compDmg').textContent=Math.round(game.missionStats.dmgDealt);
    if($('compTime')) $('compTime').textContent=fmtMissionTime(game.missionStats.time);
    if($('compMissionLine')) $('compMissionLine').textContent='Abates nesta missão: '+game.missionStats.kills+((game.missionStats.silentKills||0)>0?(' · 🤫 '+game.missionStats.silentKills+' silencioso(s)'):'')+' · Dano sofrido: '+Math.round(game.missionStats.dmgTaken)+(game.missionStats.dmgTaken<=0?' · 🛡️ você não tomou dano!':'');
    unlockAchievement('primeira');
    if(game.missionStats.dmgTaken<=0) unlockAchievement('intocavel');
    if(game.missionStats.shots>=30 && game.missionStats.hits/game.missionStats.shots>=0.7) unlockAchievement('precisao');
    if(game.missionStats.time>0 && game.missionStats.time<90) unlockAchievement('relampago');
    if(completedMission>=10) unlockAchievement('veterano');
  }
  const prevBestMission=game.bestMission, newSkinNames=[];
  if(completedMission>game.bestMission){
    for(const s of HERO_SKINS) if(s.unlock>prevBestMission && s.unlock<=completedMission) newSkinNames.push('de personagem “'+s.name+'”');
    for(const s of WEAPON_SKINS) if(s.unlock>prevBestMission && s.unlock<=completedMission) newSkinNames.push('de arma “'+s.name+'”');
    game.bestMission=completedMission;
  }
  persistRewards(); refreshMenuMeta();
  const crEl=$('compRewards');
  if(crEl){
    crEl.replaceChildren();
    const lines=[];
    for(const a of game.recentUnlocks) lines.push('🏆 Conquista desbloqueada: '+a.icon+' '+a.name);
    for(const ns of newSkinNames) lines.push('🎨 Nova skin '+ns+' — equipe em Recompensas, no menu');
    if(lines.length){ for(const ln of lines){ const d=document.createElement('div'); d.textContent=ln; crEl.appendChild(d); } crEl.style.display='block'; }
    else crEl.style.display='none';
  }
  if($('compWeapon')){
    if(game.carriedLoadout&&WEAPONS[game.carriedLoadout.weapon]){
      const rr=RARITIES[game.carriedLoadout.rarity]||RARITIES.comum;
      $('compWeapon').replaceChildren();
      const nm=document.createElement('strong'); nm.style.color=rr.color; nm.textContent=WEAPONS[game.carriedLoadout.weapon].name+(game.carriedLoadout.rarity!=='comum'?' ★ '+rr.name:'');
      $('compWeapon').appendChild(nm);
      const attName=(game.carriedLoadout.attachment && game.carriedLoadout.attachment!=='none' && ATTACHMENTS[game.carriedLoadout.attachment])?(' · '+ATTACHMENTS[game.carriedLoadout.attachment].icon+' '+ATTACHMENTS[game.carriedLoadout.attachment].name):'';
      $('compWeapon').appendChild(document.createTextNode(attName+(game.isDailyRun?' — arma do contrato de hoje; amanhã é outro sorteio.':' — você começa a Missão '+game.pendingNextMission+' com ela, de pente cheio. Ela também fica gravada no save.')));
    } else $('compWeapon').textContent=game.isDailyRun?'Pistola P9 — arma do contrato de hoje; amanhã é outro sorteio.':'Pistola P9 — você começa a próxima missão com ela.';
  }
  // Contrato Diário: sem "próxima missão" — botão, título e textos
  // da tela falam do contrato, não de campanha/save.
  { const bn=$('btnNextMission'); if(bn) bn.textContent = game.isDailyRun ? '📅 Voltar ao menu — contrato cumprido' : '▶ Próxima missão';
    if($('compNext')) $('compNext').textContent = game.isDailyRun ? '✓' : game.pendingNextMission;
    if($('compNextLabel')) $('compNextLabel').textContent = game.isDailyRun ? 'contrato' : 'próx. missão';
    if($('compWeaponTitle')) $('compWeaponTitle').textContent = game.isDailyRun ? '🔫 Arma do contrato' : '🔫 Arma levada para a próxima missão';
    if($('compTabsBar')) $('compTabsBar').setAttribute('aria-label', game.isDailyRun ? 'Aprimoramentos e herói' : 'Preparar a próxima missão');
    if($('compHeroHint')) $('compHeroHint').textContent = game.isDailyRun ? 'Herói do contrato de hoje — amanhã é outro sorteio.' : 'Use as setas para trocar o herói da próxima missão — estatísticas e habilidade fixa mudam junto.';
    const ct=$('compTitle');
    if(ct && ct.childNodes.length>=4){ ct.childNodes[0].textContent = game.isDailyRun ? 'Contrato ' : 'Missão '; ct.childNodes[3].textContent = game.isDailyRun ? 'cumprido!' : 'cumprida!'; }
    if(game.isDailyRun && $('compMisTitle')) $('compMisTitle').textContent='Diário'; }
  $('saveNameInput').value=game.isDailyRun?'':('Missão '+completedMission+' concluída — rumo à '+game.pendingNextMission);
  $('saveFeedback').classList.remove('on'); $('saveFeedback').classList.remove('err');
  const sb=$('btnSaveProgress'); sb.disabled=false; sb.textContent='💾 Salvar progresso';
  /* Contrato Diário NÃO salva progresso de campanha: sem campo, sem
     botão — só o aviso de que o resultado foi pro histórico do dia.
     (A guarda de verdade está em saveCurrentProgress/save.js.) */
  const dailyNoSave=game.isDailyRun;
  if($('saveFieldWrap')) $('saveFieldWrap').style.display=dailyNoSave?'none':'';
  sb.style.display=dailyNoSave?'none':'';
  if($('saveHint')) $('saveHint').style.display=dailyNoSave?'none':'';
  if(dailyNoSave){ const fb=$('saveFeedback'); fb.textContent='📅 Contrato Diário não gera save de campanha — seu resultado foi registrado no histórico do dia.'; fb.classList.add('on'); fb.classList.remove('err'); }
  $('hud').classList.remove('on'); document.body.classList.remove('playing');
  const xpNeed=xpForLevel(game.playerLevel);
  if($('compLevel')) $('compLevel').textContent='⭐ Nível '+game.playerLevel+(game.playerLevel>=MAX_LEVEL?' (máximo)':'');
  if($('compXpFill')) $('compXpFill').style.width=(game.playerLevel>=MAX_LEVEL?100:clamp(game.playerXp/xpNeed*100,0,100))+'%';
  if($('compXpTxt')) $('compXpTxt').textContent= game.playerLevel>=MAX_LEVEL ? 'Nível máximo: todos os heróis, habilidades e aprimoramentos liberados.' : ('XP '+game.playerXp+' / '+xpNeed+' para o Nível '+(game.playerLevel+1)+' — subir de nível libera heróis, habilidades e aprimoramentos. Troque abaixo, se quiser.');
  game.heroBrowseKey=game.selectedHero; syncAbilityToHero();
  renderHeroCarousels();
  renderAllUpgradeUI();
  showOverlay('completeScreen');
  drawReplayCanvas(); // resumo tático da missão recém-concluída
}
/* ============ REPLAY / RESUMO TÁTICO PÓS-MISSÃO ============
   Desenha no canvas #replayCanvas da tela de Missão Cumprida um
   mini-mapa estático da fase: paredes simplificadas, a rota do
   jogador (amostrada ~1x/s em jogo.js), marcadores ✕ de abates,
   👑 onde o boss caiu e ⬆ onde foi a extração. Se não houver dados
   (save antigo ou missão sem rota), mostra uma mensagem neutra. */
function drawReplayCanvas(){
  const cv=$('replayCanvas'); if(!cv) return;
  const g=cv.getContext('2d'); if(!g) return;
  const Wc=cv.width, Hc=cv.height;
  g.clearRect(0,0,Wc,Hc);
  g.fillStyle='#070b12'; g.fillRect(0,0,Wc,Hc);
  const rp=(typeof game.missionReplay!=='undefined')?game.missionReplay:null;
  if(!rp || !rp.world || !rp.world.w){
    g.fillStyle='#8b9bb0'; g.font='700 12px Inter'; g.textAlign='center';
    g.fillText('Sem dados de rota desta missão.',Wc/2,Hc/2);
    return;
  }
  const sc=Math.min(Wc/rp.world.w, Hc/rp.world.h)*0.96;
  const ox=(Wc-rp.world.w*sc)/2, oy=(Hc-rp.world.h*sc)/2;
  const X=x=>ox+x*sc, Y=y=>oy+y*sc;
  g.fillStyle='rgba(120,165,215,.25)';
  for(const w of rp.walls||[]) g.fillRect(X(w.x),Y(w.y),Math.max(1,w.w*sc),Math.max(1,w.h*sc));
  if(rp.route && rp.route.length>1){
    g.strokeStyle='#2ee06f'; g.lineWidth=2; g.beginPath();
    rp.route.forEach((p,i)=>{ if(i===0) g.moveTo(X(p.x),Y(p.y)); else g.lineTo(X(p.x),Y(p.y)); });
    g.stroke();
    const s0=rp.route[0];
    g.fillStyle='#2ee06f'; g.beginPath(); g.arc(X(s0.x),Y(s0.y),4,0,Math.PI*2); g.fill();
  }
  g.font='900 11px Inter'; g.textAlign='center';
  for(const k of rp.kills||[]){ g.fillStyle='#ff3b4e'; g.fillText('✕',X(k.x),Y(k.y)+4); }
  if(rp.bossDeath){ g.fillStyle='#ffb020'; g.font='900 15px Inter'; g.fillText('👑',X(rp.bossDeath.x),Y(rp.bossDeath.y)+5); }
  if(rp.extract){ g.fillStyle='#2ee06f'; g.font='900 12px Inter'; g.fillText('⬆',X(rp.extract.x),Y(rp.extract.y)+4); }
}
function saveCurrentProgress(){
  if(game.pendingSaved) return;
  /* Defesa em profundidade: mesmo que algum caminho chame isto no
     Contrato Diário, nenhum save de campanha é gravado. */
  if(!canSaveCampaignProgress(game.isDailyRun)){
    const fb=$('saveFeedback');
    if(fb){ fb.textContent='📅 Contrato Diário não gera save de campanha — seu resultado foi registrado no histórico do dia.'; fb.classList.add('on'); fb.classList.remove('err'); }
    return;
  }
  const name=($('saveNameInput').value||'').trim() || ('Missão '+(game.pendingNextMission-1)+' concluída');
  const saves=loadSaves();
  const droppedOld=saves.length>=MAX_SAVES; // ao gravar, o save mais antigo sai (teto de 10)
  const record=createSaveRecord({origin:game.isDailyRun?'daily':'campaign', id:Date.now()+'-'+Math.random().toString(36).slice(2,7), name:name, mission:game.pendingNextMission, totalKills:game.totalKills, score:Math.round(game.score), diffIdx:game.diffIdx, savedAt:Date.now(), ability:game.selectedAbility, upgrades:Object.assign({},game.upgrades), upgradePoints:game.upgradePoints, hero:game.selectedHero, level:game.playerLevel, xp:game.playerXp, carriedWeapon:game.carriedLoadout?{weapon:game.carriedLoadout.weapon,rarity:game.carriedLoadout.rarity||'comum',attachment:game.carriedLoadout.attachment||'none'}:null, weapon:game.carriedLoadout?game.carriedLoadout.weapon:'pistol', weaponRarity:game.carriedLoadout?(game.carriedLoadout.rarity||'comum'):'comum'});
  if(!record) return; // origem recusada pela persistência (contrato)
  saves.push(record);
  const fb=$('saveFeedback');
  if(!persistSaves(saves)){
    /* O storage recusou (cheio ou bloqueado): avisar em vez de fingir
       que salvou — o progresso desta missão não foi gravado. */
    if(fb){ fb.textContent='⚠ Não foi possível salvar — o armazenamento está cheio ou bloqueado. O progresso desta missão não foi gravado.'; fb.classList.add('on'); fb.classList.add('err'); }
    const sb=$('btnSaveProgress'); if(sb){ sb.disabled=false; sb.textContent='↻ Tentar salvar de novo'; }
    return;
  }
  game.pendingSaved=true;
  if(fb){ fb.textContent=droppedOld?'✓ Progresso salvo! O save mais antigo foi removido (limite de 10 saves).':'✓ Progresso salvo! Ele já aparece em Continuar, no menu.'; fb.classList.add('on'); fb.classList.remove('err'); }
  const sb=$('btnSaveProgress'); sb.disabled=true; sb.textContent='✓ Salvo';
  refreshMenuMeta();
}
function goNextMission(){
  if(game.isDailyRun){ clearDailyRun(); toMenu(); return; } // contrato é missão única do dia
  const nxt=game.pendingNextMission|| (game.mission+1);
  game.mission=nxt; game.pendingNextMission=null; game.pendingSaved=false;
  hideAllOverlays(); $('hud').classList.add('on'); document.body.classList.add('playing'); game.state='play'; spawnMission(game.mission);
}
function gameOver(){
  /* Evolução contínua: morrer também ensina os bots — a geração
     vira com quem te derrubou pesando no fitness (na Sobrevivência,
     a onda final; as anteriores já evoluíram ao limpar). */
  if(typeof evolveBotsFromMatch==='function') evolveBotsFromMatch();
  // Estatística por herói: só conta morte se o JOGADOR morreu
  // (terminal destruído na defesa encerra sem morte).
  if(game.player && game.player.dead) heroStatEvent('deaths'); else if(game._runHero) persistHeroStats();
  game.state='over'; if(typeof musicStop==='function') musicStop();
  // Contrato Diário encerrado sem extrair: conta a tentativa no histórico
  if(game.isDailyRun && game.dailyConfig && game.missionStats) recordDailyResult(game.dailyConfig.date, game.missionStats.time, game.score, false);
  const surv=game.gameMode==='survival';
  $('ovMis').textContent= surv?game.survivalWave:(game.isDailyRun?'📅':game.mission);
  if($('ovMisLabel')) $('ovMisLabel').textContent= surv?'onda alcançada':(game.isDailyRun?'contrato diário':'missão');
  $('ovKills').textContent=game.totalKills; $('ovScore').textContent=Math.round(game.score);
  const info=$('ovSurvivalInfo');
  if(info){
    if(surv){
      const beatWave=game.survivalWave>game.survivalRecord.wave, beatKills=game.totalKills>game.survivalRecord.kills, beatScore=Math.round(game.score)>game.survivalRecord.score;
      if(beatWave) game.survivalRecord.wave=game.survivalWave;
      if(beatKills) game.survivalRecord.kills=game.totalKills;
      if(beatScore) game.survivalRecord.score=Math.round(game.score);
      persistSurvivalRecord(); refreshMenuMeta();
      info.replaceChildren();
      const head=document.createElement('div');
      const hb=document.createElement('b'); hb.textContent='🌊 Sobrevivência — fim da partida'; head.appendChild(hb);
      if(beatWave||beatKills||beatScore){ const nr=document.createElement('span'); nr.className='newrec'; nr.textContent=' 🏆 NOVO RECORDE!'; head.appendChild(nr); }
      info.appendChild(head);
      const line=document.createElement('div');
      line.textContent='Você segurou até a Onda '+game.survivalWave+' com '+game.totalKills+' abates e '+Math.round(game.score)+' pontos. Recorde neste aparelho: Onda '+game.survivalRecord.wave+' · '+game.survivalRecord.kills+' abates · '+game.survivalRecord.score+' pontos.';
      info.appendChild(line);
      info.classList.add('on');
    } else info.classList.remove('on');
  }
  const rb=$('retryBtn'); if(rb) rb.textContent= game.isDailyRun?'📅 Tentar o contrato de novo':(surv?'🌊 Jogar a sobrevivência de novo':'↻ Tentar de novo');
  $('hud').classList.remove('on'); document.body.classList.remove('playing'); showOverlay('overScreen');
}
function pauseGame(){ if(game.state!=='play')return; game.state='pause'; pauseUiTimers(); if(typeof musicPause==='function') musicPause(); renderAllUpgradeUI(); showOverlay('pauseScreen',true); }
function resumeGame(){ game.state='play'; hideAllOverlays(true); resumeUiTimers(); if(typeof musicResume==='function') musicResume(); }
function toMenu(){ persistHeroStats(); clearDailyRun(); game.state='menu'; if(typeof musicMenu==='function') musicMenu(); $('hud').classList.remove('on'); document.body.classList.remove('playing'); $('objective').style.display='none'; openScreen('menu'); } // sair no meio: missão já contou como jogada e o tempo já foi somado; não conclui nem morre
function drawMenuBg(){ /* fundo escuro simples atrás do menu */ game.ctx.fillStyle='#04060a'; game.ctx.fillRect(0,0,game.W,game.H); }

$('settingsDiffRow').addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b)return; game.settings.difficulty=+b.dataset.d; game.diffIdx=game.settings.difficulty; persistSettings(); syncDiffUI(); });
$('startBtn').addEventListener('click',startGame);
bindTabBar(document.querySelector('#completeScreen .tabs-bar'),$('completeScreen'),'data-ctab','data-cpanel');
$('retryBtn').addEventListener('click',()=>{ if(game.isDailyRun) startDailyRun(); else if(game.gameMode==='survival') startSurvivalGame(); else startGame(); });
$('btnDailyMenu').addEventListener('click',()=>openScreen('daily'));
$('btnStartDaily').addEventListener('click',startDailyRun);
$('btnSurvivalMenu').addEventListener('click',()=>openScreen('survival'));
$('btnStartSurvival').addEventListener('click',startSurvivalGame);
$('survivalDiffRow').addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b)return; game.diffIdx=+b.dataset.d; game.settings.difficulty=game.diffIdx; persistSettings(); syncDiffUI(); });
$('menuBtn1').addEventListener('click',toMenu);
$('menuBtn2').addEventListener('click',toMenu);
$('resumeBtn').addEventListener('click',resumeGame);
$('restartBtn').addEventListener('click',()=>{ if(game.isDailyRun){ startDailyRun(); return; } if(game.gameMode==='survival'){ startSurvivalGame(); return; } hideAllOverlays(); $('hud').classList.add('on'); document.body.classList.add('playing'); game.state='play'; spawnMission(game.mission); });
$('pauseBtn').addEventListener('click',()=>{ game.state==='play'?pauseGame(): game.state==='pause'&&resumeGame(); });
$('btnRewards').addEventListener('click',()=>openScreen('rewards'));
bindTabBar(document.querySelector('#rewardsScreen .tabs-bar'),$('rewardsScreen'),'data-rtab','data-rpanel');
bindTabBar(document.querySelector('#settingsScreen .tabs-bar'),$('settingsScreen'),'data-stab','data-spanel');
$('btnNewGame').addEventListener('click',()=>openScreen('newgame'));
$('btnContinue').addEventListener('click',()=>openScreen('saves'));
$('btnSettings').addEventListener('click',()=>openScreen('settings'));
$('btnAbout').addEventListener('click',()=>openScreen('about'));
/* ============ CAFEZINHO (APOIO VIA PIX) ============
   Só na tela Sobre: copia o código Pix copia-e-cola (payload EMV)
   para a área de transferência, com fallback para o método antigo
   (textarea + execCommand) quando o clipboard não está disponível. */
const PIX_COPIA_COLA='00020126580014BR.GOV.BCB.PIX0136c987ee7c-cc2c-4f00-8e5e-0c286c2c21e75204000053039865802BR5924Mayato Antunes Francisco6009SAO PAULO62140510Q1gxq5Xuzs6304BB26';
/* Feedback do botão: mostra a mensagem e restaura o botão após ~3,5s. */
function pixFeedbackUI(ok,msg){
  const btn=$('btnCopyPix'), fb=$('pixFeedback'), box=$('pixCodeBox');
  if(btn){ btn.textContent=ok?'✓ Código Pix copiado!':'☕ Copiar código Pix'; btn.disabled=!!ok; }
  if(fb){ fb.textContent=msg||'✓ Código Pix copiado! Cole no app do seu banco. Valeu demais!'; fb.style.display='block'; }
  if(box && !ok){ box.value=PIX_COPIA_COLA; box.style.display='block'; }
  clearTimeout(pixFeedbackUI._t);
  pixFeedbackUI._t=setTimeout(()=>{ if(btn){ btn.textContent='☕ Copiar código Pix'; btn.disabled=false; } if(fb) fb.style.display='none'; },3500);
}
function pixCopyDone(ok){
  if(ok) pixFeedbackUI(true);
  else pixFeedbackUI(false,'Não consegui copiar automaticamente — toque e segure no código abaixo para copiar manualmente.');
}
/* Fallback com textarea: precisa de focus() + setSelectionRange para o
   execCommand('copy') funcionar no Chrome Android / WebView, onde um
   textarea invisível e sem foco falha silenciosamente. Retorna true/false. */
function copyPixFallback(){
  try{
    const ta=document.createElement('textarea');
    ta.value=PIX_COPIA_COLA;
    ta.setAttribute('readonly','');
    ta.style.position='fixed'; ta.style.top='0'; ta.style.left='0';
    ta.style.width='2em'; ta.style.height='2em'; ta.style.padding='0';
    ta.style.border='none'; ta.style.outline='none'; ta.style.boxShadow='none';
    ta.style.background='transparent'; ta.style.opacity='0.01';
    document.body.appendChild(ta);
    ta.focus();
    ta.setSelectionRange(0,ta.value.length);
    let ok=false;
    try{ ok=document.execCommand('copy'); }catch(e){ ok=false; }
    // Alguns navegadores só copiam com a seleção ativa no elemento focado.
    if(!ok && window.getSelection){ try{ const r=document.createRange(); r.selectNodeContents(ta); const sel=window.getSelection(); sel.removeAllRanges(); sel.addRange(r); ok=document.execCommand('copy'); }catch(e){} }
    document.body.removeChild(ta);
    return !!ok;
  }catch(e){ return false; }
}
function copyPixCode(){
  // Feedback imediato: o usuário vê que o toque foi registrado mesmo
  // que a cópia assíncrona demore ou falhe.
  const btn=$('btnCopyPix');
  if(btn){ btn.textContent='⏳ Copiando…'; btn.disabled=true; }
  const finish=()=>pixCopyDone(true);
  const fail=()=>{ try{ pixCopyDone(copyPixFallback()); }catch(e){ pixCopyDone(false); } };
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      let p=null;
      try{ p=navigator.clipboard.writeText(PIX_COPIA_COLA); }catch(e){ p=null; }
      if(p && p.then) p.then(finish).catch(fail);
      else fail();
    } else fail();
  }catch(e){ fail(); }
}
/* Binding robusto: atribuição direta (sem duplicar listener) + rebinding
   toda vez que a tela Sobre abre, caso o botão seja recriado. */
function bindPixButton(){
  const b=$('btnCopyPix');
  if(b) b.onclick=copyPixCode;
}
bindPixButton();
/* Backup exportável: exporta settings+saves; importa validando tudo
   antes de gravar, e recarrega para o estado novo valer inteiro. */
{ const msg=t=>{ const el=$('backupMsg'); if(el) el.textContent=t; };
  const exp=$('btnExportSave'), imp=$('btnImportSave'), file=$('importSaveFile');
  if(exp) exp.onclick=()=>{
    const text=buildBackup(game.settings, loadSaves());
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));
    a.download='last-echo-save-'+new Date().toISOString().slice(0,10)+'.json';
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),4000);
    msg('Save exportado. Guarda o arquivo — ele restaura tudo neste ou noutro aparelho.');
  };
  if(imp&&file){ imp.onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files&&file.files[0]; file.value='';
      if(!f) return;
      const parsed=parseBackup(await f.text());
      if(!parsed.ok){ msg('⚠️ '+parsed.error); return; }
      if(!writeJSON(SETTINGS_KEY,parsed.settings)||!persistSaves(parsed.saves)){
        msg('⚠️ O aparelho recusou gravar (armazenamento cheio ou bloqueado).'); return; }
      msg('Save importado. Recarregando…');
      setTimeout(()=>location.reload(),700);
    };
  }
}
document.querySelectorAll('[data-back="menu"]').forEach(b=>b.addEventListener('click',()=>openScreen('menu')));
$('btnSaveProgress').addEventListener('click',saveCurrentProgress);
$('btnNextMission').addEventListener('click',goNextMission);
$('btnCompleteMenu').addEventListener('click',toMenu);
const bindToggle=(id,key)=>{ $(id).addEventListener('click',()=>{ game.settings[key]=!(game.settings[key]!==false); persistSettings(); syncSettingsUI(); if(key==='sound'){ if(game.settings.sound){ audio(); if(typeof musicSetVolume==='function') musicSetVolume(); } else if(typeof musicStop==='function') musicStop(); } }); };
bindToggle('setSound','sound'); bindToggle('setShake','shake');
  { const mEl=$('motionRange'); if(mEl) mEl.addEventListener('input',()=>{ game.settings.motion=mEl.value/100; persistSettings(); syncSettingsUI(); }); }
bindToggle('setVibration','vibration'); bindToggle('setColorblind','colorblind');
bindToggle('setMinimap','minimap');
bindToggle('setEvolvedBots','evolvedBots');
{ /* Reset da linhagem em dois toques (sem confirm() do navegador):
     o primeiro arma, o segundo volta pras personalidades base. */
  const rb=$('btnResetLineage'); let armed=false, armT=null;
  if(rb) rb.addEventListener('click',()=>{
    if(!armed){ armed=true; rb.textContent='Confirmar reset?'; rb.classList.add('on');
      clearTimeout(armT); armT=setTimeout(()=>{ armed=false; rb.textContent='Resetar linhagem'; rb.classList.remove('on'); },3500); return; }
    clearTimeout(armT); armed=false; rb.classList.remove('on'); rb.textContent='Resetar linhagem';
    if(typeof resetLineage==='function') resetLineage();
    syncSettingsUI();
  });
}
{ const bindScale=(rowId,attr,key)=>{ const row=$(rowId); if(!row) return; row.addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b) return; game.settings[key]=parseFloat(b.dataset[attr]); persistSettings(); syncSettingsUI(); }); };
  bindScale('hudScaleRow','hs','hudScale');
  { const mEl=$('musicVol'); if(mEl) mEl.addEventListener('input',()=>{ game.settings.musicVolume=mEl.value/100; persistSettings(); syncSettingsUI(); if(typeof musicSetVolume==='function') musicSetVolume(); });
    const sEl=$('sfxVol'); if(sEl) sEl.addEventListener('input',()=>{ game.settings.sfxVolume=sEl.value/100; persistSettings(); syncSettingsUI(); if(typeof sfxSetVolume==='function') sfxSetVolume(); }); } bindScale('coneOpacityRow','co','coneOpacity'); bindScale('stickScaleRow','ss','stickScale'); }
{ const hp=$('heroPrevBtn'); if(hp) hp.addEventListener('click',()=>cycleHero(-1)); const hn=$('heroNextBtn'); if(hn) hn.addEventListener('click',()=>cycleHero(1)); const cp=$('compHeroPrevBtn'); if(cp) cp.addEventListener('click',()=>cycleHero(-1)); const cn=$('compHeroNextBtn'); if(cn) cn.addEventListener('click',()=>cycleHero(1)); }
game.heroBrowseKey=game.selectedHero; syncAbilityToHero();
syncSettingsUI(); refreshMenuMeta(); renderAllHeroGrids(); renderAllAbilityGrids(); renderAllUpgradeUI();
syncCooldownButtons();
drawMenuBg();
Object.assign(globalThis,{hideAllOverlays,showOverlay,refreshMenuMeta,refreshDailyScreen,renderRewards,renderHeroSkinGrid,renderWeaponSkinGrid,renderAchievementsList,refreshSurvivalScreen,fmtDate,renderSaves,syncDiffUI,applyA11ySettings,syncSettingsUI,renderAllHeroGrids,renderAllAbilityGrids,drawHeroThumb,renderHeroDetailInto,selectHero,cycleHero,renderHeroCarousels,renderUpgradeList,renderAllUpgradeUI,openScreen,bindTabBar,startGame,loadSave,missionComplete,drawReplayCanvas,saveCurrentProgress,goNextMission,gameOver,pauseGame,resumeGame,toMenu,drawMenuBg,copyPixCode});
