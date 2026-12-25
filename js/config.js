// Configuração pública do app (nada aqui é segredo).

export const CONFIG = {
  // Modelos htdemucs_6s (MIT, Meta).
  // WebGPU (Hugging Face): versão com a ISTFT "dobrada" que o WebGPU consegue rodar.
  MODELO_WEBGPU: 'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx',
  // Processador (WASM): o mesmo modelo enxugado (62 MB; ver testes/modelo/gerar-modelo.py), servido
  // pelo próprio site. O espectro é feito em js/espectro.js. Modelo novo → nome novo (fica guardado).
  MODELO_WASM: new URL('../modelo/htdemucs-6s-v1.onnx', import.meta.url).href,
  // O GitHub Pages compacta no envio e informa o tamanho compactado: o progresso usa este.
  BYTES_WASM: 61601023,
  // Versões antigas que ficaram guardadas no aparelho: apagadas quando a nova abre.
  MODELOS_ANTIGOS: ['https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx'],

  ORT_VERSAO: '1.31.1',
};
