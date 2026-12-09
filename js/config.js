// Configuração pública do app (nada aqui é segredo).

export const CONFIG = {
  // Modelos htdemucs_6s (MIT, Meta) hospedados no Hugging Face.
  // WebGPU: versão com a ISTFT "dobrada" que o WebGPU consegue rodar.
  MODELO_WEBGPU: 'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx',
  // Processador (WASM): pesos em fp16, arquivo menor.
  MODELO_WASM: 'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx',

  ORT_VERSAO: '1.31.1',
};
