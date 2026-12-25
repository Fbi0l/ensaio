# Ensaio

## O que é
App grátis e sem cadastro para músicos estudarem e tocarem ao vivo (moldes do Stumix e do CueWee, mas tudo roda no aparelho): separa uma música em 6 faixas (voz, guitarra, baixo, bateria, piano, outros) com IA no navegador, tem mixer de estudo (volume/mudo/solo, loop A-B, velocidade e tom), detecta BPM/compasso/tom/partes, gera click e guia falada, exporta VS (multitrack .zip com click, guia e L/R) e grava vídeo tocando junto.

## Stack
- Front-end: HTML, CSS e JavaScript puro em módulos ES (sem framework, sem build).
- IA: modelo Demucs `htdemucs_6s` em ONNX (MIT, Meta), rodando com `onnxruntime-web` 1.31.1 (CDN jsDelivr) num Web Worker. WebGPU primeiro; se falhar, WASM (processador).
  - WebGPU: `kramp/htdemucs-6s-webgpu-onnx` (285 MB). WASM: `/modelo/htdemucs-6s-v1.onnx` (62 MB, no próprio site), feito do `StemSplitio/htdemucs-6s-onnx` fp16 por `testes/modelo/gerar-modelo.py`. URLs em `js/config.js`.
  - Contrato: entrada `mix [1,2,343980]` (7,8 s, 44,1 kHz) → saída `stems [1,6,2,343980]` (WebGPU). No WASM: entram `mix` + `spec [1,2,2,2048,336]`, saem `tempo` + `freq`, e `js/espectro.js` faz a ida e a volta. Ordem bateria, baixo, outros, voz, guitarra, piano.
- Sem back-end e sem login (decisão do Fabio, 09/12/2026). Áudio e vídeo ficam no IndexedDB do aparelho.
- No ar em https://fbi0l.github.io/ensaio/ (GitHub Pages, ramo `main`, pasta raiz). Cloudflare Pages seria mais rápido (lê `_headers`: COOP/COEP liberam várias threads no WASM) — issue #7.

## Estrutura de pastas
/                     index.html (landing), termos.html, privacidade.html, manifest.webmanifest, sw.js (service worker), _headers, robots.txt
/docs/auditoria-legal.md  checklist de 38 itens (LGPD, CDC, acessibilidade, segurança) com status e evidência
/icones/, /imagens/   ícones do app instalável (PNG, maskable, apple-touch) e telas do manifesto
/app/                 telas internas: index.html (Minhas músicas) e estudio.html
/css/vidro.css        tema (variáveis) e componentes de vidro
/css/app.css          layout das telas
/js/config.js         URLs dos modelos e versão do onnxruntime-web
/modelo/              modelo de IA do WASM + licença
/js/espectro.js       STFT/ISTFT por FFT (fora do modelo: era 25% do tempo e 134 MB de tabelas)
/js/separacao-core.js fatiamento + overlap-add (usado no worker e nos testes em Node)
/js/separador.worker.js  baixa/guarda o modelo (Cache Storage) e roda a separação
/js/separador.js      ponte tela ↔ worker; gera WAV 16 bits por faixa
/js/mixer.js          <audio> sincronizados → Web Audio (ganho, mudo, solo, loop, velocidade, partes puladas);
                      canais de "retorno" (click, guia) vão só para o fone: fora do solo e do vídeo
