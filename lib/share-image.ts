import { wrapText } from '@/lib/chart-labels';
import { t } from '@/lib/i18n';
import { isNative } from '@/lib/platform';

/*
 * A chart on screen as a PNG, drawn on the device. Its shapes and texts are
 * painted one by one on a canvas with the colours and fonts the page gives
 * them. An SVG loaded as an image would not do: it sees neither the page's
 * fonts nor its variables.
 */

// `lead` is the large line over the others.
export type Heading = { lead: string; title?: string; notes: string[] };

const WIDTH = 1080;
const PAD = 24;

const fontOf = (style: CSSStyleDeclaration) =>
  `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

function paintChart(ctx: CanvasRenderingContext2D, svg: SVGSVGElement) {
  for (const item of svg.querySelectorAll('path, rect, text')) {
    // The clips recharts defines are not drawn.
    if (item.closest('defs')) continue;
    const style = getComputedStyle(item);
    const number = (name: string) => Number(item.getAttribute(name) ?? 0);
    ctx.fillStyle = style.fill;
    ctx.globalAlpha = Number(style.fillOpacity || 1);
    if (item.localName === 'path')
      ctx.fill(new Path2D(item.getAttribute('d') ?? ''));
    else if (item.localName === 'rect') {
      ctx.beginPath();
      ctx.roundRect(
        number('x'),
        number('y'),
        number('width'),
        number('height'),
        number('rx'),
      );
      ctx.fill();
    } else {
      const text = item.textContent ?? '';
      ctx.font = fontOf(style);
      ctx.textAlign =
        style.textAnchor === 'end'
          ? 'right'
          : style.textAnchor === 'middle'
            ? 'center'
            : 'left';
      ctx.fillText(text, number('x'), number('y'));
    }
  }
  ctx.globalAlpha = 1;
}

export async function drawChart(
  svg: SVGSVGElement,
  { lead, title, notes }: Heading,
): Promise<HTMLCanvasElement> {
  const theme = getComputedStyle(document.documentElement);
  const token = (name: string) => theme.getPropertyValue(name).trim();
  const display = token('--font-display') || 'sans-serif';
  const ui = token('--font-ui') || 'sans-serif';
  const chart = {
    width: Number(svg.getAttribute('width')),
    height: Number(svg.getAttribute('height')),
  };
  const lines = [
    { text: lead, font: `700 34px ${display}`, color: '--ink', height: 36 },
    ...(title
      ? [
          {
            text: title,
            font: `650 17px ${display}`,
            color: '--ink',
            height: 26,
          },
        ]
      : []),
    ...notes
      .flatMap((note) => wrapText(note, 13, chart.width))
      .map((text) => ({
        text,
        font: `400 13px ${ui}`,
        color: '--ink-2',
        height: 20,
      })),
  ];
  // A font the page has not used yet is not loaded.
  await Promise.all(
    lines.map(({ font, text }) => document.fonts?.load(font, text)),
  ).catch(() => undefined);

  const head = lines.reduce((sum, line) => sum + line.height, 0) + 14;
  const width = chart.width + PAD * 2;
  const scale = Math.max(2, WIDTH / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round((chart.height + head + PAD * 2) * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t().year.imageFailed);
  ctx.scale(scale, scale);
  ctx.fillStyle = token('--surface');
  ctx.fillRect(0, 0, width, chart.height + head + PAD * 2);
  ctx.textBaseline = 'alphabetic';
  let y = PAD;
  for (const line of lines) {
    y += line.height;
    ctx.font = line.font;
    ctx.fillStyle = token(line.color);
    ctx.fillText(line.text, PAD, y - 8, chart.width);
  }
  ctx.translate(PAD, PAD + head);
  paintChart(ctx, svg);
  return canvas;
}

// Hands the image to the person: the share sheet on Android, a download in
// the browser. Rejects when the person closes the share sheet.
export async function shareChart(
  svg: SVGSVGElement,
  heading: Heading,
  name: string,
) {
  const canvas = await drawChart(svg, heading);
  if (isNative()) {
    const [{ Directory, Filesystem }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    // With no encoding, the data is written as base64.
    const { uri } = await Filesystem.writeFile({
      path: name,
      directory: Directory.Cache,
      data: canvas.toDataURL('image/png').split(',')[1],
    });
    await Share.share({ title: name, files: [uri] });
    return;
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
  if (!blob) throw new Error(t().year.imageFailed);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The download has its own copy once it starts.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
