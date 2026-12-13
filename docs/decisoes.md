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

## Arquétipos de bot e escala de missão — Frente 2 (archetypes.js)

Antes, todo bot comum tinha o mesmo corpo (vida 55–85, raio 15,
velocidade 105–130) e o "tipo" era só silhueta/cor pela arma; a
dificuldade escalava linear na vida (1 + missão×0,06) e no total
(4+2×missão, teto 16). Agora a lógica pura vive em
`assets/js/entities/archetypes.js` (testável em Node, como
squad-ai.js): arquétipo define corpo/arma/comportamento base, o
papel do esquadrão continua valendo por cima, e a dificuldade
cresce mais pela **composição** do que pela vida.

### Os 6 arquétipos (números base, antes de dificuldade/missão)

| Arquétipo | Vida | Veloc. | Raio | Arma | Ideal | Papel |
|---|---|---|---|---|---|---|
| Padrão | 60–80 | 108–128 | 15 | pistola/SMG/fuzil/duplas (lançador da missão 6) | 280 | padrão |
| Rusher | 38–50 | 158–178 | 13 | escopeta | 120 | rush (pinça) |
| Atirador | 48–62 | 100–118 | 14 | DMR | 460 | atirador (segura atrás) |
| Pesado | 175–215 | 72–86 | 19 | fuzil (lançador às vezes da missão 7) | 230 | tanque (frente) |
| Granadeiro | 58–74 | 102–120 | 15 | fuzil + granada | 340 | padrão (atrás da linha) |
| Suporte | 62–78 | 108–126 | 15 | pistola (SMG da missão 5) | 330 | padrão (atrás da linha) |

- **Mapeamento arquétipo→papel**: pesado=tanque, rusher=rush,
  atirador=atirador, padrão/granadeiro/suporte=padrão (flancos
  internos; granadeiro/suporte com ideal 330–340 ficam atrás).
  Pinça, cobertura, recuo e aprendizado intactos; interceptador de
  fuga é rusher/padrão (granadeiro/suporte não cortam caminho).
  Aprendizado de arma curta afasta pouco rusher/pesado
  (`shortAdapt` 40/45 contra 130 do padrão): o trabalho deles é
  perto. Bot sem arquétipo (legado/teste) usa o critério antigo
  pela arma.
- **Rusher** cola (ideal 120, recuo radial fraco) e morre com
  2 tiros de pistola. Teto de velocidade de bot comum em 210:
  rusher × Fantasma × "Bots acelerados" passaria do jogador (235).
- **Atirador** recua forte (radial −1,15, inclusive segurando
  posição em esquadrão) para manter os ~460px da DMR.
- **Pesado** é a ameaça de frente: 2,5× a vida do padrão, devagar
  e grande — o alvo que segura o cone enquanto o resto flanqueia.
- **Granadeiro**: granada **telegrafada**, nunca surpresa. Vendo o
  jogador a 220–500px e fora de cooldown, ele para por 900ms com o
  círculo de impacto visível no ponto **travado** no início da
  preparação (aviso no feed + som), depois a granada voa ~550ms até
  lá: dano 34 (×dificuldade) em raio 92 — menos que a do Titã
  (38/105). Cooldown próprio de 6,5s, primeiro lançamento só após
  2,8–4,6s, **uma preparação por vez no mapa**, e EMP/camuflagem
  cancelam a preparação. Ficar parado pune; sair do círculo sempre
  escapa. Reusa `game.grenades`/`explodeAt` (voo em arco até o
  ponto, sem pool novo — volume é baixíssimo).
- **Suporte** integra com o rádio sem telepatia: relatos dele têm
  45% do atraso e 45% mais alcance (a partir dele, como qualquer
  relato), ele relata com throttle menor (550ms) e **repete uma
  única vez** o relato que chega nele para os aliados ao redor
  (confiança ×0,9; relato repetido não repete de novo). Quem está
  longe continua sem saber de nada.
