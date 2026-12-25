# Gera modelo/htdemucs-6s-v1.onnx a partir do htdemucs_6s fp16 da StemSplitio (MIT):
#  1) dobra as contas de tamanho que dão sempre o mesmo resultado (24.819 → 1.570 operações);
#  2) tira do modelo o espectro (STFT/ISTFT), feito em js/espectro.js com FFT (−134 MB de tabelas);
#  3) devolve a ordem original das operações. Os pesos não mudam (continuam fp16).
# Uso: pip install onnx onnxruntime; python3 testes/modelo/gerar-modelo.py original.onnx saida.onnx
import heapq, os, subprocess, sys, tempfile
import onnx
from onnx import helper, TensorProto as T

GRANDE = 2048  # bytes: daqui para cima é peso (não mexer)

# Passos 1a e 1b em processos separados: devolvem a memória ao terminar (o 1b usa ~6 GB).
SEPARAR_PESOS = '''
import sys, onnx
from onnx import helper
m = onnx.load(sys.argv[1]); g = m.graph
# Os pesos viram entradas durante a otimização, para não serem convertidos para fp32.
pesos = [t for t in g.initializer if len(t.raw_data) > int(sys.argv[3])]
g.input.extend(helper.make_tensor_value_info(t.name, t.data_type, list(t.dims)) for t in pesos)
resto = [t for t in g.initializer if len(t.raw_data) <= int(sys.argv[3])]
del g.initializer[:]; g.initializer.extend(resto)
onnx.save(m, sys.argv[2])'''
DOBRAR_CONTAS = '''
import sys, onnxruntime as ort
so = ort.SessionOptions(); so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
so.optimized_model_filepath = sys.argv[2]
ort.InferenceSession(sys.argv[1], so, providers=['CPUExecutionProvider'])'''

entrada, saida = sys.argv[1:3]
with tempfile.TemporaryDirectory() as d:
    a, b = os.path.join(d, 'a.onnx'), os.path.join(d, 'b.onnx')
    subprocess.run([sys.executable, '-c', SEPARAR_PESOS, entrada, a, str(GRANDE)], check=True)
    subprocess.run([sys.executable, '-c', DOBRAR_CONTAS, a, b], check=True)
    m = onnx.load(b)
orig = onnx.load(entrada)
ordem = {x: i for i, n in enumerate(orig.graph.node) for x in n.output}
pesos = {t.name: t for t in orig.graph.initializer if len(t.raw_data) > GRANDE}
g = m.graph

# Corte: entra o espectro pronto; saem o ramo do tempo e o da frequência.
troca = {'/Slice_2_output_0': 'spec', '/Add_4_output_0': 'tempo', '/Reshape_4_output_0': 'freq'}
for n in g.node:
    for lista in (n.input, n.output):
        for k, x in enumerate(lista):
            if x in troca and not (lista is n.output and x == '/Slice_2_output_0'): lista[k] = troca[x]
vivos, nos = {'tempo', 'freq'}, []
for n in reversed(g.node):
    if any(x in vivos for x in n.output): nos.append(n); vivos |= set(n.input)
nos.reverse()

# Ordem original (cada peso é convertido logo antes de ser usado).
prod = {x: i for i, n in enumerate(nos) for x in n.output}; cons = {}
for i, n in enumerate(nos):
    for x in n.input: cons.setdefault(x, []).append(i)
def pri(i):
    n = nos[i]
    if n.op_type == 'Cast' and n.input[0] in pesos: return min(pri(j) for j in cons[n.output[0]]) - .5
    return min([ordem[x] for x in n.output if x in ordem] or [0])
falta = [len({x for x in n.input if x in prod}) for n in nos]
fila = [(pri(i), i) for i in range(len(nos)) if not falta[i]]; heapq.heapify(fila); novos = []
while fila:
    _, i = heapq.heappop(fila); novos.append(nos[i])
    for x in nos[i].output:
        for j in set(cons.get(x, [])):
            falta[j] -= 1
            if not falta[j]: heapq.heappush(fila, (pri(j), j))
assert len(novos) == len(nos)

ini = [i for i in g.initializer if i.name in vivos] + [t for k, t in pesos.items() if k in vivos]
nome = g.name
g2 = helper.make_graph(novos, nome, [
    helper.make_tensor_value_info('mix', T.FLOAT, [1, 2, 343980]),
    helper.make_tensor_value_info('spec', T.FLOAT, [1, 2, 2, 2048, 336]),
], [
    helper.make_tensor_value_info('tempo', T.FLOAT, [1, 6, 2, 343980]),
    helper.make_tensor_value_info('freq', T.FLOAT, [1, 6, 2, 2, 2048, 336]),
], ini)
f = helper.make_model(g2, opset_imports=[o for o in m.opset_import if o.domain in ('', 'com.microsoft')], ir_version=m.ir_version)
f.doc_string = 'htdemucs_6s (Demucs, Meta, MIT). Pesos: StemSplitio/htdemucs-6s-onnx fp16. Espectro (STFT/ISTFT) feito fora do modelo.'
onnx.save(f, saida)
print(saida, len(novos), 'operações', round(os.path.getsize(saida) / 1e6, 1), 'MB')
