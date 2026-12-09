-- Ensaio: perfis, papéis e controle de uso do plano grátis.
-- O áudio e os vídeos NÃO ficam no banco: ficam no aparelho do usuário.

create table if not exists public.perfis (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text check (char_length(nome) <= 120),
  plano text not null default 'gratis' check (plano in ('gratis', 'pro')),
  papel text not null default 'usuario' check (papel in ('usuario', 'admin')),
  criado_em timestamptz not null default now()
);

create table if not exists public.separacoes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  titulo text check (char_length(titulo) <= 200),
  duracao_seg integer check (duracao_seg between 0 and 3600),
  criado_em timestamptz not null default now()
);
create index if not exists separacoes_user_mes on public.separacoes (user_id, criado_em desc);

alter table public.perfis enable row level security;
alter table public.separacoes enable row level security;

-- Admin (security definer para não cair em recursão no RLS de perfis)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'admin');
$$;

create policy "perfil: dono lê" on public.perfis for select using (id = auth.uid() or public.is_admin());
create policy "perfil: dono edita nome" on public.perfis for update using (id = auth.uid()) with check (id = auth.uid());
create policy "separações: dono lê" on public.separacoes for select using (user_id = auth.uid() or public.is_admin());
-- Sem política de insert: só a função registrar_separacao grava.

-- Usuário não pode mudar o próprio plano nem papel pelo front-end.
create or replace function public.proteger_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (new.plano is distinct from old.plano or new.papel is distinct from old.papel) then
    raise exception 'Sem permissão para alterar plano ou papel';
  end if;
  return new;
end $$;
create trigger perfis_proteger before update on public.perfis
  for each row execute function public.proteger_perfil();

-- Cria o perfil quando a conta é criada.
create or replace function public.criar_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome) values (new.id, left(coalesce(new.raw_user_meta_data ->> 'nome', ''), 120))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.criar_perfil();

-- Confere o limite do mês e registra a separação.
create or replace function public.registrar_separacao(p_titulo text, p_duracao integer)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_plano text;
  v_usadas integer;
  v_limite integer := 5; -- manter igual a LIMITE_GRATIS_MES em js/config.js
begin
  if auth.uid() is null then raise exception 'Faça login'; end if;
  select plano into v_plano from public.perfis where id = auth.uid();
  select count(*) into v_usadas from public.separacoes
    where user_id = auth.uid() and criado_em >= date_trunc('month', now());
  if coalesce(v_plano, 'gratis') = 'gratis' and v_usadas >= v_limite then
    return json_build_object('permitido', false, 'usadas', v_usadas, 'limite', v_limite);
  end if;
  insert into public.separacoes (user_id, titulo, duracao_seg)
    values (auth.uid(), left(p_titulo, 200), greatest(0, least(p_duracao, 3600)));
  return json_build_object('permitido', true, 'usadas', v_usadas + 1, 'limite', v_limite);
end $$;

revoke all on function public.registrar_separacao(text, integer) from public, anon;
grant execute on function public.registrar_separacao(text, integer) to authenticated;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
