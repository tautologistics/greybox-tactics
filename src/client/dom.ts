// SPDX-License-Identifier: Apache-2.0
// Tiny DOM helper shared by the interface files.

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
