/** Test hooks are available to local development and the trusted Electron smoke preload only. */
export function testHooksEnabled(development: boolean, electronSmoke: boolean, search: string) {
  return (development || electronSmoke) && new URLSearchParams(search).has('test');
}
