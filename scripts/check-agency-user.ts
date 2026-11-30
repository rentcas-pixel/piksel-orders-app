/**
 * Patikrina agentūros vartotoją Supabase.
 *
 * Naudojimas:
 *   SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/check-agency-user.ts monika.z@openagency.lt
 */
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config/index';

const [, , email] = process.argv;

if (!email) {
  console.error('Naudojimas: npx tsx scripts/check-agency-user.ts <email>');
  process.exit(1);
}

const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!serviceKey) {
  console.error('Trūksta SUPABASE_SERVICE_ROLE_KEY aplinkos kintamojo.');
  process.exit(1);
}

const admin = createClient(config.supabase.url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listError) throw listError;

  const user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!user) {
    console.log('Vartotojas nerastas auth.users:', email);
    process.exit(1);
  }

  console.log('Auth vartotojas:', {
    id: user.id,
    email: user.email,
    confirmed: Boolean(user.email_confirmed_at),
    lastSignIn: user.last_sign_in_at,
  });

  const { data: link, error: linkError } = await admin
    .from('agency_users')
    .select('agency_id, agencies(name, slug)')
    .eq('user_id', user.id)
    .maybeSingle();

  if (linkError) throw linkError;
  if (!link) {
    console.log('ĮSPĖJIMAS: agency_users ryšio nėra — prisijungus bus „nepririšta prie agentūros“.');
    return;
  }

  const agency = link.agencies as { name: string; slug: string } | null;
  console.log('Agentūra:', agency?.name, `(${agency?.slug})`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
