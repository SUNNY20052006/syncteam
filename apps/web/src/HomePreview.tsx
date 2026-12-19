import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Expand, MousePointer2, Move } from 'lucide-react';

type Box = { x: number; y: number; width: number; height: number };
type Corner = 'nw' | 'ne' | 'sw' | 'se';
type Sample = Box & { id: string; kind: string; label: string; font: number };
const samples: Sample[] = [
  {
    id: 'title',
    kind: 'text',
    label: 'It starts with a “what if?”',
    x: 86,
    y: 40,
    width: 350,
    height: 36,
    font: 3.2,
  },
  {
    id: 'idea',
    kind: 'start',
    label: 'What if…',
    x: 74,
    y: 144,
    width: 130,
    height: 72,
    font: 2.4,
  },
  {
    id: 'plan',
    kind: 'plan',
    label: 'Make a plan',
    x: 282,
    y: 144,
    width: 115,
    height: 72,
    font: 2.4,
  },
  {
    id: 'try',
    kind: 'make',
    label: 'Let’s try it!',
    x: 457,
    y: 144,
    width: 124,
    height: 72,
    font: 2.4,
  },
  {
    id: 'note',
    kind: 'yellow',
    label: 'Small idea.\nBig possibility.',
    x: 93,
    y: 260,
    width: 180,
    height: 108,
    font: 2.3,
  },
  {
    id: 'next',
    kind: 'pink',
    label: 'Less “what now?”\nMore “what’s next?”',
    x: 428,
    y: 264,
    width: 155,
    height: 92,
    font: 2,
  },
];
const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];
const cornerNames = { nw: 'top left', ne: 'top right', sw: 'bottom left', se: 'bottom right' };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function transformBox(box: Sample, dx: number, dy: number, corner?: Corner): Box {
  if (!corner)
    return {
      ...box,
      x: clamp(box.x + dx, 12, 608 - box.width),
      y: clamp(box.y + dy, 12, 388 - box.height),
    };
  const minWidth = box.kind === 'text' ? 180 : 76;
  const minHeight = box.kind === 'text' ? 26 : 48;
  const west = corner.includes('w'),
    north = corner.includes('n');
  const x = west ? clamp(box.x + dx, 12, box.x + box.width - minWidth) : box.x;
  const y = north ? clamp(box.y + dy, 12, box.y + box.height - minHeight) : box.y;
  return {
    x,
    y,
    width: west ? box.x + box.width - x : clamp(box.width + dx, minWidth, 608 - box.x),
    height: north ? box.y + box.height - y : clamp(box.height + dy, minHeight, 388 - box.y),
  };
}

