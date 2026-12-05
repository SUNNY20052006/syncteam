import type { ObjectKind } from '@syncteam/shared';
import { shapeDetailPath, shapePath } from './canvas-presentation';

export type ShapeIconKind = Exclude<ObjectKind, 'text' | 'pen' | 'connector' | 'image'>;

export function ShapeIcon({ type, size = 20 }: { type: ShapeIconKind; size?: number }) {
  const shape = { type, w: 180, h: 120 };
  const outlines: Partial<Record<ShapeIconKind, string>> = {
    rectangle: 'M0 0H180V120H0Z',
    sticky:
      'M12 0H168Q180 0 180 12V108Q180 120 168 120H12Q0 120 0 108V12Q0 0 12 0ZM38 38H142M38 68H110',
    ellipse: 'M0 60a90 60 0 1 0 180 0a90 60 0 1 0-180 0',
    diamond: 'M90 0L180 60 90 120 0 60Z',
    triangle: 'M90 0L180 120H0Z',
    rounded: 'M28 0H152Q180 0 180 28V92Q180 120 152 120H28Q0 120 0 92V28Q0 0 28 0Z',
    terminal: 'M60 0H120a60 60 0 0 1 0 120H60a60 60 0 0 1 0-120Z',
    line: 'M12 116L168 4',
    arrow: 'M12 116L168 4M115 4H168V57',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="-22 -52 224 224"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-shape-icon={type}
    >
      <path
        d={outlines[type] ?? `${shapePath(shape)} ${shapeDetailPath(shape)}`}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
