import { readFileSync } from 'node:fs';

import { FIELD_SURVEY_COPY } from '@/constants/copy';

/** AC-W4 / AC-W6: the phone holds tonnes and truckloads only. No peso sign, payment or cost anywhere in the cross-check. */
describe('no pesos on the phone', () => {
  const files = [
    'src/features/surveys/api/caneReferenceApi.ts',
    'src/features/surveys/data/caneReferenceRepository.ts',
    'src/features/surveys/domain/caneCrossCheck.ts',
    'src/features/surveys/components/FarmerTruckloadsStepper.tsx',
    'drizzle/0049_cane_truckload_cross_check.sql',
  ];

  it.each(files)('%s mentions no peso, payment or cost', (file) => {
    const source = readFileSync(file, 'utf8');
    expect(source).not.toContain('₱');
    // The API module documents what it ignores; code and columns must not name a payment field.
    const code = source.split('\n').filter((line) => !line.trim().startsWith('*') && !line.trim().startsWith('//') && !line.trim().startsWith('/**')).join('\n');
    expect(code).not.toMatch(/php|payment|peso|production_cost/i);
  });

  it('the cross-check copy has no peso sign or payment word', () => {
    const copy = JSON.stringify(Object.entries(FIELD_SURVEY_COPY).filter(([key]) => /^caneEstimate$|^farmerTruckloads/.test(key)).map(([key, value]) => [key, typeof value === 'function' ? (value as (...args: string[]) => string)('1', '2', '3') : value]));
    expect(copy).not.toMatch(/₱|php|peso|payment|cost/i);
  });
});
