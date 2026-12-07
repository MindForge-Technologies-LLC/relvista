/*
 * Stands in for the `server-only` package under Vitest.
 *
 * That package resolves to an empty module when the bundler asks for the
 * `react-server` condition and to one that throws otherwise — which is
 * exactly its job: importing server code from a Client Component should be a
 * build error. Vitest asks for neither condition, so it gets the throwing
 * version and any module with `import "server-only"` fails to load.
 *
 * Aliasing it here lets the database tests exercise the real query modules
 * rather than a copy of their SQL. A copy is the thing worth avoiding: a test
 * that re-implements the statement it is checking proves the test author's
 * understanding, not the application's behaviour.
 */
export {};
