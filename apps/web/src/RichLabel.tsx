import { Group, Text } from 'react-konva';
import type { CanvasObject } from '@syncteam/shared';
import { fontStyle, labelConfig } from './canvas-presentation';
import { textColorFor } from './colors';
import { richLabelLayout } from './rich-text-layout';
import { measureLabel } from './text-layout';

export function RichLabel({
  object,
  all,
  localEdge = false,
  visible = true,
}: {
  object: CanvasObject;
  all: CanvasObject[];
  localEdge?: boolean;
  visible?: boolean;
}) {
  if (!visible) return null;
  const override = localEdge ? { x: object.w / 2 - 70, y: object.h / 2 - 24 } : {};
  if (!object.textRuns?.length)
    return (
      <Text
        {...labelConfig(object, all)}
        {...override}
        fill={textColorFor(object)}
        visible={visible}
      />
    );
  return (
    <Group visible={visible}>
      {richLabelLayout(object, all, measureLabel, override).map((s, i) => (
        <Text
          key={i}
          x={s.x}
          y={s.y}
          width={s.width + 1}
          height={s.height}
          text={s.text}
          fontFamily="Arial, sans-serif"
          fontSize={s.fontSize}
          fontStyle={fontStyle(s)}
          fill={s.color}
          lineHeight={1.4}
          wrap="none"
        />
      ))}
    </Group>
  );
}
