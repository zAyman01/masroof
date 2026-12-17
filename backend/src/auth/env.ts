/**
 * Environment semantics shared by the auth layer.
 *
 * `NODE_ENV` is deliberately fail-closed: only an explicit `development` relaxes a production
 * control. An unset `NODE_ENV` - the state a hosting platform can leave a service in - therefore
 * behaves like production, so a missing variable can never quietly downgrade a security control.
 */
export function isProduction(): boolean {
  return process.env.NODE_ENV !== "development";
}
