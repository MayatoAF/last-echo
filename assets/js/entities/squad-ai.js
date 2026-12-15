/* Last Echo — IA DE ESQUADRÃO (entities/squad-ai.js): lógica PURA das
   três camadas de inteligência dos bots comuns (bosses ficam fora):
   1) comunicação por rádio com alcance, atraso e expiração (sem
      telepatia global — quem está longe não sabe, e a informação
      envelhece, então dá para despistar);
   2) esquadrões com papéis por tipo de arma (tanque/rush/atirador/
      padrão), pinça, avanço por cobertura e recuo/reagrupamento;
   3) aprendizado dentro da missão (camping, rolamento, arma curta,
      fuga repetida), com teto e reset a cada missão.
   Este módulo não lê DOM nem o store: opera sobre objetos simples
   (bots e o "brain" da missão), o que permite testar em Node. A
   ligação com o jogo (tick espaçado, movimento, tiro) vive em
   bot-ai.js. Dificuldade escala inteligência (rádio, coordenação,
   velocidade de aprendizado) — nunca dano/vida base.
   Arquétipos (Frente 2, entities/archetypes.js): o papel e a
   distância ideal vêm do arquétipo do bot (pesado=tanque,
   rusher=rush, atirador=atirador, padrão/granadeiro/suporte=padrão
   com ideal maior nos dois últimos); sem arquétipo (testes/legado)
   vale o critério antigo pela arma. O suporte melhora o rádio
   (atraso/alcance/relay) sem virar telepatia — ver archetypes.js. */
import { archetypeOf, roleForArchetype, radioParamsFor } from './archetypes.js';

const TAU = Math.PI * 2;

/* Ajustes por dificuldade (índice = game.diffIdx):
   radio    = alcance do rádio em px (quem recebe o relato)
   delay    = atraso do relato em ms (propagação não é instantânea)
   ttl      = validade da informação em ms (depois expira)
   learn    = velocidade de aprendizado (multiplica os contadores)
   coord    = nível de coordenação 0..1 (formação/cobertura/recuo)
   jitter   = erro da posição relatada por som/morte, em px */
export const AI_TUNING = [
  { radio: 430, delay: 900, ttl: 6000, learn: 0.55, coord: 0.35, jitter: 130 },
  { radio: 570, delay: 550, ttl: 7500, learn: 1.0,  coord: 0.7,  jitter: 90 },
  { radio: 710, delay: 300, ttl: 9000, learn: 1.6,  coord: 1.0,  jitter: 55 },
];
/* Histerese de ordem (ideia do overrun): ordem nova só troca depois de
   um tempo mínimo na atual, para o bot não oscilar entre avançar e
   segurar a cada tick de decisão. Recuo é urgente e troca na hora;
   sair do recuo também, quando ele expira. */
export const ORDER_DWELL_MS = 900;
export function orderWithHysteresis(prev, next, now) {
  if (!prev || !prev.order || prev.order === next) return next;
  if (next === 'retreat' || prev.order === 'retreat') return next;
  return (now - (prev.orderSince || 0) < ORDER_DWELL_MS) ? prev.order : next;
}
export function tuningFor(diffIdx) {
  return AI_TUNING[Math.max(0, Math.min(2, diffIdx | 0))] || AI_TUNING[1];
}

/* Papel pelo tipo de arma — critério antigo, mantido como fallback
   para bot sem arquétipo: escopeta/lançador = tanque, SMG/duplas =
   rush, DMR = atirador, resto = padrão. */
export function roleForWeapon(wk) {
  if (wk === 'shotgun' || wk === 'launcher') return 'tank';
  if (wk === 'smg' || wk === 'dual') return 'rush';
  if (wk === 'dmr') return 'sniper';
  return 'std';
}

/* Papel do bot: arquétipo manda; sem arquétipo, a arma decide
   (fallback acima). É o mapeamento arquétipo→papel da Frente 2. */
export function roleForBot(b) {
  if (b && b.archetype) return roleForArchetype(b.archetype);
  return roleForWeapon(b ? b.weapon : null);
}

/* Distância ideal de combate: com arquétipo, a base é a dele
   (rusher 120 cola, atirador 460 mantém longe, granadeiro/suporte
   330–340 atrás da linha); sem arquétipo, a base antiga por arma/
   papel. O aprendizado de arma curta afasta todo mundo, mas pouco
   quem tem shortAdapt baixo (rusher/pesado: o trabalho é perto). */
