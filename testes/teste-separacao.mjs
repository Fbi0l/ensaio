import ort from 'onnxruntime-node';
import { separar, FAIXAS, TAXA, N_AMOSTRAS } from '../js/separacao-core.js';
const seg = 18, n = seg*TAXA;
const L = new Float32Array(n), R = new Float32Array(n), baixo = new Float32Array(n);
for (let i=0;i<n;i++){ const t=i/TAXA;
  baixo[i]=0.3*Math.sin(2*Math.PI*55*t);
  const beat=(t%0.5)<0.03 ? (Math.random()*2-1)*0.6*Math.exp(-((t%0.5)/0.01)) : 0;
  L[i]=baixo[i]+beat; R[i]=baixo[i]+beat; }
const sess = await ort.InferenceSession.create(process.argv[2],{executionProviders:['cpu'],enableCpuMemArena:false,enableMemPattern:false,graphOptimizationLevel:'disabled',intraOpNumThreads:2});
console.log('in',sess.inputNames,'out',sess.outputNames);
const t0=Date.now();
const res = Array.from({ length: 6 }, () => new Int16Array(2 * L.length));
await separar(async (x)=>{ const o=await sess.run({mix:new ort.Tensor('float32',x,[1,2,N_AMOSTRAS])}); return o.stems.data; }, L, R, {
  aoFechar: (b, inicio, partes) => partes.forEach((p, f) => res[f].set(p, 2 * inicio)),
  aoProgredir: (a,b)=>console.log('bloco',a,'/',b, ((Date.now()-t0)/1000).toFixed(1)+'s') });
let erro=0, ref=0; const energia=FAIXAS.map(()=>0);
for (let i=0;i<n;i++){ let s=0; FAIXAS.forEach((f,k)=>{const v=res[k][2*i]/32767; s+=v; energia[k]+=v**2;}); erro+=(s-L[i])**2; ref+=L[i]**2; }
console.log('erro relativo soma vs mistura', (erro/ref).toFixed(4));
FAIXAS.forEach((f,k)=>console.log(f, (energia[k]/ref).toFixed(3)));
console.log('tempo total', ((Date.now()-t0)/1000).toFixed(1),'s para',seg,'s de áudio');
