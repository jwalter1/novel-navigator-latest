import http from "http";
import type express from "express";

/**
 * Shared ephemeral HTTP test server wrapper for Express route contract tests.
 * Disables HTTP/1.1 keep-alive and forcefully drains open sockets on teardown
 * so Node 22 undici `fetch()` sockets never block `server.close()` or Vitest exit.
 */
export async function withTestServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(app);
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    const closePromise = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeIdleConnections?.();
    server.closeAllConnections?.();
    await closePromise;
  }
}
