# Créditos e procedência — Last Echo

Livro-razão de tudo de terceiro que entrou no jogo. Ao adicionar
arte, áudio, fonte, código ou ideia de fora, registrar aqui e na
seção Créditos da tela Sobre (index.html).

## Código e ferramentas vendorizados

| O quê | Autor | Licença | Onde |
|---|---|---|---|
| PixiJS v8.23.0 (renderer WebGL) | PixiJS contributors | MIT | `assets/vendor/pixi.min.mjs` |
| Walzer (motor de música) | Dominik Scholz | MIT | `assets/vendor/walzer/` |
| uzu-drumkit (samples de bateria do Walzer) | — | Unlicense | `assets/vendor/walzer/audio/` |
| plinkfx (efeitos sonoros como código) | Maximilian Feix | MIT (código), CC0 (sons) | `assets/vendor/plinkfx/` |

## Arte gerada com ferramenta de terceiro

| O quê | Ferramenta | Licença | Onde |
|---|---|---|---|
| Efeitos pixel (explosão, fumaça, brilho, poeira) | Pixelbolt (PixelForge contributors) | MIT | folhas em base64 em `assets/js/render/fx-sprites.js` |

## Fontes

| Fonte | Licença |
|---|---|
| Chakra Petch | SIL Open Font License 1.1 |
| Inter | SIL Open Font License 1.1 |

Embutidas em base64 em `assets/css/fonts.css`.

## Ideias estudadas, implementação própria

Nenhum código copiado; desenho estudado e reimplementado:

- **game-dna** (David Chen, MIT) — medidor de suspeita, checker de
  telegraph mínimo, isca sonora, zonas de sombra.
- **overrun** (Mohammad Mahdi Mortazavi, Apache-2.0) — flow field
  de navegação, histerese de ordem, dead reckoning, kite em arco.
- **make-it-juicy** (James Du, MIT) — auditoria de game feel que
  apontou hit-stop e squash.
- **game-balance-audit** (Chugli Games, MIT) — auditoria de
  balanceamento por simulação, fora do jogo.
- **threejs-procedural-dungeon** (Majid Manzarpour, MIT) — salas com
  papéis por grafo; adaptado aos papéis das áreas do mapa.
- **steel-siege** (STEEL SIEGE contributors, MIT) — cobertura
  destrutível; caixotes quebráveis, paredes indestrutíveis.
- **web-haptics** (Lochie Axon, MIT) — vocabulário de padrões de
  vibração com intensidade simulada.
- **game-dna** (acima) também — minimapa que se preenche explorando.
- **glitchless** (The Glitchless authors, MIT) — diagnóstico por
  percentis de frame e travadas com contexto, versão local sem rede.
- **engagefully** (MIT) — desenho de input unificado estudado para
  o suporte a controle físico, implementação própria.
- **bitwise-quest** (Francisco Rivero, MIT) — backup de save com
  magic, versão e checksum, implementação própria em JSON.
- **xuner-armor** (kocredaka, sem licença — só estudo) — fórmula de
  liderança de mira, implementada com fator parcial próprio.
- **sand_stratagem** (aansensei, sem licença — só estudo) — moral de
  esquadrão em dois estágios com freios, implementação própria.
- **neuro-tanks** (chri-loco, MIT) — método de evolução offline de
  comportamento (fitness com punição forte, currículo com rehearsal,
  avaliação em arenas nunca vistas) aplicado a traços de
  personalidade dos bots, implementação própria em
  `entities/evolved-traits.js` + harness fora do jogo.

## O jogo

Last Echo é de Mayato, licença MIT. Recriação para um jogador
inspirada em Bullet Echo, sem afiliação.
