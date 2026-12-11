# Decisões e o "porquê" — Last Echo

Este arquivo guarda o raciocínio por trás das partes não óbvias do
código. No código fica só o essencial, com referência para cá.
Nada aqui é necessário para rodar o jogo.

## Timers pausáveis (`engine/ui-timers.js`)

Banner, killfeed, indicador de direção do dano e vinheta de dano são
feedback visual com prazo (`setTimeout`). Sem segurar esses timers,
eles venciam durante a pausa: o banner sumia, o item do feed era
removido e o indicador apagava com o jogo parado — ao retomar, o
feedback já tinha ido embora. `pauseGame()` segura o tempo
**restante** de cada um e `resumeGame()` rearma com o que faltava;
fora da pausa, o comportamento é idêntico (mesmos prazos).

Os dois timers de **gameplay** com prazo — spawn do boss (1.400 ms
após limpar a área) e game over do terminal destruído (650 ms) —
passam pelo mesmo mecanismo: antes eles checavam `state==='play'`
ao vencer, então pausar dentro da janela fazia o evento nunca
acontecer (boss não nascia / tela de derrota não abria). Segurados
na pausa, disparam com o tempo restante ao retomar. Na troca de
tela/missão eles são **cancelados** (`reset`), nunca rearmados: um
timer segurado não pode disparar na missão seguinte. As guardas de
estado/fase continuam dentro do callback: se algo mudou de verdade
(missão terminou por outro caminho), o evento não dispara — mas
pausar não o perde mais.

Histórico do desenho: a primeira versão vivia em `jogo.js` com uma
lista manual de timers (`_allUiTimers()`) — timer novo esquecido
ali venceria durante a pausa, o bug que o mecanismo existe para
evitar — e `_cancelUiTimer` só limpava timers armados, então um
timer cancelado durante a pausa (já segurado) seria rearmado e
dispararia ao retomar. Na 3ª revisão o mecanismo virou registro
único em `engine/ui-timers.js`: todo timer criado se registra
sozinho, cancelar marca o timer como cancelado (`fn=null`), e o
relógio é injetável para teste em Node sem DOM
(`tests/ui-timers.test.mjs`). Timers de som não passam por aqui.

## Service worker e a trava do bump (`sw.js`)

O `sw.js` vive na **raiz** do repo: um SW em `assets/` não
controlaria o escopo do app no GitHub Pages, que não envia o header
`Service-Worker-Allowed`. Sem SW o jogo funciona igual (só sem
offline) — o registro é opcional e falha silenciosamente.

Estratégia: `index.html`/navegação em **network-first** (o HTML é o
que aponta para os arquivos atuais; online sempre fresco, offline
cai no cache); assets do jogo em **cache-first** com fallback para
rede (o que vier da rede entra no cache); resto (cross-origin) não
é interceptado.

Como nunca servir cache velho após um deploy: o nome do cache leva
o `CACHE_VERSION`; na ativação, caches com outro nome são apagados;
o registro em `index.html` chama `registration.update()` a cada
carga (sem isso o navegador só checaria o `sw.js` 1x a cada 24h);
`skipWaiting` + `clients.claim` fazem o SW novo assumir rápido — a
página já aberta continua rodando o JS que já carregou (sem
recarregar no meio do jogo) e a próxima carga pega os arquivos
novos.

O bump é obrigatório a cada push que mudar qualquer arquivo do
jogo, e esquecer é o clássico "não mudou nada". A trava: o teste de
fingerprint em `tests/sw.test.mjs` calcula o sha256 de todos os
arquivos do precache e **falha** se o conteúdo mudou sem bump +
fingerprint registrado. Procedimento: `npm run bump` (sobe o
`CACHE_VERSION` e atualiza o fingerprint de uma vez), depois
`npm test` e só então o push.

## Fontes embutidas em base64 (`assets/css/fonts.css`)

