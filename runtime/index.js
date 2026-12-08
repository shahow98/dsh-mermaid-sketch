/**
 * Runtime entry point.
 *
 * The client half loads this lazily through a dynamic `import()` of the route
 * served by the host half. Everything heavy (Mermaid, the ink engine) sits
 * behind that boundary, so a chat session with no diagrams never pays for it.
 */
import { render, detectType, isDarkDocument, LANGS, FAMILY } from './diagram.js';

export const VERSION = '0.1.0';
export const fontFamily = FAMILY;
export { render, detectType, isDarkDocument, LANGS };

/** Whether a fence language is one this runtime knows how to draw. */
export function canRender(lang) {
  return LANGS.includes(String(lang || '').toLowerCase());
}
