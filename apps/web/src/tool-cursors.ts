const paths: Record<string, string> = {
  select: '<path d="M5 3l19 12-10 2-4 10z" fill="#faf7ef"/>',
  pen: '<path d="M6 22L22 6l5 5-16 16-7 2zM19 9l5 5M6 22l5 5"/>',
  text: '<path d="M6 7h20M16 7v21M11 28h10M6 7v5M26 7v5"/>',
  rectangle: '<rect x="5" y="7" width="23" height="19" rx="1"/>',
  ellipse: '<ellipse cx="16" cy="17" rx="12" ry="9"/>',
  diamond: '<path d="M16 4l13 13-13 13L3 17z"/>',
  sticky: '<path d="M5 5h23v16l-8 8H5zM20 29v-8h8"/>',
  image:
    '<rect x="5" y="5" width="23" height="23" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 25l8-9 5 5 4-4 5 8"/>',
  arrow: '<path d="M5 27L27 5M16 5h11v11"/>',
  line: '<path d="M5 27L27 5"/><circle cx="5" cy="27" r="2"/><circle cx="27" cy="5" r="2"/>',
  eraser: '<path d="M4 20L19 5l10 10-13 13H11zM11 13l10 10M16 28h13"/>',
  rounded: '<rect x="4" y="7" width="25" height="19" rx="5"/>',
  terminal: '<rect x="3" y="8" width="27" height="18" rx="9"/>',
  input: '<path d="M10 7h20l-8 20H2z"/>',
  database:
    '<ellipse cx="16" cy="7" rx="11" ry="4"/><path d="M5 7v18c0 6 22 6 22 0V7M5 16c0 6 22 6 22 0"/>',
  document: '<path d="M6 4h21v23c-8-7-13 6-21 0zM11 11h11M11 17h11"/>',
  triangle: '<path d="M16 4L30 28H2z"/>',
  highlighter: '<path d="M7 19L20 6l8 8-13 13zM7 19l8 8M8 25l-4 4h10"/>',
  laser: '<path d="M6 5l20 12-10 1-3 10zM26 4v5M22 6h8"/>',
  comment: '<path d="M5 5h23v18H14l-9 7zM12 14h10M17 9v10"/>',
};
const cursors = new Map<string, string>();
export function toolCursor(tool: string, diameter = 20) {
  if (tool === 'eraser') {
    const n = Math.max(3, Math.min(120, Math.round(diameter))),
      side = n + 4;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      side +
      '" height="' +
      side +
      '"><rect x="2" y="2" width="' +
      n +
      '" height="' +
      n +
      '" fill="none" stroke="#faf7ef" stroke-width="3"/><rect x="2" y="2" width="' +
      n +
      '" height="' +
      n +
      '" fill="none" stroke="#171715"/></svg>';
    return (
      'url("data:image/svg+xml,' +
      encodeURIComponent(svg) +
      '") ' +
      side / 2 +
      ' ' +
      side / 2 +
      ', crosshair'
    );
  }
  if (tool === 'hand') return 'grab';
  tool = paths[tool] ? tool : 'select';
  if (cursors.has(tool)) return cursors.get(tool)!;
  const drawing = paths[tool];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#faf7ef" stroke-width="5">${drawing}</g><g stroke="#171715" stroke-width="1.8">${drawing}</g></g></svg>`;
  const [x, y] = tool === 'pen' ? [4, 29] : tool === 'select' ? [5, 3] : [16, 16];
  const cursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, auto`;
  cursors.set(tool, cursor);
  return cursor;
}
