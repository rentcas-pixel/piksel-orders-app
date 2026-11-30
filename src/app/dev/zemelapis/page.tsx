import { headers } from 'next/headers';
import { isLocalDevHost } from '@/lib/code-map/access';
import { CodeMapView } from './CodeMapView';

export const dynamic = 'force-dynamic';

export default async function CodeMapPage() {
  const host = (await headers()).get('host');
  if (!isLocalDevHost(host)) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16 text-gray-800">
        <h1 className="text-2xl font-semibold">Kodo žemėlapis čia nerodomas</h1>
        <p className="mt-3 text-sm leading-6">
          Šis puslapis skirtas tik kompiuteriui, kuriame rašomas kodas. Viešame adrese duomenų nėra.
        </p>
      </main>
    );
  }
  return <CodeMapView />;
}
