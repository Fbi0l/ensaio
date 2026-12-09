// Login, sessão e limite de uso do plano.
import { supabase } from './supabase.js';
import { modoLocal } from './config.js';

const raiz = () => new URL('../', import.meta.url).href;

export async function usuarioAtual() {
  const sb = await supabase();
  if (!sb) return { local: true, email: 'Modo local', plano: 'local' };
  const { data, error } = await sb.auth.getSession();
  if (error || !data.session) return null;
  const user = data.session.user;
  const { data: perfil } = await sb.from('perfis').select('nome, plano, papel').eq('id', user.id).maybeSingle();
  return { id: user.id, email: user.email, nome: perfil?.nome || '', plano: perfil?.plano || 'gratis', papel: perfil?.papel || 'usuario' };
}

export async function exigirLogin() {
  const u = await usuarioAtual();
  if (!u) {
    location.replace(`${raiz()}entrar.html?voltar=${encodeURIComponent(location.pathname + location.search)}`);
    return new Promise(() => {}); // segura a tela até redirecionar
  }
  return u;
}

export async function entrar(email, senha) {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithPassword({ email, password: senha });
  if (error) throw new Error(traduzir(error));
}

export async function cadastrar(email, senha, nome) {
  const sb = await supabase();
  const { data, error } = await sb.auth.signUp({
    email, password: senha,
    options: { data: { nome }, emailRedirectTo: `${raiz()}app/` },
  });
  if (error) throw new Error(traduzir(error));
  return { precisaConfirmar: !data.session };
}

export async function recuperarSenha(email) {
  const sb = await supabase();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${raiz()}nova-senha.html` });
  if (error) throw new Error(traduzir(error));
}

export async function sair() {
  const sb = await supabase();
  if (sb) await sb.auth.signOut();
  location.href = raiz();
}

/** Confere no banco se o usuário ainda pode separar músicas neste mês. */
export async function registrarSeparacao(titulo, duracao) {
  if (modoLocal()) return { permitido: true };
  const sb = await supabase();
  const { data, error } = await sb.rpc('registrar_separacao', { p_titulo: titulo.slice(0, 200), p_duracao: Math.round(duracao) });
  if (error) throw new Error('Não consegui conferir seu plano. Verifique a internet e tente de novo.');
  return data; // { permitido, usadas, limite }
}

function traduzir(error) {
  const m = (error.message || '').toLowerCase();
  if (m.includes('invalid login')) return 'E-mail ou senha incorretos.';
  if (m.includes('already registered')) return 'Esse e-mail já tem conta. Tente entrar.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar (veja sua caixa de entrada).';
  if (m.includes('password')) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (m.includes('rate limit')) return 'Muitas tentativas. Espere um pouco e tente de novo.';
  return 'Algo deu errado. Tente de novo em instantes.';
}
