import { csv, type SyntheticRow } from './synthetic.js';

export const browserRows: SyntheticRow[] = Array.from({ length: 35 }, (_, index) => {
  const date = new Date(Date.UTC(2024, 0, index + 1)).toISOString().slice(0, 10);
  return {
    'Went to bed': `${date} 00:00:00`,
    'Woke up': `${date} 08:00:00`,
    'Sleep Quality': `${50 + index}%`,
    'Time in bed (seconds)': '28800',
    'Time asleep (seconds)': String(21600 + index * 180),
    'Weather type': index % 2 === 0 ? 'Sunny' : '',
    'Weather temperature (°C)': index % 2 === 0 ? '21' : '',
    'Did snore': index % 3 === 0 ? 'true' : 'false',
    City: index === 5 ? 'Quiet Harbor' : 'Testville',
    Notes:
      index === 5
        ? 'Read a book; no screens\nA peaceful night.'
        : index % 2 === 0
          ? 'Caffeine:Late'
          : 'Late',
  };
});
export const browserCsv = csv(browserRows);