export function idealDistance(role, weapon, adapt, archetype) {
  let ideal, shortAdd = role === 'tank' ? 45 : 130;
  if (archetype) {
    const def = archetypeOf(archetype);
    ideal = def.ideal;
    shortAdd = def.shortAdapt;
  } else {
    ideal = weapon === 'shotgun' ? 170 : weapon === 'dmr' ? 430 : 280;
    if (role === 'tank') ideal *= 0.82;
    else if (role === 'rush') ideal *= 0.9;
    else if (role === 'sniper') ideal = Math.max(ideal, 430);
  }
  const short = adapt ? (adapt.shortRange || 0) : 0;
  if (short > 0) ideal += shortAdd * short;
  return Math.round(ideal);
}

/* Estado da missão ("brain"): vive em game.ai, nasce zerado a cada
   spawnMission — aprendizado NÃO atravessa missões. */
export function createBrain(diffIdx) {
  return {
    diffIdx: Math.max(0, Math.min(2, diffIdx | 0)),
    t: 0,               // relógio da missão em ms (só avança em play)
    reports: [],        // relatos de rádio aguardando entrega
    recentDeaths: [],   // instantes das mortes recentes (recuo)
    retreatCdUntil: 0,  // não recuar de novo antes disto
    learn: {
      campAnchorX: null, campAnchorY: null, campMs: 0,
      rollCount: 0, shortMs: 0,
      fleeOctants: [0, 0, 0, 0, 0, 0, 0, 0],
    },
    sample: null,       // última amostra do jogador (runtime)
    prevRolling: false,
  };
}

/* Enfileira um relato de rádio. A entrega acontece depois do atraso
   da dificuldade — informação não atravessa o mapa instantaneamente.
   kind: 'seen' (viu o jogador), 'heard' (ouviu tiro), 'death'. */
export function queueReport(brain, from, x, y, conf, kind, opts) {
  const tun = tuningFor(brain.diffIdx);
  // Suporte relata mais rápido e mais longe (radioParamsFor); o
  // alcance viaja NO relato porque é medido a partir de quem relatou.
  const radio = radioParamsFor(from ? from.archetype : null);
  const delay = tun.delay * (kind === 'death' ? 0.6 : 1) * radio.delayMult;
  brain.reports.push({
    x, y, conf: Math.max(0, Math.min(1, conf)),
    kind: kind || 'seen',
    fromId: from ? from._aiId : null,
    fromX: from ? from.x : x, fromY: from ? from.y : y,
    deliverAt: brain.t + delay,
    range: tun.radio * radio.rangeMult,
    relayed: !!(opts && opts.relayed),
  });
  if (brain.reports.length > 40) brain.reports.splice(0, brain.reports.length - 40);
}

/* Entrega os relatos vencidos: só recebe quem está dentro do alcance
   do rádio a partir da posição de quem relatou (snapshot). A
   confiança cai com a distância. Quem recebe e não está em combate
   entra em investigação (alert) no ponto relatado. Retorna quantas
   entregas foram feitas. */
export function deliverReports(brain, bots) {
  const tun = tuningFor(brain.diffIdx);
  let delivered = 0;
  for (let i = brain.reports.length - 1; i >= 0; i--) {
    const r = brain.reports[i];
    if (brain.t < r.deliverAt) continue;
    brain.reports.splice(i, 1);
    const range = r.range || tun.radio; // relato de suporte alcança mais longe
    for (const b of bots) {
      if (b.dead || b.isBoss || b.isMinion || b._aiId === r.fromId) continue;
      const d = Math.hypot(b.x - r.fromX, b.y - r.fromY);
      if (d > range) continue; // longe demais: não sabe de nada
      const conf = r.conf * (1 - 0.35 * (d / range));
      // Relay do suporte: relato que chega nele é repetido UMA vez
      // para os aliados ao redor DELE (atraso curto, confiança menor).
      // Relato já repetido não repete de novo — sem cadeia infinita
      // e sem telepatia: continua sendo alcance a partir de alguém.
      if (!r.relayed && b.archetype === 'suporte') {
        queueReport(brain, b, r.x, r.y, conf * radioParamsFor('suporte').relayConfMult, r.kind, { relayed: true });
      }
      const cur = b.intel;
      // Não sobrescreve informação mais fresca e mais confiável.
      if (cur && brain.t - cur.t < 1200 && cur.conf >= conf) continue;
      b.intel = { x: r.x, y: r.y, conf, t: brain.t, kind: r.kind };
      b.lastSeen = { x: r.x, y: r.y };
      if (b.state !== 'engage') {
        b.state = 'alert';
        b.alertT = Math.max(b.alertT || 0, 2600 + conf * 2200);
        b.waitT = Math.max(b.waitT || 0, 900);
      } else {
        b.alertT = Math.max(b.alertT || 0, 3000);
      }
      delivered++;
    }
  }
  return delivered;
}

/* Avança o relógio, expira informação velha e decai o aprendizado
   devagar (hábito antigo pesa menos). Chamado no tick espaçado. */
