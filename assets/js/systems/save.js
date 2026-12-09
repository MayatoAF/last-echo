/* Last Echo — SAVE (systems/save.js): serialização do localStorage com
   versionamento de schema (v: 2) e validação contra dados corrompidos.
   Toda leitura passa por readJSON + validação de forma; save que não
   bate o formato esperado é descartado na carga, nunca quebra o jogo. */
export const SAVE_SCHEMA_VERSION = 2;
export const SETTINGS_KEY = 'bulletEchoSolo_settings_v1';
export const SAVES_KEY = 'bulletEchoSolo_saves_v1';

export function readJSON(key, fallback){
  try{
    const raw = localStorage.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const parsed = JSON.parse(raw);
    return (parsed === null || parsed === undefined) ? fallback : parsed;
  }catch(e){ return fallback; }
}
export function writeJSON(key, value){
  try{ localStorage.setItem(key, JSON.stringify(value)); return true; }catch(e){ return false; }
}
export function isPlainObject(v){ return !!v && typeof v === 'object' && !Array.isArray(v); }

/* Configurações do aparelho: mescla o que estiver salvo sobre os padrões. */
export function loadSettings(defaults){
  const saved = readJSON(SETTINGS_KEY, null);
  return isPlainObject(saved) ? Object.assign({}, defaults, saved) : Object.assign({}, defaults);
}
export function persistSettings(){ writeJSON(SETTINGS_KEY, globalThis.settings || {}); }

/* Um save válido: objeto com missão numérica >= 1. Campos numéricos
   quebrados voltam ao padrão em vez de propagar NaN para a campanha. */
export function validateSaveRecord(s){
  if (!isPlainObject(s)) return null;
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
export function createSaveRecord(fields){
  return validateSaveRecord(Object.assign({}, fields, { v: SAVE_SCHEMA_VERSION }));
}
export function loadSaves(){
  const arr = readJSON(SAVES_KEY, []);
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const s of arr){ const v = validateSaveRecord(s); if (v) out.push(v); }
  return out;
}
export function persistSaves(arr){ writeJSON(SAVES_KEY, Array.isArray(arr) ? arr : []); }

Object.assign(globalThis, { SAVE_SCHEMA_VERSION, SETTINGS_KEY, SAVES_KEY, readJSON, writeJSON, loadSettings, persistSettings, loadSaves, persistSaves, validateSaveRecord, createSaveRecord });
