// Configuração pública do app. Nada aqui é segredo: a chave "anon" do
// Supabase pode ficar no front-end (o RLS protege os dados).
// Deixe SUPABASE_URL vazio para rodar em "modo local" (sem login).

export const CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',

  // Modelos htdemucs_6s (MIT, Meta) hospedados no Hugging Face.
  // WebGPU: versão com a ISTFT "dobrada" que o WebGPU consegue rodar.
  MODELO_WEBGPU: 'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx',
  // Processador (WASM): pesos em fp16, arquivo menor.
  MODELO_WASM: 'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx',

  ORT_VERSAO: '1.31.1',

  // Limite do plano grátis (conferido no banco pela função registrar_separacao).
  LIMITE_GRATIS_MES: 5,
};

export const modoLocal = () => !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;
