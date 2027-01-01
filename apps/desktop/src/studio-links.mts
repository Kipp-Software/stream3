import { parseStudioLink, type StudioLink } from "@stream3/contracts";

/** Register before app readiness. Keep only the latest destination through
 * startup, reload and window recreation. The renderer pulls it once its
 * router has subscribed, without reloading a workspace or losing edits. */
export function studioLinks(
  app: Pick<Electron.App, "on">,
  argv: readonly string[],
  activate: () => void,
  notify: () => void,
) {
  let pending: StudioLink | undefined;

  function open(link: StudioLink) {
    pending = link;
    activate();
    notify();
  }

  function fromCommandLine(args: readonly string[]) {
    // Linux desktop launchers and Windows may add switches after the URL.
    for (let i = args.length - 1; i > 0; i--) {
      const link = parseStudioLink(args[i]);
      if (link) return link;
    }
  }

  app.on("open-url", (event, url) => {
    event.preventDefault();
    const link = parseStudioLink(url);
    if (link) open(link);
  });
  app.on("second-instance", (_event, args) => {
    const link = fromCommandLine(args);
    if (link) open(link);
    else activate();
  });
  pending = fromCommandLine(argv);

  return {
    open,
    take() {
      const link = pending;
      pending = undefined;
      return link;
    },
  };
}
