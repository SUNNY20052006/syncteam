import { BRUSH_KINDS, brushLayers, type BrushKind } from '@syncteam/shared';
import { penPath } from './canvas-presentation';

export function BrushPicker({
  value,
  color,
  onChange,
}: {
  value: BrushKind;
  color: string;
  onChange: (brush: BrushKind) => void;
}) {
  return (
    <div className="brush-picker-content">
      <div className="panel-heading">YOUR BRUSH</div>
      <div className="brush-choices" role="group" aria-label="Brush styles">
        {BRUSH_KINDS.map((kind) => (
          <button
            key={kind}
            className={kind === value ? 'active' : ''}
            aria-label={`${kind === 'normal' ? 'Normal' : kind[0].toUpperCase() + kind.slice(1)} brush`}
            aria-pressed={kind === value}
            onClick={() => onChange(kind)}
          >
            <svg viewBox="0 0 64 28" aria-hidden="true">
              {brushLayers({
                points: [5, 18, 17, 9, 31, 19, 46, 10, 59, 16],
                stroke: color,
                strokeWidth: 3,
                brush: { v: 1, kind },
              }).map((layer, i) => (
                <path
                  key={i}
                  d={
                    layer.square
                      ? layer.points.reduce(
                          (s, v, j) =>
                            j % 2 ? s : s + `${j ? ' L' : 'M'}${v} ${layer.points[j + 1]}`,
                          '',
                        )
                      : penPath(layer.points)
                  }
                  fill="none"
                  stroke={layer.color}
                  strokeWidth={layer.width}
                  opacity={layer.opacity}
                  strokeDasharray={layer.dash?.join(' ')}
                  strokeLinecap={layer.square ? 'square' : 'round'}
                />
              ))}
            </svg>
            <span>{kind === 'normal' ? 'Normal pen' : kind[0].toUpperCase() + kind.slice(1)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
