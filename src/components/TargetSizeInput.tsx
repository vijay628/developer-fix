'use client';

import { SizeUnit } from '@/lib/fileProcessor';

interface Props {
  value: number;
  unit: SizeUnit;
  onChangeValue: (val: number) => void;
  onChangeUnit: (unit: SizeUnit) => void;
}

const PRESETS: { label: string; value: number; unit: SizeUnit }[] = [
  { label: '50 KB', value: 50, unit: 'KB' },
  { label: '100 KB', value: 100, unit: 'KB' },
  { label: '200 KB', value: 200, unit: 'KB' },
  { label: '500 KB', value: 500, unit: 'KB' },
  { label: '1 MB', value: 1, unit: 'MB' },
];

export default function TargetSizeInput({
  value,
  unit,
  onChangeValue,
  onChangeUnit,
}: Props) {
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium text-slate-700">
        Target File Size
      </label>

      <div className="flex gap-2">
        <input
          type="number"
          min={10}
          value={value}
          onChange={(e) => onChangeValue(Number(e.target.value))}
          className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-slate-900 focus:border-blue-600 focus:outline-none"
          placeholder="Enter target size"
        />

        <div className="flex rounded-lg border border-slate-300 overflow-hidden">
          {(['KB', 'MB'] as SizeUnit[]).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => onChangeUnit(u)}
              className={`px-4 py-2.5 text-sm font-semibold transition ${
                unit === u
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {u}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              onChangeValue(preset.value);
              onChangeUnit(preset.unit);
            }}
            className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-blue-100 hover:text-blue-700 transition"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}