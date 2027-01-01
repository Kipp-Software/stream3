/** Exact browser origins for a loopback listener; development is opt-in. */
export function localOrigins(
  port: number,
  devOrigin?: string,
): readonly string[] {
  const origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  if (devOrigin) {
    const url = new URL(devOrigin);
    if (
      url.protocol !== "http:" ||
      !["127.0.0.1", "localhost"].includes(url.hostname) ||
      url.origin !== devOrigin
    )
      throw new Error(
        "Development origin must be an exact loopback HTTP origin",
      );
    origins.push(devOrigin);
  }
  return origins;
}