export function ageBrain(brain, bots, dtMs) {
  brain.t += dtMs;
  const tun = tuningFor(brain.diffIdx);
  for (const b of bots) {
    if (b.intel && brain.t - b.intel.t > tun.ttl) b.intel = null;
  }
  brain.recentDeaths = brain.recentDeaths.filter((t) => brain.t - t < 7000);
  const L = brain.learn;
  const decay = Math.pow(0.5, dtMs / 45000); // meia-vida ~45s
  L.campMs *= decay;
  L.rollCount *= decay;
  L.shortMs *= decay;
  for (let i = 0; i < 8; i++) L.fleeOctants[i] *= decay;
}

/* Agrupa bots alertas/em combate próximos (cadeia por distância).
   Patrulha sem informação não forma esquadrão. Boss nunca entra. */
export function clusterSquads(bots, linkDist) {
  const link = linkDist || 540;
  const pool = bots.filter((b) => !b.dead && !b.isBoss && !b.isMinion && (b.state === 'engage' || b.state === 'alert'));
  const used = new Set();
  const squads = [];
  for (const seed of pool) {
    if (used.has(seed)) continue;
    const squad = [seed];
    used.add(seed);
    for (let i = 0; i < squad.length; i++) {
      for (const other of pool) {
        if (used.has(other)) continue;
        if (Math.hypot(other.x - squad[i].x, other.y - squad[i].y) <= link) {
          used.add(other);
          squad.push(other);
        }
      }
    }
    squads.push(squad);
  }
  return squads;
}

/* Nível de adaptação derivado dos contadores, sempre com teto
   (0..1) — aprendizado ajuda, nunca vira leitura de mente. */
export function adaptations(brain) {
  const L = brain.learn;
  let fleeOctant = -1, fleeBest = 0, fleeTotal = 0;
  for (let i = 0; i < 8; i++) {
    fleeTotal += L.fleeOctants[i];
    if (L.fleeOctants[i] > fleeBest) { fleeBest = L.fleeOctants[i]; fleeOctant = i; }
  }
  const fleeKnown = fleeBest >= 2.2 && fleeTotal > 0 && fleeBest / fleeTotal >= 0.5;
  return {
    camp: Math.min(1, L.campMs / 9000),
    roll: Math.min(1, L.rollCount / 4),
    shortRange: Math.min(1, L.shortMs / 7000),
    flee: fleeKnown ? Math.min(1, fleeBest / 4) : 0,
    fleeOctant: fleeKnown ? fleeOctant : -1,
  };
}

/* Observa hábitos do jogador — SÓ quando os bots têm conhecimento
   dele (obs.known: alguém viu/ouviu recentemente). obs:
   {known, x, y, weaponRange, rolledEvent, hpFrac, fleeAngle|null}
   fleeAngle = direção da fuga quando ele foge machucado. */
export function observePlayer(brain, obs, dtMs) {
  if (!obs || !obs.known) return;
  const tun = tuningFor(brain.diffIdx);
  const L = brain.learn;
  // Camping: tempo acumulado perto da mesma âncora.
  if (L.campAnchorX === null || Math.hypot(obs.x - L.campAnchorX, obs.y - L.campAnchorY) > 150) {
    L.campAnchorX = obs.x; L.campAnchorY = obs.y;
    L.campMs *= 0.35; // mudou de área: o hábito antigo perde força
  } else {
    L.campMs += dtMs * tun.learn;
  }
  // Rolamento frequente.
  if (obs.rolledEvent) L.rollCount += tun.learn;
  // Arma de curto alcance conhecida em combate.
  if (obs.weaponRange && obs.weaponRange <= 300) L.shortMs += dtMs * tun.learn;
  else L.shortMs = Math.max(0, L.shortMs - dtMs * 0.6);
  // Fuga repetida pela mesma direção (8 octantes).
  if (obs.fleeAngle !== null && obs.fleeAngle !== undefined && obs.hpFrac < 0.5) {
    const oct = ((Math.round(obs.fleeAngle / (TAU / 8)) % 8) + 8) % 8;
    L.fleeOctants[oct] += tun.learn;
  }
}

/* Atribui papéis, lados e pontos de formação a um esquadrão em
   torno do alvo (posição conhecida do jogador). Escreve b.ai em
   cada membro: {role, side, slot, order, tx, ty, ideal}.
   opts: {losing} força avaliação de recuo; o recuo em si é
   decidido aqui (vida média baixa ou mortes recentes) respeitando
   o cooldown do brain e o nível de coordenação. */
