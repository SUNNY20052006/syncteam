import { Group, Rect, Ellipse, Line, Arrow, Text, Path, Image as CanvasImage } from 'react-konva';
import type Konva from 'konva';
import { connectionPathPoints, routedPoints, isEdge, type CanvasObject } from '@syncteam/shared';
import { eraserClip } from './eraser-clip';
import { PenStroke } from './PenStroke';
import { RichLabel } from './RichLabel';
import { shapePath, shapeDetailPath } from './canvas-presentation';
export function CanvasNodeView({
  object: o,
  all,
  image,
  editing,
  detail,
  hidden,
  draggable,
  onSelect,
  onEdit,
  onDragStart,
  onDrag,
  onTransform,
  onTransformMove,
  idPrefix = '',
}: {
  object: CanvasObject;
  all: CanvasObject[];
  image?: HTMLImageElement;
  editing: boolean;
  detail: boolean;
  hidden: boolean;
  draggable: boolean;
  onSelect: (e: Konva.KonvaEventObject<PointerEvent>) => void;
  onEdit: () => void;
  onDragStart: () => void;
  onDrag: (node: Konva.Node, ended?: boolean) => void;
  onTransform: (node: Konva.Node) => void;
  onTransformMove?: (node: Konva.Node) => void;
  idPrefix?: string;
}) {
  const FreeEdge = o.type === 'line' ? Line : Arrow;
  const common = {
    fill: o.fill,
    stroke: o.stroke,
    strokeWidth: o.strokeWidth,
    strokeScaleEnabled: false,
  };
  if (o.type === 'connector' || (isEdge(o.type) && !!(o.fromId || o.toId))) {
    const curved = o.routing === 'curved';
    const points = connectionPathPoints(o, all);
    return (
      <Group
        id={`${idPrefix}${o.id}`}
        visible={!hidden}
        clipFunc={eraserClip(o, all)}
        onPointerDown={onSelect}
        onDblClick={onEdit}
        onDblTap={onEdit}
        opacity={o.opacity}
      >
        <FreeEdge
          points={points}
          bezier={curved}
          pointerAtEnding={o.type !== 'line'}
          stroke={o.stroke}
          fill={o.stroke}
          strokeWidth={o.strokeWidth}
          pointerLength={10}
          pointerWidth={8}
          hitStrokeWidth={15}
          lineCap="round"
          lineJoin="round"
        />
        {o.text && !editing && <RichLabel object={o} all={all} visible={detail} />}
      </Group>
    );
  }
  return (
    <Group
      id={`${idPrefix}${o.id}`}
      name="canvas-object"
      clipFunc={eraserClip(o, all)}
      visible={!hidden}
      x={o.x + o.w / 2}
      y={o.y + o.h / 2}
      offsetX={o.w / 2}
      offsetY={o.h / 2}
      rotation={o.rotation}
      opacity={o.opacity}
      draggable={draggable}
      onPointerDown={onSelect}
      onDblClick={onEdit}
      onDblTap={onEdit}
      onDragStart={onDragStart}
      onDragMove={(e) => onDrag(e.target, false)}
      onDragEnd={(e) => onDrag(e.target, true)}
      onTransform={(e) => onTransformMove?.(e.target)}
      onTransformEnd={(e) => onTransform(e.target)}
    >
      {o.type === 'line' || o.type === 'arrow' ? (
        <FreeEdge
          points={routedPoints({ x: 0, y: 0 }, { x: o.w, y: o.h }, o.routing)}
          bezier={o.routing === 'curved'}
          pointerAtEnding={o.type === 'arrow'}
          pointerLength={10}
          pointerWidth={8}
          fill={o.stroke}
          stroke={o.stroke}
          strokeWidth={o.strokeWidth}
          strokeScaleEnabled={false}
          hitStrokeWidth={15}
          lineCap="round"
        />
      ) : o.type === 'image' ? (
        <>
          <Rect width={o.w} height={o.h} {...common} fill={image ? o.fill : '#def2e9'} />
          {image ? (
            <CanvasImage width={o.w} height={o.h} image={image} listening={false} />
          ) : (
            <Text
              text="Image unavailable"
              width={o.w}
              height={o.h}
              align="center"
              verticalAlign="middle"
              fill="#565650"
              listening={false}
            />
          )}
        </>
      ) : o.type === 'pen' ? (
        <PenStroke object={o} />
      ) : o.type === 'ellipse' ? (
        <Ellipse x={o.w / 2} y={o.h / 2} radiusX={o.w / 2} radiusY={o.h / 2} {...common} />
      ) : o.type === 'diamond' ? (
        <Line
          points={[o.w / 2, 0, o.w, o.h / 2, o.w / 2, o.h, 0, o.h / 2]}
          closed
          {...common}
          lineJoin="round"
        />
      ) : o.type === 'triangle' ? (
        <Line points={[o.w / 2, 0, o.w, o.h, 0, o.h]} closed {...common} />
      ) : shapePath(o) ? (
        <>
          <Path data={shapePath(o)} {...common} />
          {shapeDetailPath(o) && (
            <Path
              data={shapeDetailPath(o)}
              stroke={o.stroke}
              strokeWidth={o.strokeWidth}
              strokeScaleEnabled={false}
            />
          )}
        </>
      ) : (
        <Rect
          width={o.w}
          height={o.h}
          {...common}
          fill={o.type === 'text' ? undefined : o.fill}
          stroke={o.type === 'text' ? undefined : o.stroke}
          cornerRadius={
            o.type === 'terminal' ? o.h / 2 : ['rounded', 'sticky'].includes(o.type) ? 8 : 2
          }
          shadowColor={o.type === 'sticky' ? '#a29870' : undefined}
          shadowOpacity={o.type === 'sticky' ? 0.12 : 0}
          shadowBlur={o.type === 'sticky' ? 12 : 0}
          shadowOffsetY={o.type === 'sticky' ? 4 : 0}
        />
      )}
      {!editing && o.type !== 'pen' && o.text && (
        <RichLabel
          object={o}
          all={all}
          localEdge={['line', 'arrow'].includes(o.type)}
          visible={detail}
        />
      )}
    </Group>
  );
}
