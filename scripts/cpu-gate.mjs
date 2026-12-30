// Test-only startup barrier: application imports cannot run before the OS cap
// is attached. The parent closes stdin after the limiter confirms assignment.
await new Promise((resolve, reject) => {
  process.stdin.once('data', resolve);
  process.stdin.once('end', resolve);
  process.stdin.once('error', reject);
});
process.stdin.pause();
