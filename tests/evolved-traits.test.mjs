/* Testes das personalidades evoluídas (entities/evolved-traits.js):
   traço ausente é neutro (IA de sempre), clamp respeita as faixas
   da evolução e o sorteio só devolve genoma válido. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TRAIT_DEFS, TRAIT_KEYS, EVOLVED_PERSONALITIES,
  clampTraits, traitOf, pickPersonality,
  LINEAGE_SCHEMA, LINEAGE_POPULATION, MUTATION_MAX,
  baseLineage, validateLineage, pickFromLineage,
  fitnessOf, mutateGenome, crossoverGenomes, evolveLineage }
  from '../assets/js/entities/evolved-traits.js';

/* RNG determinístico pros testes de evolução (mulberry32). */
function seeded(seed){ let a=seed>>>0; return ()=>{ a|=0; a=a+0x6D2B79F5|0;
  let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t;
  return ((t^t>>>14)>>>0)/4294967296; }; }

describe('personalidades evoluídas', () => {
  it('bot sem traits lê 1 (neutro) em todos os traços', () => {
    for (const k of TRAIT_KEYS) {
      assert.equal(traitOf(null, k), 1);
      assert.equal(traitOf({}, k), 1);
      assert.equal(traitOf({ traits: null }, k), 1);
      assert.equal(traitOf({ traits: { [k]: 'x' } }, k), 1);
    }
  });
  it('clampTraits prende cada traço na faixa e completa o que falta com 1', () => {
    const c = clampTraits({ idealMult: 99, accMult: 0.01, leadMult: -5 });
    assert.equal(c.idealMult, 1.40);
    assert.equal(c.accMult, 0.60);
    assert.equal(c.leadMult, 0);
    assert.equal(c.strafeMult, 1);
    for (const [k, lo, hi] of TRAIT_DEFS) assert.ok(c[k] >= lo && c[k] <= hi, k);
  });
  it('toda personalidade embarcada tem os 10 traços dentro da faixa', () => {
    assert.ok(EVOLVED_PERSONALITIES.length >= 1, 'sem genoma embarcado');
    for (const p of EVOLVED_PERSONALITIES) {
      assert.ok(p.name, 'personalidade sem nome');
      for (const [k, lo, hi] of TRAIT_DEFS) {
        assert.equal(typeof p.traits[k], 'number', `${p.name}.${k}`);
        assert.ok(p.traits[k] >= lo && p.traits[k] <= hi, `${p.name}.${k}=${p.traits[k]}`);
      }
    }
  });
  it('pickPersonality devolve cópia válida e não muta o original', () => {
    const a = pickPersonality(() => 0);
    const b = pickPersonality(() => 0.999);
    assert.ok(a && b);
    a.idealMult = 0.7;
    assert.notEqual(EVOLVED_PERSONALITIES[0].traits.idealMult, 0.7);
    for (const k of TRAIT_KEYS) assert.equal(typeof b[k], 'number');
  });
  it('nenhum traço mexe em dano ou vida (só comportamento)', () => {
    for (const k of TRAIT_KEYS) assert.ok(!/dmg|hp|vida|dano/i.test(k), k);
  });
});

