// How every live value reaches the app.

export type Unsubscribe = () => void;

/**
 * A value that changes. `watch` calls `onValue` with the current value as soon as it is known (possibly before
 * `watch` returns) and again after every change, this device's own writes included. Values are never mutated:
 * a change is a new object. After `onError` nothing more comes; watch again to retry.
 *
 * A repository returns the same `Watchable` object for the same question every time, since `useLive` shares one
 * subscription per object.
 */
export interface Watchable<T> {
  watch(onValue: (value: T) => void, onError?: (error: Error) => void): Unsubscribe;
}
