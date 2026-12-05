export function browserArgs() {
  return [
    '--disable-breakpad',
    '--disable-crash-reporter',
    ...(process.env.BROWSER_TEST_SPKI
      ? [`--ignore-certificate-errors-spki-list=${process.env.BROWSER_TEST_SPKI}`]
      : []),
    ...(process.env.BROWSER_TEST_HOST
      ? [
          `--host-resolver-rules=MAP ${process.env.BROWSER_TEST_HOST} 127.0.0.1`,
          '--no-proxy-server',
        ]
      : []),
  ];
}
