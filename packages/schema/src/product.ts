/** Working name for the command and packages. Rename the product here first. */
export const PRODUCT_NAME = "planner";

/** Where a browser goes to sign in. The token stays out of server logs. */
export const signInPath = (token: string) => `/sign-in#${token}`;
