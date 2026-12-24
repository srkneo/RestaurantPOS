// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AWAY, cameraProblem, canUseCamera, makeReader, scanGate } from './cameraReader';

afterEach(() => { vi.unstubAllGlobals(); });

describe('SCAN2 camera reader', () => {
  it('a code counts after two equal readings, and once while the pack stays in the picture', () => {
    const isNew = scanGate();
    expect(isNew('8901000000019', 0)).toBe(false);
    expect(isNew('8901000000019', 100)).toBe(true);
    expect(isNew('8901000000019', 200)).toBe(false);
    expect(isNew(null, 300)).toBe(false);
    // Lost for a moment only (a shaking hand): still the same pack.
    expect(isNew('8901000000019', 700)).toBe(false);
    expect(isNew('8901000000019', 800)).toBe(false);
    // Taken away and shown again: one more.
    expect(isNew(null, 900)).toBe(false);
    expect(isNew('8901000000019', 800 + AWAY)).toBe(false);
    expect(isNew('8901000000019', 900 + AWAY)).toBe(true);
  });

  it('negative: one wrong reading between good ones is never a scan; another pack is one at once', () => {
    const isNew = scanGate();
    isNew('8901000000019', 0);
    expect(isNew('8901000000019', 100)).toBe(true);
    expect(isNew('8901000000088', 200)).toBe(false);
    expect(isNew('8901000000026', 300)).toBe(false);
    expect(isNew('8901000000026', 400)).toBe(true);
  });

  it('knows why the camera did not start', () => {
    expect(cameraProblem({ name: 'NotAllowedError' })).toBe('retail.camera.blocked');
    expect(cameraProblem({ name: 'NotFoundError' })).toBe('retail.camera.none');
    expect(cameraProblem(new Error('busy'))).toBe('retail.camera.failed');
  });

  it('negative: no camera on a page without https', () => {
    vi.stubGlobal('navigator', {});
    expect(canUseCamera()).toBe(false);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => {} } });
    expect(canUseCamera()).toBe(true);
  });

  it("uses the browser's own reader when it knows EAN-13, and a failed look is just no code", async () => {
    const detect = vi.fn().mockResolvedValueOnce([{ rawValue: '8901000000019' }]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('not ready'));
    const formats = vi.fn();
    class Detector {
      constructor(options) { formats(options.formats); this.detect = detect; }

      static getSupportedFormats() { return Promise.resolve(['qr_code', 'ean_13', 'ean_8', 'code_128']); }
    }
    vi.stubGlobal('BarcodeDetector', Detector);
    const read = await makeReader();
    expect(formats).toHaveBeenCalledWith(['ean_13', 'ean_8', 'code_128']);
    expect(await read({})).toBe('8901000000019');
    expect(await read({})).toBeNull();
    expect(await read({})).toBeNull();
  });
});
