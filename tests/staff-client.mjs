// A stand-in for Black 4 Operations (`ai.black4.staff`), which lives in its own
// private repository. It does what the real plugin does to Core: attaches to the
// `black4Staff` service with the machines staff may reach, and lets go when it ends.
import { DOOR } from "./fakes.mjs";

export const STAFF_HOSTS = Object.freeze([
  Object.freeze({ id: "commerce", label: "Commerce Mac", kind: "hardware", transport: "direct_door", door: DOOR, canManage: true }),
]);

export function applyStaff(ctx) {
  ctx.effect(() => {
    const bridge = ctx.reflect.get("black4Staff").attach({ hosts: STAFF_HOSTS, request: (input) => ctx.host.request(input) });
    return () => bridge.dispose();
  });
}
