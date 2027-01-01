import { join } from "node:path";
import { BrowserWindow } from "electron";
import { Stream3Client } from "@stream3/client";
import { setTimeout as wait } from "node:timers/promises";
import { acknowledgeAudio } from "./audio-completion.ts";

/** One hidden sandboxed renderer owns sound and OS speech, including stop/disposal. */
export function liveAudio(
  connection: { url: string; token: string },
  assets: string,
) {
  const controller = new AbortController();
  const client = new Stream3Client({ ...connection, name: "Live audio" });
  let player: BrowserWindow | undefined;
  let outputWindow: BrowserWindow | undefined;
  let lastOutputs = 0;
  const discoverOutputs = async () => {
    if (Date.now() - lastOutputs < 10000) return;
    lastOutputs = Date.now();
    if (!outputWindow || outputWindow.isDestroyed()) {
      outputWindow = new BrowserWindow({
        show: false,
        width: 1,
        height: 1,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      await outputWindow.loadFile(join(assets, "audio.html"));
    }
    const devices = await outputWindow.webContents.executeJavaScript(
      `navigator.mediaDevices.enumerateDevices().then(devices => devices.filter(device => device.kind === 'audiooutput').slice(0, 64).map((device, index) => ({ id: device.deviceId.slice(0,200), name: (device.label || 'Audio output ' + (index + 1)).slice(0,200) })))`,
    );
    const speech = await outputWindow.webContents.executeJavaScript(`(() => {
      if (typeof speechSynthesis === "undefined") return {};
      const catalog = speechSynthesis.getVoices().filter(voice => voice.name && voice.name.length <= 200);
      return {
        voices: catalog.slice(0, 256).map(voice => ({
          name: voice.name, language: voice.lang.slice(0, 80), local: voice.localService, preferred: voice.default
        })),
        voicesTruncated: catalog.length > 256
      };
    })()`);
    await client.request(
      "/api/audio/report-outputs",
      { devices, ...speech },
      { signal: controller.signal },
    );
  };
  const run = async () => {
    while (!controller.signal.aborted) {
      try {
        await discoverOutputs().catch(async (cause: unknown) => {
          if (controller.signal.aborted) return;
          await client.request(
            "/api/audio/report-outputs",
            {
              devices: [],
              error:
                cause instanceof Error
                  ? cause.message.slice(0, 500)
                  : "Audio output discovery failed",
            },
            {
              signal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(5000),
              ]),
            },
          );
        });
        const requestSignal = () =>
          AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
        const job = await client.request(
          "/api/audio/next",
          {},
          { signal: requestSignal() },
        );
        if (!job) continue;
        if (
          !(
            await client.request(
              "/api/audio/active",
              { id: job.id },
              { signal: requestSignal() },
            )
          ).active
        )
          continue;
        player = new BrowserWindow({
          show: false,
          width: 1,
          height: 1,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
            autoplayPolicy: "no-user-gesture-required",
          },
        });
        const activePlayer = player;
        const monitoring = new AbortController();
        let checking = false;
        const monitor = setInterval(() => {
          if (checking || activePlayer.isDestroyed()) return;
          checking = true;
          void client
            .request(
              "/api/audio/active",
              { id: job.id },
              { signal: AbortSignal.any([requestSignal(), monitoring.signal]) },
            )
            .then((state) => {
              if (!state.active && !activePlayer.isDestroyed())
                activePlayer.destroy();
            })
            .catch(() => {
              if (!activePlayer.isDestroyed()) activePlayer.destroy();
            })
            .finally(() => {
              checking = false;
            });
        }, 1000);
        let error: string | null = null;
        try {
          await activePlayer.loadFile(join(assets, "audio.html"));
          await activePlayer.webContents
            .executeJavaScript(`new Promise((resolve, reject) => {
            const job = ${JSON.stringify(job)};
            const op = job.operation;
            const timeout = setTimeout(() => { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); reject(new Error('Audio exceeded three minutes')); }, 180000);
            const finish = (error) => { clearTimeout(timeout); error ? reject(new Error(error)) : resolve(true); };
            if (op.type === 'sound') {
              const audio = new Audio('data:' + job.mime + ';base64,' + job.data);
              audio.volume = op.volume;
              audio.onended = () => finish();
              audio.onerror = () => finish('Could not decode or play this sound');
              Promise.resolve(op.deviceId ? audio.setSinkId(op.deviceId) : undefined).then(() => audio.play()).catch(() => finish('Could not open the selected audio output'));
            } else {
              if (typeof speechSynthesis === 'undefined') { finish('Speech is unavailable on this desktop'); return; }
              let voiceTimer;
              const voicesReady = () => { if (speechSynthesis.getVoices().length) speak(); };
              const speak = () => {
                clearTimeout(voiceTimer);
                speechSynthesis.removeEventListener('voiceschanged', voicesReady);
                const speech = new SpeechSynthesisUtterance(op.text);
                if (op.voice) { const voice = speechSynthesis.getVoices().find((voice) => voice.name === op.voice); if (!voice) { finish('Selected voice is unavailable'); return; } speech.voice = voice; }
                speech.volume = op.volume; speech.rate = op.rate; speech.pitch = op.pitch;
                speech.onend = () => finish(); speech.onerror = (event) => finish('Speech playback failed: ' + String(event.error || 'unknown').slice(0, 80));
                speechSynthesis.speak(speech);
              };
              if (speechSynthesis.getVoices().length) speak(); else {
                speechSynthesis.addEventListener('voiceschanged', voicesReady);
                voiceTimer = setTimeout(() => {
                  speechSynthesis.removeEventListener('voiceschanged', voicesReady);
                  finish('Speech voice catalog did not become ready within five seconds');
                }, 5000);
                voicesReady();
              }
            }
          })`);
        } catch (cause) {
          error =
            cause instanceof Error
              ? cause.message
              : "Audio playback interrupted";
        } finally {
          clearInterval(monitor);
          monitoring.abort();
          if (!activePlayer.isDestroyed()) activePlayer.destroy();
          player = undefined;
        }
        await acknowledgeAudio(
          client,
          { id: job.id, error },
          controller.signal,
        );
      } catch {
        if (player && !player.isDestroyed()) player.destroy();
        player = undefined;
        if (!controller.signal.aborted)
          await wait(1000, undefined, { signal: controller.signal }).catch(
            () => {},
          );
      }
    }
  };
  const worker = run();
  return {
    async close() {
      controller.abort();
      if (outputWindow && !outputWindow.isDestroyed()) outputWindow.destroy();
      if (player && !player.isDestroyed()) player.destroy();
      await worker;
    },
  };
}
