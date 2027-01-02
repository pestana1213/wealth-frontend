// Widths are estimated, a little over the real ones, so a label fits before
// its font has loaded and in the shared image alike.
function charWidth(char: string): number {
  if (/[\s.,:;'’|!ijlI()]/.test(char)) return 0.34;
  if (/[mwMW@%]/.test(char)) return 0.95;
  if (/[A-ZÀ-Þ]/.test(char)) return 0.74;
  if (/[a-zß-ÿ0-9€−-]/.test(char)) return 0.62;
  return 1.05;
}
// An emoji made of several characters counts, and breaks, as one.
const segmenter = new Intl.Segmenter();
const charsOf = (text: string) =>
  Array.from(segmenter.segment(text), ({ segment }) => segment);

export const textWidth = (text: string, size: number) =>
  charsOf(text).reduce((sum, char) => sum + charWidth(char), 0) * size;

// The text in lines at most `width` wide. Breaks at spaces, and inside a word
// only when it is wider than a line. Past `most` lines it ends in an ellipsis.
export function wrapText(
  text: string,
  size: number,
  width: number,
  most = 4,
): string[] {
  const lines: string[] = [];
  let line = '';
  const fits = (value: string) => textWidth(value, size) <= width;
  for (const word of text.trim().split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const char of charsOf(word)) {
      if (line && !fits(line + char)) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= most) return lines;
  let last = lines[most - 1];
  while (last && !fits(`${last}…`)) last = charsOf(last).slice(0, -1).join('');
  return [...lines.slice(0, most - 1), `${last.trimEnd()}…`];
}
