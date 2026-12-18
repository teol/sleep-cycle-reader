import { csv, type SyntheticRow } from './synthetic.js';

/**
 * Eight months of invented nights for the README screenshots. A fixed seed keeps every run
 * identical. The habits and their effects are made up for illustration, not health advice.
 */
function generator(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (value: number) => String(value).padStart(2, '0');
function timestamp(date: Date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function demoRows(nights = 240, last = '2026-11-30'): SyntheticRow[] {
  const random = generator(20261130);
  const noise = (spread: number) => (random() + random() + random() - 1.5) * spread;
  const end = Date.parse(`${last}T00:00:00Z`);
  return Array.from({ length: nights }, (_, index) => {
    const wakeDay = new Date(end - (nights - 1 - index) * 86_400_000);
    const weekday = (wakeDay.getUTCDay() + 6) % 7;
    const weekend = weekday >= 5;
    const month = wakeDay.getUTCMonth();
    const travelling = index >= 150 && index < 161;
    const tags = {
      Coffee: random() < (weekend ? 0.15 : 0.35),
      Workout: random() < (weekend ? 0.45 : 0.3),
      Reading: random() < 0.4,
      'Late dinner': random() < (weekend ? 0.35 : 0.12),
      Stress: random() < (weekend ? 0.08 : 0.25),
      'Glass of wine': random() < (weekend ? 0.35 : 0.08),
    };
    const has = (tag: keyof typeof tags) => tags[tag];

    const wakeMinutes = 7 * 60 + 5 + (weekend ? 70 : 0) + noise(30);
    const bedMinutes =
      23 * 60 + 5 + (weekend ? 55 : 0) + (has('Late dinner') ? 25 : 0) + noise(45) - 24 * 60;
    const wake = new Date(wakeDay.getTime() + Math.round(wakeMinutes) * 60_000);
    const bed = new Date(wakeDay.getTime() + Math.round(bedMinutes) * 60_000);
    const inBed = Math.round((wake.getTime() - bed.getTime()) / 1000);
    const onset = Math.max(
      90,
      Math.round(
        540 +
          (has('Coffee') ? 600 : 0) +
          (has('Stress') ? 480 : 0) -
          (has('Reading') ? 180 : 0) +
          noise(300),
      ),
    );
    const awake = Math.max(0, Math.round(900 + (has('Glass of wine') ? 600 : 0) + noise(500)));
    const asleep = Math.max(3 * 3600, inBed - onset - awake);
    const quality = Math.round(
      Math.min(
        100,
        Math.max(
          35,
          60 +
            (asleep / 3600 - 7) * 6 +
            (has('Workout') ? 6 : 0) -
            (has('Glass of wine') ? 8 : 0) -
            (has('Stress') ? 6 : 0) -
            (has('Late dinner') ? 3 : 0) +
            noise(14),
        ),
      ),
    );
    const snoring = Math.max(
      0,
      Math.round(
        240 + (has('Glass of wine') ? 1200 : 0) + (has('Late dinner') ? 300 : 0) + noise(400),
      ),
    );
    const summer = month >= 5 && month <= 7;
    const weather = random();
    const window = new Date(wake.getTime() - 30 * 60_000);
    return {
      'Went to bed': timestamp(bed),
      'Woke up': timestamp(wake),
      'Sleep Quality': `${quality}%`,
      'Time in bed (seconds)': String(inBed),
      'Time asleep (seconds)': String(asleep),
      'Asleep after (seconds)': String(onset),
      Regularity: `${Math.round(Math.min(99, Math.max(55, 84 - (weekend ? 6 : 0) + noise(14))))}%`,
      'Did snore': snoring > 60 ? 'true' : 'false',
      'Snore time (seconds)': String(snoring),
      'Not my snoring (seconds)': '0',
      'Coughing (per hour)': Math.max(0, 0.6 + noise(1.2)).toFixed(1),
      Steps: String(Math.round(6500 + (has('Workout') ? 5000 : 0) + noise(5000))),
      'Weather temperature (°C)': String(
        Math.round((summer ? 21 : month >= 9 ? 9 : 14) + noise(8)),
      ),
      'Weather type': weather < 0.45 ? 'Sunny' : weather < 0.75 ? 'Cloudy' : 'Rain',
      'Air Pressure (Pa)': String(Math.round(101_300 + noise(1500))),
      City: travelling ? 'Lisbon' : 'Lyon',
      'Breathing disruptions (per hour)': Math.max(0, 1.5 + noise(2)).toFixed(1),
      'Ambient noise (dB)': String(Math.round(31 + noise(8))),
      'Ambient light (lux)': String(Math.max(0, Math.round(3 + noise(5)))),
      'Alertness score': '',
      'Alertness reaction time (seconds)': '',
      'Alertness accuracy': '',
      'Movements per hour': Math.max(4, 11 + noise(6)).toFixed(1),
      'Wake up window start': timestamp(window),
      'Wake up window stop': timestamp(wake),
      Notes: Object.entries(tags)
        .filter(([, present]) => present)
        .map(([tag]) => tag)
        .join(':'),
    };
  });
}

export const demoCsv = csv(demoRows());
