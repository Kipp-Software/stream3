const attached = new Map();
const states = new Map();
navigator
  .requestMIDIAccess({ sysex: true })
  .then((access) => {
    window.liveMidi.onOutput(async (job) => {
      let error = null;
      try {
        const output = access.outputs.get(job.port);
        if (!output || output.state !== "connected")
          throw new Error("MIDI output disconnected");
        await output.open();
        output.send(job.data);
      } catch (cause) {
        error = String(cause?.message ?? cause).slice(0, 200);
      }
      window.liveMidi.send({ type: "sent", id: job.id, error });
    });
    let availableCount = 0;
    const publish = () =>
      window.liveMidi.send({
        type: "ports",
        truncated: availableCount > 32,
        outputs: [...access.outputs.values()]
          .filter((port) => port.state === "connected")
          .slice(0, 32)
          .map((port) => ({ id: port.id, name: port.name || "MIDI" })),
        ports: [...attached.keys()].map((port) => ({
          id: port.id,
          name: port.name || "MIDI",
          ...states.get(port),
        })),
      });
    const sync = () => {
      const available = [...access.inputs.values()].filter(
        (port) => port.state === "connected",
      );
      availableCount = available.length;
      const selected = available.slice(0, 32);
      for (const [port, listener] of attached)
        if (!selected.includes(port)) {
          port.removeEventListener("midimessage", listener);
          void port.close().catch(() => {});
          attached.delete(port);
          states.delete(port);
        }
      for (const port of selected)
        if (!attached.has(port)) {
          const listener = (event) => {
            if (event.data?.length > 0 && event.data.length <= 4096) {
              if (states.get(port)?.state !== "receiving") {
                states.set(port, { state: "receiving", error: null });
                publish();
              }
              window.liveMidi.send({
                type: "message",
                port: port.id,
                data: [...event.data],
              });
            }
          };
          port.addEventListener("midimessage", listener);
          attached.set(port, listener);
          states.set(port, { state: "opening", error: null });
          void port
            .open()
            .then(() => {
              if (attached.get(port) !== listener) {
                if (!attached.has(port)) void port.close().catch(() => {});
                return;
              }
              if (states.get(port)?.state !== "receiving")
                states.set(port, { state: "open", error: null });
              publish();
            })
            .catch((error) => {
              if (attached.get(port) !== listener) return;
              states.set(port, {
                state: "failed",
                error: String(error?.message ?? error).slice(0, 200),
              });
              publish();
            });
        }
      publish();
    };
    access.addEventListener("statechange", sync);
    sync();
  })
  .catch((error) =>
    window.liveMidi.send({
      type: "error",
      error: `MIDI unavailable: ${error.message}`.slice(0, 200),
    }),
  );