/js/ao-vivo.js        aba VS: análise, click/guia no mixer, contagem, tom, editor de partes, baixar VS
/js/ferramentas.js    ponte tela ↔ ferramentas.worker.js (analisar, transpor, montar VS) + palavras da guia
/js/analise-core.js   BPM (autocorrelação + grade fixa), "1" do compasso, tom (Krumhansl), partes (repetição + energia das faixas)
/js/transpor-core.js  mudar o tom: WSOLA + reamostragem sinc (a bateria não é transposta)
/js/click-core.js     sons de click, faixa de click, guia falada, contagem, cortes de partes puladas
/js/vs-core.js, zip.js  monta os WAV da VS e o .zip (sem compressão)
/js/dsp.js            FFT, STFT, WAV (wavBytes, wavInt16 sem cópia, resumoInt16 = nível + onda)
/js/opus.js           faixas compactadas: Opus (WebCodecs) em Ogg; lerAudio() lê WAV ou Ogg → PCM 16 bits 44,1 kHz
/js/instalar.js       registra o service worker, botão "Instalar app", passo a passo do iPhone, "Abrir com"/"Compartilhar"
/js/limites.js        duração máxima por memória do aparelho e espaço livre antes de separar
/js/trilhas.js        faixas visíveis separadamente (uma linha com onda por instrumento, M/S, clicar para ir)
/audio/guia/          palavras da guia (Piper, vozes CC0; ver CREDITOS.txt)
/js/gravador.js       câmera/microfone + MediaRecorder (MP4 se suportado, senão WebM)
/js/armazenamento.js  IndexedDB (versão 3): `projetos`, `gravacoes`, `repertorios` (nome + lista ordenada de ids), e a separação em andamento: `trabalhos` (arquivo original, feitos/total) e `pedacos` ([trabalho, bloco] → Blobs por faixa)
/js/repertorios.js    "Minhas músicas": criar repertório (setlist), adicionar/ordenar/tirar músicas, "Tocar ao vivo"
/js/controle-ao-vivo.js  estúdio com `?rep=`: barra Anterior/Próxima, "Seguir sozinho" (no fim abre a próxima já tocando, `&tocar=1`); pedal/teclado com teclas que a pessoa ensina (localStorage `ensaio-pedal`)
/js/ui.js, onda.js, audio-util.js  componentes e utilidades compartilhadas
/supabase/migrations/ SQL de contas/plano guardado para o futuro (NÃO usado hoje)