export function assignSquad(brain, squad, target, opts) {
  const tun = tuningFor(brain.diffIdx);
  const adapt = adaptations(brain);
  const n = squad.length;
  if (!n || !target) return squad;
  let cx = 0, cy = 0, hpSum = 0;
  for (const b of squad) { cx += b.x; cy += b.y; hpSum += Math.max(0, b.hp) / Math.max(1, b.maxhp); }
  cx /= n; cy /= n;
  const avgHp = hpSum / n;
  const baseAng = Math.atan2(cy - target.y, cx - target.x); // do alvo para o grupo

  // Recuo/reagrupamento: grupo perdendo (vida baixa ou 2+ mortes
  // recentes) recua junto em vez de morrer um por um. Só com
  // coordenação mínima e fora do cooldown; dura ~2,6s.
  const losing = avgHp < 0.38 || (brain.recentDeaths.length >= 2 && n <= 3 && avgHp < 0.6);
  const canRetreat = n >= 2 && tun.coord >= 0.35 && brain.t >= brain.retreatCdUntil;
  const alreadyRetreating = squad.some((b) => b.ai && b.ai.retreatUntil > brain.t);
  if (losing && canRetreat && !alreadyRetreating) {
    brain.retreatCdUntil = brain.t + 14000;
    for (const b of squad) {
      b.ai = b.ai || {};
      b.ai.retreatUntil = brain.t + 2600;
    }
  }
  const retreating = squad.some((b) => b.ai && b.ai.retreatUntil > brain.t);

  // Papéis e lados: flanqueadores alternam esquerda/direita (pinça).
  let flankSide = 1, slot = 0;
  const phase = Math.floor(brain.t / 2200) % 2; // avanço por cobertura
  let interceptorGiven = false;
  for (const b of squad) {
    const role = roleForBot(b);
    const prev = b.ai || {};
    const ai = {
      role, slot: slot++, side: 0, order: 'advance',
      tx: target.x, ty: target.y,
      ideal: idealDistance(role, b.weapon, adapt, b.archetype),
      retreatUntil: prev.retreatUntil || 0,
      orderSince: prev.orderSince || 0,
    };
    if (role === 'rush' || role === 'std') { ai.side = flankSide; flankSide = -flankSide; }
    else ai.side = (ai.slot % 2 === 0) ? 1 : -1;

    if (retreating) {
      // Ponto de reagrupamento: para longe do alvo, espalhado por slot.
      ai.order = 'retreat';
      const back = baseAng + ai.side * 0.35;
      ai.tx = cx + Math.cos(back) * 300;
      ai.ty = cy + Math.sin(back) * 300;
    } else if (adapt.fleeOctant >= 0 && !interceptorGiven && (role === 'rush' || role === 'std') && b.archetype !== 'granadeiro' && b.archetype !== 'suporte' && n >= 2) {
      // Interceptador é rusher/padrão: granadeiro e suporte ficam
      // atrás (distância ideal maior), não cortam caminho na frente.
      // Interceptador: corta o caminho de fuga habitual.
      interceptorGiven = true;
      ai.order = 'intercept';
      const fa = adapt.fleeOctant * (TAU / 8);
      ai.tx = target.x + Math.cos(fa) * 300;
      ai.ty = target.y + Math.sin(fa) * 300;
    } else {
      // Formação em arco em torno do alvo: tanque na frente, rush
      // bem aberto (pinça; mais aberto ainda contra camping),
      // atirador atrás e longe, padrão nos flancos internos.
      const spread = 0.55 + tun.coord * 0.45;
      let off = 0;
      if (role === 'tank') off = ai.side * 0.18;
      else if (role === 'rush') off = ai.side * (0.95 + adapt.camp * 0.45) * spread;
      else if (role === 'sniper') off = ai.side * 0.38 * spread;
      else off = ai.side * 0.6 * spread;
      const ang = baseAng + off;
      ai.tx = target.x + Math.cos(ang) * ai.ideal;
      ai.ty = target.y + Math.sin(ang) * ai.ideal;
      ai.order = (role === 'rush') ? 'flank' : 'advance';
      // Avanço por cobertura: metade pressiona, metade segura a
      // posição atirando; alterna a cada ~2,2s. Tanque sempre avança.
      if (n >= 3 && tun.coord >= 0.5 && role !== 'tank') {
        const holds = ((ai.slot + phase) % 2 === 0);
        if (holds && role !== 'rush') ai.order = 'hold';
        else if (holds && adapt.camp < 0.5) ai.order = 'hold';
      }
      if (role === 'sniper' && n >= 2) ai.order = 'hold';
    }
    const kept = orderWithHysteresis(prev, ai.order, brain.t);
    if (kept !== ai.order) ai.order = kept;
    else if (prev.order !== ai.order) ai.orderSince = brain.t;
    b.ai = ai;
  }
  return squad;
}
