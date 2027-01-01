let context, stream;
(async () => {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      sampleRate: 16000,
      echoCancellation: false,
      noiseSuppression: false,
    },
    video: false,
  });
  context = new AudioContext({ sampleRate: 16000 });
  await context.audioWorklet.addModule("core-voice-worklet.js");
  const capture = new AudioWorkletNode(context, "stream3-voice");
  capture.port.onmessage = (event) =>
    window.liveVoice.send(new Uint8Array(event.data));
  const mute = context.createGain();
  mute.gain.value = 0;
  context
    .createMediaStreamSource(stream)
    .connect(capture)
    .connect(mute)
    .connect(context.destination);
  await context.resume();
})().catch((error) => window.liveVoice.send(String(error.message ?? error)));
window.addEventListener("pagehide", () => {
  stream?.getTracks().forEach((track) => track.stop());
  void context?.close();
});
