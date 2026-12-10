/* Last Echo — TELAS (módulo): navegação entre telas, recompensas, seleção
   de herói, novo jogo, ligações dos botões e inicialização. A gravação dos
   saves passa por systems/save.js (createSaveRecord: schema v: 2 +
   validação) e a leitura por loadSaves/persistSaves do mesmo módulo. */
/* ============ NAVEGAÇÃO ENTRE TELAS ============ */
const OVERLAY_IDS=['menuScreen','newGameScreen','survivalScreen','dailyScreen','savesScreen','settingsScreen','aboutScreen','rewardsScreen','completeScreen','overScreen','pauseScreen'];
function hideAllOverlays(){ for(const id of OVERLAY_IDS){ const el=$(id); if(el){ el.style.display='none'; el.classList.add('hidden'); } } }
function showOverlay(id){ hideAllOverlays(); const el=$(id); if(el){ el.classList.remove('hidden'); el.style.display='flex'; el.scrollTop=0; if(el.scrollTo) el.scrollTo(0,0); } }
function refreshMenuMeta(){
  const saves=loadSaves();
  const badge=$('savesBadge'), sub=$('continueSub'), btn=$('btnContinue');
  if(badge){ if(saves.length){ badge.textContent=saves.length; badge.classList.remove('hidden'); } else badge.classList.add('hidden'); }
  if(sub) sub.textContent = saves.length ? (saves.length===1?'1 progresso salvo — toque para carregar ou apagar': saves.length+' progressos salvos — toque para carregar ou apagar') : 'Nenhum save ainda — termine uma missão para salvar';
  if(btn) btn.disabled=false;
  const sBadge=$('survivalBadge'), sSub=$('survivalSub');
  if(sBadge){ if(survivalRecord.wave>0){ sBadge.textContent='Onda '+survivalRecord.wave; sBadge.classList.remove('hidden'); } else sBadge.classList.add('hidden'); }
  if(sSub) sSub.textContent = survivalRecord.wave>0 ? ('Recorde: onda '+survivalRecord.wave+' · '+survivalRecord.kills+' abates · '+survivalRecord.score+' pontos') : 'Ondas infinitas de bots — quanto você aguenta?';
  const dBadge=$('dailyBadge'), dSub=$('dailySub');
  const dRec=(typeof dailyRecordFor==='function')?dailyRecordFor(dailyDateStr()):null;
  if(dBadge){ if(dRec && dRec.completed){ dBadge.textContent='✓ HOJE'; dBadge.classList.remove('hidden'); } else if(dRec && dRec.attempts>0){ dBadge.textContent=dRec.attempts+' tentativa(s)'; dBadge.classList.remove('hidden'); } else { dBadge.textContent='HOJE'; dBadge.classList.remove('hidden'); } }
  if(dSub) dSub.textContent = (dRec && dRec.completed) ? ('Contrato de hoje cumprido · '+fmtMissionTime(dRec.bestTime)+' · '+dRec.bestScore+' pts — jogue de novo para melhorar') : 'Uma missão única por dia — mesmo mapa, herói e arma para todos';
  const rBadge=$('rewardsBadge'), rSub=$('rewardsSub');
  const achCount=ACHIEVEMENTS.filter(a=>achievements[a.id]).length;
  if(rBadge){ if(achCount>0){ rBadge.textContent=achCount+'/'+ACHIEVEMENTS.length; rBadge.classList.remove('hidden'); } else rBadge.classList.add('hidden'); }
  if(rSub) rSub.textContent='Skins por missões e conquistas'+(bestMission>0?(' · melhor missão concluída: '+bestMission):'');
}
/* ============ TELA DE RECOMPENSAS ============ */
function renderRewards(){
  if($('rwBestMission')) $('rwBestMission').textContent= bestMission>0 ? ('você já concluiu até a Missão '+bestMission+'. Novas skins liberam ao concluir as Missões 2, 3, 4, 5, 6, 7, 8, 9 e 10.') : 'você ainda não concluiu nenhuma missão — a primeira skin nova libera ao concluir a Missão 2.';
  renderHeroSkinGrid(); renderWeaponSkinGrid(); renderAchievementsList();
}
function renderHeroSkinGrid(){
  const el=$('heroSkinGrid'); if(!el) return; el.innerHTML='';
  for(const s of HERO_SKINS){
    const locked=bestMission<s.unlock;
    const b=document.createElement('button'); b.className='ab-card'+(s.id===selectedHeroSkin?' sel':'')+(locked?' locked':''); b.disabled=locked;
    b.innerHTML='<b>'+s.name+'</b><span class="skin-swatches"><i style="background:'+s.torso+'"></i><i style="background:'+s.inner+'"></i><i style="background:'+s.helm+'"></i><i style="background:'+s.visor+'"></i></span><span>'+s.desc+'</span><small>'+(locked?('🔒 Complete a Missão '+s.unlock):(s.id===selectedHeroSkin?'Equipada ✓':'Toque para equipar'))+'</small>';
    b.addEventListener('click',()=>{ if(bestMission<s.unlock) return; selectedHeroSkin=s.id; persistRewards(); renderHeroSkinGrid(); beep(760,.07,.1,'sine'); });
    el.appendChild(b);
  }
}
function renderWeaponSkinGrid(){
  const el=$('weaponSkinGrid'); if(!el) return; el.innerHTML='';
  for(const s of WEAPON_SKINS){
    const locked=bestMission<s.unlock;
    const b=document.createElement('button'); b.className='ab-card'+(s.id===selectedWeaponSkin?' sel':'')+(locked?' locked':''); b.disabled=locked;
    const top=document.createElement('b'); top.textContent=s.name; b.appendChild(top);
    const thumb=document.createElement('canvas'); thumb.width=220; thumb.height=76; thumb.style.cssText='width:100%;height:38px;display:block;margin-top:4px';
    drawWeaponThumb(thumb,'rifle',s); b.appendChild(thumb);
    const sp=document.createElement('span'); sp.textContent=s.desc; b.appendChild(sp);
    const sm=document.createElement('small'); sm.textContent= locked?('🔒 Complete a Missão '+s.unlock):(s.id===selectedWeaponSkin?'Equipada ✓':'Toque para equipar'); b.appendChild(sm);
    b.addEventListener('click',()=>{ if(bestMission<s.unlock) return; selectedWeaponSkin=s.id; persistRewards(); renderWeaponSkinGrid(); if(player) updateHUD(); beep(760,.07,.1,'sine'); });
    el.appendChild(b);
  }
}
function renderAchievementsList(){
  const el=$('achList'); if(!el) return; el.innerHTML='';
  let n=0;
  for(const a of ACHIEVEMENTS){
    const un=!!achievements[a.id]; if(un) n++;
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
  if($('dailySeedTxt')) $('dailySeedTxt').textContent='Seed: '+cfg.seed+' · Tema: '+(MAP_THEMES[cfg.theme]?MAP_THEMES[cfg.theme].name:cfg.theme)+'.';
  const box=$('dailyConfigBox');
  if(box){
    box.innerHTML='';
    const hero=HEROES[cfg.hero]||HEROES.operador, ab=ABILITIES[heroAbilityKey(cfg.hero)]||ABILITIES.grenade;
    const rows=[
      {icon:hero.icon,label:'Herói travado',title:hero.name+' · '+ab.icon+' '+ab.name,desc:hero.desc},
      {icon:'🔫',label:'Arma inicial travada',title:WEAPONS[cfg.weapon].name+' · Comum',desc:WEAPONS[cfg.weapon].coneDesc+'. Drops e acessórios durante a missão continuam valendo.'},
      {icon:'🗺️',label:'Mapa travado',title:(MAP_THEMES[cfg.theme]?MAP_THEMES[cfg.theme].icon+' ':'')+(MAP_THEMES[cfg.theme]?MAP_THEMES[cfg.theme].name:cfg.theme),desc:'Gerado da seed do dia — o mesmo para todos hoje.'},
      {icon:cfg.modifier?cfg.modifier.icon:'🎲',label:'Modificador travado',title:cfg.modifier?cfg.modifier.name:'Sem modificador',desc:cfg.modifier?cfg.modifier.desc:'Contrato limpo hoje: sem modificador ativo.'},
      {icon:'🎯',label:'Objetivo',title:'Eliminação + Boss',desc:'Elimine os bots, derrote o boss e extraia. Tempo e pontuação entram no histórico do dia.'}
    ];
    for(const r of rows){
      const row=document.createElement('div'); row.className='sum-row';
      const sic=document.createElement('div'); sic.className='sic'; sic.textContent=r.icon;
      const stx=document.createElement('div'); stx.className='stxt';
      const b=document.createElement('b'); b.textContent=r.label+' — '+r.title;
      const sp=document.createElement('span'); sp.textContent=r.desc;
      stx.appendChild(b); stx.appendChild(sp); row.appendChild(sic); row.appendChild(stx); box.appendChild(row);
    }
  }
  const hist=$('dailyHistoryBox');
  if(hist){
    hist.innerHTML='';
    const days=Object.keys(dailyHistory||{}).sort().reverse().slice(0,7);
    const title=document.createElement('div'); title.className='arsenal-title'; title.textContent='🗓️ Histórico neste aparelho'; hist.appendChild(title);
    if(!days.length){ const p=document.createElement('p'); p.className='step-hint'; p.textContent='Nenhum contrato jogado ainda — o de hoje é o primeiro.'; hist.appendChild(p); }
    for(const d of days){
      const r=dailyHistory[d]; const row=document.createElement('div'); row.className='sum-row';
      const sic=document.createElement('div'); sic.className='sic'; sic.textContent=r.completed?'✓':'·';
      const stx=document.createElement('div'); stx.className='stxt';
      const b=document.createElement('b'); b.textContent=d.split('-').reverse().join('/')+(r.completed?' — cumprido':' — não cumprido');
      const sp=document.createElement('span'); sp.textContent=(r.bestTime>0?('Melhor tempo: '+fmtMissionTime(r.bestTime)+' · '):'')+'Melhor pontuação: '+(r.bestScore||0)+' · '+(r.attempts||0)+' tentativa(s)';
      stx.appendChild(b); stx.appendChild(sp); row.appendChild(sic); row.appendChild(stx); hist.appendChild(row);
    }
  }
}
function refreshSurvivalScreen(){
  if($('survRecWave')) $('survRecWave').textContent=survivalRecord.wave;
  if($('survRecKills')) $('survRecKills').textContent=survivalRecord.kills;
  if($('survRecScore')) $('survRecScore').textContent=survivalRecord.score;
  if($('survHeroName')) $('survHeroName').textContent=(HEROES[selectedHero]||HEROES.operador).name;
  if($('survAbilityName')) $('survAbilityName').textContent=(ABILITIES[selectedAbility]||ABILITIES.grenade).name;
  document.querySelectorAll('#survivalDiffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===diffIdx));
}
function fmtDate(ts){ try{ return new Date(ts).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } }
function renderSaves(){
  const list=$('savesList'); if(!list) return;
  const saves=loadSaves().slice().sort((a,b)=>b.savedAt-a.savedAt);
  list.innerHTML='';
  if(!saves.length){
    const d=document.createElement('div'); d.className='empty-box';
    d.innerHTML='<b>Nenhum save por aqui</b>Termine uma missão e use “Salvar progresso” na tela de missão cumprida.<br>Depois ele aparece aqui para carregar ou apagar.';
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
    item.innerHTML='<div class="save-item-top"><div><b></b><div class="meta">Próxima: <strong>Missão '+s.mission+'</strong> · '+diffName+' · Boss: <strong>'+bossForMission(Math.max(1,(s.mission||1))).name+'</strong><br>'+Math.round(s.score||0)+' pontos · '+(s.totalKills||0)+' abates · Nv. '+(s.level||1)+' · Herói: '+heroName+' · Hab.: '+abName+' · '+upLvl+' aprimoramento(s)<br>Arma inicial: <strong>'+weaponName+'</strong><br>Salvo em '+fmtDate(s.savedAt)+'</div></div></div>';
    item.querySelector('b').textContent=s.name||('Missão '+s.mission);
    const acts=document.createElement('div'); acts.className='save-actions';
    const loadBtn=document.createElement('button'); loadBtn.className='btn-load'; loadBtn.textContent='▶ Carregar';
    loadBtn.addEventListener('click',()=>loadSave(s.id));
    const delBtn=document.createElement('button'); delBtn.className='btn-del'; delBtn.textContent='🗑 Deletar';
    delBtn.addEventListener('click',()=>{
      if(!delBtn.classList.contains('confirm')){ delBtn.classList.add('confirm'); delBtn.textContent='Confirmar exclusão?'; setTimeout(()=>{ delBtn.classList.remove('confirm'); delBtn.textContent='🗑 Deletar'; },2600); return; }
      persistSaves(loadSaves().filter(x=>x.id!==s.id)); renderSaves(); refreshMenuMeta();
    });
    acts.appendChild(loadBtn); acts.appendChild(delBtn); item.appendChild(acts); list.appendChild(item);
  }
}
function syncDiffUI(){
  document.querySelectorAll('#diffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===diffIdx));
  document.querySelectorAll('#settingsDiffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===settings.difficulty));
  document.querySelectorAll('#survivalDiffRow .diff').forEach(d=>d.classList.toggle('sel',+d.dataset.d===diffIdx));
}
function applyA11ySettings(){
  // Escalas e modo daltonismo das Configurações, aplicados via variáveis
  // CSS e classe no body (o canvas lê settings.colorblind direto).
  document.documentElement.style.setProperty('--hud-scale', settings.hudScale||1);
  document.documentElement.style.setProperty('--stick-scale', settings.stickScale||1);
  document.body.classList.toggle('colorblind', !!settings.colorblind);
}
function syncSettingsUI(){
  const setT=(id,on)=>{ const el=$(id); if(!el)return; el.classList.toggle('on',!!on); el.textContent=on?'Ligado':'Desligado'; };
  setT('setSound',settings.sound!==false); setT('setShake',settings.shake!==false);
  setT('setVibration',settings.vibration!==false); setT('setColorblind',!!settings.colorblind);
  setT('setMinimap',settings.minimap!==false);
  document.querySelectorAll('#hudScaleRow .diff').forEach(d=>d.classList.toggle('sel',Math.abs(+d.dataset.hs-(settings.hudScale||1))<0.01));
  document.querySelectorAll('#coneOpacityRow .diff').forEach(d=>d.classList.toggle('sel',Math.abs(+d.dataset.co-(typeof settings.coneOpacity==='number'?settings.coneOpacity:.55))<0.01));
  document.querySelectorAll('#stickScaleRow .diff').forEach(d=>d.classList.toggle('sel',Math.abs(+d.dataset.ss-(settings.stickScale||1))<0.01));
  applyA11ySettings();
  syncDiffUI();
}
/* As grades de herói/habilidade aparecem em dois lugares (abas do Novo
   Jogo e abas da Missão Cumprida) — escolher num lugar atualiza todos,
   para nunca divergirem. */
function renderMapGrid(elId){ /* mapa procedural: sem seletor */ }
function renderAllMapGrids(){}
function renderAllHeroGrids(){ renderHeroCarousels(); }
function renderAllAbilityGrids(){ renderHeroCarousels(); }
function renderAbilityGrid(elId){ /* habilidade fixa do herói: sem seletor */ }
function renderHeroGrid(elId){ renderHeroCarousels(); }
/* === Miniatura top-down do herói (carrossel) === */
function drawHeroThumb(canvas, heroKey){
  if(!canvas) return; const g=canvas.getContext('2d'); const Wc=canvas.width, Hc=canvas.height;
  g.clearRect(0,0,Wc,Hc);
  const col=effectiveHeroPalette(heroKey); const h=HEROES[heroKey]||HEROES.operador;
  g.save(); g.translate(Wc/2,Hc/2+6);
  g.fillStyle='rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(6,12,col.r+10,col.r-4,0,0,TAU); g.fill();
  const R=col.r;
  // botas
  g.fillStyle='#0d1512'; g.beginPath(); g.ellipse(-8,-R+2,10,7,0,0,TAU); g.fill(); g.beginPath(); g.ellipse(-8,R-2,10,7,0,0,TAU); g.fill();
  // mochila
  g.fillStyle=col.pack; g.beginPath(); g.roundRect ? g.roundRect(-R-10,-16,18,32,6) : g.rect(-R-10,-16,18,32); g.fill();
  // ombros + torso
  g.fillStyle=col.torso; g.beginPath(); g.arc(0,-R+6,R*0.42,0,TAU); g.fill(); g.beginPath(); g.arc(0,R-6,R*0.42,0,TAU); g.fill();
  g.beginPath(); g.arc(0,0,R,0,TAU); g.fill();
  g.fillStyle=col.inner; g.beginPath(); g.arc(-3,0,R-10,0,TAU); g.fill();
  g.strokeStyle='rgba(255,255,255,.18)'; g.lineWidth=2; g.beginPath(); g.arc(-3,0,R-18,0,TAU); g.stroke();
  // faixa do colete, na mesma posição/proporção da que aparece em campo
  g.fillStyle=col.stripe; g.fillRect(R*.13,-R*.6,R*.24,R*.36);
  // braços + arma (pistola)
  g.strokeStyle=col.torso; g.lineWidth=11; g.lineCap='round'; g.beginPath(); g.moveTo(10,-20); g.lineTo(28,-8); g.stroke(); g.beginPath(); g.moveTo(10,20); g.lineTo(34,7); g.stroke();
  g.save(); g.translate(28,0); if(typeof paintWeapon==='function') paintWeapon(g,'pistol',1.15,weaponSkinPalette()); g.restore();
  // cabeça / capacete / visor
  g.fillStyle='#f2c09a'; g.beginPath(); g.arc(8,0,17,0,TAU); g.fill();
  g.fillStyle=col.helm; g.beginPath(); g.arc(5,0,15.5,Math.PI*.55,Math.PI*1.95); g.lineTo(5,0); g.closePath(); g.fill();
  g.fillStyle=col.visor; g.beginPath(); g.arc(15,0,7,0,TAU); g.fill();
  g.restore();
  // ícone do herói no canto
  g.font='28px Inter'; g.textAlign='right'; g.fillText(h.icon,Wc-10,34);
}
function heroStatsHTML(key){
  const h=HEROES[key]; if(!h) return '';
  const maxhp=100+(h.hp||0)+Math.max(0,playerLevel-1)*4;
  const spd=Math.round(235*(h.speedMult||1));
  const rollS=(rollCdTotal()/1000).toFixed(1);
  const conePct=Math.round(((h.coneMult||1)*(h.coneHalfMult||1)-1)*100);
  const bar=(v)=>Math.max(6,Math.min(100,Math.round(v)));
  const row=(label,val,pct)=>'<div class="hstat"><b>'+label+'</b><div class="bar"><i style="width:'+bar(pct)+'%"></i></div><span>'+val+'</span></div>';
  return row('Vida', maxhp, maxhp/160*100)
    + row('Velocidade', spd, (h.speedMult||1)/1.2*100)
    + row('Colete', (h.armor||0), (h.armor||0))
    + row('Rolamento', rollS+'s', (2.2/ (rollCdTotal()/1000))*70)
    + row('Cone', conePct>=0?('+'+conePct+'%'):(conePct+'%'), 50+conePct);
}
function renderHeroDetailInto(el, key){
  if(!el) return; const h=HEROES[key]; if(!h) return;
  const locked=playerLevel<h.unlock;
  const abKey=heroAbilityKey(key), ab=ABILITIES[abKey];
  const isNewGameDetail = el.id==='heroDetail';
  el.innerHTML='<h4>'+h.icon+' '+h.name+(locked?' 🔒':'')+'</h4>'
    +'<p class="hero-passive">'+h.desc+'</p>'
    + heroStatsHTML(key)
    +'<div class="hero-ability"><small>Habilidade fixa deste herói</small><b>'+ab.icon+' '+ab.name+' · recarga '+(ab.cd/1000)+'s</b><span>'+ab.desc+'</span></div>'
    +'<p class="step-hint" style="margin-top:8px">'+(locked?('🔒 Desbloqueia no Nível '+h.unlock+' — você pode ver as estatísticas, mas ainda não pode jogar com ele.'): isNewGameDetail ? '✓ É com ele que você entra na missão — toque em Iniciar para começar.' : (key===selectedHero?'✓ Herói selecionado — é com ele que você entra na missão.':'Toque em Selecionar para jogar com ele.'))+'</p>'
    +((locked||isNewGameDetail)?'':'<button class="cta" style="margin-top:2px;padding:9px;font-size:13px" data-select-hero="'+key+'">'+(key===selectedHero?'✓ Selecionado':'Selecionar '+h.name)+'</button>');
  const btn=el.querySelector('[data-select-hero]');
  if(btn) btn.addEventListener('click',()=>{ selectHero(key); });
}
function selectHero(key){
  if(!HEROES[key] || playerLevel<HEROES[key].unlock) return;
  selectedHero=key; heroBrowseKey=key; syncAbilityToHero();
  try{ settings.hero=key; }catch(e){}
  persistProgression(); renderHeroCarousels(); syncCooldownButtons();
  try{ beep(760,.07,.1,'sine'); }catch(e){}
}
function cycleHero(dir){
  const keys=Object.keys(HEROES); let idx=keys.indexOf(heroBrowseKey); if(idx<0) idx=keys.indexOf(selectedHero);
  idx=(idx+dir+keys.length)%keys.length; heroBrowseKey=keys[idx];
  // Trocar pelas setas JÁ seleciona, se o herói estiver liberado
  if(playerLevel>=HEROES[heroBrowseKey].unlock){ selectedHero=heroBrowseKey; syncAbilityToHero(); try{ settings.hero=selectedHero; }catch(e){} persistProgression(); }
  renderHeroCarousels(); syncCooldownButtons();
  try{ beep(520,.05,.08,'sine'); }catch(e){}
}
function renderHeroCarousels(){
  if(!HEROES[heroBrowseKey]) heroBrowseKey=selectedHero;
  // Mantém o herói em exibição no carrossel (pode ser um bloqueado, só para ver as stats).
  const keys=Object.keys(HEROES); const idx=keys.indexOf(heroBrowseKey);
  for(const cfg of [{thumb:'heroThumb',detail:'heroDetail',dots:'heroDots'},{thumb:'compHeroThumb',detail:'compHeroDetail',dots:'compHeroDots'}]){
    drawHeroThumb(document.getElementById(cfg.thumb), heroBrowseKey);
    renderHeroDetailInto(document.getElementById(cfg.detail), heroBrowseKey);
    const d=document.getElementById(cfg.dots); if(d){ d.innerHTML=''; keys.forEach((k,i)=>{ const it=document.createElement('i'); if(i===idx) it.className='on'; d.appendChild(it); }); }
  }
  // Survival screen text follows selected hero + its fixed ability
  const sh=document.getElementById('survHeroName'); if(sh) sh.textContent=(HEROES[selectedHero]||HEROES.operador).name;
  const sa=document.getElementById('survAbilityName'); if(sa) sa.textContent=(ABILITIES[heroAbilityKey(selectedHero)]||ABILITIES.grenade).name;
}
function renderUpgradeList(elId){
  const el=document.getElementById(elId); if(!el) return; el.innerHTML='';
  for(const def of UPGRADE_DEFS){ const lvl=upgrades[def.key]||0; const row=document.createElement('div'); row.className='up-row';
    const pips='<div class="up-pips">'+Array.from({length:def.max},(_,i)=>'<i class="'+(i<lvl?'on':'')+'"></i>').join('')+'</div>';
    row.innerHTML='<div class="up-info"><b>'+def.name+' — Nv. '+lvl+'/'+def.max+'</b><span>'+def.desc+'</span>'+pips+'</div>';
    const upLocked=playerLevel<(def.unlock||1);
    const btn=document.createElement('button'); btn.className='up-btn'; btn.textContent=upLocked?('🔒 Nv. '+(def.unlock||1)):(lvl>=def.max?'MAX ✓':'⬆ 1 ponto'); btn.disabled=(upLocked||lvl>=def.max||upgradePoints<1);
    btn.addEventListener('click',()=>{ if(upgradePoints<1|| (upgrades[def.key]||0)>=def.max) return; upgrades[def.key]++; upgradePoints--; beep(760,.08,.12,'sine'); renderAllUpgradeUI(); if(player){ const ew=getEffWeapon(player.weapon); if(player.mag>ew.mag) player.mag=ew.mag; updateHUD(); } });
    row.appendChild(btn); el.appendChild(row); }
}
function renderAllUpgradeUI(){
  persistProgression();
  renderUpgradeList('newGameUpgrades'); renderUpgradeList('compUpgrades'); renderUpgradeList('pauseUpgrades');
  const a=document.getElementById('newGamePoints'); if(a) a.textContent=upgradePoints+' ponto'+(upgradePoints===1?'':'s')+' disponível'+(upgradePoints===1?'':'is');
  const c=document.getElementById('compPoints'); if(c) c.textContent=upgradePoints+' ponto'+(upgradePoints===1?'':'s')+' disponível'+(upgradePoints===1?'':'is')+' — cada aprimoramento custa 1';
  const p=document.getElementById('pausePoints'); if(p) p.textContent=upgradePoints+' ponto'+(upgradePoints===1?'':'s')+' disponível'+(upgradePoints===1?'':'is')+' — gaste agora';
  const box=document.getElementById('pauseUpgradeBox'); if(box) box.classList.toggle('hidden', upgradePoints<1);
}
function openScreen(name){
  if(name==='menu'){ state='menu'; showOverlay('menuScreen'); refreshMenuMeta(); }
  else if(name==='newgame'){ resetCampaignProgression(); showOverlay('newGameScreen'); syncDiffUI(); renderAllHeroGrids(); renderAllAbilityGrids(); renderAllUpgradeUI(); renderAllMapGrids(); showNgTab('hero'); }
  else if(name==='survival'){ refreshSurvivalScreen(); renderAllMapGrids(); showOverlay('survivalScreen'); }
  else if(name==='daily'){ refreshDailyScreen(); showOverlay('dailyScreen'); }
  else if(name==='saves'){ renderSaves(); showOverlay('savesScreen'); }
  else if(name==='rewards'){ renderRewards(); showOverlay('rewardsScreen'); }
  else if(name==='settings'){ syncSettingsUI(); showOverlay('settingsScreen'); }
  else if(name==='about'){ bindPixButton(); showOverlay('aboutScreen'); }
  drawMenuBg();
}
/* ============ NOVO JOGO EM ABAS ============
   Uma aba para cada opção: Herói, Dificuldade, Mapa, Habilidade,
   Aprimoramentos, Arsenal e Resumo. Só a aba aberta aparece. */
function buildNgSummary(){
  const el=$('summaryList'); if(!el) return;
  syncAbilityToHero();
  const h=HEROES[selectedHero]||HEROES.operador, ab=ABILITIES[heroAbilityKey(selectedHero)]||ABILITIES.grenade, df=DIFFS[diffIdx]||DIFFS[1];
  const mt=MISSION_TYPES[missionTypeFor(1)]||MISSION_TYPES.elim, boss=bossForMission(1);
  const rows=[
    {icon:h.icon,label:'Herói',title:h.name+' · Habilidade fixa: '+ab.name,desc:h.desc+' Habilidade dele: '+ab.icon+' '+ab.name+' — '+ab.desc,tab:'hero'},
    {icon:'🎚️',label:'Dificuldade',title:df.name,desc:diffIdx===0?'Bots mais lentos e imprecisos.':diffIdx===2?'Bots rápidos, precisos e agressivos.':'O desafio equilibrado.',tab:'diff'},
    {icon:'🗺️',label:'Mapa',title:'Procedural — Missão 1',desc:'Gerado na hora para esta missão: tema, tamanho, corredores e coberturas sorteados. Cada missão seguinte gera um mapa diferente. 6 caixas de loot espalhadas para explorar.',tab:'diff'},
    {icon:'🔫',label:'Arma inicial',title:'Pistola P9 · Comum',desc:'Campanha nova sempre começa de pistola — as armas melhores (e o drop do boss) você pega no mapa e leva para as missões seguintes.'},
    {icon:mt.icon,label:'Missão 1',title:mt.name+' · Boss: '+boss.name,desc:mt.desc+' Boss: '+boss.title+' — '+boss.abilityName+'.'},
    {icon:'⭐',label:'Progressão',title:'Nível 1 · 0 pontos de aprimoramento',desc:'Abates, bosses e missões rendem XP. Aprimoramentos você compra com os pontos que ganhar, na tela de Missão Cumprida.'}
  ];
  el.innerHTML='';
  for(const r of rows){
    const row=document.createElement('div'); row.className='sum-row';
    const sic=document.createElement('div'); sic.className='sic'; sic.textContent=r.icon;
    const stx=document.createElement('div'); stx.className='stxt';
    const b=document.createElement('b'); b.textContent=r.label+' — '+r.title;
    const sp=document.createElement('span'); sp.textContent=r.desc;
    stx.appendChild(b); stx.appendChild(sp);
    row.appendChild(sic); row.appendChild(stx);
    if(r.tab){ const ed=document.createElement('button'); ed.className='sum-edit'; ed.textContent='Alterar'; ed.addEventListener('click',()=>showNgTab(r.tab)); row.appendChild(ed); }
    el.appendChild(row);
  }
}
function showNgTab(key){
  document.querySelectorAll('#ngTabs .tab-btn').forEach(b=>b.classList.toggle('sel',b.dataset.ngtab===key));
  document.querySelectorAll('#newGameScreen [data-ngpanel]').forEach(p=>p.classList.toggle('hidden',p.dataset.ngpanel!==key));
  if(key==='summary') buildNgSummary();
  const ov=$('newGameScreen'); if(ov) ov.scrollTop=0;
}
/* Abas compactas genéricas: clicar numa aba mostra SÓ o painel dela. */
function bindTabBar(barEl,panelScope,btnAttr,panelAttr){
  if(!barEl) return;
  const btns=barEl.querySelectorAll('['+btnAttr+']');
  btns.forEach(btn=>btn.addEventListener('click',()=>{
    const key=btn.getAttribute(btnAttr);
    btns.forEach(b=>b.classList.toggle('sel',b===btn));
    panelScope.querySelectorAll('['+panelAttr+']').forEach(p=>p.classList.toggle('hidden',p.getAttribute(panelAttr)!==key));
  }));
}
function startGame(){
  audio();
  isDailyRun=false; dailyConfig=null;
  // A dificuldade do jogo novo é a das Configurações (não há seletor nesta tela)
  if(typeof settings.difficulty==='number') diffIdx=settings.difficulty;
  gameMode='campaign'; mission=1; totalKills=0; score=0; pendingNextMission=null; pendingSaved=false;
  carriedLoadout=null; // campanha nova começa com a Pistola P9 — nada carregado de outra campanha
  campaignMapSeed=Math.floor(Math.random()*99991); // nova campanha = nova ordem procedural de mapas
  const chosenHero=selectedHero;
  resetCampaignProgression(); // jogo novo nunca herda upgrades/pontos de um save
  // Preserva a escolha do carrossel se ela estiver liberada no Nível 1 (na prática, o Operador)
  if(HEROES[chosenHero] && playerLevel>=HEROES[chosenHero].unlock){ selectedHero=chosenHero; heroBrowseKey=chosenHero; syncAbilityToHero(); persistProgression(); }
  hideAllOverlays();
  $('hud').classList.add('on'); document.body.classList.add('playing'); state='play'; spawnMission(1);
}
function loadSave(id){
  const s=loadSaves().find(x=>x.id===id); if(!s) { renderSaves(); return; }
  audio(); isDailyRun=false; dailyConfig=null; gameMode='campaign'; diffIdx=(typeof s.diffIdx==='number')?s.diffIdx:diffIdx;
  campaignMapSeed=Math.floor(Math.random()*99991);
  if(s.upgrades) upgrades=Object.assign({dmg:0,rof:0,mag:0,reload:0},s.upgrades);
  if(typeof s.upgradePoints==='number') upgradePoints=s.upgradePoints;
  if(s.hero && HEROES[s.hero]){ selectedHero=s.hero; settings.hero=s.hero; }
  heroBrowseKey=selectedHero; syncAbilityToHero(); // habilidade é a fixa do herói do save, não a gravada separada
  if(typeof s.level==='number') playerLevel=clamp(Math.round(s.level),1,MAX_LEVEL);
  if(typeof s.xp==='number') playerXp=Math.max(0,Math.round(s.xp));
  // Arma carregada gravada no save (saves antigos, sem o campo, começam de pistola)
  carriedLoadout=decodeCarriedLoadout(s.carriedWeapon)||decodeCarriedLoadout(s.weapon?{weapon:s.weapon,rarity:s.weaponRarity}:null);
  mission=Math.max(1,s.mission||1); totalKills=s.totalKills||0; score=s.score||0;
  pendingNextMission=null; pendingSaved=false;
  hideAllOverlays(); $('hud').classList.add('on'); document.body.classList.add('playing'); state='play'; spawnMission(mission);
  showBanner('Save carregado','Retomando na Missão '+mission);
}
function missionComplete(){
  sfx.extract();
  // A arma em mãos na extração é a arma de entrada da próxima missão
  // (é aqui que o drop do boss passa a valer a pena).
  carriedLoadout=snapshotCarriedLoadout();
  const completedMission=mission;
  upgradePoints+=2;
  gainXp(80);
  score+=250+Math.max(0,Math.round(player?player.hp:0));
  // Contrato Diário cumprido: grava tempo/pontuação no histórico do dia
  if(isDailyRun && dailyConfig && missionStats) recordDailyResult(dailyConfig.date, missionStats.time, score, true);
  pendingNextMission=completedMission+1; pendingSaved=false;
  // REPLAY TÁTICO: anota onde foi a extração antes de limpar o marcador.
  if(missionReplay && extract) missionReplay.extract={x:Math.round(extract.x),y:Math.round(extract.y)};
  extract=null; $('objective').style.display='none';
  state='complete';
  $('compMisTitle').textContent=completedMission;
  if($('compObjective')){
    const td=MISSION_TYPES[missionType]||MISSION_TYPES.elim;
    $('compObjective').innerHTML='';
    $('compObjective').appendChild(document.createTextNode(td.icon+' Objetivo cumprido: '+td.name+(activeModifier?(' · Modificador: '+activeModifier.icon+' '+activeModifier.name):' · Sem modificador')+' — próxima missão: '+(MISSION_TYPES[missionTypeFor(pendingNextMission)]||{}).name+'.'));
  }
  if($('compRewardTxt')){
    $('compRewardTxt').innerHTML = missionType==='elim'
      ? '👑 Boss derrotado! Você ganhou <strong style="color:var(--amber)">+2 Pontos de Aprimoramento</strong>. Gaste agora — o efeito vale já na próxima missão e fica no save.'
      : '🎯 Objetivo cumprido! Você ganhou <strong style="color:var(--amber)">+2 Pontos de Aprimoramento</strong>. Gaste agora — o efeito vale já na próxima missão e fica no save.';
  }
  $('compKills').textContent=totalKills;
  $('compScore').textContent=Math.round(score);
  $('compNext').textContent=pendingNextMission;
  // === Estatísticas da missão + recompensas (conquistas e skins) ===
  if(missionStats){
    if($('compAcc')) $('compAcc').textContent=(missionStats.shots>0?Math.round(missionStats.hits/missionStats.shots*100):0)+'%';
    if($('compDmg')) $('compDmg').textContent=Math.round(missionStats.dmgDealt);
    if($('compTime')) $('compTime').textContent=fmtMissionTime(missionStats.time);
    if($('compMissionLine')) $('compMissionLine').textContent='Abates nesta missão: '+missionStats.kills+((missionStats.silentKills||0)>0?(' · 🤫 '+missionStats.silentKills+' silencioso(s)'):'')+' · Dano sofrido: '+Math.round(missionStats.dmgTaken)+(missionStats.dmgTaken<=0?' · 🛡️ você não tomou dano!':'');
    unlockAchievement('primeira');
    if(missionStats.dmgTaken<=0) unlockAchievement('intocavel');
    if(missionStats.shots>=30 && missionStats.hits/missionStats.shots>=0.7) unlockAchievement('precisao');
    if(missionStats.time>0 && missionStats.time<90) unlockAchievement('relampago');
    if(completedMission>=10) unlockAchievement('veterano');
  }
  const prevBestMission=bestMission, newSkinNames=[];
  if(completedMission>bestMission){
    for(const s of HERO_SKINS) if(s.unlock>prevBestMission && s.unlock<=completedMission) newSkinNames.push('de personagem “'+s.name+'”');
    for(const s of WEAPON_SKINS) if(s.unlock>prevBestMission && s.unlock<=completedMission) newSkinNames.push('de arma “'+s.name+'”');
    bestMission=completedMission;
  }
  persistRewards(); refreshMenuMeta();
  const crEl=$('compRewards');
  if(crEl){
    crEl.innerHTML='';
    const lines=[];
    for(const a of recentUnlocks) lines.push('🏆 Conquista desbloqueada: '+a.icon+' '+a.name);
    for(const ns of newSkinNames) lines.push('🎨 Nova skin '+ns+' — equipe em Recompensas, no menu');
    if(lines.length){ for(const ln of lines){ const d=document.createElement('div'); d.textContent=ln; crEl.appendChild(d); } crEl.style.display='block'; }
    else crEl.style.display='none';
  }
  if($('compWeapon')){
    if(carriedLoadout&&WEAPONS[carriedLoadout.weapon]){
      const rr=RARITIES[carriedLoadout.rarity]||RARITIES.comum;
      $('compWeapon').innerHTML='';
      const nm=document.createElement('strong'); nm.style.color=rr.color; nm.textContent=WEAPONS[carriedLoadout.weapon].name+(carriedLoadout.rarity!=='comum'?' ★ '+rr.name:'');
      $('compWeapon').appendChild(nm);
      const attName=(carriedLoadout.attachment && carriedLoadout.attachment!=='none' && ATTACHMENTS[carriedLoadout.attachment])?(' · '+ATTACHMENTS[carriedLoadout.attachment].icon+' '+ATTACHMENTS[carriedLoadout.attachment].name):'';
      $('compWeapon').appendChild(document.createTextNode(attName+' — você começa a Missão '+pendingNextMission+' com ela, de pente cheio. Ela também fica gravada no save.'));
    } else $('compWeapon').textContent='Pistola P9 — você começa a próxima missão com ela.';
  }
  // Contrato Diário: sem "próxima missão" — o botão vira voltar ao menu
  { const bn=$('btnNextMission'); if(bn) bn.textContent = isDailyRun ? '📅 Voltar ao menu — contrato cumprido' : '▶ Próxima missão';
    if(isDailyRun && $('compNext')) $('compNext').textContent='✓';
    if(isDailyRun && $('compMisTitle')) $('compMisTitle').textContent='Diário'; }
  $('saveNameInput').value='Missão '+completedMission+' concluída — rumo à '+pendingNextMission;
  $('saveFeedback').classList.remove('on');
  const sb=$('btnSaveProgress'); sb.disabled=false; sb.textContent='💾 Salvar progresso';
  $('hud').classList.remove('on'); document.body.classList.remove('playing');
  const xpNeed=xpForLevel(playerLevel);
  if($('compLevel')) $('compLevel').textContent='⭐ Nível '+playerLevel+(playerLevel>=MAX_LEVEL?' (máximo)':'');
  if($('compXpFill')) $('compXpFill').style.width=(playerLevel>=MAX_LEVEL?100:clamp(playerXp/xpNeed*100,0,100))+'%';
  if($('compXpTxt')) $('compXpTxt').textContent= playerLevel>=MAX_LEVEL ? 'Nível máximo: todos os heróis, habilidades e aprimoramentos liberados.' : ('XP '+playerXp+' / '+xpNeed+' para o Nível '+(playerLevel+1)+' — subir de nível libera heróis, habilidades e aprimoramentos. Troque abaixo, se quiser.');
  heroBrowseKey=selectedHero; syncAbilityToHero();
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
  const rp=(typeof missionReplay!=='undefined')?missionReplay:null;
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
  if(pendingSaved) return;
  const name=($('saveNameInput').value||'').trim() || ('Missão '+(pendingNextMission-1)+' concluída');
  const saves=loadSaves();
  saves.push(createSaveRecord({id:Date.now()+'-'+Math.random().toString(36).slice(2,7), name:name, mission:pendingNextMission, totalKills:totalKills, score:Math.round(score), diffIdx:diffIdx, savedAt:Date.now(), ability:selectedAbility, upgrades:Object.assign({},upgrades), upgradePoints:upgradePoints, hero:selectedHero, level:playerLevel, xp:playerXp, carriedWeapon:carriedLoadout?{weapon:carriedLoadout.weapon,rarity:carriedLoadout.rarity||'comum',attachment:carriedLoadout.attachment||'none'}:null, weapon:carriedLoadout?carriedLoadout.weapon:'pistol', weaponRarity:carriedLoadout?(carriedLoadout.rarity||'comum'):'comum'}));
  persistSaves(saves); pendingSaved=true;
  $('saveFeedback').classList.add('on');
  const sb=$('btnSaveProgress'); sb.disabled=true; sb.textContent='✓ Salvo';
  refreshMenuMeta();
}
function goNextMission(){
  if(isDailyRun){ isDailyRun=false; dailyConfig=null; toMenu(); return; } // contrato é missão única do dia
  const nxt=pendingNextMission|| (mission+1);
  mission=nxt; pendingNextMission=null; pendingSaved=false;
  hideAllOverlays(); $('hud').classList.add('on'); document.body.classList.add('playing'); state='play'; spawnMission(mission);
}
function gameOver(){
  state='over';
  // Contrato Diário encerrado sem extrair: conta a tentativa no histórico
  if(isDailyRun && dailyConfig && missionStats) recordDailyResult(dailyConfig.date, missionStats.time, score, false);
  const surv=gameMode==='survival';
  $('ovMis').textContent= surv?survivalWave:mission;
  if($('ovMisLabel')) $('ovMisLabel').textContent= surv?'onda alcançada':'missão';
  $('ovKills').textContent=totalKills; $('ovScore').textContent=Math.round(score);
  const info=$('ovSurvivalInfo');
  if(info){
    if(surv){
      const beatWave=survivalWave>survivalRecord.wave, beatKills=totalKills>survivalRecord.kills, beatScore=Math.round(score)>survivalRecord.score;
      if(beatWave) survivalRecord.wave=survivalWave;
      if(beatKills) survivalRecord.kills=totalKills;
      if(beatScore) survivalRecord.score=Math.round(score);
      persistSurvivalRecord(); refreshMenuMeta();
      info.innerHTML='';
      const head=document.createElement('div');
      head.innerHTML='<b>🌊 Sobrevivência — fim da partida</b>'+((beatWave||beatKills||beatScore)?' <span class="newrec">🏆 NOVO RECORDE!</span>':'');
      info.appendChild(head);
      const line=document.createElement('div');
      line.textContent='Você segurou até a Onda '+survivalWave+' com '+totalKills+' abates e '+Math.round(score)+' pontos. Recorde neste aparelho: Onda '+survivalRecord.wave+' · '+survivalRecord.kills+' abates · '+survivalRecord.score+' pontos.';
      info.appendChild(line);
      info.classList.add('on');
    } else info.classList.remove('on');
  }
  const rb=$('retryBtn'); if(rb) rb.textContent= isDailyRun?'📅 Tentar o contrato de novo':(surv?'🌊 Jogar a sobrevivência de novo':'↻ Tentar de novo');
  $('hud').classList.remove('on'); document.body.classList.remove('playing'); showOverlay('overScreen');
}
function pauseGame(){ if(state!=='play')return; state='pause'; renderAllUpgradeUI(); showOverlay('pauseScreen'); }
function resumeGame(){ state='play'; hideAllOverlays(); }
function toMenu(){ state='menu'; $('hud').classList.remove('on'); document.body.classList.remove('playing'); $('objective').style.display='none'; openScreen('menu'); }
function drawMenuBg(){ /* fundo escuro simples atrás do menu */ ctx.fillStyle='#04060a'; ctx.fillRect(0,0,W,H); }

$('diffRow').addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b)return; diffIdx=+b.dataset.d; settings.difficulty=diffIdx; persistSettings(); syncDiffUI(); });
$('settingsDiffRow').addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b)return; settings.difficulty=+b.dataset.d; diffIdx=settings.difficulty; persistSettings(); syncDiffUI(); });
$('startBtn').addEventListener('click',startGame);
document.querySelectorAll('#ngTabs .tab-btn').forEach(b=>b.addEventListener('click',()=>showNgTab(b.dataset.ngtab)));
bindTabBar(document.querySelector('#completeScreen .tabs-bar'),$('completeScreen'),'data-ctab','data-cpanel');
$('retryBtn').addEventListener('click',()=>{ if(isDailyRun) startDailyRun(); else if(gameMode==='survival') startSurvivalGame(); else startGame(); });
$('btnDailyMenu').addEventListener('click',()=>openScreen('daily'));
$('btnStartDaily').addEventListener('click',startDailyRun);
$('btnSurvivalMenu').addEventListener('click',()=>openScreen('survival'));
$('btnStartSurvival').addEventListener('click',startSurvivalGame);
$('survivalDiffRow').addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b)return; diffIdx=+b.dataset.d; settings.difficulty=diffIdx; persistSettings(); syncDiffUI(); });
$('menuBtn1').addEventListener('click',toMenu);
$('menuBtn2').addEventListener('click',toMenu);
$('resumeBtn').addEventListener('click',resumeGame);
$('restartBtn').addEventListener('click',()=>{ if(isDailyRun){ startDailyRun(); return; } if(gameMode==='survival'){ startSurvivalGame(); return; } hideAllOverlays(); $('hud').classList.add('on'); document.body.classList.add('playing'); state='play'; spawnMission(mission); });
$('pauseBtn').addEventListener('click',()=>{ state==='play'?pauseGame(): state==='pause'&&resumeGame(); });
$('btnRewards').addEventListener('click',()=>openScreen('rewards'));
bindTabBar(document.querySelector('#rewardsScreen .tabs-bar'),$('rewardsScreen'),'data-rtab','data-rpanel');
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
document.querySelectorAll('[data-back="menu"]').forEach(b=>b.addEventListener('click',()=>openScreen('menu')));
$('btnSaveProgress').addEventListener('click',saveCurrentProgress);
$('btnNextMission').addEventListener('click',goNextMission);
$('btnCompleteMenu').addEventListener('click',toMenu);
const bindToggle=(id,key)=>{ $(id).addEventListener('click',()=>{ settings[key]=!(settings[key]!==false); persistSettings(); syncSettingsUI(); if(key==='sound'&&settings.sound) audio(); }); };
bindToggle('setSound','sound'); bindToggle('setShake','shake');
bindToggle('setVibration','vibration'); bindToggle('setColorblind','colorblind');
bindToggle('setMinimap','minimap');
{ const tb=$('setTutorial'); if(tb) tb.addEventListener('click',()=>{ settings.tutorialDone=false; persistSettings(); tb.textContent='✓ Na próxima missão'; setTimeout(()=>{ tb.textContent='Rever'; },1800); }); }
{ const bindScale=(rowId,attr,key)=>{ const row=$(rowId); if(!row) return; row.addEventListener('click',e=>{ const b=e.target.closest('.diff'); if(!b) return; settings[key]=parseFloat(b.dataset[attr]); persistSettings(); syncSettingsUI(); }); };
  bindScale('hudScaleRow','hs','hudScale'); bindScale('coneOpacityRow','co','coneOpacity'); bindScale('stickScaleRow','ss','stickScale'); }
