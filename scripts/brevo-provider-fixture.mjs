// Explicit preload for isolated browser tests only. App startup never imports this file.
const nativeFetch = globalThis.fetch;
const capture = new URL(process.env.BREVO_TEST_CAPTURE_URL);
if (
  capture.protocol !== 'https:' ||
  capture.hostname !== '127.0.0.1' ||
  capture.pathname !== '/brevo/email'
)
  throw new Error('Brevo test capture must use the isolated loopback HTTPS receiver.');
globalThis.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  return nativeFetch(url === 'https://api.brevo.com/v3/smtp/email' ? capture : input, init);
};