- **Visual** (dois renderers, mesmo desenho): cor + silhueta +
  marcador de forma por arquétipo — pesado vermelho/quadrado/placa,
  rusher âmbar/divisas/listras, atirador ciano/triângulo/estreito,
  padrão rosa/losango, granadeiro laranja/círculo+canistros nas
  costas, suporte índigo/cruz+antena (verde-lima no daltonismo).
  Texturas de corpo continuam assadas e cacheadas por
  tipo/variante/raio — nenhum sprite por frame.
- Drop continua sendo a arma do bot — agora coerente com o
  arquétipo (rusher dropa escopeta, atirador DMR etc.). Abate
  silencioso, marca do Lince, camuflagem do Furtivo e torreta do
  Engenheiro funcionam contra todos (nenhuma regra especial).

### Curva de composição (campanha)

Arquétipos entram um por vez, sem parede; a vida escala mais suave
que o linear antigo (`1 + min(missão−1,12)×0,035 + …`: missão 10 =
1,32 contra 1,60 antes), porque a composição já endurece a missão.

**v30 — mais inimigos para o mapa maior:** a curva original
(5→16 bots, teto 16) foi desenhada para o mapa pequeno; com as
3 áreas da v29, a missão 1 espalhava [2,2,1] bots e a área atual
parecia vazia (feedback do jogador: "pouquíssimos inimigos").
Totais quase dobraram (9→27, teto 32 da missão 15 em diante) sem
inflar vida/dano — quantidade, não inflação. Como o portão só abre
ao limpar a área, o simultâneo ativo é ~40% do total (missão 10:
área 0 com 11 bots, 16 selados patrulhando atrás dos portões).
Tetos dos especiais subiram junto (pesado/granadeiro ≤4, suporte
≤3) para o aumento não virar só bot padrão.

| Missão | Total | Composição (padrão/rusher/atirador/pesado/granadeiro/suporte) | Áreas ~40/35/25 | Vida × |
|---|---|---|---|---|
| 1 | 9 | 6/3/–/–/–/– | 4/3/2 | 1,00 |
| 2 | 11 | 6/3/2/–/–/– | 4/4/3 | 1,04 |
| 3 | 13 | 6/4/2/–/–/1 | 5/5/3 | 1,07 |
| 4 | 15 | 6/4/2/1/–/2 | 6/5/4 | 1,11 |
| 5 | 17 | 6/4/3/1/1/2 | 7/6/4 | 1,14 |
| 6 | 19 | 6/5/3/2/1/2 | 8/7/4 | 1,18 |
| 7 | 21 | 6/6/3/2/2/2 | 8/7/6 | 1,21 |
| 8 | 23 | 6/6/4/2/2/3 | 9/8/6 | 1,25 |
| 9 | 25 | 6/7/4/3/2/3 | 10/9/6 | 1,28 |
| 10 | 27 | 7/7/4/3/3/3 | 11/9/7 | 1,32 |
| 11–15 | 28–32 | +1/missão (rusher/atirador/pesado/granadeiro em rodízio) | — | 1,35–1,48 |
| 16+ | 32 | teto; só a vida escala | 13/11/8 | 1,50+ |

A lista é embaralhada no spawn (o pesado não nasce sempre no mesmo
lugar da fila). Reforços da Defesa de ponto: 4 bots sem
pesado/granadeiro (atirador entra da missão 4) — o terminal já é o
alvo.

### Sobrevivência e Contrato Diário

- **Sobrevivência**: mesma composição (onda w ≈ missão w) com total
  maior — alvo `min(9+(w−1)×3, 32)` (onda 1 = missão 1, 9 bots;
  onda 5 = 21 + boss; trava em 32 da onda 9). Reforços rodiziam
  padrão/rusher/atirador/suporte respeitando a entrada gradual
  (suporte ≤3); boss a cada 5 ondas como sempre. Vida da onda mais
  suave: `1+(w−1)×0,055` até a onda 10 (antes 1+w×0,09).
