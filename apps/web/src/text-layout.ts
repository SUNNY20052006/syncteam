import { Text } from 'konva/lib/shapes/Text';
import type { MeasureLabel } from './svg';

let context: CanvasRenderingContext2D | null = null;
export const measureLabel: MeasureLabel = (config) => {
  const text = new Text(config);
  context ??= document.createElement('canvas').getContext('2d');
  // Convert the canvas middle baseline to SVG's alphabetic baseline using the
  // actual browser font metrics, rather than guessing an ascent from fontSize.
  let baselineOffset = 0;
  if (context) {
    context.font = `${config.fontStyle} ${config.fontSize}px ${config.fontFamily}`;
    context.textBaseline = 'middle';
    const middle = context.measureText('M').actualBoundingBoxAscent;
    context.textBaseline = 'alphabetic';
    baselineOffset = context.measureText('M').actualBoundingBoxAscent - middle;
  }
  const result = {
    lines: text.textArr.map((line) => ({ text: line.text, width: line.width })),
    height: text.height(),
    baselineOffset,
  };
  text.destroy();
  return result;
};