Chakra Petch 500/600/700 e Inter 400–700 (fonte variável), subset
**latin** apenas — pt-BR inteiro (ã, õ, ç e acentos) está em
U+0000-00FF; o `latin-ext` foi removido na 3ª revisão por ser peso
sem uso (~150 KB de CSS). As fontes vão embutidas em base64
(data URI) porque o push para o GitHub é feito via API com
snapshot somente UTF-8, que rejeita arquivos binários `.woff2`
soltos; embutidas, entram no cache do service worker e o jogo não
faz nenhuma requisição externa (offline de verdade). Ficam em
`fonts.css` separado para o CSS do jogo não carregar as fontes
junto. Fallbacks de sistema continuam nas declarações
`font-family`. Para voltar a arquivos soltos: trocar cada data URI
por `url(../fonts/<arquivo>.woff2)`, recriar os arquivos,
adicioná-los ao precache do `sw.js` e rodar `npm run bump`.

## Renderer PixiJS + fallback Canvas 2D (`render/renderer.js`)

Pipeline em PixiJS v8 (WebGL), com a mesma API pública do renderer
Canvas 2D original (`buildWorldCache`, `blitWorldCache`, `draw`,
`drawDarkness`, `drawMemoryOutlines`, `roundRect`, `drawAgent`,
`drawPlayer`, `coneSprite`, `drawConeSprite`, `drawMinimap`) e as
mesmas assinaturas — `jogo.js`/`loop.js`/`telas.js` não mudam.

Por dentro: chão/paredes continuam rasterizados **uma vez** por
missão no canvas 2d (`buildWorldCache`, código original) e viram
Sprite Pixi via `PIXI.Texture.from(canvas)` — idem o memoryCache.
Corpos de herói/bot/arma continuam assados em canvas 2d
(`heroes.js`, `paintWeapon`) e viram texturas de Sprite; só as
partes animadas (botas, braços, anéis, textos) são redesenhadas
por frame, num Graphics por categoria ou pool de objetos — nada de
Sprite/Text/Graphics novo no hot path. A escuridão + cones deixam
de ser o canvas `dark` com destination-out: são uma RenderTexture
atualizada por frame (retângulo escuro + sprites de cone/blob com
blend ERASE), mais luzes com blend ADD/OVERLAY (cone quente,
clarão do visor, laser do boss). `drawMinimap()` continua Canvas
2d no `#minimap`. Sem ticker do Pixi: `loop.js` continua dono do
frame; `draw()` termina com `app.renderer.render(app.stage)`.

Detalhe do canvas: `dados.js` já chama `cv.getContext('2d')` no
`#game` na carga — um canvas não pode ter contexto 2d **e** WebGL
ao mesmo tempo. Por isso `ensurePixi()` **troca** o elemento
`#game` por um canvas novo com o mesmo id, no mesmo lugar dentro
de `#stage` (os listeners de `controls.js` ficam em `#stage`,
então nada muda para o input; o fundo do menu continua `#04060a`).
É a única forma de usar o canvas `#game` com WebGL sem tocar em
`dados.js`.

Fallback: o Pixi depende de WebGL. No visualizador de arquivos do
celular (e em qualquer WebView sem WebGL) o `app.init()` rejeita —
e, sem fallback, `draw()` retornava para sempre com a tela preta e
só o HUD em DOM por cima (o jogo em si continuava rodando). Por
isso o renderer 2D original vive em `renderer2d.js` e assume
automaticamente quando: (a) o init do Pixi falha; (b) o init não
completa em ~2,5s de jogo; (c) o render lança exceção; (d) a URL
tem `?render=2d` (força o 2D). A volta é restaurar o canvas
`#game` **original** (o ctx 2d de `dados.js` continua amarrado a
ele — `resize()` e `drawMenuBg` voltam a funcionar sem tocar em
nenhum outro arquivo) e entregar a API pública ao renderer 2d via
`globalThis`. O Pixi em si é carregado por import dinâmico
(`render/pixi-loader.js`) do arquivo local em `assets/vendor/` —
o import estático antigo derrubava o grafo inteiro de módulos se a
CDN falhasse; aqui a falha vira rejeição tratável e o fallback 2D
assume.

## Heróis vetoriais com sprite baking (`render/heroes.js`)

