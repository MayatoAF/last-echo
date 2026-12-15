/* Last Echo — DIAGNÓSTICO LOCAL (ideia do glitchless, MIT, estudado;
   implementação própria, sem rede nem telemetria).
   Anel de frame times da sessão + piores travadas com contexto,
   resumido em p50/p95/p99 e guardado no aparelho (le_diag) para
   aparecer no Sobre. Média de FPS esconde travada; percentil não. */
export const DIAG_RING = 1800;          // ~15s a 120fps, 30s a 60
export const HITCH_MS = 34;             // >2 frames a 60Hz
export function percentile(sorted, q) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}
export function summarize(frames) {
  if (!frames.length) return null;
  const s = [...frames].sort((a, b) => a - b);
  return {
    n: s.length,
    p50: +percentile(s, 0.5).toFixed(1),
    p95: +percentile(s, 0.95).toFixed(1),
    p99: +percentile(s, 0.99).toFixed(1),
    worst: +s[s.length - 1].toFixed(1),
  };
}
export function createDiag() {
  return { frames: [], hitches: [], lastSave: 0 };
}
export function recordFrame(diag, ms, ctx) {
  if (!(ms > 0) || ms > 1000) return;   // troca de aba não é travada
  diag.frames.push(ms);
  if (diag.frames.length > DIAG_RING) diag.frames.shift();
  if (ms >= HITCH_MS) {
    diag.hitches.push({ ms: Math.round(ms), ...ctx });
    diag.hitches.sort((a, b) => b.ms - a.ms);
    if (diag.hitches.length > 5) diag.hitches.length = 5;
  }
}
export function diagSummary(diag, ctx) {
  const sum = summarize(diag.frames);
  if (!sum) return null;
  return { ...sum, hitches: diag.hitches, ...ctx, at: new Date().toISOString() };
}
