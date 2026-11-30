/**
 * Pakeičia agentūros portalo vartotojo slaptažodį.
 *
 * Naudojimas:
 *   SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/reset-agency-user-password.ts monika.z@openagency.lt NaujasSlapt123
 */
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config/index';

const [, , email, password] = process.argv;

if (!email || !password) {
  console.error('Naudojimas: npx tsx scripts/reset-agency-user-password.ts <email> <naujas-slaptazodis>');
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
    throw new Error(`Vartotojas nerastas: ${email}`);
  }

  const { error } = await admin.auth.admin.updateUserById(user.id, { password });
  if (error) throw error;

  console.log(`Slaptažodis pakeistas: ${email}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
