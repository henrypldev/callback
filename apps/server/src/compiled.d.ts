// Modules that only exist in the compiled server; tools/build-server.ts provides them.

declare module 'callback:migrations' {
  /** apps/server/migrations, file by file: relative path → contents. */
  const files: Record<string, string>
  export default files
}

declare module 'callback:web-server' {
  /** TanStack Start's server entry, apps/web/dist/server/server.js. */
  const app: { fetch(request: Request): Response | Promise<Response> }
  export default app
}
