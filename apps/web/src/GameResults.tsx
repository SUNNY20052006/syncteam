import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Image as ImageIcon } from 'lucide-react';
import { GAME_FEATURES, type GameResult, type CanvasObject } from '@syncteam/shared';
import { api, apiBlob } from './api';
import { exportSvg } from './svg';
import { measureLabel } from './text-layout';
import { imageDataUrl } from './canvas-images';

export type ResultSelection = { sessionId: string; round: number };
function useResult(selection: ResultSelection, enabled = true) {
  const [data, setData] = useState<{
      result: GameResult;
      objects: CanvasObject[];
      images: Map<string, string>;
    }>(),
    [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setData(undefined);
    setError('');
    const base = `/game-sessions/${selection.sessionId}/results/${selection.round}`;
    void api<{ result: GameResult; objects: CanvasObject[] }>(base)
      .then(async (r) => {
        const images = new Map<string, string>();
        await Promise.all(
          [...new Set(r.objects.flatMap((o) => (o.imageId ? [o.imageId] : [])))].map(async (id) =>
            images.set(id, await imageDataUrl(await apiBlob(`${base}/images/${id}`))),
          ),
        );
        if (active) setData({ ...r, images });
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [selection.sessionId, selection.round, enabled]);
  return { data, error };
}
function source(objects: CanvasObject[], images?: Map<string, string>) {
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(exportSvg(objects, measureLabel, images, { background: 'transparent' }))
  );
}
function ResultThumbnail({ result }: { result: GameResult }) {
  const root = useRef<HTMLSpanElement>(null),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const { data } = useResult(result, visible),
    url = useMemo(() => (data ? source(data.objects, data.images) : undefined), [data]);
  return (
    <span ref={root} className="round-result-thumbnail">
      {url ? <img alt="" src={url} /> : <ImageIcon size={24} />}
    </span>
  );
}
export function ResultsGallery({
  boardId,
  refresh,
  onSelect,
}: {
  boardId: string;
  refresh: string;
  onSelect: (r: ResultSelection) => void;
}) {
  const [results, setResults] = useState<GameResult[]>([]),
    [before, setBefore] = useState<string | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void api<{ results: GameResult[]; before: string | null }>(`/boards/${boardId}/game-results`)
      .then((r) => {
        if (active) {
          setResults(r.results);
          setBefore(r.before);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [boardId, refresh]);
  return (
    <aside className="game-results-gallery" aria-label="Round results">
      <h3>Round results</h3>
      {error && <p role="alert">{error}</p>}
      {!results.length && !error && (
        <p className="game-results-empty">Finished rounds will appear here.</p>
      )}
      <div className="game-results-list">
        {results.map((r) => (
          <button
            key={r.id}
            className="round-result-card"
            aria-label={`View ${r.prompt}, round ${r.round}`}
            onClick={() => onSelect(r)}
          >
            <ResultThumbnail result={r} />
            <span>
              <strong>{r.prompt}</strong>
              <small>
                {GAME_FEATURES.find((f) => f.id === r.mode)?.title} · Round {r.round}
              </small>
            </span>
          </button>
        ))}
      </div>
      {before && (
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api<{ results: GameResult[]; before: string | null }>(
                `/boards/${boardId}/game-results?before=${encodeURIComponent(before)}`,
              );
              setResults((list) => [
                ...list,
                ...r.results.filter((next) => !list.some((old) => old.id === next.id)),
              ]);
              setBefore(r.before);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Older rounds
        </button>
      )}
    </aside>
  );
}
export function RoundResultView({
  selection,
  onBack,
}: {
  selection: ResultSelection;
  onBack: () => void;
}) {
  const { data, error } = useResult(selection);
  const images = useMemo(() => {
    if (!data) return [];
    if (data.result.mode !== 'secret-reveal')
      return [{ name: data.result.prompt, url: source(data.objects, data.images) }];
    return data.result.participants.map((id, i) => {
      const x = (i % 2) * 700 + 60,
        y = Math.floor(i / 2) * 600 + 100;
      const drawing = data.objects
        .filter((o) => o.x >= x && o.x < x + 600 && o.y >= y && o.y < y + 440)
        .map((o) => ({ ...o, x: o.x - x, y: o.y - y }));
      const svg = exportSvg(drawing, measureLabel, data.images, { background: 'transparent' })
        .replace(/viewBox="[^"]*"/, 'viewBox="-12 -12 624 464"')
        .replace(/width="[^"]*"/, 'width="624"')
        .replace(/height="[^"]*"/, 'height="464"');
      return {
        name: data.result.names[id],
        url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg),
      };
    });
  }, [data]);
  return (
    <section className="round-result-view" aria-label="Saved round result">
      <button className="text-button game-back" onClick={onBack} autoFocus>
        <ArrowLeft size={16} />
        Back
      </button>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading result…</p>
      ) : (
        <>
          <h3>{data.result.prompt}</h3>
          <p>
            Round {data.result.round} ·{' '}
            {data.result.reason === 'host'
              ? 'Ended by the host'
              : data.result.reason === 'turns'
                ? 'All turns finished'
                : data.result.reason === 'saved'
                  ? 'Previously saved reveal'
                  : 'Time ran out'}
          </p>
          <div
            className={
              data.result.mode === 'secret-reveal' ? 'secret-results' : 'shared-round-result'
            }
          >
            {data.result.mode === 'secret-reveal' && <h3>Your drawings, side by side</h3>}
            <div
              className={
                data.result.mode === 'secret-reveal' ? 'secret-result-grid' : 'round-result-picture'
              }
            >
              {images.map((im, i) => (
                <article key={i}>
                  {images.length > 1 && <h4>{im.name}</h4>}
                  <img src={im.url} alt={`${im.name} — round ${data.result.round} result`} />
                </article>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
