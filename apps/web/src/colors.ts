import type { CanvasObject } from '@syncteam/shared';

export function colorChannel(type: string): 'fill' | 'stroke' | 'textColor' {
  if (type === 'text') return 'textColor';
  return ['pen', 'line', 'arrow', 'connector'].includes(type) ? 'stroke' : 'fill';
}

// Older boards did not store textColor. Keep their labels readable until a user
// explicitly chooses a color; changing a shape's fill must not overwrite it.
export function textColorFor(
  object: Pick<CanvasObject, 'type' | 'fill' | 'textColor'> & { stroke?: string },
) {
  if (object.textColor) return object.textColor;
  if (['connector', 'line', 'arrow'].includes(object.type)) return object.stroke ?? '#393642';
  if (object.type === 'text') return '#393642';
  const hex = object.fill.slice(1);
  const rgb =
    hex.length === 3
      ? hex
          .split('')
          .map((n) => n + n)
          .join('')
      : hex.slice(0, 6);
  const channels = [0, 2, 4].map((i) => {
    const value = parseInt(rgb.slice(i, i + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance < 0.22 ? '#ffffff' : '#393642';
}

export function primaryColorFor(object: CanvasObject) {
  const channel = colorChannel(object.type);
  return channel === 'textColor' ? textColorFor(object) : object[channel];
}
