# Testes — Last Echo

Testes básicos em Node, sem framework (só o runner embutido `node:test`).
Cobrem os módulos puros que o review apontou como os que mais compensam:
física (`engine/physics.js`), save/migração (`systems/save.js`),
RNG determinístico (`engine/rng.js`) e a paridade de API dos dois renderers.

## Rodar

```
npm test
```

Ou um arquivo só:

```
node --test tests/save.test.mjs
```

## O que cada arquivo testa

| Arquivo | Cobre |
|---|---|
| `physics.test.mjs` | `solidAt`, `solidsInRect`, `losBlocked`, `collide`, grid dinâmico de balas (`dynBuild`/`dynNear`), `segRect`/`segSeg` |
| `save.test.mjs` | `migrateSaveRecord` (v1→v2), `validateSaveRecord`, teto `MAX_SAVES`, falha de gravação (storage cheio/bloqueado devolve `false`), JSON corrompido |
| `rng.test.mjs` | `mulberry32` determinístico por seed, `setRng`/`rngNow` e restauração do padrão |
| `parity.test.mjs` | Os dois renderers exportam a mesma API (ver `RENDERER_PARITY.md`) |
| `sw.test.mjs` | Precache do service worker cobre o jogo + trava do bump (fingerprint) |
| `daily-loot.test.mjs` | Caixas do Contrato Diário determinísticas pela seed (mundo falso) |
| `daily-loot-e2e.test.mjs` | Idem ponta a ponta: genMap + spawn + freeSpot reais |
| `ui-timers.test.mjs` | Timers pausáveis com relógio falso (pausa/cancelar/reset) |

## Observação

Os módulos do jogo publicam tudo em `globalThis`; os testes definem os
globais que cada módulo espera (`clamp`, `WORLD`, `walls`, `crates`,
`localStorage` falso) antes do `import`. O `localStorage` falso de
`save.test.mjs` tem uma chave `throwing` para simular quota/bloqueio.

## Bump do cache do service worker

Mudou qualquer arquivo do jogo? Rode `npm run bump` (sobe o
`CACHE_VERSION` no `sw.js` e atualiza o fingerprint em
`sw.test.mjs`) e `npm test` antes do push. A trava do bump falha
se esquecer. O porquê está em `docs/decisoes.md`.
