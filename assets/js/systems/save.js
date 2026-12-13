/* Last Echo — SAVE (systems/save.js): serialização do localStorage com
   versionamento de schema (v: 2) e validação contra dados corrompidos.
   Toda leitura passa por readJSON + validação de forma; save que não
   bate o formato esperado é descartado na carga, nunca quebra o jogo.
   Mudanças desta revisão: (1) persistSaves/persistSettings DEVOLVEM
   true/false — antes o resultado de writeJSON era descartado e, com o
   storage cheio ou bloqueado (modo privado), o jogador achava que
   tinha salvo e perdia o progresso; quem chama agora mostra o aviso.
   (2) Migração de schema de verdade (migrateSaveRecord) com switch
   por versão. (3) Teto de saves (MAX_SAVES): o mais antigo sai. */
import { game } from '../store.js';

export const SAVE_SCHEMA_VERSION = 2;
export const MAX_SAVES = 10; // teto da lista de saves (o mais antigo sai ao estourar)
export const SETTINGS_KEY = 'bulletEchoSolo_settings_v1';
export const SAVES_KEY = 'bulletEchoSolo_saves_v1';
/* LE_DEBUG: flag de debug (ativar no console: localStorage.le_debug='1'
   e recarregar). Em modo debug, os erros antes engolidos em silêncio
   viram console.warn — em produção continuam silenciosos. */
export const LE_DEBUG = (typeof localStorage !== 'undefined' && localStorage.getItem('le_debug') === '1');
export function dbgWarn(...args){ if (LE_DEBUG) console.warn('[last-echo]', ...args); }

export function readJSON(key, fallback){
  try{
    const raw = localStorage.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const parsed = JSON.parse(raw);
    return (parsed === null || parsed === undefined) ? fallback : parsed;
  }catch(e){ dbgWarn('readJSON falhou em', key, e); return fallback; }
}
export function writeJSON(key, value){
  try{ localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch(e){ dbgWarn('writeJSON falhou em', key, e); return false; }
}
export function isPlainObject(v){ return !!v && typeof v === 'object' && !Array.isArray(v); }

/* Configurações do aparelho: mescla o que estiver salvo sobre os padrões. */
export function loadSettings(defaults){
  const saved = readJSON(SETTINGS_KEY, null);
  return isPlainObject(saved) ? Object.assign({}, defaults, saved) : Object.assign({}, defaults);
}
/* Devolve true se gravou, false se o storage recusou (cheio/bloqueado). */
export function persistSettings(){ return writeJSON(SETTINGS_KEY, game.settings || {}); }

/* --- Migração de schema ---
   v1 (sem campo `v`, formato anterior ao carimbo): saves gravados
   antes do SAVE_SCHEMA_VERSION existir. A única diferença conhecida
   entre v1 e v2 é o próprio carimbo `v` (os campos do save são os
   mesmos); v1→v2 só carimba. O switch abaixo é o ponto onde qualquer
   mudança futura de campos entra (ex.: v2→v3 renomeia/calcula campos). */
export function migrateSaveRecord(s){
  if (!isPlainObject(s)) return null;
  const v = (typeof s.v === 'number') ? s.v : 1; // sem `v` = v1
  switch (v){
    case 1:
      /* v1→v2: formato idêntico, só faltava o carimbo de versão. */
      s.v = SAVE_SCHEMA_VERSION;
      return s;
    case 2:
      return s;
    default:
      /* Versão futura/desconhecida: não inventa migração — devolve
         como está, com o carimbo original, para não corromper o save. */
      dbgWarn('save com versão desconhecida:', v);
      return s;
  }
}

/* Um save válido: objeto com missão numérica >= 1. Campos numéricos
   quebrados voltam ao padrão em vez de propagar NaN para a campanha. */
export function validateSaveRecord(s){
  if (!isPlainObject(s)) return null;
  s = migrateSaveRecord(s);
  if (!s) return null;
  const mission = Math.round(Number(s.mission));
  if (!isFinite(mission) || mission < 1) return null;
  const out = Object.assign({}, s);
  out.v = SAVE_SCHEMA_VERSION;
  out.mission = mission;
  out.name = (typeof s.name === 'string' && s.name.trim()) ? s.name : ('Missão ' + mission);
  out.savedAt = (typeof s.savedAt === 'number' && isFinite(s.savedAt)) ? s.savedAt : Date.now();
  out.score = (typeof s.score === 'number' && isFinite(s.score)) ? s.score : 0;
  out.totalKills = (typeof s.totalKills === 'number' && isFinite(s.totalKills)) ? s.totalKills : 0;
  if (!out.id) out.id = out.savedAt + '-restored';
  return out;
}
/* Contrato Diário NÃO gera save de campanha (bug reportado pelo
   usuário: salvar no fim do contrato criava um save que caía na
   missão 2 com o herói travado do dia). A guarda vive aqui, na
   persistência, e não só no botão escondido na tela. */
export function canSaveCampaignProgress(isDailyRun){ return !isDailyRun; }
export function createSaveRecord(fields){
  if (isPlainObject(fields) && fields.origin === 'daily') return null;
  return validateSaveRecord(Object.assign({}, fields, { v: SAVE_SCHEMA_VERSION }));
}
export function loadSaves(){
  const arr = readJSON(SAVES_KEY, []);
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const s of arr){ const v = validateSaveRecord(s); if (v) out.push(v); }
  return out;
}
/* Devolve true se gravou, false se o storage recusou. Mantém no
   máximo MAX_SAVES (os mais recentes); quem chama mostra o aviso. */
export function persistSaves(arr){
  const list = Array.isArray(arr) ? arr : [];
  return writeJSON(SAVES_KEY, list.length > MAX_SAVES ? list.slice(-MAX_SAVES) : list);
}

Object.assign(globalThis, { SAVE_SCHEMA_VERSION, MAX_SAVES, LE_DEBUG, dbgWarn, SETTINGS_KEY, SAVES_KEY, readJSON, writeJSON, loadSettings, persistSettings, loadSaves, persistSaves, migrateSaveRecord, validateSaveRecord, createSaveRecord, canSaveCampaignProgress });
