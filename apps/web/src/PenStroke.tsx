import { Line } from 'react-konva';
import { brushLayers, type CanvasObject } from '@syncteam/shared';

export function PenStroke({
  object,
}: {
  object: Pick<CanvasObject, 'points' | 'stroke' | 'strokeWidth' | 'brush'>;
}) {
  return (
    <>
      {brushLayers(object).map((layer, i) => (
        <Line
          key={i}
          points={layer.points}
          stroke={layer.color}
          strokeWidth={layer.width}
          opacity={layer.opacity}
          dash={layer.dash}
          strokeScaleEnabled={false}
          lineCap={layer.square ? 'square' : 'round'}
          lineJoin={layer.square ? 'miter' : 'round'}
          tension={layer.square ? 0 : 0.35}
          hitStrokeWidth={Math.max(12, layer.width)}
        />
      ))}
    </>
  );
}
