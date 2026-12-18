/**
 * The place the customer is browsing kitchens around, picked on the home screen: a saved address id,
 * or CURRENT_LOCATION for the phone's GPS. Unset means the default address. Meal plans and the cart
 * follow it, so every screen shows kitchens for the same place.
 */
let chosen: string | undefined;
const listeners = new Set<() => void>();

export const getChosenArea = () => chosen;

export function setChosenArea(area: string | undefined) {
  chosen = area;
  listeners.forEach((listener) => listener());
}

export function subscribeChosenArea(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
