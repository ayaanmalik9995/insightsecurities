import type { ECharts } from 'echarts/core';
import { track } from './analytics';
import type { Palette } from './theme';

export interface KeyItem { label: string; color: string; dashed?: boolean }

const safe = (s: string) => s.replace(/[^\w\-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function loadImage(src: string) {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
  return img;
}

/**
 * The Insight Securities logo for a light or dark picture. The sharper file has white
 * lettering, so on light pictures the lettering is turned dark and the green mark is kept.
 */
async function brandLogo(dark: boolean): Promise<HTMLCanvasElement> {
  const img = await loadImage(`${import.meta.env.BASE_URL}brand/footer-logo.png`);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  if (!dark) {
    const px = ctx.getImageData(0, 0, c.width, c.height);
    const d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      const white = d[i] / 255; // the green mark has no red in it, the white lettering is all red
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(d[i + k] * (1 - white) + 22 * white);
    }
    ctx.putImageData(px, 0, 0);
  }
  return c;
}

/** Insight's sign on its own (the green wave, no lettering), drawn from the vector file so it stays sharp at any size. */
async function brandSign(color: string) {
  const svg = await (await fetch(`${import.meta.env.BASE_URL}brand/insight-favicon.svg`)).text();
  const sized = svg.replace('width="44" height="48"', 'width="880" height="960"').replace(/#FEFEFE/gi, color);
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  text = text.replace(/PKR (\S+) (bn|mn)/g, 'PKR\u00a0$1\u00a0$2'); // never split an amount over two lines
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The chart as a JPG that can travel on its own (WhatsApp groups, slides): the finding as a
 * title, Insight logo top right, Insight's sign as a faint watermark behind the chart, source at the foot.
 */
export async function downloadChartJPG(chart: ECharts, o: { label: string; legend?: KeyItem[]; name: string; title: string; subtitle?: string; footer: string; palette: Palette; sector: string }) {
  const { palette: p } = o;
  const cssW = chart.getWidth();
  // At least about 1,600 px wide, so a chart saved from a phone is still sharp on a big screen.
  const s = Math.min(4, Math.max(2, 1600 / (cssW + 56)));
  // Charts drawn on a transparent background, so the watermark shows through behind the bars and lines.
  chart.dispatchAction({ type: 'hideTip' });
  const [img, logo, sign] = await Promise.all([
    loadImage(chart.getDataURL({ type: 'png', pixelRatio: s, backgroundColor: 'rgba(0,0,0,0)' })),
    brandLogo(p.theme === 'dark'),
    brandSign('#008F3C'),
    document.fonts?.ready,
  ]);

  const pad = 28 * s;
  const W = img.width + pad * 2;
  const logoH = 34 * s, logoW = (logoH * logo.width) / logo.height;
  const serif = `600 ${19 * s}px "Source Serif 4", Georgia, serif`;
  const sans = (px: number) => `400 ${px * s}px Inter, system-ui, sans-serif`;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = serif;
  const title = wrap(ctx, o.title, W - pad * 2 - logoW - 24 * s);
  const titleH = Math.max(title.length * 25 * s, logoH);
  ctx.font = sans(12.5);
  const sub = o.subtitle ? wrap(ctx, o.subtitle, W - pad * 2) : [];
  ctx.font = sans(10.5);
  const foot = wrap(ctx, o.footer, W - pad * 2);
  const keyH = o.legend ? 24 * s : 0;
  const topH = 19 * s; // the line above the title saying who the chart is about
  const chartY = pad + topH + titleH + (sub.length ? 8 * s + sub.length * 17 * s : 0) + keyH + 12 * s;

  canvas.width = W; // setting the size clears the canvas and its settings
  canvas.height = chartY + img.height + 14 * s + foot.length * 15 * s + pad * 0.7;
  ctx.fillStyle = p.surface;
  ctx.fillRect(0, 0, W, canvas.height);

  // Watermark, behind the chart
  const markH = Math.min(img.height * 0.62, 210 * s);
  const markW = (markH * sign.width) / sign.height;
  ctx.globalAlpha = p.theme === 'dark' ? 0.09 : 0.06;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sign, (W - markW) / 2, chartY + (img.height - markH) / 2, markW, markH);
  ctx.globalAlpha = 1;
  ctx.drawImage(img, pad, chartY);

  ctx.drawImage(logo, W - pad - logoW, pad, logoW, logoH);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = p.brandInk;
  ctx.font = `600 ${12.5 * s}px Inter, system-ui, sans-serif`;
  ctx.fillText(o.label, pad, pad + 10 * s, W - pad * 2 - logoW - 24 * s);
  ctx.fillStyle = p.ink;
  ctx.font = serif;
  title.forEach((l, i) => ctx.fillText(l, pad, pad + topH + 19 * s + i * 25 * s));
  ctx.fillStyle = p.muted;
  ctx.font = sans(12.5);
  sub.forEach((l, i) => ctx.fillText(l, pad, pad + topH + titleH + 20 * s + i * 17 * s));
  if (o.legend) {
    ctx.font = `600 ${12 * s}px Inter, system-ui, sans-serif`;
    let x = pad;
    const y = chartY - 18 * s;
    for (const k of o.legend) {
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.roundRect(x, y - 9 * s, 10 * s, 10 * s, 2.5 * s);
      ctx.fill();
      ctx.fillStyle = p.ink2;
      ctx.fillText(k.label, x + 15 * s, y);
      x += 15 * s + ctx.measureText(k.label).width + 18 * s;
    }
    ctx.fillStyle = p.muted;
  }
  ctx.font = sans(10.5);
  foot.forEach((l, i) => ctx.fillText(l, pad, chartY + img.height + 26 * s + i * 15 * s));

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.93));
  if (blob) save(blob, `${safe(o.name)}.jpg`);
  track('insights_download', { sector: o.sector, item: o.name, format: 'jpg' });
}
