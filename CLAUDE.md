# Ensaio

## O que é
App grátis e sem cadastro para músicos estudarem (como o Stumix: tudo roda no aparelho): separa uma música em 6 faixas (voz, guitarra, baixo, bateria, piano, outros) com IA rodando no navegador, tem mixer de estudo (volume/mudo/solo, loop A-B, velocidade sem mudar o tom) e grava vídeo tocando junto (câmera + microfone + mixagem).

## Stack
- Front-end: HTML, CSS e JavaScript puro em módulos ES (sem framework, sem build).
- IA: modelo Demucs `htdemucs_6s` em ONNX (MIT, Meta), rodando com `onnxruntime-web` 1.31.1 (CDN jsDelivr) num Web Worker. WebGPU primeiro; se falhar, WASM (processador).
  - WebGPU: `kramp/htdemucs-6s-webgpu-onnx` (285 MB). WASM: `StemSplitio/htdemucs-6s-onnx` fp16 (136 MB). URLs em `js/config.js`.
  - Contrato: entrada `mix [1,2,343980]` (7,8 s, 44,1 kHz) → saída `stems [1,6,2,343980]` na ordem bateria, baixo, outros, voz, guitarra, piano.
- Sem back-end e sem login (decisão do Fabio, 09/12/2026). Áudio e vídeo ficam no IndexedDB do aparelho.
- No ar em https://fbi0l.github.io/ensaio/ (GitHub Pages, ramo `main`, pasta raiz). Cloudflare Pages seria mais rápido (lê `_headers`: COOP/COEP liberam várias threads no WASM) — issue #7.

## Estrutura de pastas
/                     index.html (landing), manifest, _headers, robots.txt
/app/                 telas internas: index.html (Minhas músicas) e estudio.html
/css/vidro.css        tema (variáveis) e componentes de vidro
/css/app.css          layout das telas
/js/config.js         URLs dos modelos e versão do onnxruntime-web
/js/separacao-core.js fatiamento + overlap-add (usado no worker e nos testes em Node)
/js/separador.worker.js  baixa/guarda o modelo (Cache Storage) e roda a separação
/js/separador.js      ponte tela ↔ worker; gera WAV 16 bits por faixa
/js/mixer.js          6 <audio> sincronizados → Web Audio (ganho, mudo, solo, loop, velocidade)
/js/gravador.js       câmera/microfone + MediaRecorder (MP4 se suportado, senão WebM)
/js/armazenamento.js  IndexedDB: `projetos` e `gravacoes`
/js/ui.js, onda.js, audio-util.js  componentes e utilidades compartilhadas
/supabase/migrations/ SQL de contas/plano guardado para o futuro (NÃO usado hoje)

## Contas e banco (desligado)
O login com Supabase foi retirado em 09/12/2026: o limite de plano seria fácil de burlar (a separação roda no aparelho) e sem conta o uso é imediato e sem dados pessoais em servidor. A migration em `supabase/migrations/` e `testes/teste-banco.mjs` ficam guardados (perfis, limite mensal, RLS testado) caso o plano pago volte (issue #3). Se voltar: cliente único em `js/supabase.js`, RLS em tudo, `service_role` nunca no front-end.

## Tema visual
Paleta Âmbar no escuro (`--cor-fundo #120b05`, `--cor-superficie #2b1a0b`, `--cor-destaque #ff9f1c`, `--cor-neon #ffd166` para cursor, loop e foco), vidro (`.vidro`, `.vidro-forte`), abas com pílula de vidro deslizante (`abas()` em `js/ui.js`). Cores por faixa: `--faixa-voz|guitarra|baixo|bateria|piano|outros`.

## Comandos
- Rodar localmente com os cabeçalhos certos: `python3 testes/servidor.py .` e abrir http://127.0.0.1:8765
- Publicar: `git push` no `main` (o GitHub Pages atualiza sozinho em ~1 min).

## Cuidados
- O modelo WASM precisa de `graphOptimizationLevel: 'disabled'`; com otimização ele passa de 6 GB de memória ao carregar.
- `[hidden]` tem `display:none !important` em `vidro.css` porque `.botao` e seções com `display` próprio ignoravam o atributo.
- Velocidade usa `preservesPitch` do navegador; mudar o tom (transpor) ainda não existe.
- Gravação: microfone sem cancelamento de eco/ruído (estraga instrumento); orientar uso de fone.
- WebGPU só com placa de verdade: `webgpuDeVerdade()` no worker recusa adaptador simulado (SwiftShader/llvmpipe), que é mais lento que o WASM.
- Rede: o worker desiste em 60 s se o motor (jsDelivr) ou o modelo (Hugging Face) não começarem a baixar e mostra aviso; nunca deixar a tela presa em "Lendo o arquivo…".
- Testes no navegador daqui: usar `reduced_motion='reduce'` (o fundo animado com blur trava a CPU sem GPU) e servir o modelo pelo servidor local (o `route.fulfill` de 136 MB é lentíssimo).

## Não fazer
- Não enviar áudio do usuário para servidor sem decisão explícita (custo e LGPD).
- Não indexar `/app/`.

Pendências e melhorias: ver as Issues abertas no GitHub.
