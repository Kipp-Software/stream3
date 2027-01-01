import type { ApiRequest } from "@stream3/contracts";
export { PlatformIcon } from "../ui/PlatformIcon";
export const time = (value: number | string) =>
  new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
export type Request = ApiRequest;