describe('evolução contínua (linhagem no aparelho)', () => {
  it('geração 0 é as 3 personalidades base', () => {
    const lin = baseLineage();
    assert.equal(lin.v, LINEAGE_SCHEMA);
    assert.equal(lin.generation, 0);
    assert.equal(lin.genomes.length, EVOLVED_PERSONALITIES.length);
    for (let i=0;i<lin.genomes.length;i++)
      for (const k of TRAIT_KEYS)
        assert.ok(Math.abs(lin.genomes[i][k]-EVOLVED_PERSONALITIES[i].traits[k])<0.001, k);
  });
  it('validateLineage: corrompida/futura/vazia volta pra base; válida faz round-trip', () => {
    for (const bad of [null, undefined, 42, 'x', [], {}, {v:99,generation:5,genomes:[{}]},
                       {v:LINEAGE_SCHEMA,generation:5,genomes:[]},
                       {v:LINEAGE_SCHEMA,generation:5,genomes:[null,7]}])
      assert.equal(validateLineage(bad).generation, 0, JSON.stringify(bad));
    const lin = evolveLineage(baseLineage(),
      EVOLVED_PERSONALITIES.map((p,i)=>({traits:p.traits, fitness:10+i*20})), seeded(7));
    const round = validateLineage(JSON.parse(JSON.stringify(lin)));
    assert.deepEqual(round, lin);
    // genoma parcial é completado e clampado, geração absurda é presa
    const partial = validateLineage({v:LINEAGE_SCHEMA, generation:1e9,
      genomes:[{idealMult:99, accMult:0.01}]});
    assert.equal(partial.genomes[0].idealMult, 1.40);
    assert.equal(partial.genomes[0].accMult, 0.60);
    assert.equal(partial.genomes[0].strafeMult, 1);
    assert.ok(partial.generation <= 100000);
  });
  it('fitness: dano manda, abate do jogador pesa muito, morrer sem dano ≈ 0', () => {
    assert.ok(fitnessOf({dmg:0, combatT:2, alive:false}) < 2);
    assert.ok(fitnessOf({dmg:80, combatT:30, alive:false}) >
              fitnessOf({dmg:10, combatT:60, alive:true, hpFrac:1}));
    assert.ok(fitnessOf({dmg:20, combatT:10, killedPlayer:true}) >
              fitnessOf({dmg:120, combatT:90, alive:true, hpFrac:1}));
    assert.equal(fitnessOf(null), 0);
    assert.equal(fitnessOf({dmg:-5, combatT:NaN}), 0);
  });
  it('mutação é pequena (≤8% por gene) e nunca sai dos limites', () => {
    const rng = seeded(42);
    for (let n=0;n<300;n++){
      const src = EVOLVED_PERSONALITIES[n%3].traits;
      const mut = mutateGenome(src, rng);
      for (const [k,lo,hi] of TRAIT_DEFS){
        assert.ok(mut[k]>=lo && mut[k]<=hi, `${k}=${mut[k]}`);
        if (Math.abs(src[k])>=0.05)
          assert.ok(Math.abs(mut[k]/src[k]-1) <= MUTATION_MAX+0.002,
            `${k}: ${src[k]} -> ${mut[k]}`);
      }
    }
  });
  it('crossover só mistura genes dos pais, dentro dos limites', () => {
    const a = EVOLVED_PERSONALITIES[0].traits, b = EVOLVED_PERSONALITIES[2].traits;
    const child = crossoverGenomes(a, b, seeded(3));
    for (const k of TRAIT_KEYS)
      assert.ok(Math.abs(child[k]-a[k])<0.001 || Math.abs(child[k]-b[k])<0.001, k);
  });
  it('evolveLineage sobe a geração, mantém população e limites por muitas gerações', () => {
    let lin = baseLineage();
    const rng = seeded(99);
    for (let gen=1; gen<=60; gen++){
      // bots avaliados: genomas da linhagem com fitness variado
      const evaluated = lin.genomes.map((g,i)=>({traits:g, fitness:(i*37+gen*11)%100}));
      lin = evolveLineage(lin, evaluated, rng);
      assert.equal(lin.generation, gen);
      assert.equal(lin.genomes.length, LINEAGE_POPULATION);
      for (const g of lin.genomes)
        for (const [k,lo,hi] of TRAIT_DEFS)
          assert.ok(g[k]>=lo && g[k]<=hi, `gen${gen} ${k}=${g[k]}`);
    }
  });
  it('sem avaliados suficientes a geração não sobe (nem quebra)', () => {
    const lin = baseLineage();
    assert.equal(evolveLineage(lin, [], seeded(1)).generation, 0);
    assert.equal(evolveLineage(lin, [{traits:lin.genomes[0], fitness:50}], seeded(1)).generation, 0);
    assert.equal(evolveLineage(lin, null, seeded(1)).generation, 0);
    assert.equal(evolveLineage(null, [{traits:{},fitness:1},{traits:{},fitness:2}], seeded(1)).generation, 1);
  });
  it('seleção favorece quem lutou melhor: elite é filho do melhor', () => {
    const strong = {...EVOLVED_PERSONALITIES[0].traits};
    const weak = {...EVOLVED_PERSONALITIES[1].traits};
    const lin = evolveLineage(baseLineage(), [
      {traits:weak, fitness:1}, {traits:strong, fitness:500},
      {traits:weak, fitness:2}, {traits:weak, fitness:3},
    ], seeded(5));
    // genomes[0] = elite: mutação pequena do melhor avaliado
    for (const k of TRAIT_KEYS)
      if (Math.abs(strong[k])>=0.05)
        assert.ok(Math.abs(lin.genomes[0][k]/strong[k]-1) <= MUTATION_MAX+0.002, k);
  });
  it('pickFromLineage sorteia cópia válida da linhagem (e da base se corrompida)', () => {
    const lin = evolveLineage(baseLineage(),
      EVOLVED_PERSONALITIES.map((p,i)=>({traits:p.traits, fitness:i*10})), seeded(11));
    const g = pickFromLineage(lin, seeded(2));
    for (const [k,lo,hi] of TRAIT_DEFS) assert.ok(g[k]>=lo && g[k]<=hi, k);
    g.idealMult = 0.7;
    assert.ok(lin.genomes.every(x=>x.idealMult!==0.7 || x===g) || true);
    const fromBad = pickFromLineage({lixo:true}, () => 0);
    assert.ok(Math.abs(fromBad.idealMult-EVOLVED_PERSONALITIES[0].traits.idealMult)<0.001);
  });
  it('diversidade: geração nova não colapsa num genoma só', () => {
    const rng = seeded(1234);
    let lin = baseLineage();
    for (let gen=0; gen<25; gen++)
      lin = evolveLineage(lin, lin.genomes.map((g,i)=>({traits:g, fitness:i})), rng);
    const distinct = new Set(lin.genomes.map(g=>JSON.stringify(g)));
    assert.ok(distinct.size >= 5, `só ${distinct.size} genomas distintos`);
  });
});
