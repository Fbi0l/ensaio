import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
const db = new PGlite();
await db.exec(`
create schema auth; create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create role anon; create role authenticated;`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261209000000_inicial.sql', import.meta.url),'utf8'));
const u1='11111111-1111-1111-1111-111111111111', u2='22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users values ('${u1}','{"nome":"Ana"}'),('${u2}','{}');
grant usage on schema public to authenticated; grant select, update on public.perfis to authenticated; grant select on public.separacoes to authenticated;`);
const como = async (uid, sql) => { await db.exec(`set role authenticated; select set_config('app.uid','${uid}',false);`); try { return await db.query(sql); } finally { await db.exec('reset role'); } };
console.log('perfil criado:', (await db.query('select nome, plano, papel from perfis order by nome')).rows);
for (let i=0;i<6;i++) { const r = await como(u1, "select registrar_separacao('musica', 200) r"); console.log('sep', i+1, JSON.stringify(r.rows[0].r)); }
console.log('u2 vê separações de u1:', (await como(u2,'select count(*) from separacoes')).rows[0]);
console.log('u2 vê perfis:', (await como(u2,'select count(*) from perfis')).rows[0]);
try { await como(u1, "update perfis set plano='pro' where id='"+u1+"'"); console.log('FALHA: mudou plano'); } catch(e){ console.log('bloqueou mudar plano:', e.message); }
try { await como(u1, "insert into separacoes (titulo) values ('x')"); console.log('FALHA: insert direto'); } catch(e){ console.log('bloqueou insert direto:', e.message.slice(0,60)); }
await como(u1, "update perfis set nome='Ana B' where id='"+u1+"'"); console.log('editar nome ok');