document.querySelectorAll('.wcanvas').forEach(c=>drawWeaponThumb(c,c.dataset.w));
{ const hp=$('heroPrevBtn'); if(hp) hp.addEventListener('click',()=>cycleHero(-1)); const hn=$('heroNextBtn'); if(hn) hn.addEventListener('click',()=>cycleHero(1)); const cp=$('compHeroPrevBtn'); if(cp) cp.addEventListener('click',()=>cycleHero(-1)); const cn=$('compHeroNextBtn'); if(cn) cn.addEventListener('click',()=>cycleHero(1)); }
heroBrowseKey=selectedHero; syncAbilityToHero();
syncSettingsUI(); refreshMenuMeta(); renderAllHeroGrids(); renderAllAbilityGrids(); renderAllUpgradeUI(); renderAllMapGrids(); showNgTab('hero');
syncCooldownButtons();
drawMenuBg();
/* Compatibilidade do Novo Jogo em 4 abas.
   Mapeia nomes antigos (ability, map, arsenal) para os grupos visíveis
   e intercepta cliques ANTES do handler original — assim os botões
   "Alterar" do resumo e as abas sempre abrem o grupo certo, mesmo que
   o JS original chame showNgTab("map")/("ability")/("arsenal"). */
(function () {
  const NG = document.getElementById('newGameScreen');
  if (!NG) return;

  const ALIAS = {
    hero:'hero', ability:'hero',
    diff:'diff', map:'diff', missao:'diff',
    upgrades:'upgrades', arsenal:'upgrades',
    summary:'summary'
  };
  const findGroup = (name) => ALIAS[name] || name;

  let applying = false;
  let lastGroup = 'hero';

  function applyGroup(name) {
    const g = findGroup(name);
    lastGroup = g;
    applying = true;
    NG.querySelectorAll('[data-ngpanel]').forEach(p => {
      p.classList.toggle('hidden', p.dataset.ngpanel !== g);
    });
    NG.querySelectorAll('#ngTabs [data-ngtab]').forEach(b => {
      b.classList.toggle('sel', b.dataset.ngtab === g);
    });
    applying = false;
    /* O showNgTab original reconstruía o resumo ao abrir essa aba;
       como o clique é interceptado, reconstruímos aqui para o resumo
       nunca abrir vazio ou desatualizado. */
    if (g === 'summary') { try { if (typeof buildNgSummary === 'function') buildNgSummary(); } catch (e) {} }
    NG.scrollTop = 0;
  }

  /* Se algo (JS original) esconder todos os painéis, restaura o último */
  const obs = new MutationObserver(() => {
    if (applying) return;
    if (!NG.querySelector('[data-ngpanel]:not(.hidden)')) applyGroup(lastGroup);
  });
  NG.querySelectorAll('[data-ngpanel]').forEach(p => {
    obs.observe(p, { attributes:true, attributeFilter:['class','style'] });
  });

  /* Inferir grupo do botão "Alterar" quando ele não tem data-goto */
  function inferGroup(btn) {
    const row = btn.closest('.sum-row');
    const label = (row && row.querySelector('b') ? row.querySelector('b').textContent : '').toLowerCase();
    if (/herói|heroi/.test(label)) return 'hero';
    if (/habilidade/.test(label)) return 'hero';
    if (/dificuldade/.test(label)) return 'diff';
    if (/mapa/.test(label)) return 'diff';
    if (/aprimor/.test(label)) return 'upgrades';
    if (/arsenal|arma/.test(label)) return 'upgrades';
    return '';
  }

  /* Intercepta cliques em fase de captura, antes do handler original */
  NG.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;

    /* Aba */
    if (btn.dataset.ngtab) {
      btn.onclick = null; /* neutraliza inline onclick, se houver */
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      applyGroup(btn.dataset.ngtab);
      return;
    }

    /* Botão "Alterar" do resumo */
    if (btn.classList.contains('sum-edit')) {
      const target =
        btn.dataset.goto || btn.dataset.tab ||
        btn.dataset.target || btn.dataset.panel ||
        inferGroup(btn);
      btn.onclick = null;
      if (target) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        applyGroup(target);
      }
      /* sem target → deixa o handler original rodar */
    }
  }, true);

  /* A cada (re)renderização do resumo, preenche data-goto nos botões "Alterar" */
  const list = document.getElementById('summaryList');
  if (list) {
    const fix = () => {
      list.querySelectorAll('.sum-edit').forEach(b => {
        if (!b.dataset.goto && !b.dataset.tab && !b.dataset.target && !b.dataset.panel) {
          const t = inferGroup(b);
          if (t) b.dataset.goto = t;
        }
      });
    };
    new MutationObserver(fix).observe(list, { childList:true, subtree:true });
    fix();
  }

  /* Estado inicial consistente */
  applyGroup('hero');
})();

Object.assign(globalThis,{hideAllOverlays,showOverlay,refreshMenuMeta,refreshDailyScreen,renderRewards,renderHeroSkinGrid,renderWeaponSkinGrid,renderAchievementsList,refreshSurvivalScreen,fmtDate,renderSaves,syncDiffUI,applyA11ySettings,syncSettingsUI,renderMapGrid,renderAllMapGrids,renderAllHeroGrids,renderAllAbilityGrids,renderAbilityGrid,renderHeroGrid,drawHeroThumb,heroStatsHTML,renderHeroDetailInto,selectHero,cycleHero,renderHeroCarousels,renderUpgradeList,renderAllUpgradeUI,openScreen,buildNgSummary,showNgTab,bindTabBar,startGame,loadSave,missionComplete,drawReplayCanvas,saveCurrentProgress,goNextMission,gameOver,pauseGame,resumeGame,toMenu,drawMenuBg,copyPixCode});
