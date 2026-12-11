[README.md](https://github.com/user-attachments/files/36219441/README.md)
# Last Echo

Shooter tático top-down, no escuro, só contra bots. **Sem lanterna: o cone da sua arma é a sua visão — e o gatilho.** Cada arma tem um cone próprio; inimigo dentro dele, disparo automático.

Jogo solo (sem PvP), feito para celular e desktop, em **ES Modules nativos, sem bundler**. Funciona offline como PWA.

▶ **Jogar:** https://mayatoaf.github.io/last-echo/

---

## O jogo

Você só enxerga dentro do cone de tiro da sua arma, e os bots também só enxergam (e atiram) dentro do cone das armas deles. O cone deles entrega a posição de cada um. Trocar de arma muda o seu campo de visão: a escopeta abre um cone curto e largo, a DMR fecha num cone estreito e comprido.

Limpe o mapa, pegue as armas dropadas pelos inimigos e as das caixas de loot, junte os suprimentos no chão e chegue à extração.

### Modos

| Modo | Descrição |
|---|---|
| **Campanha** | Missões em sequência, com boss no fim. Salve o progresso ao fim de cada missão e retome em *Continuar*. |
| **Contrato Diário** | Uma missão única por dia, gerada da data: mesmo mapa, herói, arma, loot e modificador para todos, 100% offline. |
| **Sobrevivência** | Ondas infinitas de bots cada vez mais fortes. Sem extração: termina quando você cair. Guarda recordes de onda, abates e pontos. |

### Tipos de missão

- **Eliminação:** derrote todos os bots e o boss para liberar a extração.
- **Resgate de refém:** encontre o refém, liberte-o e leve-o à extração.
- **Defesa de ponto:** proteja o terminal até o cronômetro zerar.
- **Coleta de itens:** colete os itens de inteligência e extraia.

Algumas missões têm **modificadores** (por exemplo *Apagão*, *Bots acelerados* e *Sem colete*) e uma **sala trancada**: um dos bots carrega o keycard.

### Heróis, armas e progressão

- **Heróis:** Operador, Flecha, Muralha e Lince, cada um com passiva e **habilidade fixa** (granada, escudo, pulso EMP, adrenalina).
- **Armas:** Pistola P9, SMG Vetta, Fuzil AR-7, Escopeta M870, DMR Longshot, Pistolas Duplas V9 e Lança-Granadas GL-6.
- **Raridades** (comum, rara, lendária) e **acessórios** (silenciador, mira laser, carregador estendido, pente rápido).
- **Aprimoramentos** (dano, cadência, pente, recarga) comprados com pontos ganhos ao derrotar bosses.
- **Bosses:** Bruto, Fantasma, Juggernaut, Víbora e Titã, cada um com uma habilidade própria.
- **Recompensas:** skins de personagem e de armas, e conquistas, tudo guardado no aparelho.
- **Dificuldade:** Recruta, Operador e Fantasma.

### Controles

| Ação | Teclado / mouse | Touch |
|---|---|---|
| Mover | `W A S D` ou setas | Joystick esquerdo |
| Mirar | Mouse | Joystick direito |
| Mirar fechado (cone mais estreito) | `Shift` | Joystick direito a meio curso |
| Rolar | `Espaço` | Botão **ROLAR** |
| Habilidade do herói | `Q` | Botão **HAB.** |
| Recarregar | `R` | Botão de recarga |
| Pausar | `P` ou `Esc` | Botão ⏸ |

O tiro é automático quando um inimigo entra no cone.

---

## Rodar localmente

Não há dependências nem etapa de build. Como o jogo usa ES Modules, ele precisa ser servido por HTTP (abrir o `index.html` direto do disco não funciona):

```bash
python3 -m http.server 8000
# ou: npx serve .
```

Abra http://localhost:8000.

## Testes

Usam só o runner embutido do Node (`node:test`, Node 18 ou superior):

```bash
npm test
# equivale a: node --test tests/*.test.mjs
```

| Arquivo | Cobre |
|---|---|
| `physics.test.mjs` | Colisão, grid espacial, linha de visão, segmentos |
| `save.test.mjs` | Validação e migração de saves, limite de saves, storage cheio ou bloqueado |
| `rng.test.mjs` | Gerador determinístico (`mulberry32`) e troca da fonte de aleatoriedade |
| `daily-loot.test.mjs` | Loot do Contrato Diário idêntico para a mesma seed |
| `parity.test.mjs` | Os dois renderers expõem a mesma API |
| `sw.test.mjs` | Lista de precache do service worker e trava do bump de versão |

Mais detalhes em [`tests/README.md`](tests/README.md).

## Estrutura

```
index.html            Telas (menu, HUD, overlays) e registro do service worker
sw.js                 Service worker: precache e cache-first dos assets
assets/
  css/style.css       Estilos e fontes (Chakra Petch e Inter embutidas)
  js/
    main.js           Entrada: ordem de carga dos módulos
    store.js          Estado compartilhado (objeto `game`)
    dados.js          Armas, heróis, bosses, missões, skins, conquistas
    mapa.js           Geração do mapa, loot e salas
    jogo.js           Loop de jogo, combate, objetivos
    telas.js          Menus, overlays, saves, recompensas
    audio.js          Efeitos sonoros
    engine/           loop, physics, rng (aleatoriedade com seed)
    entities/         IA dos bots
    input/            Teclado, mouse e joysticks touch
    render/           Renderers Pixi e Canvas 2D, sprites de heróis
    systems/          Save e migração
  vendor/             PixiJS local (sem CDN)
tests/                Testes em Node
```

### Renderers

O renderer padrão é o **PixiJS** (`render/renderer.js`). Se o Pixi não carregar ou o WebGL falhar, o jogo assume automaticamente o **Canvas 2D** (`render/renderer2d.js`). Para forçar o fallback e testá-lo, abra o jogo com `?render=2d`.

Os dois renderers precisam manter a mesma API pública e o modo daltônico. As regras estão em [`tests/RENDERER_PARITY.md`](tests/RENDERER_PARITY.md).

## Offline e PWA

O jogo é instalável (`manifest.json`) e funciona sem rede: o service worker faz precache de todos os arquivos e não há nenhuma requisição externa em tempo de execução (PixiJS e fontes são locais).

### Publicar uma nova versão

O service worker serve os arquivos em cache primeiro. Por isso, **toda mudança em arquivo do jogo exige subir o `CACHE_VERSION` no `sw.js` e registrar o novo fingerprint em `tests/sw.test.mjs`**. Sem isso, os jogadores continuam vendo a versão antiga. O teste de fingerprint falha se os arquivos mudarem sem o bump. O script `npm run bump` automatiza esse passo; rode `npm test` antes de publicar.

## Acessibilidade

- **Modo daltonismo:** troca vermelho/verde por azul/âmbar e reforça formas e padrões.
- Tamanho do HUD, intensidade do cone e escala dos joysticks ajustáveis.
- Tremor de tela e vibração do aparelho podem ser desligados; respeita `prefers-reduced-motion`.

## Apoio

O jogo é grátis e feito por uma pessoa só. Se quiser ajudar, há um código Pix na tela **Sobre** do jogo.

## Licença

Ainda não definida.
