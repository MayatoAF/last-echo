/* Last Echo — ARTE DOS ITENS (render/item-art.js): linguagem visual
   militar compartilhada pela caixa de loot e pelos itens no chão,
   nos dois renderizadores (Pixi e Canvas 2D). Desenho próprio
   inspirado em caixote militar verde-oliva: tampa com moldura
   rebaixada, fechos metálicos cinza, placa frontal metálica,
   argola lateral e pés. Só paleta/regra de cor — nenhum sprite
   de imagem, nenhuma mecânica aqui. */

/* Paleta do caixote: oliva em três tons (tampa clara, corpo,
   sombra), metal cinza dos fechos e contorno quase preto para
   ler no escuro dentro do cone. */
export const ITEM_ART={
  oliveTop:'#5a6b3e',   // tampa (face de cima, pega a luz do cone)
  oliveLid:'#4c5c33',   // moldura rebaixada da tampa
  oliveBody:'#414f2b',  // corpo/frente
  oliveDark:'#2e3a1f',  // sombra, interior da caixa aberta
  oliveLine:'#232d17',  // contorno
  metal:'#9aa3ad',      // fechos
  metalDark:'#565e68',
  brass:'#c9971f',      // placa dourada (referência) / munição
  brassLight:'#e8bc4a',
};

/* Cor da placa frontal da caixa fechada: carrega o conteúdo —
   arma usa a cor da raridade (comum prata, rara azul, lendária
   dourada), suprimento usa a cor do tipo. Forma também codifica
   (cruz/chevron/balas nos itens), então o modo daltônico não
   depende só da cor. */
export function lootPlateColor(crate,rarities){
  if(!crate) return ITEM_ART.brass;
  if(crate.kind==='weapon'){
    const r=rarities&&crate.rarity?rarities[crate.rarity]:null;
    return r?r.color:ITEM_ART.brass;
  }
  if(crate.kind==='medkit') return '#e8eef6';
  if(crate.kind==='armor') return '#22d3ee';
  if(crate.kind==='ammo') return ITEM_ART.brassLight;
  return ITEM_ART.brass; // pontos: dourado como na referência
}

/* Progresso da animação de abertura (0 fechada → 1 aberta):
   a tampa levanta/desloca nos primeiros ~350 ms após abrir.
   Caixa aberta sem carimbo (save/estado antigo) = já aberta. */
export function lootOpenProgress(crate,now){
  if(!crate||!crate.opened) return 0;
  if(typeof crate.openedAt!=='number') return 1;
  const t=(now-crate.openedAt)/350;
  return t<0?0:t>1?1:t;
}
