import { useEffect } from 'react';

// GUIDE1 (Mahesh, 18 Dec 2026): /guide opens the public user guide, which the server makes from docs/user-guide.
export const GUIDE_URL = '/api/public/guide';

export default function GuideRedirect({ go = (url) => window.location.replace(url) }) {
  useEffect(() => {
    go(GUIDE_URL + window.location.search);
  }, [go]);
  return null;
}
