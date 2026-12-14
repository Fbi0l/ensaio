# Ensaio

Separe uma música em 6 faixas (voz, guitarra, baixo, bateria, piano, outros), estude com mixer, loop A-B, velocidade e tom, e grave vídeos tocando junto. Para tocar ao vivo: BPM, tom e partes detectados, click e guia falada em português, contagem e **VS** (.zip com faixas, click, guia e arquivo L/R). A IA roda no navegador: a música do usuário não sai do aparelho. Instalável no PC e no celular (PWA), funciona sem internet depois da primeira música.

## Rodar no computador
No terminal, dentro desta pasta:

```bash
python3 testes/servidor.py .
```

Abra http://127.0.0.1:8765 no Chrome ou Edge. Na primeira música o app baixa o modelo de IA (136 a 285 MB), que fica guardado para as próximas.

> Abrir o `index.html` com dois cliques não funciona: o navegador bloqueia módulos e câmera em `file://`.

## Publicado
No ar em https://fbi0l.github.io/ensaio/ (GitHub Pages). Grátis e sem cadastro: as músicas e os vídeos ficam só no navegador de quem usa. Para atualizar, basta enviar para o ramo `main`.

## Velocidade da separação
- Com placa de vídeo (WebGPU, Chrome/Edge recentes): bem mais rápido.
- Só processador: no teste com 2 núcleos levou cerca de 8 s por segundo de música; num PC comum com 8 núcleos tende a ficar bem abaixo disso.

## Testes
```bash
cd testes && npm i onnxruntime-node @electric-sql/pglite
node teste-separacao.mjs CAMINHO/htdemucs_6s_fp16weights.onnx   # soma das faixas = mistura
node teste-banco.mjs   # banco de contas guardado para o futuro (não usado hoje)
node teste-analise.mjs   # BPM, "1", tom e partes numa música sintética
node teste-transpor.mjs  # tom muda e a música não sai do lugar
node teste-vs.mjs        # monta uma VS completa (precisa de ffmpeg)
```

Modelo: Demucs htdemucs_6s (Meta, licença MIT). Guia falada: vozes Piper pt_BR (CC0), ver `audio/guia/CREDITOS.txt`.
