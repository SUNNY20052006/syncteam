import type { CanvasObject, TextStyle } from '@syncteam/shared';
import { fontStyle, labelConfig } from './canvas-presentation';
import type { MeasureLabel } from './svg';
import { textColorFor } from './colors';

export type RichSegment = Required<TextStyle> & {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
export function richLabelLayout(
  o: CanvasObject,
  all: CanvasObject[],
  measure: MeasureLabel,
  override?: Partial<ReturnType<typeof labelConfig>>,
  lookup?: ReadonlyMap<string, CanvasObject>,
) {
  const config = { ...labelConfig(o, all, lookup), ...override };
  type Piece = Required<TextStyle> & { text: string; width: number };
  const lines: { pieces: Piece[]; width: number; height: number }[] = [
    { pieces: [], width: 0, height: o.fontSize * 1.4 },
  ];
  const widths = new Map<string, number>();
  function width(text: string, style: Required<TextStyle>) {
    const key = JSON.stringify([text, style]);
    if (widths.has(key)) return widths.get(key)!;
    const n =
      measure({
        ...config,
        text,
        width: 1e8,
        height: undefined,
        fontSize: style.fontSize,
        fontStyle: fontStyle(style),
      }).lines[0]?.width ?? 0;
    widths.set(key, n);
    return n;
  }
  function newline() {
    lines.push({ pieces: [], width: 0, height: o.fontSize * 1.4 });
  }
  const tokens: { pieces: Piece[]; whitespace: boolean; newline?: boolean }[] = [];
  for (const run of o.textRuns ?? [{ text: o.text }]) {
    const style = {
      bold: run.bold ?? o.bold,
      italic: run.italic ?? o.italic,
      fontSize: run.fontSize ?? o.fontSize,
      color: run.color ?? textColorFor(o),
    };
    for (const text of run.text.match(/\n|[^\S\n]+|[^\s]+/gu) ?? []) {
      const whitespace = /^\s+$/.test(text);
      const piece = { ...style, text, width: width(text, style) };
      const previous = tokens.at(-1);
      if (text !== '\n' && previous && !previous.newline && previous.whitespace === whitespace)
        previous.pieces.push(piece);
      else tokens.push({ pieces: [piece], whitespace, newline: text === '\n' });
    }
  }
  function append(piece: Piece) {
    const line = lines.at(-1)!;
    line.pieces.push(piece);
    line.width += piece.width;
    line.height = Math.max(line.height, piece.fontSize * 1.4);
  }
  for (const token of tokens) {
    if (token.newline) {
      newline();
      continue;
    }
    const tokenWidth = token.pieces.reduce((n, p) => n + p.width, 0);
    if (lines.at(-1)!.width + tokenWidth > config.width && lines.at(-1)!.pieces.length) {
      newline();
      if (token.whitespace) continue;
    }
    if (tokenWidth <= config.width) {
      for (const piece of token.pieces) append(piece);
      continue;
    }
    for (const piece of token.pieces)
      for (const char of piece.text) {
        const w = width(char, piece);
        if (lines.at(-1)!.width + w > config.width && lines.at(-1)!.pieces.length) newline();
        append({ ...piece, text: char, width: w });
      }
  }
  const visible: typeof lines = [];
  let total = 0;
  for (const line of lines) {
    if (config.height !== undefined && visible.length && total + line.height > config.height) break;
    visible.push(line);
    total += line.height;
  }
  let y =
    config.y +
    (config.verticalAlign === 'middle' && config.height !== undefined
      ? Math.max(0, (config.height - total) / 2)
      : 0);
  const segments: RichSegment[] = [];
  for (const line of visible) {
    let x =
      config.x +
      (config.align === 'right'
        ? Math.max(0, config.width - line.width)
        : config.align === 'center'
          ? Math.max(0, (config.width - line.width) / 2)
          : 0);
    for (const piece of line.pieces) {
      segments.push({
        ...piece,
        x,
        y: y + (line.height - piece.fontSize * 1.4) / 2,
        height: piece.fontSize * 1.4,
      });
      x += piece.width;
    }
    y += line.height;
  }
  return segments;
}
