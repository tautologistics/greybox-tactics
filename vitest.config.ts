// SPDX-License-Identifier: Apache-2.0
// Tests may build a world from any engine file; the game modes are registered once for all of them.
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { setupFiles: ['./test/setup.ts'] } });
