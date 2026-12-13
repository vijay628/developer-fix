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
      <label
        htmlFor="target-size-input"
        className="block text-sm font-medium text-slate-700"
      >
        Target File Size
      </label>

      <div className="flex items-stretch gap-2">
        <input
          id="target-size-input"
          type="number"
          min={unit === 'MB' ? 0.1 : 10}
          step={unit === 'MB' ? '0.1' : '1'}
          value={value || ''}
          onChange={(e) => onChangeValue(Number(e.target.value))}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:outline-none"
          placeholder="Enter target size"
        />

        <select
          aria-label="File size unit"
          value={unit}
          onChange={(e) => onChangeUnit(e.target.value as SizeUnit)}
          className="shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
        >
          <option value="KB">KB</option>
          <option value="MB">MB</option>
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => {
          const isSelected = value === preset.value && unit === preset.unit;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                onChangeValue(preset.value);
                onChangeUnit(preset.unit);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                isSelected
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-blue-100 hover:text-blue-700'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}