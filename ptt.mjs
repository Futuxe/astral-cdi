// The visualizer needs a live stream only. It never creates an audio recorder.
export function createPushToTalk({ mediaDevices, onState = () => {}, onError = () => {}, onComplete = () => {} }) {
  let state = 'idle';
  let requestId = 0;
  let stream = null;
  function setState(next) {
    state = next;
    onState(next, next === 'listening' ? stream : null);
  }
  function release(active) {
    let failure;
    for (const track of active?.getTracks() ?? []) {
      try { track.stop(); } catch (error) { failure = error; }
    }
    return failure;
  }
  function stop(cancelled = false) {
    if (state === 'idle') return;
    const complete = !cancelled && state === 'listening';
    requestId++;
    const active = stream;
    stream = null;
    const error = release(active);
    setState('idle');
    if (error) onError(error);
    else if (complete) onComplete();
  }
  return {
    get state() { return state; },
    async start() {
      if (state !== 'idle') return;
      const current = ++requestId;
      setState('requesting');
      try {
        const requested = await mediaDevices.getUserMedia({ audio: true });
        if (current !== requestId) { release(requested); return; }
        stream = requested;
        const tracks = stream.getTracks();
        if (!tracks.length || tracks.every(track => track.readyState === 'ended')) throw new Error('input_ended');
        for (const track of tracks) track.addEventListener?.('ended', () => {
          if (current !== requestId || state !== 'listening') return;
          stop(true);
          onError(new Error('input_ended'));
        }, { once: true });
        setState('listening');
      } catch (error) {
        if (current !== requestId) return;
        stop(true);
        onError(error);
      }
    },
    stop
  };
}
