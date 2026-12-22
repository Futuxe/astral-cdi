export function createPushToTalk({ mediaDevices, Recorder, onState = () => {}, onError = () => {}, onComplete = () => {} }) {
  let state = 'idle';
  let requestId = 0;
  let stream = null;
  let recorder = null;
  const setState = (next) => { state = next; onState(next); };
  const stopTracks = (activeStream) => activeStream?.getTracks().forEach((track) => track.stop());
  return {
    get state() { return state; },
    async start() {
      if (state !== 'idle') return;
      const currentRequest = ++requestId;
      setState('requesting');
      try {
        const requestedStream = await mediaDevices.getUserMedia({ audio: true });
        if (currentRequest !== requestId) { stopTracks(requestedStream); return; }
        stream = requestedStream;
        if (!Recorder) throw new Error('recording_unavailable');
        recorder = new Recorder(stream);
        recorder.start();
        setState('listening');
      } catch (error) {
        if (currentRequest !== requestId) return;
        stopTracks(stream);
        stream = null;
        recorder = null;
        setState('idle');
        onError(error);
      }
    },
    stop(cancelled = false) {
      if (state === 'requesting') {
        requestId += 1;
        setState('idle');
        return;
      }
      if (state !== 'listening') return;
      const activeRecorder = recorder;
      const activeStream = stream;
      recorder = null;
      stream = null;
      try { if (activeRecorder?.state === 'recording') activeRecorder.stop(); }
      finally {
        stopTracks(activeStream);
        setState('idle');
        if (!cancelled) onComplete();
      }
    }
  };
}
