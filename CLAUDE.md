# Ensaio

## O que é
SaaS para músicos estudarem: separa uma música em 6 faixas (voz, guitarra, baixo, bateria, piano, outros) com IA rodando no navegador, tem mixer de estudo (volume/mudo/solo, loop A-B, velocidade sem mudar o tom) e grava vídeo tocando junto (câmera + microfone + mixagem).

## Stack
- Front-end: HTML, CSS e JavaScript puro em módulos ES (sem framework, sem build).
- IA: modelo Demucs `htdemucs_6s` em ONNX (MIT, Meta), rodando com `onnxruntime-web` 1.31.1 (CDN jsDelivr) num Web Worker. WebGPU primeiro; se falhar, WASM (processador).
  - WebGPU: `kramp/htdemucs-6s-webgpu-onnx` (285 MB). WASM: `StemSplitio/htdemucs-6s-onnx` fp16 (136 MB). URLs em `js/config.js`.
  - Contrato: entrada `mix [1,2,343980]` (7,8 s, 44,1 kHz) → saída `stems [1,6,2,343980]` na ordem bateria, baixo, outros, voz, guitarra, piano.
- Back-end: Supabase (Auth + Postgres). Áudio e vídeo **não** vão para o servidor: ficam no IndexedDB do aparelho.
- Hospedagem recomendada: Cloudflare Pages (lê `_headers`). Os cabeçalhos COOP/COEP liberam várias threads no WASM; sem eles a separação fica bem mais lenta.
- Cliente Supabase: criado uma única vez em `js/supabase.js` (import dinâmico; `null` em modo local).

## Estrutura de pastas
/                     index.html (landing), entrar.html, nova-senha.html, manifest, _headers, robots.txt
/app/                 telas internas: index.html (Minhas músicas) e estudio.html
/css/vidro.css        tema (variáveis) e componentes de vidro
/css/app.css          layout das telas
/js/config.js         URLs do Supabase e dos modelos, limite do plano grátis
/js/separacao-core.js fatiamento + overlap-add (usado no worker e nos testes em Node)
/js/separador.worker.js  baixa/guarda o modelo (Cache Storage) e roda a separação
/js/separador.js      ponte tela ↔ worker; gera WAV 16 bits por faixa
/js/mixer.js          6 <audio> sincronizados → Web Audio (ganho, mudo, solo, loop, velocidade)
/js/gravador.js       câmera/microfone + MediaRecorder (MP4 se suportado, senão WebM)
/js/armazenamento.js  IndexedDB: `projetos` e `gravacoes`
/js/ui.js, onda.js, audio-util.js  componentes e utilidades compartilhadas
/supabase/migrations/ SQL versionado (fonte da verdade do banco)

## Banco de dados (Supabase)
- `perfis` — nome, `plano` (gratis/pro), `papel` (usuario/admin). Criado por gatilho no cadastro. Usuário não muda plano/papel (gatilho `proteger_perfil`).
- `separacoes` — registro de cada música separada (só título e duração). Insert só pela função `registrar_separacao(p_titulo, p_duracao)`, que aplica o limite mensal do plano grátis (5; manter igual a `LIMITE_GRATIS_MES`).
- `is_admin()` security definer para políticas de admin.

Regras:
- RLS ligado em todas as tabelas; nenhuma tabela nova sem políticas.
- Toda mudança de banco vira migration em `supabase/migrations/`.
- Chave `anon` pode ir em `js/config.js`; `service_role` nunca vai para o front-end nem para o repositório.

## Autenticação
- E-mail + senha (Supabase Auth). Telas em `/app/` chamam `exigirLogin()` de `js/auth.js`.
- Recuperação: `resetPasswordForEmail` → `nova-senha.html` ouve `PASSWORD_RECOVERY` e chama `updateUser`.
- Modo local: com `SUPABASE_URL` vazio o app funciona sem login e sem limite (bom para testar).

## Tema visual
Paleta Âmbar no escuro (`--cor-fundo #120b05`, `--cor-superficie #2b1a0b`, `--cor-destaque #ff9f1c`, `--cor-neon #ffd166` para cursor, loop e foco), vidro (`.vidro`, `.vidro-forte`), abas com pílula de vidro deslizante (`abas()` em `js/ui.js`). Cores por faixa: `--faixa-voz|guitarra|baixo|bateria|piano|outros`.

## Comandos
- Rodar localmente com os cabeçalhos certos: `python3 testes/servidor.py .` e abrir http://127.0.0.1:8765
- Aplicar migration: colar o SQL no SQL Editor do Supabase ou `npx supabase db push`.

## Cuidados
- O modelo WASM precisa de `graphOptimizationLevel: 'disabled'`; com otimização ele passa de 6 GB de memória ao carregar.
- `[hidden]` tem `display:none !important` em `vidro.css` porque `.botao` e seções com `display` próprio ignoravam o atributo.
- Velocidade usa `preservesPitch` do navegador; mudar o tom (transpor) ainda não existe.
- Gravação: microfone sem cancelamento de eco/ruído (estraga instrumento); orientar uso de fone.

## Não fazer
- Não enviar áudio do usuário para servidor sem decisão explícita (custo e LGPD).
- Não desligar RLS para testar. Não indexar `/app/`.

Pendências e melhorias: ver as Issues abertas no GitHub.