O jogo desenhava o jogador primitiva por primitiva a cada frame
(`drawPlayer`) e de novo, diferente, na miniatura do carrossel
(`drawHeroThumb`) — duas versões do mesmo corpo para manter. Agora
há **uma** função, `paintOperatorBody(g, heroKey, pal)`, que
desenha tronco, ombreiras, mochila/propulsores, capacete e visor
de cada herói num mini-canvas offscreen de 96x96, **uma vez** por
herói/paleta (`heroSprite`). No loop, `drawPlayer()` só dá
`drawImage` do sprite pronto; o carrossel usa o mesmo sprite.
Nada de gradiente/shadowBlur por frame no loop — a mesma filosofia
do `coneSpriteCache`: o custo pesado acontece no bake, e o frame
quente fica só com `drawImage` + as partes animadas (botas,
braços/arma, efeitos) desenhadas por cima.

Os sprites de imagem (.webp) **não** voltam: tudo aqui é vetor em
canvas, como o resto do jogo (o experimento de sprites de imagem
foi descartado — imagem estática girando com a mira vira "papelão
girando" e nunca apareceu no celular). O corpo não gira como
imagem estática — é um sprite vetorial do tronco/capacete, e as
pernas (botas) e a arma continuam vivas por cima, em camadas
separadas. `heroSprite()` continua retornando `{img}` canvas (o
carrossel em `telas.js` depende disso) e `heroTexture()` expõe o
mesmo bake como `PIXI.Texture` para o renderer usar como Sprite.

## Store (`store.js`)

O estado compartilhado do jogo vive no objeto exportado `game` — e
em nenhum outro lugar. Cada módulo importa `{ game }` e lê/escreve
`game.X`; os módulos donos inicializam seus campos na carga
(`dados.js`: W/H/DPR/settings e progressão; `jogo.js`:
WORLD/state/jogador/bots/...; `mapa.js`: mapa e loot;
`controls.js`: input; `physics.js`: solidsCache).

O que **continua** em `globalThis` (API pública deliberada): o
objeto `game` (depuração no console e ferramentas de teste) e as
**funções** dos módulos (publicadas por cada módulo no seu
`Object.assign` final), porque converter todas as chamadas entre
módulos para imports quebraria as dependências circulares
`jogo.js` <-> `telas.js`. O que não existe mais em `globalThis`:
nenhum campo de estado solto (state, player, bots, mission,
settings, ...).

## Sala trancada + Keycard (`mapa.js`)

Uma sala fechada (320x240) nasce num canto livre do mapa
procedural, com uma única porta bloqueada. As paredes da sala
carregam `locked:true`: o BFS de conectividade nunca as remove (a
sala é propositalmente inalcançável por dentro) e o `freeSpot`
nunca gera nada dentro dela. A porta é uma parede comum em
`walls`, desenhada dourada com 🔒 pelo renderer; ao abater o
portador do Keycard, `unlockKeycardDoor()` remove a porta das
paredes, reconstrói o grid espacial e o cache do cenário, e faz
aparecer o loot garantido dentro da sala. Se nenhum canto livre
existir (mapa muito denso), a sala simplesmente não nasce e o
mecanismo fica inativo naquela missão. A sala nasce depois da
estrutura central e antes das caixas, para que o `rectFree` já
leve as paredes dela em conta e nenhuma caixa nasça na porta.

## Mini-mapa ao vivo (`drawMinimap`, nos dois renderers)

Canvas pequeno (`#minimap`) no canto superior esquerdo do HUD,
redesenhado no intervalo do HUD (200ms, em `updateHUD`) — não por
frame, para não custar performance. Translúcido (fundo .55 +
paredes e marcadores com alpha reduzido) e `pointer-events:none`
(CSS): não atrapalha o jogo nem os controles de toque.

Regra de visão — **nada** de revelar patrulha: um inimigo só ganha
marcador depois que o jogador já o enxergou (`enemyInView`:
dentro do cone, sem parede/vapor no meio). O marcador tem memória
curta (~6s após a última vez visto, apagando aos poucos) e some
sozinho. A extração só aparece quando já existe
(`openExtraction`, depois do objetivo/boss). Mostra também o
jogador (ponto verde + risca da direção da mira),
paredes/caixas simplificadas e o objetivo da missão (refém,
terminal, itens de coleta). Funciona em campanha, Contrato
Diário e Sobrevivência — em sobrevivência não há extração nem
objetivo, então só aparecem jogador, paredes e inimigos vistos.

## Oclusão da luz do cone (`visibilityPolygon`, physics.js)

A luz do cone atravessava paredes e caixotes (relato jogando no
celular): o sprite difuso era apagado da escuridão sem recorte.
Agora cada cone — e o brilho curto ao redor do agente, jogador e
bots — é recortado por um polígono de visibilidade calculado por
raycasting aos vértices dos sólidos próximos (grid espacial, só
quem está no alcance). O raio para na face da frente do sólido,
com penetração mínima (~1,5px) só para a superfície receber luz
suave: o interior da parede/caixote não acende como chão, e a
sombra começa atrás do objeto. No Pixi o recorte é máscara
(Graphics em pool, sem textura nova por frame — o churn de sprite
do cone continua proibido); máscaras não usadas no frame são
apagadas e escondidas, porque uma máscara desanexada (ex.: bot
que morreu) pode voltar a ser desenhada como polígono branco.
No fallback 2D é `clip()` no canvas da escuridão. O tingimento
quente do cone usa o mesmo polígono.
Bots fora da tela são pulados (visual idêntico). Custo medido:
~36µs por cone em mapa denso (Node), buffers reutilizados.

## IA de esquadrão (squad-ai.js + bot-ai.js)

Três camadas, só para bots comuns (bosses mantêm comportamento
próprio). A lógica pura vive em `entities/squad-ai.js` (testável em
Node, sem DOM/store); a ligação — tick de decisão a cada 150ms,
observação do jogador, eventos — vive em `bot-ai.js`, e o estado
da missão em `game.ai`, zerado a cada `spawnMission`.

1. **Comunicação sem telepatia.** Quem vê o jogador relata por
   rádio: a entrega tem atraso (300–900ms conforme a dificuldade),
   alcance limitado (430–710px a partir de quem relatou) e a
   informação expira (6–9s). Tiro ouvido gera investigação na
   posição aproximada (erro conforme a dificuldade; silenciador
   continua reduzindo o raio de audição). Morte alerta vizinhos —
   abate silencioso só denuncia o corpo para quem está bem perto.
   Sem visão, o bot persegue a última posição conhecida, não o
   jogador real: dá para despistar.
2. **Grupos e formações.** Bots alertas próximos formam esquadrão
   com papéis pelo tipo de arma (mesmo critério visual do
   renderer): tanque na frente, rush flanqueando em lados opostos
   (pinça), atirador atrás segurando posição, padrão nos flancos.
   Avanço por cobertura alterna quem pressiona e quem segura
   atirando; grupo perdendo (vida média baixa ou mortes recentes)
   recua junto para reagrupar, com cooldown. Separação suave
   evita empilhamento; `steerAround`/colisão continuam valendo.
3. **Aprendizado na missão, com teto.** Só observa hábitos quando
   os bots têm conhecimento do jogador (viram/ouviram): camping
   (tempo na mesma área) abre a pinça e pressiona o ponto;
   rolamento frequente vira mira antecipada na direção do
   rolamento; arma curta conhecida afasta quem não é tanque; fuga
   repetida pela mesma direção gera um interceptador cortando o
   caminho. Contadores decaem com o tempo e zeram na missão
   seguinte (na Sobrevivência persistem entre ondas da mesma
   partida). Avisos no feed quando uma adaptação liga.

A dificuldade escala inteligência (rádio, coordenação, velocidade
de aprendizado) — nunca dano/vida base. Decisões rodam no tick
espaçado; movimento e tiro continuam por frame lendo `b.ai`.

## Progressão e heróis — Frente 1 (hero-rules.js)

Dois heróis novos fecham o elenco de 6: **Furtivo** (nível 6) e
**Engenheiro** (nível 8). A lógica pura das regras vive em
`assets/js/systems/hero-rules.js` (testável em Node, como
squad-ai.js); `dados.js` guarda números/descrições e `jogo.js` /
`bot-ai.js` ligam ao campo.

- **Furtivo**: passiva de audição — tiros ouvidos a ×0,55 da distância
  (multiplica com o silenciador: 620 → 341, com silenciador ≈136) e
  passos a metade do raio. Passos do jogador passaram a fazer
  barulho para todos os heróis (raio curto de 130, metade mirando
  fechado; rolamento um pouco mais), porque a passiva precisava valer
  para tiros E passos — quem ouve investiga a área aproximada e
  relata por rádio, como já acontecia com tiros. Habilidade
  **Camuflagem** (18s): 3,5s invisível para bots comuns (só enxergam
  a <110px, mesma regra da Fantasma), quebrando o contato do
  esquadrão — relatos de rádio pendentes são descartados, a
  informação (intel) some e quem estava em combate investiga o ponto
  onde ele sumiu. Atirar quebra a camuflagem (o tiro automático
  continua valendo: mirar num bot camuflado atira e revela). Boss não
  é enganado.
- **Engenheiro**: habilidade **Torreta Sentinela** (20s) em vez de
  drone — a torreta é uma entidade estática única (sem pathfinding,
  sem churn de sprite/textura: um Graphics reutilizado em cada
  renderer, projéteis do pool, aquisição de alvo em tick de 120ms),
  enquanto um drone exigiria navegação/colisão próprias. Dura 12s,
  alcance 380, 12 de dano a cada 420ms no inimigo mais próximo com
  linha de visão; uma por vez (reusar reposiciona). O tiro dela faz
  barulho na posição dela (bots investigam a torreta), conta para
  pontos/XP, mas não entra na precisão do jogador nem vira abate
  silencioso; contra o boss a fonte é "torreta" (quebra a conquista
  Só de Escopeta, como qualquer outra fonte).
- **Passivas com regra** dos 4 originais: Operador corta 1,5s da
  recarga da granada a cada abate; Flecha conclui a recarga ao rolar
  (os outros cancelam, como sempre); Muralha regenera o colete até
  40 (o inicial dele — kit continua levando a 100) parado há 1,5s e
  sem tomar dano há 4s, bloqueado pelo modificador Sem Colete; Lince
  marca inimigos dentro do cone com losango duplo em volta do corpo
  (forma além de cor; âmbar no modo daltônico), valendo 2,5s após o
  inimigo sair do cone. Nenhum número dos heróis atuais foi
  rebalanceado — as regras são adições, e a medição abaixo existe
  para decidir ajustes futuros com dado.
- **Aprimoramento de habilidade**: quinta trilha comprável com pontos
  (desbloqueia no nível 5, teto 3, custo 1 ponto como as outras):
  recarga da habilidade −12% e efeito +15% por nível (duração, dano
  da granada/torreta, raio/atordoamento do EMP). Aparece onde os
  upgrades já aparecem (Novo Jogo, Missão Cumprida, pausa) e persiste
  no save; save antigo sem o campo abre com nível 0 (schema continua
  v2, sem migração).
- **Estatísticas por herói** (medição local): missões jogadas,
  concluídas, mortes e tempo por herói, em `settings.heroStats`
  (fora do save de campanha, como conquistas e recorde da
  Sobrevivência), exibidas na ficha do carrossel. Conta: jogada a
  cada partida iniciada (ondas da Sobrevivência não contam de novo;
  reiniciar conta nova tentativa); concluída ao extrair; morte só
  quando o jogador morre (terminal destruído não conta); tempo em
  jogo somado ao vivo e gravado a cada ~5s e ao encerrar — sair para
  o menu no meio mantém jogada+tempo, sem concluir nem morrer. No
  Contrato Diário conta o herói do dia.
- **Contrato Diário**: os 6 heróis entram no sorteio. Se o herói do
  dia estiver bloqueado na campanha, ele vale só no contrato (regra
  que já existia) e não desbloqueia na campanha. Mapa, arma,
  modificador e loot seguem a mesma seed; só o mapeamento do herói
  do dia mudou (hash % 6 em vez de % 4).
