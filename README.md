# Ensaio

Separe uma música em 6 faixas (voz, guitarra, baixo, bateria, piano, outros), estude com mixer, loop A-B e velocidade, e grave vídeos tocando junto. A IA roda no navegador: a música do usuário não sai do aparelho.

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
```

Modelo: Demucs htdemucs_6s (Meta, licença MIT).