- **Contrato Diário**: composição de "missão 2" (11 bots, já com
  atirador) sorteada com a seed do dia (`seed + '-bots'`): mesmos
  inimigos para todo mundo, junto de mapa/herói/arma/loot. Textos
  do menu/feed atualizados para dizer isso.

## Bosses: variante por ciclo, fase 2 e telegráfia — Frente 3 (bosses.js)

Antes, os 5 bosses só ganhavam vida ao repetir (0,85 + missão×0,14),
a fase 2 era só +25% de velocidade com habilidades mais frequentes, e
só a Fantasma (laser) e o Bruto (banner da investida) avisavam o
golpe forte — Víbora (dash instantâneo) e Titã (granadas sem círculo)
batiam sem telegráfia. A lógica pura vive em
`assets/js/entities/bosses.js` (testável em Node, como archetypes.js);
`bot-ai.js` liga ao campo, `jogo.js` guarda as poças de veneno e os
projéteis do leque, e os dois renderers desenham o mesmo padrão.

### Telegráfia padronizada (a regra nova)

**Golpe forte sem telegráfia não existe.** Todo golpe forte passa
por `startBossTele()`: o boss para, a área de impacto fica desenhada
**depois da escuridão** (como o laser da Fantasma — aviso escondido
no escuro não é aviso), no mesmo padrão visual para todos: área
vermelha pulsante + anel âmbar que fecha conforme o tempo acaba
(borda âmbar e anel branco no daltonismo), com feed + som de aviso.
A posição/direção trava no início: sair da área sempre escapa, rolar
também. Duração mínima de 750ms (a maioria 850–1000ms) — o rolamento
dura 0,34s. EMP durante a telegráfia cancela o golpe; pausar segura
o tempo restante (o timer anda no `dt` do update, como o spawn do
boss). Habilidades defensivas (camuflagem, escudo) não são golpe e
continuam instantâneas; o tiro normal da arma segue a regra do cone.
Uma trava de ação (900ms após cada golpe) impede empilhar telegráfias.

| Boss | Golpe base telegrafado | Aviso |
|---|---|---|
| Bruto | Investida | Retângulo travado, 850ms (antes: só banner, instantânea) |
| Fantasma | Tiro de DMR | Laser travado, 1000ms (como sempre) + anel de tempo |
| Juggernaut | — (escudo é defesa) | Golpes fortes dele são variante/fase 2, abaixo |
| Víbora | Dash + rajada | Círculo de pouso + linha, 750ms (antes: instantâneo) |
| Titã | Granadas | Círculos de impacto, 900ms + voo de 550ms (antes: sem círculo) |

### Variante por ciclo (missão 6+)

Ciclo = ⌊(missão−1)/5⌋+1. No ciclo 2 cada boss volta com habilidade
nova e nome próprio (banner "BOSS VARIANTE", HUD e nome em campo com
o epíteto, losango de variante sobre o corpo e acessório de forma);
no ciclo 3+ a variante intensifica (epíteto "II", segundo losango),
com **teto** — ciclo 4+ não ganha nada novo, para não virar parede.
A variante não ganha vida extra: a fórmula de vida é a de sempre.

| Boss variante | Habilidade nova | Ciclo 3+ |
|---|---|---|
| Bruto Sísmico | Onda de choque: anel 58–178px em volta dele (colado ou fora escapa), 26 de dano | Anel até 205px |
| Fantasma Gêmea | 2 clones translúcidos de DMR (46 de vida, sem drop/XP) | 3 clones |
| Juggernaut Aríete | Investida blindada: retângulo largo e lento, 30 de dano | Retângulo ainda mais largo (128px) |
| Víbora Peçonhenta | Poça de veneno no ponto marcado (4,2s, tick de 3,5/0,5s) | 2 poças |
| Titã Comandante | Invoca 2 minions (rusher/padrão, sem drop) | 3 minions |

Clones/minions ficam fora do esquadrão e do rádio (são do boss, não
da IA de esquadrão), têm teto de vivos (3, ou 4 no ciclo 3+) e
cooldown longo (15s). Matar o boss continua abrindo a extração mesmo
com minion vivo; na Sobrevivência a onda só limpa com eles mortos.

