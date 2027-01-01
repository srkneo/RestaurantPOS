import React from 'react';
import { usePhoneWords } from './words';
import { onPhoneAlone } from './where';

// OFFA20c: only in the offline app, beside the two switches that let bills go to our server.
export default function GuestLinksHint() {
  const w = usePhoneWords();
  return onPhoneAlone() ? <span className="pos-hint d-block">{w('guestLinks')}</span> : null;
}
