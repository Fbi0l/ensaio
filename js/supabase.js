// Cliente Supabase único do app. Em modo local (sem URL configurada) devolve null.
import { CONFIG, modoLocal } from './config.js';

let cliente = null;

export async function supabase() {
  if (modoLocal()) return null;
  if (cliente) return cliente;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm');
  cliente = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  return cliente;
}
