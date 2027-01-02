// jsdom has no modal dialogs. This is the little the components rely on: open, focus in, focus back, `close` later.
const proto = HTMLDialogElement.prototype;
const openers = new WeakMap<HTMLDialogElement, Element | null>();

if (typeof proto.showModal !== 'function') {
  proto.showModal = function (this: HTMLDialogElement) {
    openers.set(this, document.activeElement);
    this.setAttribute('open', '');
    const first = this.querySelector<HTMLElement>('button, input, select, textarea, [href]');
    first?.focus();
  };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    const opener = openers.get(this);
    this.removeAttribute('open');
    if (opener instanceof HTMLElement && this.isConnected) opener.focus();
    setTimeout(() => this.dispatchEvent(new Event('close')));
  };
}
