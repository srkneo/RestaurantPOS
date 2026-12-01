import React from 'react';
import { Navigate } from 'react-router-dom';
import useLicenceRequired from './useLicenceRequired';

// FIX11: the Licence page only on a shop PC. On the cloud server (no licence needed) the address goes to the start page.
export default function RequireLicence({ children }) {
  const required = useLicenceRequired();
  if (required === null) return null;
  if (!required) return <Navigate to="/" replace />;
  return children;
}
