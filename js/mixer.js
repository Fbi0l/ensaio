// Mixer de estudo: toca as 6 faixas juntas com volume, mudo e solo por faixa,
// velocidade sem mudar o tom (preservesPitch do navegador) e loop A-B.
// A saída também vai para um MediaStream, usado pela gravação de vídeo.

const TOLERANCIA_SYNC = 0.06; // segundos de diferença aceitos entre faixas

export class Mixer {
  constructor(faixas) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    this.mestre = this.ctx.createGain();
    this.saidaGravacao = this.ctx.createMediaStreamDestination();
    this.mestre.connect(this.ctx.destination);
    this.mestre.connect(this.saidaGravacao);
    this.canais = new Map();
    this.loop = { ativo: false, a: 0, b: 0 };
    this.velocidade = 1;
    this.tocando = false;
    this.ouvintes = new Set();
    this.urls = [];

    for (const [nome, blob] of Object.entries(faixas)) {
      const url = URL.createObjectURL(blob);
      this.urls.push(url);
      const el = new Audio();
      el.src = url;
      el.preload = 'auto';
      el.preservesPitch = true;
      el.mozPreservesPitch = true;
      el.webkitPreservesPitch = true;
      const fonte = this.ctx.createMediaElementSource(el);
      const volume = this.ctx.createGain();
      const corte = this.ctx.createGain();
      fonte.connect(volume).connect(corte).connect(this.mestre);
      this.canais.set(nome, { el, volume, corte, mudo: false, solo: false, nivel: 1 });
    }
    this.lider = [...this.canais.values()][0].el;
    this.lider.addEventListener('ended', () => this.pausar());
    this._loopVisual = this._loopVisual.bind(this);
  }

  get duracao() { return this.lider.duration || 0; }
  get tempo() { return this.lider.currentTime || 0; }

  aoMudar(fn) { this.ouvintes.add(fn); return () => this.ouvintes.delete(fn); }
  _avisar() { for (const fn of this.ouvintes) fn(this); }

  async pronto() {
    await Promise.all([...this.canais.values()].map(({ el }) =>
      el.readyState >= 1 ? null : new Promise((r) => el.addEventListener('loadedmetadata', r, { once: true }))));
  }

  async tocar() {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.loop.ativo && (this.tempo < this.loop.a || this.tempo >= this.loop.b)) this.irPara(this.loop.a);
    const t = this.tempo;
    for (const { el } of this.canais.values()) { el.currentTime = t; el.playbackRate = this.velocidade; }
    await Promise.all([...this.canais.values()].map(({ el }) => el.play()));
    this.tocando = true;
    requestAnimationFrame(this._loopVisual);
    this._avisar();
  }

  pausar() {
    for (const { el } of this.canais.values()) el.pause();
    this.tocando = false;
    this._avisar();
  }

  alternar() { return this.tocando ? this.pausar() : this.tocar(); }

  irPara(seg) {
    const t = Math.max(0, Math.min(seg, this.duracao || seg));
    for (const { el } of this.canais.values()) el.currentTime = t;
    this._avisar();
  }

  definirVelocidade(v) {
    this.velocidade = v;
    for (const { el } of this.canais.values()) el.playbackRate = v;
    this._avisar();
  }

  definirVolume(nome, v) {
    const c = this.canais.get(nome);
    c.nivel = v;
    c.volume.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
    this._avisar();
  }

  definirVolumeGeral(v) { this.mestre.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015); }

  alternarMudo(nome) { const c = this.canais.get(nome); c.mudo = !c.mudo; this._aplicarCortes(); }
  alternarSolo(nome) { const c = this.canais.get(nome); c.solo = !c.solo; this._aplicarCortes(); }

  // Atalhos de estudo: "tirar" uma faixa (ex.: tocar junto sem a guitarra).
  so(nome) { for (const [n, c] of this.canais) { c.solo = n === nome; c.mudo = false; } this._aplicarCortes(); }
  sem(nome) { for (const [n, c] of this.canais) { c.solo = false; c.mudo = n === nome; } this._aplicarCortes(); }
  restaurar() { for (const c of this.canais.values()) { c.solo = false; c.mudo = false; } this._aplicarCortes(); }

  _aplicarCortes() {
    const algumSolo = [...this.canais.values()].some((c) => c.solo);
    for (const c of this.canais.values()) {
      const ativo = algumSolo ? c.solo : !c.mudo;
      c.corte.gain.setTargetAtTime(ativo ? 1 : 0, this.ctx.currentTime, 0.015);
    }
    this._avisar();
  }

  definirLoop(a, b) {
    if (b - a < 0.5) return false;
    this.loop = { ativo: true, a, b };
    this._avisar();
    return true;
  }

  desligarLoop() { this.loop.ativo = false; this._avisar(); }

  _loopVisual() {
    if (!this.tocando) return;
    const t = this.tempo;
    if (this.loop.ativo && t >= this.loop.b) {
      this.irPara(this.loop.a);
    } else {
      for (const { el } of this.canais.values()) {
        if (el !== this.lider && Math.abs(el.currentTime - t) > TOLERANCIA_SYNC) el.currentTime = t;
      }
    }
    this._avisar();
    requestAnimationFrame(this._loopVisual);
  }

  destruir() {
    this.pausar();
    for (const { el } of this.canais.values()) { el.removeAttribute('src'); el.load(); }
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.ctx.close();
  }
}
