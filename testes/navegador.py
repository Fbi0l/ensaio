# Escolhe o motor dos testes: NAVEGADOR=webkit (Safari) ou firefox; padrão chromium.
# No WebKit o contexto anônimo não guarda Blobs no IndexedDB (como a janela privada do Safari),
# então cada contexto vira um perfil de verdade numa pasta temporária.
import os, tempfile, shutil
NOME = os.environ.get('NAVEGADOR', 'chromium')

class _PerfilWebKit:
    def __init__(self, p): self.p, self.ctxs, self.pastas = p, [], []
    def new_context(self, **kw):
        pasta = tempfile.mkdtemp(prefix='ensaio-webkit-'); self.pastas.append(pasta)
        ctx = self.p.webkit.launch_persistent_context(pasta, **kw); self.ctxs.append(ctx)
        livre = list(ctx.pages)  # a 1ª página já aberta é reaproveitada (fechar a última encerra o navegador)
        original = ctx.new_page
        ctx.new_page = lambda: livre.pop() if livre else original()
        return ctx
    def new_page(self, **kw): return self.new_context(**kw).new_page()
    def close(self):
        for c in self.ctxs: c.close()
        for d in self.pastas: shutil.rmtree(d, ignore_errors=True)

def lancar(p, args=None):
    if NOME == 'chromium':
        return p.chromium.launch(args=args or [])
    if NOME == 'webkit':
        return _PerfilWebKit(p)
    return getattr(p, NOME).launch()