**Sobrevivência**: o boss de cada 5 ondas agora **rotaciona** pelos
5 (onda 5 = Bruto, 10 = Fantasma, …, 30 = Bruto variante) em vez de
ser sempre o Titã, como acontecia quando o número da onda entrava
direto no ciclo de 5. A vida continua escalando pela onda.

### Fase 2 memorável (<50% de vida, uma vez)

Além de +25% de velocidade e habilidades mais frequentes: o boss
**cresce** (escala 1,14), muda de cor, ganha forma própria (espinhos
do Bruto, coroa da Fantasma, placas do Juggernaut, nadadeiras da
Víbora, morteiros do Titã), visor em faixa branca, anel branco com
traços girando e "· FASE 2" no nome — forma além de cor, legível no
daltonismo, nos dois renderers. E cada um ganha um **padrão novo**,
sempre telegrafado:

| Boss | Padrão de fase 2 |
|---|---|
| Bruto | Investida dupla: re-mira e investe de novo (2ª telegráfia de 750ms) |
| Fantasma | Tiro duplo espectral: segundo laser com mira própria (800ms); cooldown do laser sobe para compensar |
| Juggernaut | Leque de supressão: setor de 460px com 5 tiros de 17, alternando com o escudo |
| Víbora | Dash duplo em V: segundo dash com círculo próprio (750ms) |
| Titã | Barragem em cruz: 4 granadas ao redor do jogador (1000ms + voo) |

Equilíbrio: dano de golpe forte continua alto mas evitável (a
telegráfia é a defesa); cooldowns da variante são longos e a trava
de ação espaça os golpes. Drop do boss continua Rara/Lendária.

## Trilha sonora adaptativa (v24)

Música 100% procedural (`assets/js/music.js`), zero arquivo de áudio:
scheduler com lookahead no relógio do AudioContext, camadas
base/combate/boss com crossfade via `setTargetAtTime`. Identidade por
tema (Galpão metálico lento, Rua synthwave com arpejo, Lab frio
espaçado); camada segue o estado (exploração/combate/boss/fase 2/
extração), menu com base discreta. Volume próprio em Configurações
(`settings.musicVolume`, padrão 0.6), respeitando o mudo geral;
master da música conservador + lowpass para nunca abafar passos,
tiros e telegráfia. Pausa congela os ganhos e o scheduler; sair da
missão para a trilha.

## Áreas com portões, troca manual e fim do tutorial (v29)

Mapa maior (3000–3600 × 2500–2900, antes 2300–2800 × 1700–2000)
dividido em 3 áreas horizontais (`systems/zones.js` = lógica pura;
geometria em `mapa.js`). Área 0 (spawn) aberta; portões ciano nas
divisórias bloqueiam movimento, tiro e luz como qualquer parede.
Campanha/Contrato: bots distribuídos ~40/35/25 pelas áreas e o
portão abre ao limpar a área atual (banner + feed + som; mini-mapa
mostra áreas bloqueadas escuras e o portão). Bots selados atrás de
portão não ouvem tiro, não recebem rádio nem formam esquadrão.
Objetivos forçam progressão: refém e boss na área final, itens de
coleta nas áreas 1–2; Defesa nasce com tudo aberto e terminal perto
do spawn (atacantes precisam chegar); Sobrevivência abre as áreas
nas ondas 3 e 6. Sala do Keycard continua existindo, longe dos
portões. Contrato Diário segue determinístico (mesma seed = mesmo
mapa, portões, bots e loot).

Troca de arma virou manual: passar por cima não troca mais; sobre a
arma aparece o botão TROCAR (nome + raridade, borda na cor da
raridade) centralizado acima dos joysticks, e só o toque troca (a
atual cai no chão). Suprimentos continuam por encostar; caixa de
loot com arma usa o mesmo botão.

Tutorial tático removido por completo (dicas da primeira missão,
opção em Configurações e código); chave órfã em settings antigos é
ignorada sem erro.
