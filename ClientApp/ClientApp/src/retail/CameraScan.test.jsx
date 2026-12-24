// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import CameraScan, { cameraIsOpen } from './CameraScan';

let codes;
let track;
let getUserMedia;
beforeEach(() => {
  codes = [];
  track = { stop: vi.fn(), applyConstraints: vi.fn(async () => {}), getCapabilities: () => ({ torch: true }) };
  getUserMedia = vi.fn(async () => ({ getTracks: () => [track], getVideoTracks: () => [track] }));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.stubGlobal('matchMedia', (query) => ({ matches: query === '(pointer: coarse)' }));
  vi.stubGlobal('BarcodeDetector', class {
    static async getSupportedFormats() { return ['ean_13']; }

    async detect() { return codes.length > 0 ? [{ rawValue: codes.shift() }] : []; }
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
});
afterEach(() => {
  cleanup();
  delete navigator.mediaDevices;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (props) => render(<I18nProvider initialLang="en"><CameraScan onScan={() => {}} {...props} /></I18nProvider>);
const openIt = () => fireEvent.click(screen.getByRole('button', { name: 'Scan with the camera' }));

describe('SCAN2 camera button', () => {
  it('gives each barcode once, shows the note and stops the camera when it closes', async () => {
    const onScan = vi.fn();
    show({ onScan, note: 'Salt 1 kg: 1 on the bill' });
    expect(cameraIsOpen()).toBe(false);
    codes = Array(6).fill('8901000000019');
    openIt();
    expect(screen.getByRole('dialog', { name: 'Scan with the camera' })).toBeInTheDocument();
    expect(cameraIsOpen()).toBe(true);
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('8901000000019'), { timeout: 3000 });
    await waitFor(() => expect(codes).toHaveLength(0), { timeout: 3000 });
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('camera-scan-note')).toHaveTextContent('Salt 1 kg: 1 on the bill');
    expect(getUserMedia.mock.calls[0][0]).toMatchObject({ audio: false, video: { facingMode: { ideal: 'environment' } } });

    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(track.stop).toHaveBeenCalled();
  });

  it('once: closes after the first barcode', async () => {
    const onScan = vi.fn();
    show({ onScan, once: true });
    codes = ['8901000000019', '8901000000019'];
    openIt();
    await waitFor(() => expect(onScan).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(track.stop).toHaveBeenCalled();
  });

  it('negative: a blocked camera is explained, and Escape closes only this window', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    const under = vi.fn();
    window.addEventListener('keydown', under);
    show();
    openIt();
    expect(await screen.findByRole('alert')).toHaveTextContent('The camera is blocked.');
    fireEvent.keyDown(document.activeElement, { key: 'Enter' });
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(under).not.toHaveBeenCalled();
    window.removeEventListener('keydown', under);
  });

  it('negative: closed before the camera has started, it is stopped as soon as it comes', async () => {
    let give;
    getUserMedia.mockReturnValue(new Promise((resolve) => { give = resolve; }));
    show();
    openIt();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await act(async () => { give({ getTracks: () => [track], getVideoTracks: () => [track] }); });
    expect(track.stop).toHaveBeenCalled();
  });

  it('negative: no button on a computer with a mouse (unless asked for), nor without a camera', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    show();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    show({ always: true });
    expect(screen.getByRole('button', { name: 'Scan with the camera' })).toBeInTheDocument();
    cleanup();
    delete navigator.mediaDevices;
    show({ always: true });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
