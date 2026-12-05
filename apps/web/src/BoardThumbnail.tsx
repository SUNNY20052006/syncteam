import { useEffect, useRef, useState } from 'react';
import type { CanvasObject } from '@syncteam/shared';
import { api, type Board } from './api';
import { boardImageUrls } from './canvas-images';
import { exportSvg } from './svg';
import { measureLabel } from './text-layout';

export function BoardThumbnail({ board, userId }: { board: Board; userId: string }) {
  const cover = useRef<HTMLSpanElement>(null);
  const [preview, setPreview] = useState<{ updatedAt: string; url: string }>();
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
          new Blob([exportSvg(objects, measureLabel, images, { width: 360, height: 200 })], {
            type: 'image/svg+xml',
          }),
        );
        setPreview({ updatedAt: board.updatedAt, url });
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
    <span className="board-thumbnail" ref={cover}>
      {preview?.updatedAt === board.updatedAt && (
        <img src={preview.url} alt="" data-board-thumbnail={board.id} />
      )}
    </span>
  );
}
