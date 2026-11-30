import { CANONICAL_AGENCY_OPTIONS } from '@/lib/agency-names';
import {
  normalizeCatalog,
  normalizeScreen,
  orderScreensLikeCalculator,
  seedPartners,
  type PlayCatalog,
  type PlayScreen,
} from '@/lib/play-catalog';
import { playCatalogRowToScreen, readPlayScreenCatalogRows } from '@/lib/play-screen-catalog';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const ROW_ID = 'playcatalog:main';

async function readStored(): Promise<unknown | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('comments')
    .select('text')
    .eq('order_id', ROW_ID)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.text) return null;
  try {
    return JSON.parse(String(data.text));
  } catch {
    return null;
  }
}

export async function seedPlayCatalog(): Promise<PlayCatalog> {
  const rows = await readPlayScreenCatalogRows();
  const screens = orderScreensLikeCalculator(
    rows
      .map((row, index) => normalizeScreen(row, rows.length - index))
      .filter((row): row is PlayScreen => Boolean(row))
  );
  return {
    screens,
    partners: seedPartners(screens),
    agencies: [...CANONICAL_AGENCY_OPTIONS],
  };
}

export async function getPlayCatalog(): Promise<{ catalog: PlayCatalog; source: 'cloud' | 'seed' }> {
  try {
    const stored = normalizeCatalog(await readStored(), CANONICAL_AGENCY_OPTIONS);
    if (stored) return { catalog: stored, source: 'cloud' };
  } catch (error) {
    console.error('Play katalogo nepavyko nuskaityti, naudojama pradinė kopija.', error);
  }
  return { catalog: await seedPlayCatalog(), source: 'seed' };
}

export async function savePlayCatalog(raw: unknown): Promise<PlayCatalog> {
  const catalog = normalizeCatalog(raw, CANONICAL_AGENCY_OPTIONS);
  if (!catalog) throw new Error('Katalogas netinkamas. Kiekvienam ekranui reikia pavadinimo ir id.');
  const client = createSupabaseAdminClient();
  const text = JSON.stringify(catalog);
  const now = new Date().toISOString();
  const { data: existing, error: readError } = await client
    .from('comments')
    .select('id')
    .eq('order_id', ROW_ID)
    .limit(1)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (existing?.id) {
    const { error } = await client
      .from('comments')
      .update({ text, updated_at: now })
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from('comments').insert({
      order_id: ROW_ID,
      text,
      visibility: 'internal',
      created_at: now,
      updated_at: now,
    });
    if (error) throw new Error(error.message);
  }
  return catalog;
}

export async function loadActivePlayScreenCatalog() {
  const { catalog } = await getPlayCatalog();
  return catalog.screens.map((row, index) =>
    playCatalogRowToScreen(row as unknown as Record<string, unknown>, index, catalog.screens.length)
  );
}
