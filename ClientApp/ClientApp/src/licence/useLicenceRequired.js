import { useEffect, useState } from 'react';

// FIX11: does this server need a licence (a shop PC)? null while asking; false only when GET /api/licence/status says
// required: false (the cloud server); true when it is required or the answer cannot be read, so a shop PC never loses its Licence page.
export default function useLicenceRequired() {
  const [required, setRequired] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/licence/status');
        const body = res.ok ? await res.json() : null;
        if (alive) setRequired(body ? body.required !== false : true);
      } catch {
        if (alive) setRequired(true);
      }
    })();
    return () => { alive = false; };
  }, []);

  return required;
}
