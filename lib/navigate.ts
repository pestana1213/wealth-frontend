// The page's own navigation, kept apart so tests can watch where it goes.

// Leaves for another page, e.g. the identity provider's login.
export const navigate = (url: string): void => window.location.assign(url);

// Loads another page in place of this one, so Back does not return to it.
export const replace = (url: string): void => window.location.replace(url);
