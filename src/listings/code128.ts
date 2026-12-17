/**
 * Code 128 set B. Bar widths are the public ISO/IEC 15417 symbol table.
 * Quiet zone is ten modules on each side. No third-party barcode font.
 */

const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
] as const;

const START_B = 104;
const STOP = 106;

export function code128Pattern(value: number): string {
  const pattern = PATTERNS[value];
  if (!pattern) throw new Error(`Code 128 value ${value} is outside 0–106.`);
  return pattern;
}

export function code128Values(text: string): number[] {
  if (!text) throw new Error('A barcode needs at least one character.');
  const data: number[] = [];
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 32 || code > 126) {
      throw new Error(`Code 128 set B cannot encode “${char}”. Use letters, numbers, and basic punctuation.`);
    }
    data.push(code - 32);
  }
  let sum = START_B;
  data.forEach((value, index) => {
    sum += value * (index + 1);
  });
  const checksum = sum % 103;
  return [START_B, ...data, checksum, STOP];
}

export function code128Modules(text: string): string {
  return code128Values(text).map((value) => code128Pattern(value)).join('');
}

export function code128Svg(text: string, options?: { module?: number; height?: number }): string {
  const module = options?.module ?? 2;
  const height = options?.height ?? 48;
  const widths = code128Modules(text);
  const quiet = 10;
  const total = (widths.length + quiet * 2) * module;
  let x = quiet * module;
  let bars = '';
  let bar = true;
  for (const digit of widths) {
    const width = Number(digit) * module;
    if (bar) {
      bars += `<rect x="${x}" y="0" width="${width}" height="${height}" fill="#122b1e"/>`;
    }
    x += width;
    bar = !bar;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" width="${total}" height="${height}" role="img" aria-label="Code 128 ${escapeXml(text)}">${bars}</svg>`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
