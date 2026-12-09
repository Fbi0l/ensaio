// Gravação de vídeo tocando junto: câmera + microfone + a mixagem atual
// do estúdio, tudo num arquivo só (MP4 quando o navegador grava MP4, senão WebM).

const FORMATOS = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export function formatoSuportado() {
  if (!window.MediaRecorder) return null;
  return FORMATOS.find((f) => MediaRecorder.isTypeSupported(f)) || '';
}

export async function listarDispositivos() {
  const todos = await navigator.mediaDevices.enumerateDevices();
  return {
    cameras: todos.filter((d) => d.kind === 'videoinput'),
    microfones: todos.filter((d) => d.kind === 'audioinput'),
  };
}

export async function abrirCamera({ cameraId, microfoneId, vertical } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador não permite usar a câmera.');
  const video = {
    width: { ideal: vertical ? 720 : 1280 },
    height: { ideal: vertical ? 1280 : 720 },
    frameRate: { ideal: 30 },
  };
  if (cameraId) video.deviceId = { exact: cameraId };
  // Sem cancelamento de eco/ruído: essas "limpezas" estragam o som de instrumentos.
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  if (microfoneId) audio.deviceId = { exact: microfoneId };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio });
  } catch (e) {
    if (e.name === 'NotAllowedError') throw new Error('Permissão negada. Libere a câmera e o microfone no cadeado da barra de endereço.');
    if (e.name === 'NotFoundError') throw new Error('Nenhuma câmera ou microfone encontrado.');
    throw new Error(`Não consegui abrir a câmera (${e.name}).`);
  }
}

export function fecharCamera(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

export class Gravador {
  constructor(mixer, streamCamera) {
    this.mixer = mixer;
    this.camera = streamCamera;
    const ctx = mixer.ctx;
    this.destino = ctx.createMediaStreamDestination();
    this.ganhoMusica = ctx.createGain();
    this.ganhoMic = ctx.createGain();
    mixer.mestre.connect(this.ganhoMusica).connect(this.destino);
    if (streamCamera.getAudioTracks().length) {
      this.fonteMic = ctx.createMediaStreamSource(streamCamera);
      this.fonteMic.connect(this.ganhoMic).connect(this.destino);
    }
    // Medidor do microfone
    this.analisador = ctx.createAnalyser();
    this.analisador.fftSize = 512;
    this.fonteMic?.connect(this.analisador);
    this.amostras = new Float32Array(this.analisador.fftSize);
  }

  nivelMicrofone() {
    if (!this.fonteMic) return 0;
    this.analisador.getFloatTimeDomainData(this.amostras);
    let pico = 0;
    for (const v of this.amostras) pico = Math.max(pico, Math.abs(v));
    return pico;
  }

  ajustar({ musica, microfone }) {
    const t = this.mixer.ctx.currentTime;
    if (musica != null) this.ganhoMusica.gain.setTargetAtTime(musica, t, 0.02);
    if (microfone != null) this.ganhoMic.gain.setTargetAtTime(microfone, t, 0.02);
  }

  iniciar() {
    const tipo = formatoSuportado();
    if (tipo === null) throw new Error('Este navegador não grava vídeo. Use Chrome, Edge, Firefox ou Safari atualizado.');
    const faixas = [...this.camera.getVideoTracks(), ...this.destino.stream.getAudioTracks()];
    this.partes = [];
    this.recorder = new MediaRecorder(new MediaStream(faixas), {
      mimeType: tipo || undefined,
      videoBitsPerSecond: 4_000_000,
      audioBitsPerSecond: 192_000,
    });
    this.recorder.ondataavailable = (e) => e.data.size && this.partes.push(e.data);
    this.inicio = performance.now();
    this.recorder.start(1000);
  }

  get segundos() { return this.inicio ? (performance.now() - this.inicio) / 1000 : 0; }
  get gravando() { return this.recorder?.state === 'recording'; }

  parar() {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') return resolve(null);
      const duracao = this.segundos;
      this.recorder.onstop = () => {
        const tipo = this.recorder.mimeType || 'video/webm';
        resolve({ blob: new Blob(this.partes, { type: tipo }), tipo, duracao });
      };
      this.recorder.stop();
    });
  }

  desligar() {
    try { this.mixer.mestre.disconnect(this.ganhoMusica); } catch { /* já desligado */ }
    this.fonteMic?.disconnect();
  }
}

export function extensao(tipo) {
  return tipo.startsWith('video/mp4') ? 'mp4' : 'webm';
}
