// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitLogo, LOGO_AS_IT_IS, resizePhotoToJpeg } from './menuPhoto';

const big = (type = 'image/png') => new File([new Uint8Array(LOGO_AS_IT_IS + 1)], 'logo', { type });
// A canvas that makes files of the sizes given for each type.
function canvasOf(sizes, picture = { width: 3000, height: 1500 }) {
  const drawn = [];
  const canvas = { getContext: () => ({ drawImage: (...a) => drawn.push(a.slice(1)), fillRect: () => drawn.push('white') }), toBlob: (done, type, quality) => { drawn.push([type, quality]); done(new Blob([new Uint8Array(sizes[type] ?? 1)], { type })); } };
  vi.spyOn(document, 'createElement').mockReturnValue(canvas);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => picture));
  return { canvas, drawn };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('OFFA7d the logo from a phone', () => {
  it('makes a big picture fit, as PNG when that is small', async () => {
    const { canvas, drawn } = canvasOf({ 'image/png': 50000 });
    const made = await fitLogo(big());
    expect([made.type, made.size, canvas.width, canvas.height]).toEqual(['image/png', 50000, 600, 300]);
    expect(drawn).not.toContain('white');
  });

  it('takes a JPEG on white when the PNG is big', async () => {
    const { drawn } = canvasOf({ 'image/png': LOGO_AS_IT_IS + 1, 'image/jpeg': 40000 });
    expect(await fitLogo(big('image/jpeg'))).toMatchObject({ type: 'image/jpeg', size: 40000 });
    expect(drawn).toContain('white');
  });

  it('leaves a small logo, another kind of file and an impossible size as they are (negative)', async () => {
    canvasOf({}, { width: 90000, height: 10 });
    const small = new File([new Uint8Array(10)], 'l.png', { type: 'image/png' });
    const list = [small, big('image/svg+xml'), big()];
    expect(await Promise.all(list.map(fitLogo))).toEqual(list);
  });

  it('a photo is made smaller on the phone than online', async () => {
    const { canvas, drawn } = canvasOf({ 'image/jpeg': 9 });
    await resizePhotoToJpeg(big());
    expect([canvas.width, drawn.at(-1)]).toEqual([600, ['image/jpeg', 0.8]]);
    await resizePhotoToJpeg(big(), { side: 400, quality: 0.7 });
    expect([canvas.width, canvas.height, drawn.at(-1)]).toEqual([400, 400, ['image/jpeg', 0.7]]);
  });
});
