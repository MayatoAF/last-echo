# Paridade dos renderers — Last Echo

O jogo tem **dois renderers** com a mesma API pública. O Pixi (`render/renderer.js`)
é o padrão; o Canvas 2D (`render/renderer2d.js`) assume automaticamente quando o
Pixi não carrega (arquivo local ausente/corrompido) ou o WebGL falha
(`?render=2d` força o fallback para teste).

## API pública (os dois DEVEM expor as 11)

| Função | O que faz |
|---|---|
| `buildWorldCache()` | Rasteriza o cenário estático da missão (paredes, chão, decals) |
| `blitWorldCache()` | Desenha o cache do mundo na tela (recorte da viewport) |
| `draw()` | Frame principal: mundo, agentes, cone/escuridão, HUD de mundo |
| `drawDarkness()` | Escuridão + cones de tiro (só luz difusa, sem linhas) |
| `drawMemoryOutlines()` | Contornos fracos do cenário fora do cone (navegação) |
| `roundRect()` | Utilitário de retângulo arredondado |
| `drawAgent(b)` | Corpo do bot (silhueta por tipo + barra de HP) |
| `drawPlayer()` | Corpo do jogador (sprite assado do herói + arma) |
| `coneSprite(range, half, rgb, peak)` | Sprite de luz do cone (cacheado) |
| `drawConeSprite(g, spr, x, y, range, angle)` | Desenha o sprite do cone rotacionado |
| `drawMinimap()` | Mini-mapa ao vivo no HUD (extração + inimigos vistos) |

## Regras ao mexer num renderer

1. **Função nova na API?** Adicione nos dois e atualize a lista `EXPECTED`
   em `tests/parity.test.mjs` — o teste falha até os dois estarem iguais.
2. **Mudança visual?** Aplique nos dois (cores, tamanhos, posições) ou o
   fallback fica diferente do Pixi e o jogador percebe na troca.
3. **Modo daltônico:** toda cor de status (HP, contorno de bot, alvo,
   minimapa) precisa da variante `settings.colorblind` nos dois.
4. **Sem `PIXI.` no renderer2d.js** e sem `ctx.` direto no renderer.js —
   cada um só usa a sua API de desenho.

## Como verificar

```
node --test tests/*.test.mjs
```

E no navegador: abra com `?render=2d` e compare com o padrão — menu,
missão, pausa e mini-mapa devem ser iguais (só a renderização muda).
