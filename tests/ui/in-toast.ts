/**
 * For a query by text that means the message on screen. A toast is also read out, from a copy that a live region gets
 * a moment later, so a test on a busy computer finds the text twice without this.
 */
export const IN_TOAST = { selector: '[data-toast-id] > p' };
