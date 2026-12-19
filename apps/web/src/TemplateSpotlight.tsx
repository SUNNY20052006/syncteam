import { useEffect, useId, useState } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';

export const canvasTemplates = [
  {
    id: 'brainstorm',
    name: 'Brainstorm',
    heading: 'Launch a brainstorm',
    line: 'Cloudy thoughts? Forecast some big ideas.',
    title: 'A space for possibilities',
  },
  {
    id: 'flow',
    name: 'Flowchart',
    heading: 'Find your flow',
    line: 'Tangled thoughts? Follow the arrows.',
    title: 'The next big thing',
  },
  {
    id: 'sprint',
    name: 'Sprint planning',
    heading: 'Plan your next sprint',
    line: 'Big plans? Take them one sprint at a time.',
    title: 'Sprint planning',
  },
] as const;
export type CanvasTemplate = (typeof canvasTemplates)[number]['id'];
const visits = new Map<string, number>();
function nextTemplate(userId: string) {
  let last = visits.get(userId) ?? -1;
  try {
    const saved = localStorage.getItem(`syncteam-featured-template:${userId}`);
    if (saved !== null && /^[0-2]$/.test(saved)) last = Number(saved);
  } catch {
    /* The current tab still rotates when browser storage is unavailable. */
  }
  return (last + 1) % canvasTemplates.length;
}

function TemplateArt({ kind }: { kind: CanvasTemplate }) {
  const arrow = `template-arrow-${useId().replaceAll(':', '')}`;
  return (
    <span className={`template-art template-art-${kind}`} aria-hidden="true">
      <svg viewBox="0 0 440 260" fill="none">
        <defs>
          <marker id={arrow} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="m1 1 6 3-6 3" stroke="#171715" strokeWidth="1.5" />
          </marker>
        </defs>
        {kind === 'brainstorm' ? (
          <>
            <path
              d="M172 64c74-54 114-14 113 34M121 156c-20 48 8 76 63 65"
              stroke="#171715"
              strokeWidth="2"
              markerEnd={`url(#${arrow})`}
            />
            <g className="template-object template-note-a" transform="rotate(-8 110 95)">
              <rect x="25" y="34" width="172" height="128" fill="#171715" />
              <rect
                x="20"
                y="28"
                width="172"
                height="128"
                fill="#ffdc58"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="106" y="83" textAnchor="middle">
                <tspan x="106">What if we</tspan>
                <tspan x="106" dy="23">
                  launched small?
                </tspan>
              </text>
            </g>
            <g className="template-object template-note-b" transform="rotate(7 305 145)">
              <rect x="228" y="93" width="172" height="116" fill="#171715" />
              <rect
                x="223"
                y="87"
                width="172"
                height="116"
                fill="#f5a1d0"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="309" y="135" textAnchor="middle">
                <tspan x="309">Test it with</tspan>
                <tspan x="309" dy="23">
                  five people.
                </tspan>
              </text>
            </g>
            <g className="template-object template-pilot">
              <rect
                x="185"
                y="211"
                width="111"
                height="31"
                rx="15"
                fill="#faf7ef"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="240" y="232" textAnchor="middle" className="template-small-text">
                Pilot plan
              </text>
            </g>
          </>
        ) : kind === 'flow' ? (
          <>
            <g stroke="#171715" strokeWidth="2" markerEnd={`url(#${arrow})`}>
              <path d="M112 125h40" />
              <path d="M260 125h33V67h24" />
              <path d="M293 125v62h24" />
            </g>
            <g className="template-object template-flow-start">
              <rect
                x="14"
                y="101"
                width="99"
                height="49"
                rx="13"
                fill="#7edcb5"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="64" y="132" textAnchor="middle" className="template-small-text">
                Discover
              </text>
            </g>
            <g className="template-object template-flow-middle">
              <rect
                x="152"
                y="101"
                width="108"
                height="49"
                rx="8"
                fill="#ffdc58"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="206" y="132" textAnchor="middle" className="template-small-text">
                Explore
              </text>
            </g>
            <g className="template-object template-flow-end">
              <rect
                x="317"
                y="42"
                width="106"
                height="49"
                rx="8"
                fill="#faf7ef"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="370" y="74" textAnchor="middle" className="template-small-text">
                Try it
              </text>
            </g>
            <g className="template-object template-flow-return">
              <rect
                x="317"
                y="163"
                width="106"
                height="49"
                rx="8"
                fill="#f5a1d0"
                stroke="#171715"
                strokeWidth="2"
              />
              <text x="370" y="195" textAnchor="middle" className="template-small-text">
                Refine
              </text>
            </g>
          </>
        ) : (
          <>
            {[
              ['To do', '#f5a1d0', 'Define goal', 'First step'],
              ['Doing', '#ffdc58', 'Build small', 'Get feedback'],
              ['Done', '#7edcb5', 'Share it', 'High five'],
            ].map(([title, color, first, second], index) => (
              <g
                key={title}
                className="template-column"
                transform={`translate(${24 + index * 134} 0)`}
              >
                <rect
                  x="0"
                  y="31"
                  width="120"
                  height="201"
                  rx="6"
                  fill="#faf7ef"
                  stroke="#171715"
                  strokeWidth="2"
                />
                <rect x="8" y="40" width="104" height="30" rx="2" fill={color} />
                <text x="60" y="60" textAnchor="middle" className="template-small-text">
                  {title}
                </text>
                <g className="template-object">
                  <rect x="9" y="84" width="102" height="45" rx="3" fill="#fff" stroke="#a5a094" />
                  <text x="60" y="111" textAnchor="middle" className="template-task-text">
                    {first}
                  </text>
                </g>
                <g className="template-object">
                  <rect x="9" y="143" width="102" height="45" rx="3" fill="#fff" stroke="#a5a094" />
                  <text x="60" y="170" textAnchor="middle" className="template-task-text">
                    {second}
                  </text>
                </g>
              </g>
            ))}
          </>
        )}
      </svg>
    </span>
  );
}

