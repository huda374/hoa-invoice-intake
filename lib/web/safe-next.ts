// Where to send someone after logging in. Only same-site paths are allowed.
// `//host` and `/\host` are rejected: browsers treat both as a link to another site.
export function safeNext(value: unknown): string {
  return typeof value === 'string' && /^\/(?![\/\\])/.test(value) ? value : '/held'
}
