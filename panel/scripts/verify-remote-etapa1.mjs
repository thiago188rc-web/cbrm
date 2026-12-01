// Verificación de la Etapa 1 contra el Supabase REAL (no PGlite): crea
// usuarios de prueba temporales, entra con cada uno con su sesión de verdad
// (clave publicable + contraseña) y prueba qué puede leer y escribir. Al
// final borra todo lo que creó, también si algo falla.
//
// Uso (desde panel/):  node --env-file=.env.local scripts/verify-remote-etapa1.mjs
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SEC = process.env.SUPABASE_SECRET_KEY;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL, SEC, opts);
const tag = 'verif-' + randomBytes(3).toString('hex');
const pass = () => randomBytes(18).toString('base64url');

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  → ' + detail}`);
};

const creados = [];
async function crear(role, active = true) {
  const email = `${tag}-${role}${active ? '' : '-baja'}@example.com`;
  const password = pass();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${email}: ${error.message}`);
  creados.push(data.user.id);
  const act = createClient(URL, SEC, { ...opts, global: { headers: { 'x-actor-id': creados[0] ?? data.user.id } } });
  const { error: e2 } = await act.from('profiles').insert({ id: data.user.id, email, full_name: `Prueba ${role}`, role, active });
  if (e2) throw new Error(`profile ${email}: ${e2.message}`);
  const cli = createClient(URL, PUB, opts);
  const { error: e3 } = await cli.auth.signInWithPassword({ email, password });
  return { id: data.user.id, cli, signInError: e3?.message };
}

try {
  const nexa = await crear('nexa_admin');
  const rmA = await crear('rm_admin');
  const vend = await crear('rm_vendedor');
  const baja = await crear('rm_vendedor', false);

  check('los usuarios activos entran con su contraseña', !nexa.signInError && !rmA.signInError && !vend.signInError,
    [nexa.signInError, rmA.signInError, vend.signInError].join(' | '));

  // Registro abierto deshabilitado
  const anonCli = createClient(URL, PUB, opts);
  const { error: signupErr } = await anonCli.auth.signUp({ email: `${tag}-intruso@example.com`, password: pass() });
  check('nadie puede registrarse por su cuenta', !!signupErr, 'signUp no dio error');

  // Visitante sin sesión
  let r = await anonCli.from('profiles').select('id');
  check('sin sesión no se leen perfiles', !!r.error || (r.data ?? []).length === 0, JSON.stringify(r.data));
  r = await anonCli.from('audit_log').select('id');
  check('sin sesión no se lee la auditoría', !!r.error || (r.data ?? []).length === 0, JSON.stringify(r.data));

  // Vendedor
  r = await vend.cli.from('profiles').select('id').in('id', creados);
  check('vendedor ve al equipo', (r.data ?? []).length === 4, JSON.stringify(r));
  r = await vend.cli.from('audit_log').select('id').limit(1);
  check('vendedor no ve la auditoría', !r.error && (r.data ?? []).length === 0, JSON.stringify(r));
  r = await vend.cli.from('profiles').update({ full_name: 'Prueba vendedor editado' }).eq('id', vend.id).select('id');
  check('vendedor edita su nombre', (r.data ?? []).length === 1, JSON.stringify(r));
  r = await vend.cli.from('profiles').update({ role: 'rm_admin' }).eq('id', vend.id).select('id');
  check('vendedor NO puede cambiarse el rol', !!r.error, JSON.stringify(r));
  r = await vend.cli.from('profiles').update({ full_name: 'hack' }).eq('id', rmA.id).select('id');
  check('vendedor no edita a otro', (r.data ?? []).length === 0, JSON.stringify(r));
  r = await vend.cli.from('audit_log').insert({ action: 'x', entity: 'y' });
  check('nadie escribe la auditoría a mano', !!r.error, JSON.stringify(r));
  r = await vend.cli.rpc('my_role');
  check('las funciones internas no están expuestas', !!r.error, JSON.stringify(r));

  // Dado de baja: aunque entrara con un token, no ve nada
  const { data: linkBaja } = await admin.auth.admin.generateLink({ type: 'magiclink', email: `${tag}-rm_vendedor-baja@example.com` });
  const bajaCli = createClient(URL, PUB, opts);
  await bajaCli.auth.verifyOtp({ type: 'magiclink', token_hash: linkBaja.properties.hashed_token });
  r = await bajaCli.from('profiles').select('id');
  check('usuario dado de baja no ve nada aunque tenga token', (r.data ?? []).length === 0, JSON.stringify(r));

  // Administradores
  r = await rmA.cli.from('audit_log').select('id').limit(5);
  check('RM admin lee la auditoría', (r.data ?? []).length > 0, JSON.stringify(r));
  r = await nexa.cli.from('audit_log').select('actor_id').eq('entity', 'profiles').eq('entity_id', rmA.id).eq('action', 'insert');
  check('la auditoría registra al autor real (cabecera del servidor)', r.data?.[0]?.actor_id === nexa.id, JSON.stringify(r));
  r = await rmA.cli.from('profiles').delete().eq('id', vend.id).select('id');
  check('ni un admin borra perfiles desde la API', !!r.error || (r.data ?? []).length === 0, JSON.stringify(r));
  r = await rmA.cli.from('profiles').update({ role: 'nexa_admin' }).eq('id', rmA.id).select('id');
  check('RM admin no puede ascenderse a NEXA desde la API', !!r.error, JSON.stringify(r));
} catch (e) {
  fails++;
  console.log('ERROR', e.message);
} finally {
  // Limpieza: perfiles (cascade desde auth.users) y su rastro en auditoría.
  for (const id of creados) await admin.auth.admin.deleteUser(id);
  const { data: rest } = await admin.from('profiles').select('id').in('id', creados);
  await admin.from('audit_log').delete().in('entity_id', creados);
  console.log(`\nLimpieza: ${creados.length} usuarios de prueba borrados, quedan ${rest?.length ?? '?'} perfiles de prueba.`);
}
console.log(fails ? `${fails} prueba(s) fallaron` : 'Todas las pruebas pasaron contra la base real');
process.exit(fails ? 1 : 0);
