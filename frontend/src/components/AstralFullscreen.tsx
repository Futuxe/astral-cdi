// Astral edition. Browser fullscreen keeps the dashboard and all controls together.
import { useEffect, useState } from 'react';
import { Maximize, Minimize } from 'lucide-react';

export function AstralFullscreen() {
  const [active, setActive] = useState(Boolean(document.fullscreenElement));
  const [error, setError] = useState('');
  useEffect(() => {
    const changed = () => {
      setActive(Boolean(document.fullscreenElement));
      setError('');
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  if (!document.fullscreenEnabled) return null;
  const label = active ? 'Exit full screen' : 'Full screen';
  async function toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setError('Use F11 for full screen or Esc to exit.');
    }
  }
  return <>
    <button className="jv-icon" type="button" onClick={toggle}
      aria-label={label} aria-pressed={active} title={label}>
      {active ? <Minimize size={18} /> : <Maximize size={18} />}
    </button>
    {error && <span role="status">{error}</span>}
  </>;
}
