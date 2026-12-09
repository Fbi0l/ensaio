// Tela de login e cadastro.
import { modoLocal } from './config.js';
import { entrar, cadastrar, recuperarSenha, usuarioAtual } from './auth.js';
import { abas, avisar } from './ui.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const destino = () => {
  const v = params.get('voltar');
  return v && v.startsWith('/') && !v.startsWith('//') ? v : 'app/';
};

if (modoLocal()) {
  $('aviso-local').classList.remove('oculto');
  $('form').classList.add('oculto');
  $('abas').classList.add('oculto');
} else if (await usuarioAtual()) {
  location.replace(destino());
}

let modo = 'entrar';
const controle = abas($('abas'), (v) => {
  modo = v;
  const cad = v === 'cadastro';
  $('campo-nome').classList.toggle('oculto', !cad);
  $('termos').classList.toggle('oculto', !cad);
  $('esqueci').classList.toggle('oculto', cad);
  $('enviar').textContent = cad ? 'Criar conta' : 'Entrar';
  $('senha').autocomplete = cad ? 'new-password' : 'current-password';
});
if (params.get('modo') === 'cadastro') controle.ativar('cadastro');

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('email').value.trim();
  const senha = $('senha').value;
  if (!/^\S+@\S+\.\S+$/.test(email)) return avisar('Digite um e-mail válido.', 'erro');
  if (senha.length < 8) return avisar('A senha precisa ter pelo menos 8 caracteres.', 'erro');
  const botao = $('enviar');
  botao.disabled = true;
  try {
    if (modo === 'cadastro') {
      const r = await cadastrar(email, senha, $('nome').value.trim());
      if (r.precisaConfirmar) avisar('Conta criada! Confirme pelo link que enviamos ao seu e-mail.', 'ok');
      else location.href = destino();
    } else {
      await entrar(email, senha);
      location.href = destino();
    }
  } catch (err) {
    avisar(err.message, 'erro');
  } finally {
    botao.disabled = false;
  }
});

$('esqueci').addEventListener('click', async () => {
  const email = $('email').value.trim();
  if (!email) return avisar('Digite seu e-mail acima primeiro.', 'erro');
  try {
    await recuperarSenha(email);
    avisar('Se o e-mail tiver conta, enviamos um link para criar nova senha.', 'ok');
  } catch (err) { avisar(err.message, 'erro'); }
});
