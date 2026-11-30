export const PLAY_WORK_LINKS: { href: string; label: string; match: (path: string) => boolean }[] = [
  { href: '/monitoring', label: 'Stebėjimas', match: (path) => path.startsWith('/monitoring') },
  { href: '/devices', label: 'Devices', match: (path) => path.startsWith('/devices') },
  { href: '/media', label: 'Media', match: (path) => path.startsWith('/media') },
  { href: '/katalogas', label: 'Katalogas', match: (path) => path.startsWith('/katalogas') },
];
