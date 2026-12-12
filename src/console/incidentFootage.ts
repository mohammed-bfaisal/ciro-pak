// Real footage kept for named incidents. Drop the file in public/demo/incidents and it shows in the Camera tab.
import type { Incident } from '../ops/types';

const FOOTAGE: { match: RegExp; file: string; label: string }[] = [
  { match: /zainab/i, file: '/demo/incidents/zainab-market-fire.mp4', label: 'Zainab Market, Saddar fire' },
];

export function footageFor(incident: Incident): { file: string; label: string } | null {
  const text = `${incident.address_text ?? ''} ${incident.extracted?.location?.value ?? ''}`;
  return FOOTAGE.find((f) => f.match.test(text)) ?? null;
}
