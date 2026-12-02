// Log terstruktur: satu baris per kejadian, berisi waktu, level, nama event,
// dan field tambahan dalam JSON. Dipakai agar log bisa dibaca manusia sekaligus
// di-parse mesin (LOG_FORMAT=json) tanpa mengubah pemanggilnya.
//
//   LOG_LEVEL=debug|info|warn|error   (default: info)
//   LOG_FORMAT=text|json              (default: text)
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

const threshold = LEVELS[String(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;
const jsonFormat = String(process.env.LOG_FORMAT || 'text').toLowerCase() === 'json';

function serialize(level, event, fields, time) {
  if (jsonFormat) return JSON.stringify({ time, level, event, ...fields });
  const label = level.toUpperCase().padEnd(5);
  return `${time} ${label} ${event} ${JSON.stringify(fields)}`;
}

export function log(level, event, fields = {}) {
  const weight = LEVELS[level];
  if (!weight || weight < threshold) return;
  const time = new Date().toISOString();
  const write = level === 'error' ? console.error : console.log;
  write(serialize(level, event, fields, time));
}
