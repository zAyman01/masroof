/**
 * Full navigation (not <Link>, which could prefetch it): the route clears the httpOnly session.
 */
export const signOut = () => window.location.assign("/auth/signout");
