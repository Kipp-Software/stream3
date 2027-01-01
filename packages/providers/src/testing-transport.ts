import { parseMockServer } from "@stream3/contracts";

export function mockServer(): URL | undefined {
  const server = parseMockServer(process.env.STREAM3_MOCK_URL);
  if (isolatedMock() && !server)
    throw Error("Mock mode requires the local Lab");
  return server;
}

export function isolatedMock() {
  return (
    process.env.STREAM3_DEV_SESSION === "1" &&
    process.env.STREAM3_DEV_MOCK === "1"
  );
}

/** A user-supplied URL can itself target a local device. In isolated development
 * even loopback automation, media, and community app requests go to the Lab. */
export function mockApplicationEndpoint(address: URL): URL {
  if (!isolatedMock()) return address;
  return new URL(providerEndpoint(address.href, address.host));
}

export function providerEndpoint(address: string, device?: string): string {
  const base = mockServer();
  if (!base) return address;
  const source = new URL(address);
  if (!["http:", "https:", "ws:", "wss:"].includes(source.protocol))
    throw new Error("Unsupported mock transport");
  if (
    source.host === base.host &&
    (source.protocol === "http:" || source.protocol === "ws:") &&
    source.pathname.startsWith("/proxy/")
  )
    return address;
  // Local host/gateway protocols are not provider traffic. Devices opt in by name.
  if (!device && ["127.0.0.1", "[::1]", "localhost"].includes(source.hostname))
    return address;
  base.pathname = `/proxy/${device ?? source.host}${source.pathname}`;
  base.search = source.search;
  if (source.protocol === "ws:" || source.protocol === "wss:")
    base.protocol = "ws:";
  return base.href;
}

export const providerFetch: typeof globalThis.fetch = (input, init) => {
  if (!mockServer()) return globalThis.fetch(input, init);
  const request = new Request(input, init);
  // Never follow an upstream Location out of the sandbox.
  return globalThis.fetch(new Request(providerEndpoint(request.url), request), {
    redirect: "error",
  });
};

export function youtubeMockTarget(): string | undefined {
  if (!mockServer()) return undefined;
  const target = process.env.STREAM3_MOCK_GRPC ?? "127.0.0.1:43801";
  if (
    !/^127\.0\.0\.1:[0-9]{1,5}$/.test(target) ||
    Number(target.split(":")[1]) < 1 ||
    Number(target.split(":")[1]) > 65535
  )
    throw new Error("STREAM3_MOCK_GRPC must be a loopback host and port");
  return target;
}
