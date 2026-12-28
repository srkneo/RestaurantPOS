import React, { createContext, useContext, useEffect, useState } from 'react';

const AuthContext = createContext(null);

// The last signed-in user, so a till keeps working when the server cannot be reached (the server checks the login again later).
const LAST_USER = 'pos-last-user';
function lastUser() {
  try {
    return JSON.parse(localStorage.getItem(LAST_USER)) ?? null;
  } catch {
    return null;
  }
}
function rememberUser(user) {
  try {
    if (user) localStorage.setItem(LAST_USER, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER);
  } catch {
    // storage blocked: offline sign-in is simply not kept
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try {
      const res = await fetch('/api/auth/me');
      if ([502, 503, 504].includes(res.status)) {
        setUser(lastUser());
        return;
      }
      const me = res.ok ? await res.json() : null;
      setUser(me);
      rememberUser(me);
    } catch {
      setUser(lastUser());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { refresh(); }, []);

  // Returns true when signed in, false for a wrong password, { status, code, ... } for 403/423 reasons,
  // { twoStep, challenge } when a second-step code is needed, or { sendFailed: true } when OTP sending failed.
  const login = async (email, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (res.status === 503) return { sendFailed: true };
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 423 || res.status === 403) return { status: res.status, ...(data ?? {}) };
      return false;
    }
    if (data?.twoStep) return { twoStep: true, challenge: data.challenge, method: data.method ?? 'telegram' };
    await refresh();
    return true;
  };

  const loginCode = async (challenge, code) => {
    const res = await fetch('/api/auth/login/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge, code }),
    });
    if (!res.ok) return false;
    await refresh();
    return true;
  };

  // QUICK1: sign in on this device with a PIN. true, or the code of the refusal.
  const loginPin = async (key, pin) => {
    const res = await fetch('/api/auth/quick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, pin }),
    });
    if (!res.ok) return res.status === 429 ? 'locked-out' : (await res.json().catch(() => null))?.code ?? 'failed';
    await refresh();
    return true;
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    rememberUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, loginCode, loginPin, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
