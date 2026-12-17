'use client';

import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isUsSite } from '@/lib/country-core';
import { POWER_PROFILER_URL } from '@/lib/grid-core';

export interface GridSubregion { code: string; factor: number }

/**
 * The eGRID subregion a US site's electricity is priced on. Without one, the
 * price comes from the ZIP table (a handful of ZIPs) or else the US national
 * average, and this says which before the site is saved.
 */
export function GridSubregionField({
  value, onChange, country, zip, subregions, coveredZips, nationalFactor,
}: {
  value: string;
  onChange: (v: string) => void;
  country: string;
  zip: string;
  subregions: GridSubregion[];
  coveredZips: string[];
  nationalFactor: number | null;
}) {
  if (!isUsSite(country)) return null;

  const zipCovered = zip.trim() !== '' && coveredZips.includes(zip.trim());
  const chosen = subregions.find((s) => s.code === value);
  const fmt = (n: number) => n.toFixed(4);

  let note: string;
  if (chosen) {
    note = `Electricity at this site is priced at ${fmt(chosen.factor)} kg CO₂e/kWh (eGRID ${chosen.code}).`;
  } else if (zipCovered) {
    note = `Priced from ZIP ${zip.trim()} in the factor table. Naming the subregion makes it explicit.`;
  } else {
    note = `Without a subregion, electricity here is priced at the US national average`
      + `${nationalFactor != null ? ` (${fmt(nationalFactor)} kg CO₂e/kWh)` : ''}, which can be off by 20% or more.`;
  }

  return (
    <div>
      <Label>eGRID subregion</Label>
      <Select value={value || '__none__'} onValueChange={(v) => onChange(v === '__none__' ? '' : v)}>
        <SelectTrigger aria-label="eGRID subregion"><SelectValue placeholder="Not set" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">Not set</SelectItem>
          {subregions.map((s) => (
            <SelectItem key={s.code} value={s.code}>{s.code} · {fmt(s.factor)} kg/kWh</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className={`text-xs mt-1 ${chosen || zipCovered ? 'text-gray-400' : 'text-amber-700'}`}>
        {note}{' '}
        <a href={POWER_PROFILER_URL} target="_blank" rel="noreferrer" className="underline">
          Look up a ZIP in EPA&apos;s Power Profiler
        </a>
        .
      </p>
    </div>
  );
}
