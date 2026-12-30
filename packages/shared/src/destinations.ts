// A bounded same-origin return destination, shared by password and OAuth flows.
export function safeDestination(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 600 ||
    !value.startsWith('/') ||
    value.startsWith('//')
  )
    return '/dashboard';
  const [path, query = ''] = value.split('?');
  if (
    !/^\/(?:dashboard|account|create|games(?:\/(?:secret-reveal|draw-together|pass-the-doodle))?|board\/[a-zA-Z0-9-]+|invite\/[a-zA-Z0-9_-]+)$/.test(
      path,
    )
  )
    return '/dashboard';
  const params = new URLSearchParams(query);
  for (const [key, v] of params) {
    if (key === 'panel' && ['play', 'brushes', 'reactions', 'stickers', 'share'].includes(v))
      continue;
    if ((key === 'session' || key === 'sticker') && /^[a-f0-9-]{36}$/i.test(v)) continue;
    if (
      path.startsWith('/board/') &&
      ['editSticker', 'returnBoard'].includes(key) &&
      /^[a-f0-9-]{36}$/i.test(v)
    )
      continue;
    if (path.startsWith('/board/') && key === 'resultRound' && /^[1-9]\d{0,6}$/.test(v)) continue;
    if (key === 'feature' && ['secret-reveal', 'draw-together', 'pass-the-doodle'].includes(v))
      continue;
    return '/dashboard';
  }
  return path + (params.size ? '?' + params.toString() : '');
}
