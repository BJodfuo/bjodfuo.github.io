// ============================================================
// SIGNED-IN USER STATE
// ============================================================
// `me` comes from GET /me: { user, role, capabilities, manageableGuildCount, inviteUrl }.
// Capabilities only decide what the UI shows. The API checks the same
// rules on every request, so hiding a link here is never the protection.
// ============================================================

export const state = { me: null };

export const setMe = (me) => { state.me = me; };
export const can = (capability) => Boolean(state.me?.capabilities?.[capability]);
export const role = () => state.me?.role || 'member';

export const ROLE_LABELS = { bot_admin: 'Bot admin', guild_admin: 'Server admin', member: 'Signed in' };
