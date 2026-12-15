/* Last Echo — ZONAS DO MAPA (lógica pura, testável em Node).
   O mapa é dividido em 3 áreas horizontais: a área 0 (embaixo, onde o
   jogador nasce) começa aberta; as áreas 1 e 2 ficam atrás de portões
   que abrem quando os bots da área anterior são eliminados (campanha/
   Contrato) ou ao atingir certas ondas (Sobrevivência). Aqui só mora a
   matemática da divisão — a geometria (paredes/portões) vive em mapa.js
   e o fluxo (quem spawna onde) em jogo.js. */

export const ZONE_COUNT = 3;

/* Faixas verticais das áreas para um mundo de altura h.
   Área 0 = terço inferior (spawn), área 2 = terço superior. */
export function zoneBands(h) {
  const t = h / ZONE_COUNT;
  return [
    { y0: Math.round(2 * t), y1: h },
    { y0: Math.round(t), y1: Math.round(2 * t) },
    { y0: 0, y1: Math.round(t) },
  ];
}

export function zoneForY(y, h) {
  const bands = zoneBands(h);
  for (let i = 0; i < bands.length; i++) {
    if (y >= bands[i].y0 && y < bands[i].y1) return i;
  }
  return y < bands[2].y1 ? 2 : 0;
}

/* Distribui `count` bots pelas áreas: ~40% na área inicial, ~35% na do
   meio, o resto na final — sempre pelo menos 1 em cada área quando há
   bots suficientes, para o portão nunca abrir "de graça" nem a área
   final nascer vazia. Devolve [n0, n1, n2] somando exatamente count. */
export function zoneSplit(count) {
  const n = Math.max(0, Math.floor(count) || 0);
  if (n === 0) return [0, 0, 0];
  if (n < 3) return [n, 0, 0];
  let n0 = Math.max(1, Math.round(n * 0.4));
  let n1 = Math.max(1, Math.round(n * 0.35));
  let n2 = n - n0 - n1;
  if (n2 < 1) { n2 = 1; if (n0 > n1) n0--; else n1--; }
  return [n0, n1, n2];
}

/* O portão que sai da área `fromZone` abre quando nenhum bot comum
   VIVO daquela área resta (boss/minions não contam: eles nascem depois
   ou fora do fluxo de áreas). Área sem bots atribuídos também abre —
   nunca trava a missão. */
export function gateShouldOpen(bots, fromZone) {
  for (const b of bots || []) {
    if (b.dead || b.isBoss || b.isMinion) continue;
    if (b.zone === fromZone) return false;
  }
  return true;
}

/* Sobrevivência: todos os portões abertos desde a onda 1 (decisão
   do dono, 2026-12-15 — portão fechado travava a primeira área,
   porque checkZoneUnlocks não roda nesse modo e a abertura por
   onda só vinha nas ondas 3 e 6). */
export function survivalZonesUnlocked(wave) {
  return 3;
}

/* Papéis das áreas (ideia do gerador de salas com papéis): a área 0 é
   a entrada, a 2 é a do boss/extração, e a do meio sorteia um papel
   que muda o que o jogador encontra nela — elite (bots mais duros,
   recompensa igual: é o caminho difícil), tesouro (caixas extras) ou
   santuário (suprimentos extras, respiro). Combate é o padrão. */
export const ZONE_ROLES = {
  entrada:  { icon: '🟢', name: 'Entrada' },
  combate:  { icon: '⚔️', name: 'Combate' },
  elite:    { icon: '🔶', name: 'Elite' },
  tesouro:  { icon: '💛', name: 'Tesouro' },
  santuario:{ icon: '💙', name: 'Santuário' },
  boss:     { icon: '🔴', name: 'Boss' },
};
export function zoneRoleFor(roll) {
  const r = Math.min(0.999999, Math.max(0, roll || 0));
  if (r < 0.30) return 'elite';
  if (r < 0.60) return 'tesouro';
  if (r < 0.85) return 'santuario';
  return 'combate';
}
export const ELITE_HP_MULT = 1.25;

/* Minimapa explorado: grade de células reveladas ao redor do jogador.
   O minimapa só mostra geometria onde o jogador já esteve perto —
   combina com o escuro: o mapa se preenche andando. */
export const EXPLORE_CELL = 160;
export const EXPLORE_RADIUS = 460;
export function exploreKey(cx, cy) { return cx + ',' + cy; }
export function revealAround(set, x, y, radius = EXPLORE_RADIUS) {
  const c = EXPLORE_CELL;
  const x0 = Math.floor((x - radius) / c), x1 = Math.floor((x + radius) / c);
  const y0 = Math.floor((y - radius) / c), y1 = Math.floor((y + radius) / c);
  let added = 0;
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    const px = cx * c + c / 2, py = cy * c + c / 2;
    if (Math.hypot(px - x, py - y) <= radius + c * 0.4) {
      const k = exploreKey(cx, cy);
      if (!set.has(k)) { set.add(k); added++; }
    }
  }
  return added;
}
export function isExplored(set, x, y) {
  if (!set) return true;
  return set.has(exploreKey(Math.floor(x / EXPLORE_CELL), Math.floor(y / EXPLORE_CELL)));
}
