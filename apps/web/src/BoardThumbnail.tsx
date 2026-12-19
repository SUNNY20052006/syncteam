import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { boardBounds, isEdge, type CanvasObject } from '@syncteam/shared';
import { api, type Board } from './api';
import { boardImageUrls } from './canvas-images';
import { exportSvg, SVG_PADDING } from './svg';
import { measureLabel } from './text-layout';
const THUMBNAIL_WIDTH = 360,
  THUMBNAIL_HEIGHT = 200;

export function BoardThumbnail({ board, userId }: { board: Board; userId: string }) {
  const cover = useRef<HTMLSpanElement>(null);
  const [preview, setPreview] = useState<{
    updatedAt: string;
    url: string;
    w: number;
    h: number;
    subjectTop: number;
    empty: boolean;
  }>();
  useLayoutEffect(() => {
    const element = cover.current;
    if (!element || !preview) return;
    const place = () => {
      const scale =
        Math.min(THUMBNAIL_WIDTH / preview.w, THUMBNAIL_HEIGHT / preview.h) *
        Math.min(element.clientWidth / THUMBNAIL_WIDTH, element.clientHeight / THUMBNAIL_HEIGHT);
      const top =
        (element.clientHeight - preview.h * scale) / 2 + (SVG_PADDING + preview.subjectTop) * scale;
      element.style.setProperty('--thumbnail-peek', `${top * 1.04 + 12}px`);
    };
    const observer = new ResizeObserver(place);
    observer.observe(element);
    place();
    return () => observer.disconnect();
  }, [preview]);
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const load = async () => {
      try {
        const { objects } = await api<{ objects: CanvasObject[] }>(`/boards/${board.id}/preview`);
        if (!active) return;
        const images = await boardImageUrls(board.id, userId, objects);
        if (!active) return;
        url = URL.createObjectURL(
          new Blob(
            [
              exportSvg(objects, measureLabel, images, {
                width: THUMBNAIL_WIDTH,
                height: THUMBNAIL_HEIGHT,
                background: 'transparent',
              }),
            ],
            {
              type: 'image/svg+xml',
            },
          ),
        );
        const bounds = boardBounds(objects);
        const subjects = objects.filter((object) => object.type !== 'text' && !isEdge(object.type));
        const subjectTop = subjects.length ? boardBounds(subjects).y - bounds.y : 0;
        setPreview({
          updatedAt: board.updatedAt,
          url,
          w: bounds.w + SVG_PADDING * 2,
          h: bounds.h + SVG_PADDING * 2,
          subjectTop,
          empty: objects.length === 0,
        });
      } catch {
        // The title remains available if the board preview cannot be loaded.
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void load();
      },
      { rootMargin: '160px' },
    );
    if (cover.current) observer.observe(cover.current);
    return () => {
      active = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [board.id, board.updatedAt, userId]);

  return (
    <span
      className="board-thumbnail"
      ref={cover}
      data-empty={preview?.updatedAt === board.updatedAt ? preview.empty : undefined}
    >
      {preview?.updatedAt === board.updatedAt && (
        <img src={preview.url} alt="" draggable={false} data-board-thumbnail={board.id} />
      )}
    </span>
  );
}
