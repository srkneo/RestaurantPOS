import React, { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext';

const clock = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

// GROCUI2 (22 Dec 2026): who is at the till and the time, at the top right of the grocery counter.
export default function RetailTillInfo() {
  const auth = useAuth();
  const [time, setTime] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => setTime(clock()), 10000);
    return () => clearInterval(timer);
  }, []);
  const name = auth?.user?.displayName || auth?.user?.email || '';
  return <span className="retail-till-info ms-auto" data-testid="retail-till-info">{name ? `${name} · ${time}` : time}</span>;
}
