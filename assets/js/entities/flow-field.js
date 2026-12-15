/* Last Echo — FLOW FIELD de navegação dos bots (entities/flow-field.js).
   Ideia estudada do overrun (Apache-2.0): um BFS multi-fonte sobre uma
   grade cobre todos os bots de uma vez — o custo depende da grade, não
   do número de inimigos. Implementação própria, pura e testável.

   Regras de desenho do Last Echo:
   - As fontes são as últimas posições CONHECIDAS (intel/lastSeen),
     nunca a posição real do jogador sem contato visual.
   - Só bot em engage/alert sem visão lê o campo; patrulha e bot
     selado atrás de portão não leem (não vaza posição, não quebra
     o stealth nem a divisão em áreas). */
export const FLOW_CELL = 52;          // ~3,5x o raio do bot padrão
export const FLOW_REBUILD_MS = 300;   // 3x/s, como no overrun

/* solid(x,y) -> bool no centro da célula (com margem do raio do bot).
   sources: [{x,y}] em coordenadas do mundo. */
export function buildFlowField({ w, h, cell = FLOW_CELL, solid, sources }) {
  const cols = Math.max(1, Math.ceil(w / cell));
  const rows = Math.max(1, Math.ceil(h / cell));
  const dist = new Int32Array(cols * rows).fill(-1);
  const blocked = new Uint8Array(cols * rows);
  for (let gy = 0; gy < rows; gy++)
    for (let gx = 0; gx < cols; gx++)
      if (solid(gx * cell + cell / 2, gy * cell + cell / 2)) blocked[gy * cols + gx] = 1;

  const queue = new Int32Array(cols * rows);
  let head = 0, tail = 0;
  for (const s of sources || []) {
    let gx = Math.min(cols - 1, Math.max(0, Math.floor(s.x / cell)));
    let gy = Math.min(rows - 1, Math.max(0, Math.floor(s.y / cell)));
    // Fonte dentro de parede (intel aproximada): anda para a célula
    // livre mais próxima em anéis, senão o campo nasce morto.
    if (blocked[gy * cols + gx]) {
      let found = null;
      for (let r = 1; r <= 3 && !found; r++)
        for (let dy = -r; dy <= r && !found; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const nx = gx + dx, ny = gy + dy;
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
            if (!blocked[ny * cols + nx]) { found = [nx, ny]; break; }
          }
      if (!found) continue;
      [gx, gy] = found;
    }
    const i = gy * cols + gx;
    if (dist[i] === 0) continue;
    dist[i] = 0; queue[tail++] = i;
  }
  const NEI = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  while (head < tail) {
    const i = queue[head++];
    const gx = i % cols, gy = (i / cols) | 0, d = dist[i];
    for (let k = 0; k < 8; k++) {
      const nx = gx + NEI[k][0], ny = gy + NEI[k][1];
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (blocked[j]) continue;
      // Diagonal custa +1 extra: não corta quina de parede.
      const step = d + (k > 3 ? 2 : 1);
      if (dist[j] === -1 || step < dist[j]) {
        if (dist[j] === -1 && tail < queue.length) queue[tail++] = j;
        dist[j] = step;
      }
    }
  }
  return { cols, rows, cell, dist, blocked };
}

/* Direção de descida do gradiente na posição do bot, ou null se a
   célula está bloqueada/inalcançável/já é a fonte. */
export function sampleFlow(field, x, y) {
  if (!field) return null;
  const { cols, rows, cell, dist } = field;
  const gx = Math.min(cols - 1, Math.max(0, Math.floor(x / cell)));
  const gy = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)));
  const here = dist[gy * cols + gx];
  if (here <= 0) return null;
  let best = here, bx = 0, by = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = gx + dx, ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const d = dist[ny * cols + nx];
      if (d >= 0 && d < best) { best = d; bx = dx; by = dy; }
    }
  if (!bx && !by) return null;
  const l = Math.hypot(bx, by);
  return { x: bx / l, y: by / l };
}
