# Ensaio

Separe uma música em 6 faixas (voz, guitarra, baixo, bateria, piano, outros), estude com mixer, loop A-B e velocidade, e grave vídeos tocando junto. A IA roda no navegador: a música do usuário não sai do aparelho.

## Testar agora (modo local, sem login)
No terminal, dentro desta pasta:

```bash
python3 testes/servidor.py .
```

Abra http://127.0.0.1:8765 no Chrome ou Edge. Na primeira música o app baixa o modelo de IA (136 a 285 MB), que fica guardado para as próximas.

> Abrir o `index.html` com dois cliques não funciona: o navegador bloqueia módulos e câmera em `file://`.

## Publicar como SaaS
1. **Supabase**: crie um projeto, abra *SQL Editor*, cole e rode `supabase/migrations/20261209000000_inicial.sql`.
2. Em *Authentication → URL Configuration*, coloque o endereço do site em *Site URL* e adicione `https://SEU-SITE/app/` e `https://SEU-SITE/nova-senha.html` em *Redirect URLs*.
3. Em `js/config.js`, preencha `SUPABASE_URL` e `SUPABASE_ANON_KEY` (*Project Settings → API*). A chave `service_role` nunca vai aqui.
4. **Cloudflare Pages**: conecte o repositório do GitHub, sem comando de build, pasta de saída `/`. O arquivo `_headers` já liga os cabeçalhos que deixam a separação mais rápida.
5. Para virar admin: na tabela `perfis`, mude o seu `papel` para `admin` pelo painel do Supabase.

## Velocidade da separação
- Com placa de vídeo (WebGPU, Chrome/Edge recentes): bem mais rápido.
- Só processador: no teste com 2 núcleos levou cerca de 8 s por segundo de música; num PC comum com 8 núcleos tende a ficar bem abaixo disso.

## Testes
```bash
cd testes && npm i onnxruntime-node @electric-sql/pglite
node teste-separacao.mjs CAMINHO/htdemucs_6s_fp16weights.onnx   # soma das faixas = mistura
node teste-banco.mjs                                              # limite do plano e RLS
```

Modelo: Demucs htdemucs_6s (Meta, licença MIT).
