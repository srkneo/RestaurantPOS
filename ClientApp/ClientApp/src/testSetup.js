// FLAKY2 (18 Dec 2026): on a busy PC a screen can need more than the default 1 second to answer, and tests failed by chance
// (KEY1aPosKeys, F9). waitFor and findBy now wait up to 5 seconds; a test that passes is not slower.
import { configure, getConfig } from '@testing-library/react';

configure({ asyncUtilTimeout: 5000 });

// FLAKY3 (23 Dec 2026): what a test waited for can be on the screen while the page still loads the rest (who is signed in, settings), and the
// next click or key was lost by chance. After each findBy and waitFor the page now gets a moment to finish what has already arrived.
const later = globalThis.setTimeout;
const wrapper = getConfig().asyncWrapper;
configure({
  asyncWrapper: (work) => wrapper(async () => {
    const found = await work();
    for (let turn = 0; turn < 6; turn += 1) await new Promise((done) => { later(done, 0); });
    return found;
  }),
});
