import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_ART, lootPlateColor, lootOpenProgress } from '../assets/js/render/item-art.js';

const RARITIES={comum:{color:'#9fb2c8'},rara:{color:'#2563eb'},lendaria:{color:'#ffb020'}};

describe('arte dos itens (caixote militar)',()=>{
  it('placa da caixa carrega raridade da arma e cor do suprimento',()=>{
    assert.equal(lootPlateColor({kind:'weapon',rarity:'lendaria'},RARITIES),'#ffb020');
    assert.equal(lootPlateColor({kind:'weapon',rarity:'rara'},RARITIES),'#2563eb');
    assert.equal(lootPlateColor({kind:'weapon',rarity:'comum'},RARITIES),'#9fb2c8');
    assert.equal(lootPlateColor({kind:'medkit'},RARITIES),'#e8eef6');
    assert.equal(lootPlateColor({kind:'armor'},RARITIES),'#22d3ee');
    assert.equal(lootPlateColor({kind:'points'},RARITIES),ITEM_ART.brass);
    assert.equal(lootPlateColor(null,RARITIES),ITEM_ART.brass);
  });
  it('animação de abertura: 0 fechada, sobe em 350ms, aberta antiga = 1',()=>{
    assert.equal(lootOpenProgress({opened:false},1000),0);
    assert.equal(lootOpenProgress({opened:true,openedAt:1000},1000),0);
    assert.equal(lootOpenProgress({opened:true,openedAt:1000},1175),0.5);
    assert.equal(lootOpenProgress({opened:true,openedAt:1000},2000),1);
    assert.equal(lootOpenProgress({opened:true},2000),1);
  });
  it('paleta oliva/metal definida',()=>{
    for(const k of ['oliveTop','oliveBody','oliveDark','metal','brass']) assert.match(ITEM_ART[k],/^#[0-9a-f]{6}$/);
  });
});