export function TemplateSpotlight({
  userId,
  busy,
  create,
}: {
  userId: string;
  busy: boolean;
  create: (kind: CanvasTemplate) => void;
}) {
  const [index] = useState(() => nextTemplate(userId));
  useEffect(() => {
    visits.set(userId, index);
    try {
      localStorage.setItem(`syncteam-featured-template:${userId}`, String(index));
    } catch {
      /* Keep the in-memory fallback. */
    }
  }, [index, userId]);
  const featured = canvasTemplates[index];
  return (
    <section
      className="template-section"
      aria-label="Canvas templates"
      data-featured-template={featured.id}
    >
      <button
        className={`template-feature template-${featured.id}`}
        data-template={featured.id}
        aria-label={`Create ${featured.name} canvas`}
        disabled={busy}
        onClick={() => create(featured.id)}
      >
        <span className="template-feature-copy">
          <span className="template-kicker">{featured.name}</span>
          <span className="template-headline" role="heading" aria-level={2}>
            {featured.heading}
          </span>
          <span className="template-line">{featured.line}</span>
          <span className="template-feature-action">
            Use this template <ArrowRight size={16} />
          </span>
        </span>
        <TemplateArt kind={featured.id} />
      </button>
      <div className="template-alternatives">
        <h2>Start from a template</h2>
        {[1, 2]
          .map((offset) => canvasTemplates[(index + offset) % canvasTemplates.length])
          .map((template) => (
            <button
              key={template.id}
              className={`template-option template-${template.id}`}
              data-template={template.id}
              aria-label={`Create ${template.name} canvas`}
              disabled={busy}
              onClick={() => create(template.id)}
            >
              <TemplateArt kind={template.id} />
              <strong>{template.name}</strong>
              <ArrowUpRight size={16} />
            </button>
          ))}
      </div>
    </section>
  );
}