## Contas e banco (desligado)
O login com Supabase foi retirado em 09/12/2026: o limite de plano seria fácil de burlar (a separação roda no aparelho) e sem conta o uso é imediato e sem dados pessoais em servidor. A migration em `supabase/migrations/` e `testes/teste-banco.mjs` ficam guardados (perfis, limite mensal, RLS testado) caso o plano pago volte (issue #3). Se voltar: cliente único em `js/supabase.js`, RLS em tudo, `service_role` nunca no front-end.

## Tema visual
Paleta Âmbar no escuro (`--cor-fundo #120b05`, `--cor-superficie #2b1a0b`, `--cor-destaque #ff9f1c`, `--cor-neon #ffd166` para cursor, loop e foco), vidro (`.vidro`, `.vidro-forte`), abas com pílula de vidro deslizante (`abas()` em `js/ui.js`). Cores por faixa: `--faixa-voz|guitarra|baixo|bateria|piano|outros`.

## Comandos
- Rodar localmente com os cabeçalhos certos: `python3 testes/servidor.py .` e abrir http://127.0.0.1:8765
- Testes em Node (música sintética): `node testes/teste-analise.mjs`, `node testes/teste-transpor.mjs`, `node testes/teste-vs.mjs` (precisa de ffmpeg)
- Teste no navegador: com o servidor rodando, `python3 testes/teste-navegador.py` (Playwright), `python3 testes/teste-botao-tocar.py` (toques no centro do play, PC e celular), `python3 testes/teste-continuar.py` (separação interrompida continua idêntica), `python3 testes/teste-opus.py` (compactar: tamanho, sincronia, qualidade) e `python3 testes/teste-repertorio.py` (repertório, pedal, seguir sozinho) e `python3 testes/teste-fluxo-separar.py` (fluxo inteiro pela tela: escolher → recarregar no meio → Continuar → estúdio com faixas Opus). Os dois últimos usam o modelo de teste do worker (localStorage `ensaio-modelo-teste`=1 liga na tela; só testes)
- Espectro da separação: `node testes/teste-espectro.mjs`
- Grade de compassos acompanha o BPM: `python3 testes/teste-grade.py`
- Antes de publicar: `node testes/teste-modulos.mjs` (carrega todos os módulos: pega nome repetido e import errado, que o `node --check` não pega)
- App instalável: `node testes/teste-pwa.mjs` (lista offline do sw.js, manifesto, ícones) e `python3 testes/teste-instalavel.py` (SW, isolamento, offline, botão; regenera imagens/tela-*.png)
- Privacidade e acessibilidade: `python3 testes/teste-acessibilidade.py` (nenhum terceiro nem cookie ao abrir; axe WCAG 2.2 AA nas páginas públicas e no app)
- Carga (memória/tempo com músicas longas): `node testes/teste-carga.mjs [minutos…]`; limites: `node testes/teste-limites.mjs`
- Publicar: `git push` no `main` (o GitHub Pages atualiza sozinho em ~1 min). **Pode publicar direto, sem perguntar**, depois de testar (decisão do Fabio, 14/12/2026).

## Cuidados
- O modelo WASM já vem otimizado: `graphOptimizationLevel: 'disabled'` abre em segundos. `executionMode: 'parallel'` é pela memória (sem ele o motor passa de 1,3 para 2,7 GB). Modelo novo → arquivo com nome novo, e a URL velha em `MODELOS_ANTIGOS`. Conferir com `node testes/modelo/comparar.mjs original.onnx`.
- Tela leve: nada animado atrás de vidro e nada de `filter: blur` em área grande; `backdrop-filter` só onde passa conteúdo por baixo (topo, avisos, diálogo, transporte preso). No mixer, `aoMudar` = algo mudou (pode desenhar); `aoAndar` = a cada quadro (só tempo e cursor por `transform`). Não redesenhar canvas a cada quadro.
- Onda detalhada (`projeto.picosDetalhados`) sai da análise e fica guardada: não descompactar as 6 faixas a cada abertura. Click e guia são gerados no worker.
- Import novo em js/ → atualizar os `modulepreload` da tela (teste-pwa.mjs avisa).
- Botões: nunca trocar o innerHTML de um botão a cada quadro (o toque no ícone se perde); `.botao svg` tem `pointer-events:none`. A tela não pode pular ao carregar: `.partes` e `.trilhas` reservam espaço vazio. `mixer._vez`: o último tocar/pausar da pessoa sempre vale.
- `[hidden]` tem `display:none !important` em `vidro.css` porque `.botao` e seções com `display` próprio ignoravam o atributo.
- Velocidade usa `preservesPitch` do navegador. Tom: processado no worker para as 5 faixas melódicas (cerca de 10 ms por segundo de áudio por faixa), guardando em memória só o original e o tom atual; a bateria fica como está.
- Análise salva em `projeto.analise` (versão em `VERSAO_ANALISE`, ao-vivo.js) e ajustes em `projeto.ajustes`. Mudar o formato da análise → subir a versão para reanalisar.
- Click usa grade de andamento fixo (como multitrack). Música sem click (ao vivo, rubato) precisa de ajuste à mão; ½ e ×2 corrigem BPM dobrado.
- A guia fala o nome da parte no "1" do compasso anterior; parte pulada não é anunciada e a seguinte é anunciada antes do salto.
- VS: o arquivo L/R leva a mixagem atual do Mixer (mudo/solo/volume) na direita. Monta tudo em memória: músicas longas no celular podem faltar memória.
- Gravação: microfone sem cancelamento de eco/ruído (estraga instrumento); orientar uso de fone.
- WebGPU só com placa de verdade: `webgpuDeVerdade()` no worker recusa adaptador simulado (SwiftShader/llvmpipe), que é mais lento que o WASM.
- GPU que trava (Windows DXGI_ERROR_DEVICE_HUNG, visto em 14/12/2026) deixa o `sessao.run()` pendurado: o worker tem vigia (180 s no 1º pedaço, 90 s nos outros, e "device lost") e avisa `gpu-falhou`; a tela descarta o worker, grava `ensaio-sem-webgpu` no localStorage e recomeça no WASM. Cancelar também descarta o worker (funciona mesmo travado).
- Service worker: rede primeiro com `cache: no-cache` (sempre confere com o servidor; sem isso o max-age=600 do GitHub Pages misturava versões depois de publicar; `testes/teste-atualizacao.py`), cópia guardada se cair, motor ONNX guardado para sempre (URL com versão). Acrescenta COOP/COEP (credentialless) às respostas do próprio site: libera threads no WASM sem precisar do Cloudflare (issue #7). A página recarrega 1 vez para ficar isolada. Arquivo novo em js/, css/, app/ ou audio/guia/ → incluir em ARQUIVOS do sw.js (teste-pwa.mjs avisa).
- Memória (teste-carga, 14/12/2026): separação ~135 MB por minuto de música, faixas WAV ~61 MB/min de espaço. Por isso: separação em janela rolando que já grava 16 bits; worker devolve Blobs WAV; tom e VS trabalham em Int16 e um canal por vez; limites.js recusa música longa demais para o aparelho (PC 8 GB: 15 min; celular 4 GB/iPhone: 6 min) e falta de espaço. Não voltar a guardar a música inteira em Float32.
- Separação que continua de onde parou (14/12/2026: o Chrome pôs a aba para dormir no meio de uma música e perdeu tudo): cada trecho pronto vai para `pedacos` no IndexedDB; ao voltar, "Minhas músicas" mostra "Separação pausada · Continuar/Descartar". Para continuar do bloco k, o k−1 é refeito só para remontar a sobreposição (resultado idêntico). O WAV final é montado dos Blobs guardados (sem copiar). Durante a separação: Wake Lock (tela acesa), % no título da aba, aviso ao fechar. Espaço: ~2x durante a separação (limites.js).
- `modeloDeTeste` (config do worker) existe só para testes; a tela só liga com localStorage `ensaio-modelo-teste`=1.
- Faixas compactadas (14/12/2026): no fim da separação cada faixa vira Opus 128 kbps em Ogg (~6 MB por minuto de música contra ~61 em WAV). Quem não grava Opus (sem AudioEncoder ou sem tocar Ogg) fica em WAV. Sincronia: o app converte 44,1→48 kHz antes de codificar (o conversor do Chrome atrasava 0,7 ms) e o <audio>/AudioDecoder já descontam o pre-skip — atraso 0 medido. Todo código que lê faixa usa `lerAudio()` (nunca `wavInt16` direto num Blob de faixa). Baixar faixa sai WAV (ação `wav` do worker). "Minhas músicas" oferece compactar músicas antigas em WAV.
- Pedal Bluetooth de virar página = teclado. Padrão: Espaço tocar/pausar, PageDown/PageUp parte, ] e [ música. A tecla do pedal não age quando o foco está num campo; Espaço/Enter num botão continuam sendo do botão. Apagar uma música tira ela dos repertórios.
- Contagem: 0, 1 ou 2 compassos (padrão 1) no tocar e na VS; 2 compassos = "um… dois…" + contagem completa. Ajuste antigo sim/não vira 1.
- Safari/WebKit (testado com Playwright webkit, 14/12/2026; `NAVEGADOR=webkit python3 testes/teste-….py`): não tem COEP credentialless (não recarrega para isolar; WASM com 1 thread), não tem WebGPU no Linux de teste, janela privada não guarda Blob no IndexedDB (erro null → mensagem clara em armazenamento.js), não deixa página recém-aberta tocar sozinha ("Seguir sozinho" abre a próxima e a pessoa toca no ▶). O WebKit de teste (Linux/GStreamer) às vezes falha ao abrir um <audio> e acerta na 2ª vez: `mixer.pronto()` tenta de novo e, se desistir, mostra o erro em vez de travar. Tocar até o fim nele é instável: conferir no iPhone de verdade.
- Velocidade (medida no PC do Fabio, 12 núcleos/8 GB, Chrome, 14/12/2026, `testes/medir-separacao.html` publicado em /ensaio/testes/): com o modelo ANTIGO, abrir levava ~75 s; cada trecho de 7,8 s levava ~25 s com 8 threads (o atual), ~31 s com 6 e ~35 s com 12. Não subir as threads. Modelo novo, medido em 24/12/2026 só no ambiente de teste (2 núcleos): abrir 14,8 → 0,5 s; trecho 11 → 7,7 s. Falta medir no PC do Fabio.
- Rede: o worker desiste em 60 s se o motor (jsDelivr) ou o modelo não começarem a baixar e mostra aviso; nunca deixar a tela presa em "Lendo o arquivo…".
- Testes no navegador daqui: usar `reduced_motion='reduce'` (o fundo animado com blur trava a CPU sem GPU) e servir o modelo pelo servidor local (o `route.fulfill` de 136 MB é lentíssimo).

## Textos legais
- Responsável: Fábio, pessoa física, Belém/PA (sem CNPJ: o app é grátis). Contato hoje: GitHub Issues (público) — **falta um e-mail privado** (LGPD: canal com o titular). Ao ter o e-mail, trocar nas duas páginas (seção Contato) e em docs/auditoria-legal.md item 23.
- Qualquer mudança no que o app guarda ou envia (novo serviço externo, conta, analytics, plano pago) exige atualizar `privacidade.html` (lista de terceiros e data da versão) ANTES de publicar. Analytics/pixel só com consentimento.

## Não fazer
- Não enviar áudio do usuário para servidor sem decisão explícita (custo e LGPD).
- Não indexar `/app/`.

## Revisões
- 24/12/2026 (commit base 7106951, revisão geral com foco em peso): tela parada 13 → 60 quadros/s e tocando 12 → 38 (sem placa de vídeo); separação mais rápida e download 136 → 62 MB; compasso 6 aparecia como 6/4.

Pendências e melhorias: ver as Issues abertas no GitHub.
