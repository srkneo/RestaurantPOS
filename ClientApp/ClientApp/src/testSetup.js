// FLAKY2 (18 Dec 2026): on a busy PC a screen can need more than the default 1 second to answer, and tests failed by chance
// (KEY1aPosKeys, F9). waitFor and findBy now wait up to 5 seconds; a test that passes is not slower.
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 5000 });
