// Data shared between dashboard sections.
const listeners = {};

export const store = {
  videos: [],
  categories: [],
  on(name, fn) { (listeners[name] ||= []).push(fn); },
  emit(name) { (listeners[name] || []).forEach((fn) => fn()); },
};
