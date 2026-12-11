'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { GettingStartedStep } from '@/lib/getting-started-core';

/**
 * First-run checklist. Steps tick themselves from the organization's data
 * (lib/getting-started-core.ts); "Hide" is remembered in this browser only,
 * so it is a convenience, never the record of anything.
 */
export function GettingStarted({ steps, orgKey }: { steps: GettingStartedStep[]; orgKey: string }) {
  const storageKey = `broc.gettingStarted.hidden.${orgKey}`;
  const [hidden, setHidden] = useState(false);
  // Storage exists only in the browser, so it is read after mount; reading it
  // while rendering would make server and client HTML differ (see
  // components/layout/UnitPreferences.tsx for the same pattern).
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
      if (window.localStorage.getItem(storageKey) === '1') setHidden(true);
    } catch { /* storage unavailable: show it */ }
  }, [storageKey]);
  if (hidden) return null;

  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  function hide() {
    try { window.localStorage.setItem(storageKey, '1'); } catch { /* storage unavailable: hide for this visit only */ }
    setHidden(true);
  }

  return (
    <Card className="mb-6 border-emerald-200">
      <CardContent className="py-4">
        <div className="flex items-start justify-between gap-4 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Getting started</h2>
            <p className="text-xs text-gray-500">{done} of {steps.length} done. Each step ticks itself once it is.</p>
          </div>
          <button type="button" onClick={hide} className="text-gray-400 hover:text-gray-600 inline-flex items-center gap-1 text-xs" aria-label="Hide getting started">
            Hide <X size={14} />
          </button>
        </div>
        <div className="h-1.5 rounded-full bg-gray-100 mb-3 overflow-hidden">
          <div className="h-full bg-emerald-500" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
        <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s) => (
            <li key={s.key}>
              <Link href={s.href}
                className={`block h-full rounded-lg border px-3 py-2.5 transition-colors ${s.done
                  ? 'border-gray-100 bg-gray-50 text-gray-400'
                  : s === next ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100' : 'border-gray-200 hover:bg-gray-50'}`}>
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {s.done ? <CheckCircle2 size={15} className="text-emerald-500 shrink-0" /> : <Circle size={15} className="text-gray-300 shrink-0" />}
                  <span className={s.done ? 'line-through decoration-gray-300' : 'text-gray-900'}>{s.title}</span>
                </span>
                {!s.done && <span className="block mt-1 text-xs text-gray-500">{s.detail}</span>}
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