export function HomePreview() {
  const [objects, setObjects] = useState(samples);
  const [selected, setSelected] = useState<string | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    pointer: number;
    box: Sample;
    x: number;
    y: number;
    corner?: Corner;
  } | null>(null);
  const point = (event: PointerEvent) => {
    const bounds = board.current!.getBoundingClientRect();
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * 620,
      y: ((event.clientY - bounds.top) / bounds.height) * 400,
    };
  };
  const change = (id: string, box: Box) =>
    setObjects((current) => current.map((item) => (item.id === id ? { ...item, ...box } : item)));
  function start(event: PointerEvent<HTMLButtonElement>, box: Sample, corner?: Corner) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(box.id);
    gesture.current = { pointer: event.pointerId, box, ...point(event), corner };
  }
  function move(event: PointerEvent) {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    const position = point(event);
    change(
      active.box.id,
      transformBox(active.box, position.x - active.x, position.y - active.y, active.corner),
    );
  }
  function keyboard(event: KeyboardEvent, box: Sample, corner?: Corner) {
    if (event.key === 'Escape') {
      setSelected(null);
      return;
    }
    const step = 8;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    setSelected(box.id);
    change(box.id, transformBox(box, dx, dy, corner ?? (event.shiftKey ? 'se' : undefined)));
  }
  const byId = Object.fromEntries(objects.map((item) => [item.id, item]));
  const idea = byId.idea,
    plan = byId.plan,
    attempt = byId.try,
    next = byId.next;
  const right = (box: Box) => `${box.x + box.width} ${box.y + box.height / 2}`;
  const left = (box: Box) => `${box.x} ${box.y + box.height / 2}`;
  const elbowY = Math.min(388, Math.max(plan.y + plan.height + 16, next.y + next.height / 2));

  return (
    <div
      className="home-canvas-preview"
      id="home-preview"
      tabIndex={-1}
      role="group"
      aria-label="Interactive SyncTeam canvas preview"
      aria-describedby="home-preview-help"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setSelected(null);
      }}
    >
      <p id="home-preview-help" className="home-sr-only">
        Select a sample object, then drag it or use its corner handles to resize it. Arrow keys
        move; Shift and arrow keys resize. Text, colors and object count are fixed. Changes reset on
        reload.
      </p>
      <div className="preview-topbar">
        <span className="preview-window-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>Our next big thing</span>
        <div className="preview-avatars" aria-hidden="true">
          <i>A</i>
          <i>J</i>
          <i>M</i>
        </div>
      </div>
      <div
        className="preview-board"
        ref={board}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) setSelected(null);
        }}
        onPointerMove={move}
        onPointerUp={() => {
          gesture.current = null;
        }}
        onPointerCancel={() => {
          gesture.current = null;
        }}
        onLostPointerCapture={() => {
          gesture.current = null;
        }}
      >
        <div className="preview-toolbar" aria-hidden="true">
          <MousePointer2 />
          <Move />
          <Expand />
        </div>
        <svg className="preview-flow-lines" viewBox="0 0 620 400" aria-hidden="true">
          <defs>
            <marker
              id="home-arrow"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <path d="M1 1L6 3.5L1 6" />
            </marker>
          </defs>
          <path d={`M${right(idea)} L${left(plan)}`} markerEnd="url(#home-arrow)" />
          <path d={`M${right(plan)} L${left(attempt)}`} markerEnd="url(#home-arrow)" />
          <path
            d={`M${plan.x + plan.width / 2} ${plan.y + plan.height} V${elbowY} H${next.x} V${next.y + next.height / 2}`}
            markerEnd="url(#home-arrow)"
          />
        </svg>
        {objects.map((box) => {
          const initial = samples.find((item) => item.id === box.id)!;
          const font = box.font * Math.min(box.width / initial.width, box.height / initial.height);
          const sticky = box.kind === 'yellow' || box.kind === 'pink';
          const bodyClass =
            box.kind === 'text'
              ? 'preview-demo-text'
              : `${sticky ? 'preview-sticky' : 'preview-node'} preview-${box.kind}`;
          return (
            <div
              key={box.id}
              className={`home-preview-object${selected === box.id ? ' is-selected' : ''}`}
              data-preview-id={box.id}
              style={{
                left: `${(box.x / 620) * 100}%`,
                top: `${(box.y / 400) * 100}%`,
                width: `${(box.width / 620) * 100}%`,
                height: `${(box.height / 400) * 100}%`,
              }}
            >
              <button
                className={`preview-object-body ${bodyClass}`}
                aria-label={`Preview object: ${box.label.replaceAll('\n', ' ')}`}
                aria-pressed={selected === box.id}
                style={{ fontSize: `${font}cqw` }}
                onClick={() => setSelected(box.id)}
                onFocus={() => setSelected(box.id)}
                onPointerDown={(event) => start(event, box)}
                onKeyDown={(event) => keyboard(event, box)}
              >
                <span>
                  {box.label.split('\n').map((line, index) => (
                    <span key={line} className={index ? 'preview-note-emphasis' : ''}>
                      {line}
                    </span>
                  ))}
                </span>
              </button>
              {selected === box.id &&
                corners.map((corner) => (
                  <button
                    key={corner}
                    className={`preview-resize-handle handle-${corner}`}
                    aria-label={`Resize ${box.label.replaceAll('\n', ' ')} from ${cornerNames[corner]}`}
                    onPointerDown={(event) => start(event, box, corner)}
                    onKeyDown={(event) => keyboard(event, box, corner)}
                  />
                ))}
            </div>
          );
        })}
        <div className="preview-cursor cursor-alex" aria-hidden="true">
          <MousePointer2 />
          <span>Alex</span>
        </div>
        <div className="preview-cursor cursor-jamie" aria-hidden="true">
          <MousePointer2 />
          <span>Jamie</span>
        </div>
        <div className="preview-cursor cursor-morgan" aria-hidden="true">
          <MousePointer2 />
          <span>Morgan</span>
        </div>
      </div>
    </div>
  );
}
