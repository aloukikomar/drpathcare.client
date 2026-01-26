// authEvents.ts
export const AUTH_EVENTS = {
  UNAUTHORIZED: "auth:unauthorized",
};

export const emitUnauthorized = () => {
    console.log("login")
  window.dispatchEvent(new Event(AUTH_EVENTS.UNAUTHORIZED));
};