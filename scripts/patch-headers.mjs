// يسمح بتحميل بلاطات الخريطة (OpenStreetMap) وتحديد الموقع (GPS) في public/_headers إن كانا محجوبين.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = 'public/_headers';
if (!existsSync(file)) {
  console.log('_headers: غير موجود، تم التخطي');
  process.exit(0);
}
const TILE = 'https://tile.openstreetmap.org';
let changed = false;
const out = readFileSync(file, 'utf8')
  .split('\n')
  .map((line) => {
    const csp = line.match(/^(\s*)(Content-Security-Policy[^:]*):\s*(.*)$/i);
    if (csp) {
      const [, indent, name, value] = csp;
      const parts = value.split(';').map((s) => s.trim()).filter(Boolean);
      const i = parts.findIndex((p) => /^img-src\b/i.test(p));
      if (i >= 0) {
        if (!parts[i].includes(TILE)) {
          parts[i] += ' ' + TILE;
          changed = true;
        }
      } else if (parts.some((p) => /^default-src\b/i.test(p))) {
        parts.push(`img-src 'self' data: blob: ${TILE}`);
        changed = true;
      }
      return `${indent}${name}: ${parts.join('; ')}`;
    }
    const pp = line.match(/^(\s*)(Permissions-Policy):\s*(.*)$/i);
    if (pp) {
      const [, indent, name, value] = pp;
      const next = value.replace(/geolocation\s*=\s*\(\s*\)/i, 'geolocation=(self)');
      if (next !== value) changed = true;
      return `${indent}${name}: ${next}`;
    }
    return line;
  });
if (changed) {
  writeFileSync(file, out.join('\n'));
  console.log('_headers: تم التحديث (الخريطة + GPS)');
} else {
  console.log('_headers: ما احتاج تعديل');
}
