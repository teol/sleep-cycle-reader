import { CSV_COLUMNS } from '../../server/import.js';

export type SyntheticRow = Partial<Record<(typeof CSV_COLUMNS)[number], string>>;
export const baseline: Record<(typeof CSV_COLUMNS)[number], string> = {
  'Went to bed': '2024-01-07 22:00:00',
  'Woke up': '2024-01-08 07:00:00',
  'Sleep Quality': '80%',
  'Time in bed (seconds)': '32400',
  'Time asleep (seconds)': '28800',
  'Asleep after (seconds)': '600',
  Regularity: '90%',
  'Did snore': 'true',
  'Snore time (seconds)': '120',
  'Not my snoring (seconds)': '30',
  'Coughing (per hour)': '1.5',
  Steps: '4000',
  'Weather temperature (°C)': '-4 ',
  'Weather type': 'Cloudy',
  'Air Pressure (Pa)': '101000',
  City: 'Testville',
  'Breathing disruptions (per hour)': '2.5',
  'Ambient noise (dB)': '30',
  'Ambient light (lux)': '4',
  'Alertness score': '75',
  'Alertness reaction time (seconds)': '0.3',
  'Alertness accuracy': '95%',
  'Movements per hour': '12',
  'Wake up window start': '24-01-08 06:30:00',
  'Wake up window stop': '24-01-08 07:00:00',
  Notes: 'Synthetic test night',
};

export function csv(
  rows: SyntheticRow[] = [{}],
  options: { bom?: boolean; columns?: readonly string[] } = {},
) {
  const columns = options.columns ?? CSV_COLUMNS;
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return (
    (options.bom ? '\uFEFF' : '') +
    [
      columns.map(quote).join(';'),
      ...rows.map((overrides) => {
        const row: Record<string, string> = { ...baseline, ...overrides };
        return columns.map((column) => quote(row[column] ?? 'extra')).join(';');
      }),
    ].join('\r\n') +
    '\r\n'
  );
}

export function multipartBody(
  files: Array<{ content: string | Buffer; name?: string; filename?: string }>,
  fields: Array<{ name: string; value: string }> = [],
) {
  const boundary = 'synthetic-sleep-test-boundary';
  const pieces: Buffer[] = [];
  for (const file of files) {
    pieces.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.name ?? 'file'}"; filename="${file.filename ?? 'synthetic.csv'}"\r\nContent-Type: text/csv\r\n\r\n`,
      ),
    );
    pieces.push(Buffer.from(file.content));
    pieces.push(Buffer.from('\r\n'));
  }
  for (const field of fields)
    pieces.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"\r\n\r\n${field.value}\r\n`,
      ),
    );
  pieces.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(pieces),
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      'x-requested-with': 'sleep-cycle-reader',
    },
  };
}
