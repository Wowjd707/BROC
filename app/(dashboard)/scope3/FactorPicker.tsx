'use client';

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { searchFactors } from '@/lib/scope3-factor-search';

interface PickerFactor {
  id: string;
  activity_key: string;
  label: string | null;
  factor_value: number | string;
  activity_unit: string;
  factor_source: string;
  data_year: number;
}

/**
 * Type-to-search for a factor library too large for a dropdown (a spend-based
 * set has one factor per industry). Search by code prefix or by words from
 * the industry name; the chosen factor shows as a chip with its figure.
 */
export function FactorPicker<T extends PickerFactor>({ factors, value, onChange, describe, error }: {
  factors: T[];
  value: string;
  onChange: (id: string) => void;
  describe: (f: T) => string;
  error?: string;
}) {
  const [q, setQ] = useState('');
  const matches = useMemo(() => searchFactors(factors, q), [factors, q]);
  const selected = factors.find((f) => f.id === value);

  if (selected) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm">
        <span className="flex-1 text-emerald-900">
          <span className="font-mono text-xs text-emerald-700 mr-1.5">{selected.activity_key}</span>{describe(selected)}
        </span>
        <button type="button" onClick={() => onChange('')} aria-label="Choose a different factor" className="text-emerald-700 hover:text-emerald-900">
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Input value={q} onChange={(e) => setQ(e.target.value)} error={error}
        placeholder={`Search ${factors.length.toLocaleString()} factors by code or name, e.g. 3311 or steel mills`} />
      {q.trim() && (
        matches.length === 0 ? (
          <p className="text-xs text-gray-500 px-1">Nothing matches. Try fewer words, or the first digits of the code.</p>
        ) : (
          <ul className="max-h-64 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-100" role="listbox">
            {matches.map((f) => (
              <li key={f.id}>
                <button type="button" role="option" aria-selected={false}
                  onClick={() => { onChange(f.id); setQ(''); }}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
                  <span className="font-mono text-xs text-gray-500 mr-1.5">{f.activity_key}</span>{describe(f)}
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
